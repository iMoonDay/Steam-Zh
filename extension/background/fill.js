import { read, state, write } from "./db.js";
import { snapshot, backupLookups } from "./actions.js";
import { lookup, notify, sourcePause } from "./network.js";
import { compareName } from "./translation.js";
import {
  check,
  canQuery,
  resolve,
  validId,
  hasRecord,
  isLookupSource,
  ordered,
  online,
} from "../shared/model.js";

const logLimit = 200;
const batchSize = 4;
let busy = false;
export const fillBusy = () => busy;
const missing = (row) => ["pending", "missing", "error"].includes(row.status);
function cooldown(s) {
  const sources = ordered(s.libs, s.settings.libraryOrder).filter(online);
  const pauses = sources.map((l) => sourcePause(l.id));
  if (!sources.length || !pauses.every(Boolean)) return;
  return {
    until: Math.min(...pauses.map((p) => p.until)),
    reason: sources
      .map((l, i) => l.name + " · " + pauses[i].message)
      .join(" / "),
  };
}
export function progress() {
  const job = state.jobs.fill;
  if (!job) return null;
  const { ids, failedIds, ...status } = job;
  return {
    ...status,
    retryCount: failedIds?.length ?? 0,
    cooldown: cooldown(state),
    current: busy ? ids.slice(job.offset, job.offset + batchSize) : [],
    total: ids.length,
    done: job.offset,
    draining: busy && job.paused,
    paused: job.paused || (!busy && job.offset < ids.length),
  };
}
function broadcast() {
  chrome.runtime
    .sendMessage({ type: "progress", job: progress() })
    .catch(() => {});
}

export async function fillAction(action, selected) {
  const retry = action === "retry";
  await write((s) => {
    const current = s.jobs.fill;
    const compare = retry ? current?.compare : action === "compare";
    if (action === "start" || compare || retry) {
      check(
        !busy && (!current || current.offset === current.ids.length),
        "已有未完成的汉化任务",
      );
      check(canQuery(s), "暂无可用的在线译名库");
      if (retry) {
        check(current?.failedIds?.length, "暂无可重试的游戏");
        selected = current.failedIds.filter(
          (id) =>
            hasRecord(s, id) &&
            (s.prefs.includeTools || s.games[id]?.appType !== 4),
        );
      }
      if (selected !== undefined || compare)
        check(
          Array.isArray(selected) && selected.every(validId),
          "无效的 AppID",
        );
      const rows = snapshot().rows;
      const eligible = rows.filter(missing).map((r) => r.id);
      const ids = selected ? [...new Set(selected)] : eligible;
      if (selected) {
        const available = new Set(rows.map((r) => r.id));
        check(
          ids.every((id) => available.has(id)),
          "游戏列表已更新，请重新选择。",
        );
      }
      check(ids.length, "暂无需要汉化译名的游戏");
      const fill = {
        ids,
        compare,
        log: [],
        offset: 0,
        ok: 0,
        failed: 0,
        failedIds: [],
        empty: 0,
        skipped: 0,
        paused: false,
      };
      const targets = new Set(ids);
      const backupIds =
        selected && !compare ? eligible.filter((id) => targets.has(id)) : ids;
      return {
        ...backupLookups(
          s,
          backupIds,
          compare ? "完整汉化" : selected ? "批量汉化" : "一键汉化",
          compare,
        ),
        jobs: { fill },
      };
    }
    check(current, "当前无汉化任务");
    if (action === "dismiss") {
      check(!busy, "请先暂停汉化任务。");
      return { jobs: { fill: null } };
    }
    check(action === "pause" || action === "resume", "未知操作");
    if (action === "resume")
      check(!busy && canQuery(s), "当前批次尚未结束，或暂无可用的在线译名库");
    return {
      jobs: { fill: { ...current, paused: action === "pause", error: "" } },
    };
  }, {
    action: {
      start: "启动汉化任务",
      compare: "启动完整汉化",
      retry: "重试失败项",
      dismiss: "关闭汉化任务",
      pause: "暂停汉化",
      resume: "继续汉化",
    }[action],
  });
  if (["start", "compare", "resume", "retry"].includes(action)) void pump();
  broadcast();
  return progress();
}

async function fillGame(s, id) {
  const original = s.games[id]?.original;
  const libraries = ordered(s.libs, s.settings.libraryOrder);
  const row = resolve(s, id, original, libraries);
  const libs = libraries.filter(isLookupSource);
  const results = new Map();
  function report(lib, status, detail = "") {
    results.set(lib.id, { status, detail });
  }
  const entry = (status, detail = "") => ({
    id,
    original,
    status,
    detail,
    sources: libs.map((lib) => ({
      id: lib.id,
      name: lib.name,
      status: "unqueried",
      ...results.get(lib.id),
    })),
    time: Date.now(),
  });
  if (!hasRecord(s, id)) return entry("skipped", "已删除");
  if (!s.prefs.includeTools && s.games[id]?.appType === 4)
    return entry("skipped", "已隐藏的工具");
  const compare = s.jobs.fill.compare;
  if (compare ? ["locked", "original"].includes(row.mode) : !missing(row)) {
    const hit = libs.find((lib) => lib.id === row.choice?.library);
    if (hit) report(hit, online(hit) ? "cached" : "local", row.choice.name);
    return entry(
      "skipped",
      row.mode === "original" ? "游戏原名" : row.choice?.name || "已跳过",
    );
  }
  try {
    if (compare) {
      const best = await compareName(id, report);
      return best
        ? entry("ok", `${best.name} · ${best.label}`)
        : entry("empty");
    }
    if (!(await lookup(id, "fill", report))) return entry("empty");
  } catch (error) {
    if (error.deferred) return entry("deferred", error.message);
    return entry("failed", error.message);
  }
  const { choice } = resolve(s, id, original);
  if (choice?.library === "manual") return entry("skipped", choice.name);
  return entry("ok", choice ? `${choice.name} · ${choice.label}` : "");
}

async function pump() {
  if (busy) return;
  busy = true;
  try {
    while (true) {
      const s = await read(),
        job = s.jobs.fill;
      if (!job || job.paused || job.offset >= job.ids.length) break;
      if (!canQuery(s) || cooldown(s)) {
        await write((s) => ({
          jobs: {
            fill: {
              ...s.jobs.fill,
              paused: true,
              error: canQuery(s) ? "" : "网络访问已停用或未启用在线译名库",
            },
          },
        }), { action: "自动暂停汉化", automatic: true });
        break;
      }
      const group = job.ids.slice(job.offset, job.offset + batchSize);
      const batch = await Promise.all(group.map((id) => fillGame(s, id)));
      const outcomes = batch.filter((o) => o.status !== "deferred");
      await write((s) => {
        const fill = { ...s.jobs.fill };
        if (!canQuery(s))
          return {
            jobs: {
              fill: {
                ...fill,
                paused: true,
                error: "网络访问已停用或未启用在线译名库",
              },
            },
          };
        const failed = outcomes.filter((o) => o.status === "failed");
        if (failed.length)
          fill.failedIds = [
            ...(fill.failedIds ?? []),
            ...failed.map((o) => o.id),
          ];
        for (const outcome of outcomes) fill[outcome.status]++;
        outcomes.sort((a, b) => a.time - b.time);
        fill.log = [...(fill.log ?? []), ...outcomes].slice(-logLimit);
        // A serial provider can pause while the rest of this batch is still queued.
        if (outcomes.length !== group.length) {
          fill.ids = [...fill.ids];
          fill.ids.splice(
            fill.offset,
            group.length,
            ...outcomes.map((o) => o.id),
            ...batch.filter((o) => o.status === "deferred").map((o) => o.id),
          );
        }
        fill.offset += outcomes.length;
        if (fill.offset < fill.ids.length && cooldown(s)) fill.paused = true;
        return { jobs: { fill } };
      }, { action: "更新汉化进度", automatic: true });
      notify(group);
      broadcast();
    }
  } catch (error) {
    await write((s) => ({
      jobs: { fill: { ...s.jobs.fill, paused: true, error: error.message } },
    }), { action: "汉化任务异常", automatic: true });
  } finally {
    busy = false;
    broadcast();
  }
}

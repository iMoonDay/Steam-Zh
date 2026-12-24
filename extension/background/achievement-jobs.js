import {
  achievementRows,
  recordChange,
  resolveAchievement,
  achievementLibraries,
} from "./achievement-library.js";
import { backup, read, state, write } from "./db.js";
import { ordered, resolve, validId, check } from "../shared/model.js";
import { translateContent, sourcePause } from "./network.js";
import {
  fetchAchievements,
  mergeAchievements,
  batches,
  missing,
} from "./achievement-data.js";

const week = 7 * 86400000;
const tasks = new Map(),
  active = new Map();
let installed = new Set(),
  observed = 0;
const ready = Promise.all([
  chrome.storage.local.get("achievementTasks"),
  chrome.storage.session.get("installedGames"),
]).then(([local, session]) => {
  for (const job of local.achievementTasks ?? []) {
    if (job.status === "running") {
      job.status = job.mode === "ai" ? "paused" : "queued";
      if (job.mode === "ai") job.cancelled = true;
    }
    tasks.set(job.id, job);
  }
  if (session.installedGames) {
    observed = session.installedGames.time;
    installed = new Set(session.installedGames.ids);
  }
});
const fresh = () => Date.now() - observed < 150000;
const eligible = (id) => fresh() && installed.has(id) && state.prefs.library;
const enabled = () => state.prefs.textGroups.includes("achievement");
const busy = (j) => j && ["running", "queued"].includes(j.status);
const rowsFor = (id) => achievementRows(state, new Set([id]));
const translated = (r) => !!r.translation;
const source = (id) =>
  ordered(state.libs, state.settings.libraryOrder).find(
    (l) =>
      l.platform === "ai" &&
      (!id || l.id === id) &&
      state.credentials[l.id]?.key &&
      (!l.textGroups || l.textGroups.includes("achievement")) &&
      !sourcePause(l.id),
  );
function game(id) {
  const meta = state.achievementSync[id],
    g = state.games[id];
  const english = meta?.english || g?.englishName || g?.original || "";
  return {
    appId: id,
    english,
    chinese:
      resolve(state, id, g?.original || english).choice?.name ||
      meta?.chinese ||
      g?.original ||
      "",
  };
}
export function changed() {
  chrome.storage.local.set({ textRevision: crypto.randomUUID() });
  chrome.runtime.sendMessage({ type: "textsChanged" }).catch(() => {});
}
function publicJobs() {
  const remaining = new Map();
  for (const row of achievementRows(state)) {
    if (missing(row, state.prefs))
      remaining.set(row.appId, (remaining.get(row.appId) ?? 0) + 1);
  }
  return [...tasks.values()].map((j) => ({
    ...j,
    remaining: remaining.get(j.id) ?? 0,
  }));
}
function persist() {
  return chrome.storage.local.set({ achievementTasks: [...tasks.values()] });
}
function enqueue(id, mode, automatic, lib) {
  if (busy(tasks.get(id)) || active.has(id)) return false;
  if (!active.size && ![...tasks.values()].some(busy))
    for (const [key, job] of tasks)
      if (job.status === "done") tasks.delete(key);
  tasks.set(id, {
    id,
    mode,
    automatic,
    source: lib?.id,
    status: "queued",
    batch: 0,
  });
  return true;
}
function allowed(j) {
  return (
    enabled() &&
    !state.prefs.offline &&
    (!j.automatic ||
      (eligible(j.id) &&
        (j.mode === "sync" || state.prefs.autoTranslateAchievements)))
  );
}
let nextFetch = 0;
async function sync(j, signal) {
  // Space out games even when the public pages are served from a fast cache.
  if (Date.now() < nextFetch)
    await new Promise((done) => {
      const timer = setTimeout(done, nextFetch - Date.now());
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          done();
        },
        { once: true },
      );
    });
  signal.throwIfAborted();
  nextFetch = Date.now() + 1500;
  const id = j.id;
  let result;
  try {
    result = await fetchAchievements(id, signal);
  } catch (e) {
    if (e.message.includes("429")) nextFetch = Date.now() + 60000;
    throw e;
  }
  await write(
    (s) => {
      signal.throwIfAborted();
      check(allowed(j), "成就同步已暂停");
      const texts = mergeAchievements(
        Object.values(s.texts).filter((r) => r.appId === id),
        result.rows,
      );
      const meta = {
        time: Date.now(),
        english: result.english,
        chinese: result.chinese,
        count: result.rows.length,
      };
      return { texts, achievementSync: { [id]: meta } };
    },
    { action: "拉取 Steam 成就", automatic: j.automatic },
  );
  changed();
}
async function translate(j, signal) {
  const id = j.id,
    lib = source(j.source);
  check(lib, "没有可用于成就的 AI 服务，请检查配置和适用范围");

  while (true) {
    signal.throwIfAborted();
    check(allowed(j), "自动汉化已关闭或游戏已卸载");
    const rows = rowsFor(id);
    const [items] = batches(rows, state.prefs);
    if (!items) return;
    const references = rows.filter(translated);
    j.remaining = rows.filter((r) => missing(r, state.prefs)).length;
    await persist();
    const values = await translateContent(
      lib,
      { game: game(id), items, references },
      signal,
      () => allowed(j) && source(j.source) === lib,
    );
    await write(
      (s) => {
        signal.throwIfAborted();
        check(allowed(j) && source(j.source) === lib, "成就任务或翻译源已变更");
        const texts = {};
        for (const [i, r] of items.entries()) {
          check(
            s.texts[r.id] === r &&
              missing(resolveAchievement(r, achievementLibraries(s)), s.prefs),
            "成就已变更，请重试",
          );
          texts[r.id] = recordChange(r, {
            translation: values[i],
            source: lib.name,
            localChange: true,
            changedAt: Date.now(),
          });
        }
        const patch = { texts };
        // A single pre-job snapshot covers subsequent batches of this game.
        if (!j.batch) {
          const pending = Object.fromEntries(
            rows.filter((r) => missing(r, s.prefs)).map((r) => [r.id, r]),
          );
          const snapshot = { texts: pending };
          backup(s, snapshot, "AI 汉化游戏成就 · " + id);
          if (snapshot.backups) patch.backups = snapshot.backups;
        }
        return patch;
      },
      { action: "AI 汉化游戏成就", automatic: j.automatic },
    );

    j.batch++;
    changed();
  }
}
async function run(j, controller) {
  const { signal } = controller;
  try {
    j.status = "running";
    await persist();
    signal.throwIfAborted();
    if (j.mode === "sync") await sync(j, signal);
    else await translate(j, signal);
    j.status = "done";
    if (
      !signal.aborted &&
      j.mode === "sync" &&
      eligible(j.id) &&
      state.prefs.autoTranslateAchievements &&
      source() &&
      rowsFor(j.id).some((r) => missing(r, state.prefs))
    )
      tasks.set(j.id, {
        id: j.id,
        mode: "ai",
        automatic: true,
        source: source().id,
        status: "queued",
        batch: 0,
      });
  } catch (e) {
    j.status = signal.aborted || !allowed(j) ? "paused" : "failed";
    j.error =
      j.status === "failed"
        ? e.name === "TimeoutError"
          ? "请求超时，请检查网络和模型上下文容量后重试"
          : e.message
        : "";
    j.retryAt = Date.now() + 30 * 60000;
  } finally {
    active.delete(j.id);
    await persist();
    pump();
  }
}
function pump() {
  if (state.prefs.offline || !enabled()) return;
  let fetching = false,
    ai = 0;
  for (const id of active.keys())
    if (tasks.get(id)?.mode === "sync") fetching = true;
    else ai++;
  for (const j of tasks.values()) {
    if (j.status !== "queued" || active.has(j.id) || !allowed(j)) continue;
    if (j.mode === "sync") {
      if (fetching) continue;
      fetching = true;
    } else {
      if (ai >= state.prefs.aiConcurrency) continue;
      ai++;
    }
    const controller = new AbortController();
    active.set(j.id, controller);
    void run(j, controller);
  }
}
export async function reconcile() {
  await ready;
  await read();
  let dirty = false;

  for (const j of tasks.values()) {
    if (!allowed(j)) {
      active.get(j.id)?.abort();
      if (j.status === "queued") {
        j.status = "paused";
        dirty = true;
      }
    } else if (j.status === "paused" && !j.cancelled) {
      j.status = "queued";
      dirty = true;
    }
  }
  if (fresh() && enabled() && state.prefs.library && !state.prefs.offline) {
    const lib = state.prefs.autoTranslateAchievements && source();
    const pending = new Set(
      lib
        ? achievementRows(state)
            .filter((r) => missing(r, state.prefs))
            .map((r) => r.appId)
        : [],
    );
    for (const id of installed) {
      const j = tasks.get(id);
      if (busy(j) || j?.cancelled) continue;
      const meta = state.achievementSync[id];
      if (!meta || Date.now() - meta.time >= week) {
        if (
          j?.mode === "sync" &&
          j.status === "failed" &&
          j.retryAt > Date.now()
        )
          continue;
        dirty = enqueue(id, "sync", true) || dirty;
      } else if (
        lib &&
        pending.has(id) &&
        !(j?.mode === "ai" && j.status === "failed")
      ) {
        dirty = enqueue(id, "ai", true, lib) || dirty;
      }
    }
  }
  if (dirty) await persist();
  pump();
}
export async function installation(ids) {
  await ready;
  check(Array.isArray(ids) && ids.every(validId), "安装列表无效");
  installed = new Set(ids);
  observed = Date.now();
  await chrome.storage.session.set({ installedGames: { time: observed, ids } });
  await reconcile();
}
export async function jobAction(m, management) {
  await ready;
  if (m.type === "achievementStatus") {
    check(management, "仅管理中心可用");
    return {
      jobs: publicJobs(),
      installed: fresh() ? [...installed] : [],
      sync: state.achievementSync,
      service: source()?.name,
    };
  }
  if (m.type === "achievementControl") {
    check(
      management && ["pause", "resume", "retry"].includes(m.action),
      "无效操作",
    );
    for (const j of tasks.values()) {
      if (m.action === "pause" && busy(j)) {
        j.cancelled = true;
        j.status = "paused";
        active.get(j.id)?.abort();
      } else if (
        (m.action === "resume" && j.status === "paused") ||
        (m.action === "retry" && j.status === "failed")
      ) {
        if (
          j.automatic &&
          (!eligible(j.id) ||
            (j.mode === "ai" && !state.prefs.autoTranslateAchievements))
        )
          continue;
        j.status = "queued";
        j.error = "";
        j.cancelled = false;
        if (j.mode === "ai" && j.automatic) j.source = source()?.id;
      }
    }
    await persist();
    pump();
    return;
  }
  const all = m.scope === "all",
    local = m.scope === "installed";
  const ids = [
    ...new Set(
      local
        ? fresh()
          ? [...installed]
          : []
        : all
          ? achievementRows(state).map((r) => r.appId)
          : (m.ids ?? []),
    ),
  ];
  check(
    ids.every(validId) && (management || (!all && !local && ids.length === 1)),
    "成就游戏范围无效",
  );
  const ai = m.mode === "ai";
  check(ai || m.mode === "sync", "任务类型无效");
  const lib = ai && source(m.source);
  const selected = new Set(ids);
  let count = 0,
    chars = 0;
  const refSizes = new Map();
  const pending = new Set();
  if (ai)
    for (const r of achievementRows(state)) {
      if (!selected.has(r.appId) || r.retired) continue;
      if (missing(r, state.prefs)) {
        pending.add(r.appId);
        count++;
        chars += r.original.length;
      }
      if (translated(r))
        refSizes.set(
          r.appId,
          (refSizes.get(r.appId) ?? 0) +
            r.original.length +
            r.translation.length,
        );
    }
  const referenceChars = [...pending].reduce(
    (sum, id) => sum + (refSizes.get(id) ?? 0),
    0,
  );
  const targets = ai ? [...pending] : ids;
  if (m.type === "achievementPlan")
    return {
      games: targets.length,
      count,
      chars,
      referenceChars,
      source: lib?.id,
      name: lib?.name,
    };
  check(!state.prefs.offline && enabled(), "请开启成就汉化并退出离线模式");
  check(
    targets.length,
    ai
      ? "没有待补译的成就，请先拉取成就"
      : "未检测到已安装游戏，请打开 Steam 游戏库",
  );
  check(!ai || (lib && m.source === lib.id), "没有可用的成就 AI 翻译源");
  let added = 0;
  for (const id of targets) if (enqueue(id, m.mode, false, lib)) added++;
  await persist();
  pump();
  return added ? "已加入 " + added + " 款游戏" : "任务已在进行";
}

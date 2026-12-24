import {
  equal,
  hasRecord,
  ordered,
  providerIds,
  resolve,
  storeFor,
  validId,
} from "../shared/model.js";
import { difference, origins } from "../shared/log-diff.js";
import { relatedGames } from "../shared/recommendations.js";

const caches = new Map(providerIds.map((id) => [storeFor(id), id]));
const syncFields = [
  "synced",
  "fileUpdated",
  "sourceErrors",
  "activeSource",
  "versions",
  "autoPushSha",
  "autoPushError",
  "error",
  "sha",
  "etag",
];
const games = {
  games: ["游戏", "游戏信息"],
  rules: ["译名", "译名规则"],
  manual: ["译名", "手动翻译"],
  registration: ["游戏", "游戏登记"],
  organization: ["游戏", "别名与排序"],
  changes: ["数据管理", "汉化增量"],
};
const keys = (a, b) =>
  new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);

function resolved(s, libs, id, time) {
  if (!hasRecord(s, id)) return;
  return resolve(
    s,
    id,
    s.games[id]?.original,
    libs,
    undefined,
    time,
  );
}

const smartNames = (row) => row?.candidates
  .filter((c) => c.library === "smart")
  .map((c) => [c.smartKey, c.name, c.relevance, c.baseOriginal]) ?? [];

function effective(row) {
  if (!row) return;
  const { choice, mode, status } = row;
  return {
    生效译名: choice?.name,
    翻译来源: choice?.label,
    来源标识: choice?.library,
    mode,
    status: status ?? "保留原文",
  };
}

function historySummary(list) {
  return (
    list && { 记录数: list.length, 最新记录: list[0]?.key, time: list[0]?.time }
  );
}

function secretsOf(credentials) {
  return Object.values(credentials)
    .flatMap((value) =>
      typeof value === "string" ? [value] : [value?.key, value?.clientId],
    )
    .filter(Boolean);
}
function redact(secrets) {
  return (value) => {
    let text = value.replace(
      /([?&](?:api[_-]?key|key|access_token|token|secret|password)=)[^&#\s]+/gi,
      "$1***",
    );
    for (const secret of secrets)
      if (text === secret || secret.length >= 4)
        text = text.replaceAll(secret, "***");
    return text;
  };
}

// Compare the final committed objects, including generated patch entries.
// In a replacement, keys omitted from the incoming stores are deletions.
export function operationLogs(
  before,
  after,
  patch,
  { action, automatic = false, replace = false, undo, related = new Set() },
) {
  const time = Date.now(),
    operation = crypto.randomUUID();
  const clean = redact(
    new Set([
      ...secretsOf(before.credentials),
      ...secretsOf(patch.credentials ?? {}),
    ]),
  );
  const groups = new Map(),
    affected = new Set();
  const entryCounts = { 新增: 0, 修改: 0, 删除: 0 };
  let count = 0;
  let allGames = before.prefs.skip !== after.prefs.skip;
  const libraryName = (id) =>
    after.libs[id]?.name ?? before.libs[id]?.name ?? id;
  const oldOrder = ordered(before.libs, before.settings.libraryOrder);
  const newOrder = ordered(after.libs, after.settings.libraryOrder);
  const add = (category, object, appId, fields) => {
    if (!fields.length) return;
    const game = appId
      ? after.games[appId]?.original ||
        before.games[appId]?.original ||
        after.manual[appId]?.name ||
        before.manual[appId]?.name ||
        ""
      : "";
    for (const f of fields) {
      f.field = clean(f.field);
      f.before = clean(f.before);
      f.after = clean(f.after);
      if (f.before === f.after) f.after += "（已变更）";
    }
    // Keep each game's details together even if the patch spans many stores.
    if (!groups.has(appId)) groups.set(appId, []);
    count += fields.length;
    const row = {
      time,
      operation,
      action: clean(action),
      origin: origins[Number(automatic)],
      category,
      object: clean(object),
      appId,
      game: clean(game),
      fields,
    };
    if (object === "译名规则") {
      const source = fields.find((f) => f.field === "指定来源");
      if (source) {
        const from = before.libs[before.rules[appId]?.library]?.name;
        const to = after.libs[after.rules[appId]?.library]?.name;
        if (from && source.before !== from) row.fromName = clean(from);
        if (to && source.after !== to) row.toName = clean(to);
      }
    }
    groups.get(appId).push(row);
  };
  function compare(category, object, id, a, b, field, key) {
    if (a === b) return;
    const fields = difference(a, b, field, key);
    if (!fields.length) return;
    if (id) affected.add(id);
    add(category, object, id, fields);
    return true;
  }
  function library(id, a, b) {
    const { entries: oldEntries, pushed: oldPushed, ...oldLib } = a ?? {};
    const { entries: newEntries, pushed: newPushed, ...newLib } = b ?? {};
    const label = libraryName(id);
    const sync = {};
    const previousSync = {};
    for (const key of syncFields) {
      if (Object.hasOwn(oldLib, key)) previousSync[key] = oldLib[key];
      if (Object.hasOwn(newLib, key)) sync[key] = newLib[key];
      delete oldLib[key];
      delete newLib[key];
    }
    compare("翻译源", label, undefined, a && oldLib, b && newLib);
    compare("在线服务", label + " › 同步状态", undefined, previousSync, sync);
    if (
      ["enabled", "name", "platform", "priority", "order"].some(
        (k) => a?.[k] !== b?.[k],
      )
    )
      allGames = true;
    for (const [left, right, name] of [
      [oldEntries, newEntries, "词条"],
      [oldPushed, newPushed, "已推送版本"],
    ]) {
      if (left === right) continue;
      for (const gameId of keys(left, right)) {
        const oldEntry = left?.[gameId],
          newEntry = right?.[gameId];
        if((b??a)?.content==="achievements"){
          const brief=r=>!r?undefined:r.hidden?{状态:"隐藏成就"}:{译文:r.translation};
          compare("成就翻译",label+" › "+name,gameId.split(":")[1],
            name==="词条"?brief(oldEntry):oldEntry,name==="词条"?brief(newEntry):newEntry);
          continue;
        }
        const changed = compare(
          name === "词条" ? "翻译源" : "在线服务",
          label + " › " + name,
          gameId,
          oldEntry,
          newEntry,
          name,
          name === "词条" ? "" : "updated_at",
        );
        if (changed && name === "词条")
          entryCounts[!oldEntry ? "新增" : !newEntry ? "删除" : "修改"]++;
      }
    }
  }
  function membership(a, b, label, category, positions = false) {
    if (a === b) return;
    const index = (list) =>
      new Map((list ?? []).map((id, i) => [id, positions ? i + 1 : true]));
    const old = index(a),
      next = index(b);
    for (const id of new Set([...old.keys(), ...next.keys()])) {
      compare(
        category,
        label,
        id,
        old.get(id),
        next.get(id),
        positions ? "任务顺序" : label,
      );
    }
  }
  function task(a, b) {
    const { ids: oldIds, failedIds: oldFailed, log: oldLog, ...old } = a ?? {};
    const { ids: newIds, failedIds: newFailed, log: newLog, ...next } = b ?? {};
    compare("汉化任务", "汉化进度", undefined, a && old, b && next);
    membership(oldIds, newIds, "参与汉化", "汉化任务", true);
    membership(oldFailed, newFailed, "失败列表", "汉化任务");
    const index = (list) =>
      new Map((list ?? []).map((item) => [item.id, item]));
    const prev = index(oldLog),
      current = index(newLog);
    for (const id of new Set([...prev.keys(), ...current.keys()]))
      compare("汉化任务", "查询结果", id, prev.get(id), current.get(id));
    if (a && b && a.paused !== b.paused)
      for (const id of b.ids.slice(b.offset))
        compare("汉化任务", "任务状态", id, a.paused, b.paused, "已暂停");
  }

  for (const [store, records] of Object.entries(patch)) {
    if (store === "backups" || store === "achievementSync") continue; // Its index contains the user-facing summary.
    for (const id of replace
      ? keys(before[store], records)
      : Object.keys(records)) {
      if (store === "libs" && id === "manual") continue;
      const a = before[store][id],
        b = records[id] ?? undefined;
      if (a === b) continue;
      if (store === "texts") {
        const summary = (r) => r && (r.hidden ? {状态:"隐藏成就",更新时间:r.time} : {原文:r.original.slice(0,120),译文:r.translation.slice(0,120),来源:r.source,锁定:r.locked,保留原文:r.keep});
        compare("成就翻译", id, (b ?? a).appId || undefined, summary(a), summary(b));
      } else if (Object.hasOwn(games, store)) {
        compare(...games[store], id, a, b);
      } else if (caches.has(store)) {
        const [lib, appId] = id.includes(":")
          ? id.split(":")
          : [caches.get(store), id];
        compare("在线服务", libraryName(lib) + " › 缓存", appId, a, b);
      } else if (store === "libs") {
        library(id, a, b);
      } else if (store === "settings") {
        if (id === "ownedAppIds") membership(a, b, "拥有游戏", "游戏");
        else if (id === "libraryOrder") {
          if (equal(a, b)) continue;
          allGames = true;
          const names = (s, ids) =>
            ids?.map((k) => (s.libs[k]?.name ?? k) + " (" + k + ")");
          compare(
            "翻译源",
            "翻译源优先级",
            undefined,
            names(before, a),
            names(after, b),
            "优先级",
          );
        } else if (id === "default") {
          const prefs = (s) => {
            const { library, ...rest } = s.prefs;
            return { ...rest, 游戏库: library };
          };
          compare("设置", "偏好设置", undefined, prefs(before), prefs(after));
        } else {
          const title =
            {
              gameLinks: "游戏链接",
              glossary: "个人术语表",
              lastRun: "同步计划",
            }[id] ?? id;
          compare(
            id === "lastRun" ? "在线服务" : "设置",
            title,
            undefined,
            a,
            b,
            title,
            id,
          );
        }
      } else if (store === "jobs") {
        if (id === "fill") task(a, b);
        else
          compare(
            "在线服务",
            libraryName(id.slice(8)) + " › 来源暂停",
            undefined,
            a,
            b,
          );
      } else if (store === "credentials") {
        if (!equal(a, b)) {
          compare(
            "设置",
            libraryName(id) + " › 凭据" + (!b ? "清除" : a ? "更换" : "设置"),
            undefined,
            a && "已设置",
            b && (a ? "已更换" : "已设置"),
            "访问凭据",
          );
        }
      } else if (store === "history") {
        if (!equal(a, b)) {
          const left = historySummary(a),
            right = historySummary(b);
          if (equal(left, right)) right.历史内容 = "已更新";
          compare("数据管理", "修改历史", id, left, right);
        }
      } else if (store === "backupIndex") {
        const summary = (copy) => {
          if (!copy) return;
          const { label, ...rest } = copy;
          return { 备份名称: label, ...rest };
        };
        const fields = difference(summary(a), summary(b));
        if (
          replace &&
          !fields.length &&
          !equal(before.backups[id], after.backups[id])
        )
          fields.push({
            field: "快照内容",
            kind: "修改",
            before: "原快照",
            after: "已更新",
          });
        add("数据管理", `自动备份（${(b ?? a).label}）`, undefined, fields);
      } else throw new Error("未知的日志数据表 " + store);
    }
  }
  if (undo)
    compare("数据管理", "上次导入恢复副本", undefined, undo.before, undo.after);
  if (allGames) {
    for (const s of [before, after])
      for (const k of ["games", "rules", "organization"])
        for (const id of Object.keys(s[k])) affected.add(id);
  } else if (affected.size) {
    relatedGames(before.games, affected, related);
    relatedGames(after.games, affected, related);
    for (const id of related) affected.add(id);
  }
  for (const id of affected) {
    if (!validId(id)) continue;
    const a = resolved(before, oldOrder, id, time),
      b = resolved(after, newOrder, id, time);
    if (related.has(id) && equal(smartNames(a), smartNames(b))) related.delete(id);
    add("译名", "生效结果", id, difference(effective(a), effective(b)));
  }
  const rows = Array.from(groups.values()).flat();
  const gameCount = groups.size - Number(groups.has(undefined));
  // Only the first row is read for an unfiltered operation summary.
  const entries = Object.entries(entryCounts)
    .filter(([, n]) => n)
    .map(([kind, n]) => kind + " " + n + " 条");
  if (entries.length) rows[0].preview = "词条：" + entries.join("，");
  const first = rows[0];
  if (first?.object === "译名规则" && action === "切换翻译来源") {
    const id = after.rules[first.appId].library;
    const name = id === "smart" ? "智能推荐" : libraryName(id);
    first.preview = "指定来源为「" + clean(name) + "」";
  }
  if (first?.object === "译名规则" && action === "锁定译文")
    first.preview = "已锁定为「" + clean(after.rules[first.appId].name) + "」";
  if (first?.appId && action === "修改手动翻译") {
    const change = groups
      .get(first.appId)
      .find((row) => row.object === "手动翻译")
      ?.fields.find((f) => f.field === "名称");
    if (change)
      first.preview = change.kind === "修改"
        ? change.before + " → " + change.after
        : "手动翻译：" + change.after;
  }
  for (const row of rows) {
    row.count = count;
    row.gameCount = gameCount;
  }
  return rows;
}

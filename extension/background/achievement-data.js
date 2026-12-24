import { check, equal } from "../shared/model.js";
import { identifyText, skipText, validateText } from "../shared/texts.js";

// Parse only Steam's JSON data. Never execute markup or depend on card order.
export function parseAchievements(html, appId, language) {
  const json = html.match(
    /<script\b[^>]*\bid=["']valve-ssr-data["'][^>]*>([\s\S]*?)<\/script>/i,
  )?.[1];
  check(json, "Steam 成就页格式异常");
  const { queries } = JSON.parse(JSON.parse(json).renderContext.queryData);
  const schema = queries.find(
    (q) =>
      q.queryKey?.[0] === "achievements" &&
      String(q.queryKey[1]) === appId &&
      q.queryKey[2] === "schema_v2",
  )?.state?.data;
  check(
    String(schema?.appid) === appId &&
      schema.language === language &&
      Array.isArray(schema.groups),
    "Steam 成就数据或语言不匹配",
  );
  const titles = new Map(
    queries
      .filter((q) => q.queryKey?.[0] === "StoreItem" && q.state?.data?.name)
      .map((q) => [String(q.state.data.appid), q.state.data.name]),
  );
  const items = new Map();
  for (const g of schema.groups) {
    if (!g.ispublic || g.archived || g.developeronly) continue;
    const dlcId = String(g.dlcappid || "");
    for (const a of g.achievements) {
      if (a.archived) continue;
      const key = a.api_name;
      check(
        typeof key === "string" && key && !items.has(key),
        "Steam 成就标识无效或重复",
      );
      items.set(key, {
        ...a,
        dlcId,
        groupId: String(g.id),
        group: titles.get(dlcId) || g.name || "",
      });
    }
  }
  return { title: titles.get(appId) || "", items };
}
export async function fetchAchievements(appId, signal) {
  const load = async (language) => {
    const response = await fetch(
      "https://steamcommunity.com/achievements/" + appId + "?l=" + language,
      {
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        redirect: "error",
      },
    );
    check(response.ok, "Steam 成就请求失败 HTTP " + response.status);
    return parseAchievements(await response.text(), appId, language);
  };
  const en = await load("english"),
    zh = await load("schinese");
  return {
    rows: await pairAchievements(appId, en, zh),
    english: en.title,
    chinese: zh.title,
  };
}
export async function pairAchievements(appId, en, zh) {
  const rows = [];
  for (const [apiName, a] of en.items) {
    const cn = zh.items.get(apiName);
    // Some API names contain spaces or punctuation. Keep the original as metadata.
    const scope = (
      await identifyText({ kind: "achievement.name", appId, original: apiName })
    ).id
      .split(":")
      .pop();
    for (const field of ["name", "description"]) {
      const original = a[field]?.trim();
      if (!original) continue;
      const localized = cn?.[field]?.trim();
      const official = localized && localized !== original ? localized : "";
      const item = await identifyText({
        appId,
        kind: "achievement." + field,
        scope,
        original,
      });
      rows.push({
        ...item,
        apiName,
        hidden: !!(a.hidden || cn?.hidden),
        groupId: a.groupId,
        group: cn?.group || a.group,
        dlcId: a.dlcId,
        icon: a.icon_achieved || "",
        iconGray: a.icon_unachieved || "",
        official,
      });
    }
  }
  return rows;
}

export function mergeAchievements(previous, rows) {
  const patch = {},
    old = new Map(),
    legacy = new Map();
  for (const r of previous) {
    if (r.apiName) old.set(r.kind + ":" + r.apiName, r);
    else legacy.set(r.kind + ":" + r.original, r);
  }
  for (const r of rows) {
    const k = r.kind + ":" + r.apiName,
      before = old.get(k);
    const prev =
      before ??
      legacy.get(r.kind + ":" + r.original) ??
      (r.official && legacy.get(r.kind + ":" + r.official));
    if (prev && prev.id !== r.id) patch[prev.id] = null;
    const preserve =
      prev &&
      (prev.locked ||
        prev.keep ||
        prev.source === "手动指定" ||
        (prev.original === r.original && prev.translation && !r.official));
    const row = {
      ...r,
      ...(prev?.history && { history: prev.history }),
      ...(prev?.preferred && { preferred: prev.preferred }),
      ...(preserve &&
        prev.localChange !== undefined && {
          localChange: prev.localChange,
          changedAt: prev.changedAt,
        }),
      translation: preserve ? prev.translation : r.official,
      source: preserve ? prev.source : r.official ? "Steam 官方" : "",
      locked: !!prev?.locked,
      keep: !!prev?.keep,
      time: prev?.time ?? 0,
    };
    if (!equal(row, prev)) {
      row.time = Date.now();
      patch[row.id] = validateText(row, row.id);
    }
    old.delete(k);
  }
  // Keep user edits for temporarily unavailable achievements.
  for (const r of old.values())
    if (!r.retired) patch[r.id] = { ...r, retired: true };
  return patch;
}

export const missing = (r, prefs) =>
  !r.retired &&
  !r.translation &&
  !r.keep &&
  !r.locked &&
  !(prefs.textSkip && skipText(r.original));
export function batches(rows, prefs) {
  const limit = Math.min(100, prefs.aiBatchSize);
  const groups = new Map();
  for (const r of rows) {
    if (!missing(r, prefs)) continue;
    const key = r.apiName || r.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const result = [];
  let batch = [],
    size = 0;
  const flush = () => {
    if (batch.length) result.push(batch);
    batch = [];
    size = 0;
  };
  for (const pair of groups.values()) {
    const chars = pair.reduce((n, r) => n + r.original.length, 0);
    if (batch.length + pair.length > limit || size + chars > 12000) flush();
    for (const r of pair) {
      if (batch.length === limit || size + r.original.length > 12000) flush();
      batch.push(r);
      size += r.original.length;
    }
  }
  flush();
  return result;
}

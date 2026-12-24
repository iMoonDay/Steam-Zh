import {
  check,
  libraryList,
  now,
  parseFile,
  validId,
} from "../shared/model.js";
import { identifyText, validateText } from "../shared/texts.js";

export const achievementFormat = "steam-zh-achievements";
export const forAchievements = (lib) => lib?.content === "achievements";
export function achievementLibraries(s) {
  return libraryList(s.libs, s.settings.libraryOrder).filter(
    (l) => l.enabled && forAchievements(l),
  );
}

// Only exchange the Steam identity, public grouping information and translation.
// Personal overrides, history, service identifiers and preferences stay local.
function sharedEntry(row) {
  const {
    id,
    appId,
    kind,
    original,
    scope,
    translation,
    apiName,
    groupId,
    group,
    dlcId,
    hidden,
    icon,
    iconGray,
  } = row;
  return {
    id,
    appId,
    kind,
    original,
    scope,
    translation,
    apiName,
    groupId,
    group,
    dlcId,
    hidden,
    icon,
    iconGray,
  };
}
export function achievementFile(rows, libraryName) {
  const entries = {};
  for (const row of rows)
    if (!row.keep && !row.retired && row.translation?.trim())
      entries[row.id] = sharedEntry(row);
  return {
    format: achievementFormat,
    version: 1,
    locale: "zh-Hans",
    updated_at: now(),
    libraryName,
    entries,
  };
}
export async function parseAchievementEntries(entries) {
  check(
    entries && typeof entries === "object" && !Array.isArray(entries),
    "成就词典格式无效",
  );
  const clean = {};
  const pairs = Object.entries(entries);
  for (let i = 0; i < pairs.length; i += 100) {
    const batch = await Promise.all(
      pairs.slice(i, i + 100).map(async ([id, raw]) => {
        check(
          raw?.id === id &&
            typeof raw.translation === "string" &&
            raw.translation.trim(),
          "成就词条缺少译文或标识",
        );
        const row = sharedEntry(raw);
        validateText(
          { ...row, source: "", time: 0, keep: false, locked: false },
          id,
        );
        check((await identifyText(row)).id === id, "成就标识与原文不符");
        if (row.apiName) {
          const key = await identifyText({
            appId: row.appId,
            kind: "achievement.name",
            original: row.apiName,
          });
          check(row.scope === key.id.split(":").pop(), "成就 API 标识不匹配");
        }
        check(!row.dlcId || validId(row.dlcId), "DLC 编号无效");
        return row;
      }),
    );
    for (const row of batch) clean[row.id] = row;
  }
  return clean;
}
export async function parseDictionary(lib, file) {
  if (!forAchievements(lib)) {
    check(file?.format !== achievementFormat, "请使用成就翻译源");
    return parseFile(file);
  }
  check(
    file?.format === achievementFormat &&
      file.version === 1 &&
      file.locale === "zh-Hans" &&
      typeof file.updated_at === "string" &&
      Number.isFinite(Date.parse(file.updated_at)),
    "请选择 v1 简体中文成就词典，不能使用应用名称文件或个人备份",
  );
  return parseAchievementEntries(file.entries);
}

export const fromLibrary = (r) => ({
  ...sharedEntry(r),
  translation: "",
  source: "",
  time: 0,
  keep: false,
  locked: false,
});
export function resolveAchievement(row, libs) {
  if (row.locked || row.keep || row.retired) return row;
  const preferred = row.preferred;
  if (!preferred && (row.source === "手动指定" || row.source === "Steam 官方"))
    return row;
  if (preferred === "local" && row.translation) return row;
  if (preferred === "official" && row.official)
    return { ...row, translation: row.official, source: "Steam 官方" };
  const lib = libs.find(
    (l) => (!preferred || l.id === preferred) && l.entries[row.id]?.translation,
  );
  return lib
    ? {
        ...row,
        translation: lib.entries[row.id].translation,
        source: lib.name,
        library: lib.id,
      }
    : row;
}

// Never copy a subscription snapshot into the user's permanent overrides.
export function achievementRows(s, ids) {
  const libs = achievementLibraries(s);
  const rows = new Map();
  for (const r of Object.values(s.texts))
    if (!ids || ids.has(r.appId)) rows.set(r.id, r);
  for (const l of libs)
    for (const r of Object.values(l.entries)) {
      if (!rows.has(r.id) && (!ids || ids.has(r.appId)))
        rows.set(r.id, fromLibrary(r));
    }
  return [...rows.values()]
    .filter((r) => !r.retired)
    .map((r) => resolveAchievement(r, libs));
}
export function localChange(r) {
  return (
    !!r?.translation &&
    !r.retired &&
    !r.keep &&
    !r.library &&
    (r.localChange ??
      (!!r.source && !["Steam 官方", "词典导入"].includes(r.source)))
  );
}
export function exportAchievements(s, { ids, delta, fields } = {}) {
  const games = ids && new Set(ids),
    keys = fields && new Set(fields);
  const rows = achievementRows(s, games).filter(
    (r) => (!keys || keys.has(r.id)) && (!delta || localChange(r)),
  );
  return achievementFile(rows);
}
export function achievementChanges(s, lib, remote) {
  const rows = [];
  const libs = achievementLibraries(s);
  for (const r of Object.values(s.texts)) {
    if (
      !localChange(r) ||
      resolveAchievement(r, libs).translation !== r.translation
    )
      continue;
    const version = new Date(r.changedAt ?? r.time).toISOString();
    if (
      remote[r.id]?.translation === r.translation ||
      lib.pushed?.[r.id] === version
    )
      continue;
    rows.push({
      id: r.id,
      appId: r.appId,
      kind: r.kind,
      original: r.original,
      hidden: r.hidden,
      before: remote[r.id]?.translation ?? "",
      name: r.translation,
      version,
      source: r.source,
    });
  }
  return rows;
}
export function mergeAchievementChanges(s, lib, file, remote, selected) {
  check(Array.isArray(selected) && selected.length, "请先勾选成就");
  const pending = new Map(
    achievementChanges(s, lib, remote).map((r) => [r.id, r]),
  );
  const entries = { ...file.entries },
    pushed = { ...lib.pushed };
  for (const { id, version, name } of selected) {
    const row = pending.get(id);
    check(
      row && row.version === version && row.name === name,
      "本地成就已变化，请重新预览",
    );
    pending.delete(id);
    entries[id] = sharedEntry(s.texts[id]);
    pushed[id] = version;
  }
  const updated = { ...file, entries, updated_at: now() };
  if (updated.概览) updated.概览 = { 成就字段: Object.keys(entries).length };
  return { file: updated, pushed };
}

function snapshot(r) {
  const {
    translation,
    source,
    locked,
    keep,
    time,
    preferred,
    localChange,
    changedAt,
  } = r;
  return {
    translation,
    source,
    locked,
    keep,
    time,
    preferred,
    localChange,
    changedAt,
  };
}
export function recordChange(before, patch) {
  const time = Math.max(Date.now(), before.time + 1);
  const history = before.time
    ? [snapshot(before), ...(before.history ?? [])].slice(0, 30)
    : [];
  return validateText({ ...before, ...patch, time, history }, before.id);
}
export function editAchievement(s, current, action, values = {}) {
  const prev = s.texts[current.id] ?? fromLibrary(current);
  const libs = achievementLibraries(s);
  const shown = resolveAchievement(prev, libs);
  let patch = {};
  if (action === "undo") {
    const old = prev.history?.[values.index];
    check(old, "修改历史已变化");
    patch = snapshot(old);
  } else if (action === "lock") {
    check(shown.translation, "没有可锁定的译文");
    patch = {
      locked: true,
      keep: false,
      translation: shown.translation,
      source: shown.source,
      localChange: localChange(shown),
    };
  } else if (action === "unlock") patch = { locked: false };
  else if (action === "original") patch = { keep: true, locked: false };
  else if (action === "auto")
    patch = { keep: false, locked: false, preferred: "" };
  else if (action === "clear") {
    patch = {
      preferred: "",
      translation: prev.official || "",
      source: prev.official ? "Steam 官方" : "",
      locked: false,
      keep: false,
      localChange: false,
    };
  } else {
    check(action === "edit", "无效的成就操作");
    const value = values.translation.trim();
    const preferred = values.preferred ?? prev.preferred ?? "";
    check(
      !preferred ||
        ["local", "official"].includes(preferred) ||
        libs.some((l) => l.id === preferred && l.entries[prev.id]),
      "成就来源已失效",
    );
    patch = { locked: !!values.locked, keep: !!values.keep, preferred };
    if (value !== shown.translation) {
      const translation = value || prev.official || "";
      Object.assign(patch, {
        translation,
        source: !translation
          ? ""
          : translation === prev.official
            ? "Steam 官方"
            : "手动指定",
        preferred: "",
        localChange: !!value && value !== prev.official,
        changedAt: Date.now(),
      });
    } else if (patch.locked) {
      const target = resolveAchievement(
        { ...prev, preferred, locked: false, keep: false },
        libs,
      );
      Object.assign(patch, {
        translation: target.translation,
        source: target.source,
        localChange: localChange(target),
      });
    }
  }
  return recordChange(prev, patch);
}
export function planAchievementImport(s, entries) {
  const texts = {};
  let skipped = 0,
    conflicts = 0;
  for (const row of Object.values(entries)) {
    const current = s.texts[row.id];
    if (
      current &&
      (current.locked ||
        current.keep ||
        current.preferred ||
        current.source === "手动指定" ||
        current.official ||
        current.translation === row.translation)
    ) {
      skipped++;
      continue;
    }
    if (current?.translation) conflicts++;
    texts[row.id] = recordChange(current ?? fromLibrary(row), {
      source: "词典导入",
      translation: row.translation,
      localChange: false,
    });
  }
  return {
    texts,
    summary: { count: Object.keys(texts).length, skipped, conflicts },
  };
}

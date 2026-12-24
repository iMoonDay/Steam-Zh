import {
  achievementRows,
  achievementLibraries,
  editAchievement,
  exportAchievements,
  parseDictionary,
  planAchievementImport,
} from "./achievement-library.js";
import { state, write } from "./db.js";
import { check } from "../shared/model.js";
import { identifyText, formatText, kinds } from "../shared/texts.js";
import { changed } from "./achievement-jobs.js";

// Reading a page never registers achievements or starts a network request.
async function match(item, management, candidates) {
  const key = await identifyText(item);
  if (management) return candidates.find((r) => r.id === key.id) ?? key;
  const possible = candidates.filter(
    (r) =>
      r.appId === key.appId &&
      r.kind === key.kind &&
      (r.original === key.original ||
        r.official === key.original ||
        (item.apiName && item.apiName === r.apiName)),
  );
  const exact = possible.filter((r) =>
    item.apiName
      ? r.apiName === item.apiName
      : item.icon && [r.icon, r.iconGray].includes(item.icon),
  );
  if (exact.length === 1) return exact[0];
  if (possible.length === 1 && (!item.apiName || !possible[0].apiName))
    return possible[0];
  return state.texts[key.id] ?? key;
}
function display(item, r) {
  const row = { translation: "", locked: false, keep: false, source: "", ...r };
  const display =
    !row.translation || row.keep || item.original === row.translation
      ? item.original
      : formatText(
          { ...row, original: item.original },
          state.prefs.textDisplay,
        );
  return {
    label: kinds[r.kind],
    revision: r.time ?? null,
    translation: row.translation,
    source: row.source,
    locked: row.locked,
    keep: row.keep,
    display,
  };
}
export async function textAction(m, management, page) {
  if (m.type === "textList") {
    check(management, "仅管理中心可用");
    const rows = achievementRows(state);
    if (!m.expanded) return { rows };
    // Keep the message bounded for libraries with thousands of achievements.
    const expanded = new Set(m.expanded);
    const distribution = new Map(),
      sourceCounts = new Map(),
      seen = new Set();
    const summary = {},
      visible = [];
    const counts = {
      all: 0,
      base: 0,
      dlc: 0,
      name: 0,
      description: 0,
      hidden: 0,
    };
    const games = new Set(m.matchingGames);
    const statuses = {
        translated: 0,
        missing: 0,
        keep: 0,
        hidden: 0,
        locked: 0,
      },
      capabilities = {};
    let translated = 0,
      total = 0;
    for (const r of rows) {
      const capability = (capabilities[r.appId] ??= {
        missing: false,
        translated: false,
      });
      if (r.hidden) statuses.hidden++;
      if (r.locked) statuses.locked++;
      if (r.keep) statuses.keep++;
      else if (r.translation) {
        statuses.translated++;
        capability.translated = true;
      } else {
        statuses.missing++;
        capability.missing = true;
      }
      if (!r.keep) {
        total++;
        if (r.translation) {
          translated++;
          const source = r.source || "其他";
          distribution.set(source, (distribution.get(source) || 0) + 1);
        }
      }
      if (r.source)
        sourceCounts.set(r.source, (sourceCounts.get(r.source) || 0) + 1);
      const id = r.appId;
      if (
        m.keyword &&
        !id.includes(m.keyword) &&
        !games.has(id) &&
        (r.hidden ||
          !(r.original + " " + r.translation).toLowerCase().includes(m.keyword))
      )
        continue;
      if (m.source && r.source !== m.source) continue;
      if (
        (m.filter === "translated" && (!r.translation || r.keep)) ||
        (m.filter === "missing" && (r.translation || r.keep)) ||
        (["hidden", "keep", "locked"].includes(m.filter) && !r[m.filter])
      )
        continue;
      const content = r.dlcId ? "dlc" : "base",
        field = r.kind === "achievement.name" ? "name" : "description";
      counts.all++;
      counts[content]++;
      counts[field]++;
      if (r.hidden) counts.hidden++;
      if (
        m.group &&
        m.group !== "all" &&
        m.group !== content &&
        m.group !== field &&
        !(m.group === "hidden" && r.hidden)
      )
        continue;
      const info = (summary[id] ??= { count: 0, done: 0, total: 0, kept: 0 });
      const key = id + ":" + (r.apiName || r.id);
      if (!seen.has(key)) {
        info.count++;
        seen.add(key);
      }
      info.latest = Math.max(info.latest ?? 0, r.time);
      info.total++;
      if (r.keep) info.kept++;
      else if (r.translation) info.done++;
      if (expanded.has(id)) visible.push(r);
    }
    const stats = {
      recognized: rows.length,
      translated,
      total,
      rate: total
        ? Math.round((translated * 1000) / total) / 10 + "%"
        : "暂无数据",
      sources: [...distribution].sort((a, b) => b[1] - a[1]),
    };
    return {
      rows: visible,
      summary,
      counts,
      stats,
      statuses,
      capabilities,
      sources: [...sourceCounts.keys()],
      sourceCounts: [...sourceCounts],
    };
  }
  check(
    management ||
      (state.prefs[page] && state.prefs.textGroups.includes("achievement")),
    "当前页面未开启成就",
  );
  check(
    Array.isArray(m.items) && m.items.length && m.items.length <= 100,
    "成就数量无效",
  );
  const ids = new Set(m.items.map((item) => item.appId));
  const candidates = achievementRows(state, ids);
  const rows = await Promise.all(
    m.items.map((item) => match(item, management, candidates)),
  );
  if (m.type === "textRead") return rows.map((r, i) => display(m.items[i], r));
  check(m.type === "textEdit" && rows.length === 1, "请选择一个字段");
  const r = rows[0];
  if (m.add) {
    check(
      management &&
        !candidates.some((c) => c.kind === r.kind && c.original === r.original),
      "已有相同成就，请从列表编辑",
    );
    r.hidden = !!m.hidden;
  }
  await write(
    (s) => {
      const prev = s.texts[r.id];
      if (m.add) check(!prev, "该成就已存在");
      check(
        m.time === undefined || (prev?.time ?? r.time ?? null) === m.time,
        "条目已更改，请重新打开",
      );
      const row = editAchievement(s, r, "edit", m);
      return { texts: { [r.id]: row } };
    },
    { backupLabel: "保存成就翻译" },
  );
  changed();
}

export async function manageAchievements(m) {
  if (m.type === "exportAchievements") return exportAchievements(state, m);
  if (m.type === "importAchievements") {
    const entries = await parseDictionary({ content: "achievements" }, m.file);
    if (!m.confirm) return planAchievementImport(state, entries).summary;
    let summary;
    await write(
      (s) => {
        const plan = planAchievementImport(s, entries);
        summary = plan.summary;
        check(
          JSON.stringify(summary) === JSON.stringify(m.confirm),
          "成就已变化，请重新预览",
        );
        return { texts: plan.texts };
      },
      { backupLabel: "导入成就词典" },
    );
    changed();
    return summary;
  }
  const ids = new Set(m.ids);
  check(ids.size, "请选择成就");
  const rows = achievementRows(state).filter((r) => ids.has(r.id));
  check(rows.length === ids.size, "成就记录已变化，请刷新");
  if (m.type === "achievementDetails") {
    const row = rows[0];
    const local = state.texts[row.id];
    const sources = achievementLibraries(state)
      .filter((l) => l.entries[row.id])
      .map((l) => ({
        id: l.id,
        name: l.name,
        translation: l.entries[row.id].translation,
      }));
    return { row, local, sources };
  }
  await write(
    (s) => {
      const current = achievementRows(s).filter((r) => ids.has(r.id));
      check(current.length === ids.size, "成就已变化");
      const texts = {};
      for (const r of current) {
        if (m.action === "lock" && !r.translation) continue;
        if (m.action === "undo") check(m.time === r.time, "修改历史已变化");
        if (m.action === "delete")
          check(s.texts[r.id], "订阅词条请在翻译源中管理");
        texts[r.id] =
          m.action === "delete" ? null : editAchievement(s, r, m.action, m);
      }
      check(Object.keys(texts).length, "没有可处理的成就");
      return { texts };
    },
    {
      backupLabel: {
        lock: "锁定成就",
        unlock: "解锁成就",
        auto: "恢复自动选择",
        original: "保留成就原文",
        delete: "删除本地成就",
        clear: "清除成就译文",
        undo: "恢复成就历史",
      }[m.action],
    },
  );
  changed();
}

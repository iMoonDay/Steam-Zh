import {
  statistics,
  appTypes,
  providers,
  online,
  hasHan,
  isLookupSource,
} from "../shared/model.js";
import { nameMatcher, normalize } from "../shared/search.js";
import { datePeriods, isRecent, listedName } from "./list-order.js";
export const $ = (s) => document.querySelector(s);
const logTime = new Intl.DateTimeFormat("zh-CN", { timeStyle: "medium" });
const resultLabels = {
  ok: "成功",
  empty: "无结果",
  failed: "失败",
  skipped: "跳过",
  cached: "缓存命中",
  local: "本地命中",
  unqueried: "未查询",
};
function sourceResults(sources) {
  return sources
    .filter(isLookupSource)
    .map(
      ({ name, status, detail }) =>
        `<div class="source-result"><span>${escape(name)}</span><strong class="${escape(status)}">${resultLabels[status]}</strong><span>${escape(detail)}</span></div>`,
    )
    .join("");
}
export function fillLogHTML(log) {
  return log
    .slice()
    .reverse()
    .map(
      ({ time, id, original, status, detail, sources = [] }) =>
        `<li><time>${logTime.format(time)}</time><strong class="${status}">${resultLabels[status]}</strong>
    <span>${escape(original)} <code>${escape(id)}</code></span><span>${escape(detail)}</span>${sourceResults(sources)}</li>`,
    )
    .join("");
}
export function statsHTML(rows) {
  const { recognized, translated, total, rate, sources } = statistics(rows);
  return (
    `<div class="metrics"><span>已识别 <b>${recognized}</b></span><span>已汉化 / 需汉化 <b>${translated} / ${total}</b></span><span>汉化率 <b>${rate}</b></span></div>` +
    (sources.length
      ? `<details><summary>生效来源 · ${sources.length}</summary>${sources.map(([label, n]) => `<div class="source"><span>${escape(label)}</span><progress value="${n}" max="${translated}"></progress>${n}</div>`).join("")}</details>`
      : "")
  );
}
export function escape(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export const icon = (name) =>
  `<svg aria-hidden="true"><use href="icons.svg#${name}"></use></svg>`;
export const button = (
  action,
  image,
  label,
  id = "",
  compact = false,
  disabled = false,
) =>
  `<button type="button" data-action="${action}" data-id="${escape(id)}" data-tip="${label}" aria-label="${label}" class="${compact ? "icon" : ""}" ${disabled ? "disabled" : ""}>${icon(image)}${compact ? "" : label}</button>`;
function pickerText(label, count) {
  return (
    `<span>${escape(label)}</span>` +
    (count == null ? "" : ` <small>${count}</small>`)
  );
}
export function picker(attrs, choices, value, counts, matched) {
  const entries = Object.entries(choices);
  const multi = value instanceof Set;
  const key = multi
    ? [...value].join(",")
    : Object.hasOwn(choices, value)
      ? value
      : entries[0][0];
  const summary = multi && value.size > 1;
  const label = summary
    ? [...value].map((id) => choices[id]).join("、")
    : choices[key];
  const options = entries
    .map(([id, label]) =>
      multi && id
        ? `<div role="option" tabindex="-1" value="${escape(id)}" class="filter-option">
          <input type="checkbox" tabindex="-1" aria-label="${escape(label)}" ${value.has(id) ? "checked" : ""}>
          ${pickerText(label, counts.get(id))}</div>`
        : `<button type="button" role="option" tabindex="-1" value="${escape(id)}" >${pickerText(label, counts?.get(id))}${icon("check")}</button>`,
    )
    .join("");
  return `<button type="button" class="picker" ${attrs} value="${escape(key)}"
    aria-haspopup="listbox" aria-controls="pickerItems" aria-expanded="false"
    data-tip="${escape(label)}">${pickerText(summary ? choices[""].replace(/^全部/, "") + " · " + value.size + " 项" : label, summary ? matched : counts?.get(key))}${icon("chevron-right")}</button><template>${options}</template>`;
}
export function setPickerValue(button, option) {
  button.value = option.value;
  button.dataset.tip = option.querySelector("span").textContent;
  button.querySelector("span").textContent = button.dataset.tip;
}
export const statusNames = {
  pending: "待查询",
  missing: "无结果",
  error: "查询失败",
  translated: "已汉化",
  locked: "已锁定",
  skipped: "原名含汉字",
};
const groups = {
  all: "全部游戏",
  recent: "最近",
  missing: "未汉化",
  locked: "已锁定",
  original: "保留原名",
  unowned: "未拥有",
};
function groupOf({ mode, status }) {
  if (mode === "original") return "original";
  return ["pending", "missing", "error"].includes(status) ? "missing" : status;
}
function sourcePicker({ id, choice, mode, preferred }) {
  const label = mode === "original" ? "游戏原名" : choice?.label || "自动选择";
  if (mode === "locked") return escape(label);
  const automatic = choice && choice.library !== preferred;
  const text = automatic
    ? label + (preferred ? " · 指定来源不可用，已自动选择" : " · 自动选择")
    : label;
  return `<button type="button" class="source-picker" data-tip="${escape(text)}"
    data-source-game="${id}" aria-label="译名来源 ${id} · ${escape(text)}"
    aria-haspopup="listbox" aria-controls="sourceOptions" aria-expanded="false">
    <span>${escape(label)}</span>${automatic ? '<b class="auto-source" aria-hidden="true">A</b>' : ""}${icon("chevron-right")}
  </button>`;
}
export function sourceItems({ candidates, mode, preferred, choice, original }) {
  const auto =
    mode === "auto" && choice ? "当前来源 · " + choice.label : "按译名库优先级";
  return [
    { library: "", name: "自动选择", info: auto, selected: mode === "auto" },
    {
      library: "original",
      name: "游戏原名",
      info: original || "原名未记录",
      selected: mode === "original",
    },
    ...candidates.map((c) => {
      const via =
        c.via === "html" ? " · 分享页" : c.via === "json" ? " · JSON" : "";
      const date = c.updated_at
        ? " · " + new Date(c.updated_at).toLocaleDateString()
        : "";
      return {
        library: c.library,
        name: c.name,
        info: c.label + via + date,
        selected: c.library === preferred,
      };
    }),
  ];
}
export function sourceText({ name, info }) {
  return `<span><b>${escape(name)}</b><small>${escape(info)}</small></span>`;
}
export function sourceOptionsHTML(row) {
  return sourceItems(row)
    .map(
      (item) =>
        `<button type="button" role="option" tabindex="-1" data-library="${escape(item.library)}" aria-selected="${item.selected}">
      ${sourceText(item)}${item.selected ? icon("check") : ""}
    </button>`,
    )
    .join("");
}
const listDate = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
function gameTime(key, label, time) {
  return `<time class="${key}" datetime="${new Date(time).toISOString()}">${label} ${listDate.format(time)}</time>`;
}
export function rowHTML(row, selected) {
  const { id, original, status, queryDetails } = row;
  return `<tr><td><input type="checkbox" data-row="${id}" aria-label="选择 ${id}" ${selected ? "checked" : ""}></td>
    <td><div>${escape(original) || "原名未记录"}</div>
    <div class="game-meta"><small>${id} · ${appTypes.get(row.appType) ?? "未知类型"}</small>
    ${gameTime("added", "添加", row.addedAt)}${gameTime("modified", "修改", row.modifiedAt)}</div></td>
    <td>${escape(listedName(row)) || "·"}</td><td>${sourcePicker(row)}</td>
    <td>${status ? `<span class="tag ${status}"${queryDetails ? ` data-tip="${escape(queryDetails)}"` : ""}>${statusNames[status]}</span>` : "·"}</td>
    <td><div class="actions">${button("edit", "pencil", "编辑", id, true)}
    ${row.mode === "locked" ? button("unlock", "lock-keyhole-open", "解锁译名", id, true) : row.mode === "auto" ? "" : button("auto", "rotate-ccw", "恢复自动汉化", id, true)}
    ${button("deleteGames", "trash-2", "删除本地记录", id, true)}</div></td></tr>`;
}
const specials = {
  "": "特殊筛选",
  same: "译名与原名一致",
  format: "仅格式不同",
  noHan: "译名不含汉字",
  hasEnglish: "译名包含英文",
  noOriginal: "原名未记录",
  multipleNames: "多来源且有多种译名",
  unavailable: "指定来源不可用",
  manual: "手动译名未生效",
  orphan: "锁定译名无匹配候选",
  pushable: "可推送",
};
function specialMatches(row) {
  const original = row.original.trim();
  const name = row.choice?.name.trim();
  const keys = [];
  if (name && original) {
    if (name === original) keys.push("same");
    else if (normalize(name) === normalize(original)) keys.push("format");
  }
  if (name && !hasHan(name)) keys.push("noHan");
  if (name && /[a-zA-Z]/.test(name)) keys.push("hasEnglish");
  if (!original) keys.push("noOriginal");
  if (
    row.candidates.length > 1 &&
    row.candidates.some((c) => c.name !== row.candidates[0].name)
  )
    keys.push("multipleNames");
  if (row.mode === "source" && row.choice?.library !== row.preferred)
    keys.push("unavailable");
  if (row.manualName && row.manualName !== name) keys.push("manual");
  if (row.mode === "locked" && !row.candidates.some((c) => c.name === name))
    keys.push("orphan");
  if (row.pushable) keys.push("pushable");
  return keys;
}
function gameFilter(id, label, choices, keys, single = false) {
  const selected = new Set(
    ($("#" + id)?.value || "")
      .split(",")
      .filter((key) => key && Object.hasOwn(choices, key)),
  );
  const counts = new Map(Object.keys(choices).map((key) => [key, 0]));
  return {
    keys,
    selected,
    counts,
    render: (matched) =>
      picker(
        `id="${id}" aria-label="${label}" popovertarget="pickerOptions"`,
        choices,
        single ? [...selected][0] || "" : selected,
        counts,
        matched,
      ),
  };
}
const periods = {
  "": "不限",
  today: "今天",
  yesterday: "昨天",
  recent: "近 24 小时",
  week: "近 7 天",
  month: "近 30 天",
  custom: "自定义日期",
};
function timeFilter(key, label, time) {
  const from = $("#" + key + "From").value;
  const to = $("#" + key + "To").value;
  const matches = datePeriods(time, from, to);
  const filter = gameFilter(
    key + "Period",
    label,
    periods,
    (row) => matches(row[key + "At"]),
    true,
  );
  const range = $("#" + key + "Dates");
  range.hidden = !filter.selected.has("custom");
  range.querySelector(".bad").hidden = !from || !to || from <= to;
  return filter;
}
const collectionKey = (group) => "group:" + encodeURIComponent(group.id);
export function listGames({ rows, libs }, group, time) {
  const matchesKeyword = nameMatcher($("#keyword").value);
  const matchesOriginal = nameMatcher($("#searchOriginal").value);
  const appId = $("#searchAppId").value.trim();
  const matchesName = nameMatcher($("#searchName").value);
  const ignoreUnowned = $("#ignoreUnowned").checked;
  const statuses = {
    "": "全部状态",
    ...statusNames,
    untranslated: groups.missing,
  };
  const sources = {
    "": "全部来源",
    auto: "自动选择",
    multiple: "多来源",
    original: "游戏原名",
    ...Object.fromEntries(libs.map((l) => [l.id, l.name])),
  };
  const collections = new Map();
  for (const row of rows)
    for (const c of row.groups ?? []) collections.set(collectionKey(c), c.name);
  const mainFilters = [
    gameFilter("status", "状态", statuses, (r) =>
      groupOf(r) === "missing" ? [r.status, "untranslated"] : [r.status],
    ),
    gameFilter("source", "来源", sources, (r) => {
      const keys = [
        r.mode === "original"
          ? "original"
          : r.choice?.library || r.choice?.source,
      ];
      if (r.mode === "auto") keys.push("auto");
      if (r.candidates.length > 1) keys.push("multiple");
      return keys;
    }),
  ];
  const extraFilters = [
    gameFilter(
      "appType",
      "项目类型",
      {
        "": "全部类型",
        ...Object.fromEntries(
          [...appTypes].map(([id, name]) => ["type:" + id, name]),
        ),
        unknown: "未知类型",
      },
      (r) => [appTypes.has(r.appType) ? "type:" + r.appType : "unknown"],
    ),
    gameFilter(
      "collection",
      "分组",
      {
        "": "全部分组",
        ...Object.fromEntries(
          [...collections].sort((a, b) => a[1].localeCompare(b[1], "zh-CN")),
        ),
        ungrouped: "未分组",
      },
      (r) =>
        r.groups?.length === 0
          ? ["ungrouped"]
          : (r.groups ?? []).map(collectionKey),
    ),
    gameFilter("special", "特殊筛选", specials, specialMatches),
    gameFilter(
      "ownership",
      "是否拥有",
      { "": "是否拥有", owned: "已拥有", unowned: "未拥有", unknown: "未识别" },
      (r) => [
        r.owned === undefined ? "unknown" : r.owned ? "owned" : "unowned",
      ],
    ),
  ];
  const added = timeFilter("added", "添加时间", time);
  const modified = timeFilter("modified", "修改时间", time);
  const filters = [...mainFilters, ...extraFilters, added, modified];
  const tabs = new Map(Object.keys(groups).map((key) => [key, 0]));
  const increment = (map, key) => {
    if (map.has(key)) map.set(key, map.get(key) + 1);
  };
  const matches = rows.filter((r) => {
    if (ignoreUnowned && r.owned === false) return false;
    if (appId && !r.id.includes(appId)) return false;
    if (matchesOriginal && !matchesOriginal(r.original)) return false;
    if (matchesName && !matchesName(r.choice?.name)) return false;
    if (
      matchesKeyword &&
      ![
        r.id,
        r.original,
        r.choice?.name,
        ...(r.organization?.aliases ?? []),
        ...r.candidates.flatMap((c) => [c.name, ...(c.aliases ?? [])]),
      ].some(matchesKeyword)
    )
      return false;

    const tab = groupOf(r);
    const recent = isRecent(r.addedAt, time);
    const inGroup =
      group === "all" ||
      (group === "recent" && recent) ||
      group === tab ||
      (group === "unowned" && r.owned === false);
    // Each menu counts matches for all conditions except its own selection.
    const values = filters.map((filter) => filter.keys(r));
    let missed = -1;
    for (const [i, { selected }] of filters.entries()) {
      if (!selected.size || values[i].some((key) => selected.has(key)))
        continue;
      if (missed !== -1) return false;
      missed = i;
    }
    if (inGroup) {
      for (const [i, { counts }] of filters.entries()) {
        if (missed !== -1 && missed !== i) continue;
        increment(counts, "");
        for (const key of values[i]) increment(counts, key);
      }
    }
    if (missed !== -1) return false;
    increment(tabs, "all");
    if (recent) increment(tabs, "recent");
    increment(tabs, tab);
    if (r.owned === false) increment(tabs, "unowned");
    return inGroup;
  });
  const focus = document.activeElement.closest("#gameFilters .picker")?.id;
  const render = (items) =>
    items.map((filter) => filter.render(matches.length)).join("");
  $("#mainFilters").innerHTML = render(mainFilters);
  $("#extraFilterFields").innerHTML = render(extraFilters);
  $("#addedPicker").innerHTML = added.render(matches.length);
  $("#modifiedPicker").innerHTML = modified.render(matches.length);
  const searches = [matchesOriginal, appId, matchesName].filter(Boolean).length;
  $("#clearAdvanced").disabled = !searches;
  const active =
    searches +
    [...extraFilters, added, modified].filter((filter) => filter.selected.size)
      .length +
    Number(ignoreUnowned);
  const more = $("#moreFilters");
  more.querySelector("small").hidden = !active;
  more.querySelector("small").textContent = active;
  more.ariaLabel = active ? `更多筛选，已启用 ${active} 类` : "更多筛选";
  if (focus) $("#" + focus).focus({ preventScroll: true });
  $("#tabs").innerHTML = Object.entries(groups)
    .map(
      ([k, v]) =>
        `<button data-group="${k}" aria-pressed="${k === group}" class="${k === group ? "selected" : ""}">${v} <small>${tabs.get(k)}</small></button>`,
    )
    .join("");
  return matches;
}
export const checkbox = (key, on) =>
  `<input type="checkbox" role="switch" data-pref="${key}" ${on ? "checked" : ""}>`;
export function settings(p) {
  const control = (k, label, choices) =>
    `<label class="line"><div>${label}</div>${choices ? picker(`data-pref="${k}"`, choices, p[k]) : checkbox(k, p[k])}</label>`;
  return (
    "<h2>显示范围</h2>" +
    control("library", "游戏库、客户端弹窗、好友与游戏内界面") +
    control("wishlist", "愿望单") +
    control("store", "商店") +
    control("community", "Steam 社区") +
    control("includeTools", "在管理中心显示并统计工具") +
    "<h2>游戏库检索</h2>" +
    control("librarySearch", "中文、拼音与别名搜索") +
    control("librarySort", "按译名或自定义名称排序") +
    "<h2>汉化偏好</h2>" +
    control("skip", "自动汉化时跳过含汉字的原名") +
    "<h2>名称显示</h2>" +
    control("display", "显示模式", {
      zh: "仅显示译名",
      zhFirst: "译名（原名）",
      originalFirst: "原名（译名）",
      custom: "自定义",
    }) +
    (p.display === "custom"
      ? '<div class="line"><div>自定义格式<p>' +
        escape(p.nameTemplate) +
        "</p></div>" +
        button("editTemplate", "pencil", "编辑格式") +
        "</div>"
      : "") +
    '<div class="line"><div>译名替换<p>' +
    (p.replacements.length ? p.replacements.length + " 条规则" : "暂无规则") +
    "</p></div>" +
    button("editReplacements", "settings-2", "管理规则") +
    "</div>" +
    '<div class="line"><div>个人术语表</div><div class="actions">' +
    button("glossary", "book-open", "管理术语") +
    button("unify", "languages", "统一系列译名") +
    "</div></div>" +
    "<h2>右键菜单</h2>" +
    '<div class="line"><div>相关链接</div>' +
    button("editLinks", "settings-2", "管理链接") +
    "</div>" +
    "<h2>网络与同步</h2>" +
    control("schedule", "译名库同步", {
      startup: "启动时",
      daily: "每日",
      weekly: "每周",
      manual: "仅手动",
    }) +
    "<h2>数据管理</h2>" +
    '<div class="line actions">' +
    button("saveBackup", "download", "导出备份") +
    button("loadBackup", "upload", "导入数据") +
    button("undoImport", "rotate-ccw", "撤销上次导入") +
    "</div>" +
    '<div class="line actions">' +
    button("savePrefs", "download", "导出设置") +
    button("loadPrefs", "upload", "导入设置") +
    button("backups", "hard-drive", "恢复备份") +
    "</div>"
  );
}
export const accessLabels = {
  public_read: "公开只读",
  auth_read: "授权只读",
  auth_write: "授权读写",
};
export function sourceLabel(lib, sourceId) {
  if (!sourceId || lib.sourceId === sourceId) return "主仓库";
  const index = lib.mirrors?.findIndex((m) => m.sourceId === sourceId) ?? -1;
  if (index < 0) return "原镜像已移除";
  const m = lib.mirrors[index];
  return (
    "镜像 " +
    (index + 1) +
    " · " +
    (m.platform === "github" ? "GitHub" : "Gitee") +
    " · " +
    m.repository +
    " / " +
    m.branch +
    " / " +
    m.path
  );
}
export function library(l, offline) {
  const title = `<b>${escape(l.name)}</b> <small class="count">${l.count} 条</small>`;
  const transfer =
    (l.platform === "local"
      ? button("importLibrary", "upload", "导入到此词典", l.id, true)
      : "") +
    button("exportLibrary", "download", "导出此译名库", l.id, true, !l.count);
  if (l.id === "manual")
    return `<div class="line" data-library="manual" data-fixed>
      ${icon("lock-keyhole")}${icon("hard-drive")}<div>${title}
      <p>本地词典 · 内置</p></div>
      <div class="actions">${transfer}${button("config", "pencil", "编辑词典", l.id, true)}
      ${button("clearManual", "trash-2", "清空词典", l.id, true, !l.count)}</div></div>`;
  const handle = `<button type="button" class="grip icon" aria-label="移动${escape(l.name)}" data-tip="拖动排序">${icon("grip-vertical")}</button>`;
  if (online(l)) {
    const provider = providers[l.platform];
    const status =
      provider.secret && !l.configured
        ? "待配置"
        : !l.enabled
          ? "已停用"
          : offline
            ? "离线缓存"
            : "";
    return `<div class="line" data-library="${escape(l.id)}">${handle}${icon("globe")}<div>${title}
      <p>${l.platform === "ai" ? "Chat Completions" : escape(provider.name)}${status ? " · " + status : ""}${l.model ? " · " + escape(l.model) : ""}${l.endpoint ? " · " + escape(new URL(l.endpoint).host) : ""}</p><small class="bad">${escape(l.blocked)}</small></div>
      <div class="actions">${transfer}${button("probe", "refresh-cw", "测试连接", l.id, true, offline || !l.enabled)}${button("config", "pencil", "编辑源 · " + escape(l.name), l.id, true)}${button("delete", "trash-2", "删除来源", l.id, true)}</div>
      <input type="checkbox" role="switch" aria-label="启用${escape(l.name)}" data-lib="${l.id}" ${l.enabled ? "checked" : ""}></div>`;
  }
  const local = l.platform === "local";
  const info = local
    ? "本地词典"
    : (l.platform === "github" ? "GitHub" : "Gitee") +
      " · " +
      l.repository +
      " / " +
      l.branch +
      " / " +
      l.path;
  const date = l.synced
    ? "上次同步成功时间 · " + new Date(l.synced).toLocaleString()
    : "未同步";
  return `<div class="line" data-library="${escape(l.id)}">${handle}${icon(local ? "hard-drive" : "cloud")}<div>${title}
    <p>${escape(info)}</p>${local ? "" : `<small>${accessLabels[l.access || "public_read"]} · ${l.syncing ? "同步中" : date}</small> <small class="bad">${escape(l.error)}</small>`}
    ${l.mirrors?.length ? `<p class="mirror-status">${l.mirrors.length} 个镜像${l.synced ? " · 最近读取 " + escape(sourceLabel(l, l.activeSource)) : ""}</p>` : ""}
    ${l.sourceErrors?.length && !l.error ? `<small class="bad">${escape(l.sourceErrors.join(" / "))}</small>` : ""}
    ${l.autoPushSince ? (l.autoPushError ? `<small class="bad">自动推送已暂停 · ${escape(l.autoPushError)}</small>` : `<small>自动推送 · ${offline ? "离线暂停" : l.autoPushSha ? "每 5 分钟" : "等待主仓库同步"}</small>`) : ""}
    </div><div class="actions">${l.access === "auth_write" ? button("preview", "upload", "预览推送", l.id, false, offline || !l.enabled || l.syncing) : ""}
    ${transfer}${local ? "" : button("sync", "refresh-cw", "同步", l.id, true, offline || !l.enabled || l.syncing)}
    ${button("config", "pencil", "编辑源", l.id, true)}${button("delete", "trash-2", "删除来源", l.id, true)}</div>
    <input type="checkbox" role="switch" aria-label="启用 ${escape(l.name)}" data-lib="${l.id}" ${l.enabled ? "checked" : ""}></div>`;
}

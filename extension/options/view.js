import {
  statistics,
  appTypes,
  maxAiBatchSize,
  maxAiConcurrency,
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
  empty: "未找到译名",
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
  const number = (n) => n.toLocaleString("zh-CN");
  const scope = `共 ${number(total)} 款需汉化。保留原名和因原名含汉字而跳过的游戏不计入汉化率。`;
  return (
    `<div class="metrics"><span>已识别 <b>${number(recognized)}</b></span>
      <span>已汉化 <b>${number(translated)}</b></span>
      <span>未汉化 <b>${number(total - translated)}</b></span>
      <span class="rate" tabindex="0" data-tip="${scope}" aria-label="汉化率 ${rate}。${scope}">汉化率 <b>${rate}</b>
        ${total ? `<progress aria-label="汉化率" value="${translated}" max="${total}"></progress>` : ""}</span></div>` +
    (sources.length
      ? `<details><summary>来源分布（${sources.length}）</summary>${sources.map(([label, n]) => `<div class="source"><span>${escape(label)}</span><progress value="${n}" max="${translated}"></progress>${n}</div>`).join("")}</details>`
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
    data-tip="${escape(label)}">${pickerText(summary ? choices[""].replace(/^全部/, "") + "（已选 " + value.size + " 项）" : label, summary ? matched : counts?.get(key))}${icon("chevron-right")}</button><template>${options}</template>`;
}
export function setPickerValue(button, option) {
  button.value = option.value;
  button.dataset.tip = option.querySelector("span").textContent;
  button.querySelector("span").textContent = button.dataset.tip;
}
export const statusNames = {
  pending: "待查询",
  missing: "未找到译名",
  error: "查询失败",
  translated: "已汉化",
  locked: "已锁定",
  skipped: "原名含汉字",
};
const groups = {
  all: "全部",
  recent: "最近添加",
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
    ? label + (preferred ? "（指定来源不可用，已自动选择）" : "（自动选择）")
    : label;
  return `<button type="button" class="source-picker" data-tip="${escape(text)}"
    data-source-game="${id}" aria-label="译名来源 ${id}：${escape(text)}"
    aria-haspopup="listbox" aria-controls="sourceOptions" aria-expanded="false">
    <span>${escape(label)}</span>${automatic ? '<b class="auto-source" aria-hidden="true">A</b>' : ""}${icon("chevron-right")}
  </button>`;
}
export function sourceItems({ candidates, mode, preferred, choice, original }) {
  const auto =
    mode === "auto" && choice ? "当前来源：" + choice.label : "按译名库优先级";
  return [
    { library: "", name: "自动选择", info: auto, selected: mode === "auto" },
    {
      library: "original",
      name: "游戏原名",
      info: original || "暂无原名",
      selected: mode === "original",
    },
    ...candidates.map((c) => {
      const via =
        c.via === "html" ? "（分享页）" : c.via === "json" ? "（JSON）" : "";
      const date = c.updated_at && c.library !== "smart"
        ? "　" + new Date(c.updated_at).toLocaleDateString()
        : "";
      return {
        library: c.library,
        smartKey: c.smartKey,
        baseOriginal: c.baseOriginal,
        relevance: c.relevance,
        name: c.name,
        info: c.label + via + date,
        selected: c.library === preferred && (preferred !== "smart" || choice?.smartKey === c.smartKey),
      };
    }),
  ];
}
export function sourceText({ name, info }) {
  return `<span><b>${escape(name)}</b><small>${escape(info)}</small></span>`;
}
export const smartAttribute = (item) =>
  item.library === "smart"
    ? `data-smart-key="${escape(item.smartKey)}" data-relevance="${item.relevance}" data-base-original="${escape(item.baseOriginal)}"`
    : "";
export function sourceOptionsHTML(row) {
  return sourceItems(row)
    .map(
      (item) =>
        `<button type="button" role="option" tabindex="-1" data-library="${escape(item.library)}" ${smartAttribute(item)} aria-selected="${item.selected}">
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
export function rowHTML(row, selected, sortKey) {
  const { id, original, status, queryDetails } = row;
  const type = appTypes.get(row.appType);
  const times = `添加时间：${listDate.format(row.addedAt)}\n修改时间：${listDate.format(row.modifiedAt)}`;
  const time = sortKey === "addedAt" ? gameTime("added", "添加", row.addedAt)
    : sortKey === "modifiedAt" ? gameTime("modified", "修改", row.modifiedAt) : "";
  return `<tr><td><input type="checkbox" data-row="${id}" aria-label="选择 ${id}" ${selected ? "checked" : ""}></td>
    <td data-tip="${times}"><div>${escape(original) || "暂无原名"}</div>
    <div class="game-meta"><small>AppID ${id}${type ? " · " + type : ""}</small>${time}</div></td>
    <td>${escape(listedName(row)) || "—"}</td><td>${sourcePicker(row)}</td>
    <td>${status ? `<span class="tag ${status}"${queryDetails ? ` data-tip="${escape(queryDetails)}"` : ""}>${statusNames[status]}</span>` : "—"}</td>
    <td><div class="actions">${button("edit", "pencil", "编辑", id, true)}
    <button type="button" class="icon" data-more="${id}" aria-label="更多操作 ${id}" data-tip="更多操作" aria-haspopup="menu" aria-controls="gameMenu">${icon("ellipsis")}</button></div></td></tr>`;
}
const specials = {
  "": "特殊筛选",
  same: "译名与原名一致",
  format: "仅格式不同",
  noHan: "译名不含汉字",
  hasEnglish: "译名包含英文",
  noOriginal: "暂无原名",
  multipleNames: "存在不同译名",
  unavailable: "指定来源不可用",
  manual: "手动译名未生效",
  orphan: "锁定译名与所有候选均不一致",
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
    multipleSources(row) &&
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
    id, label, choices, keys,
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
const multipleSources = (row) =>
  row.candidates.some((c) => c.library !== row.candidates[0].library);
const collectionKey = (group) => "group:" + encodeURIComponent(group.id);
function activeFilters(filters) {
  const items = [];
  function add(id, key, text) {
    items.push(`<button type="button" data-remove-filter="${id}" value="${escape(key)}"
      aria-label="移除筛选：${escape(text)}" data-tip="${escape(text)}"><span>${escape(text)}</span>${icon("x")}</button>`);
  }
  for (const { id, label, selected, choices } of filters) {
    for (const key of selected) {
      let text = choices[key];
      if (key === "custom" && id.endsWith("Period")) {
        const field = id.slice(0, -6);
        const from = $("#" + field + "From").value;
        const to = $("#" + field + "To").value;
        if (from || to) text = (from || "不限") + " 至 " + (to || "不限");
      }
      add(id, key, label + "：" + text);
    }
  }
  for (const input of document.querySelectorAll("#advancedSearch input"))
    if (input.value) add(input.id, "", input.labels[0].textContent + "：" + input.value);
  if ($("#ignoreUnowned").checked) add("ignoreUnowned", "", "忽略未拥有");
  const bar = $("#activeFilters");
  bar.hidden = !items.length;
  bar.innerHTML = items.length
    ? items.join("") + '<button type="button" data-action="reset">清除全部</button>'
    : "";
}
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
    ...(rows.some((r) => r.choice?.library === "smart" ||
      r.candidates.some((c) => c.library === "smart")) && { smart: "智能推荐" }),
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
      if (multipleSources(r)) keys.push("multiple");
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
  activeFilters(filters);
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
    "<h2>AI 汉化</h2>" +
    '<div class="line"><div>通用 AI 翻译提示词<p>新建的 AI 译名库默认跟随此设置。</p></div>' +
    button("editAiPrompt", "pencil", "编辑提示词") +
    "</div>" +
    '<div class="line"><div>个人术语表</div><div class="actions">' +
    button("glossary", "book-open", "管理术语") +
    button("unify", "languages", "统一系列译名") +
    "</div></div>" +
    `<label class="line"><div>批量请求数量<p>每批 1～${maxAiBatchSize} 款，共用一份提示词。设为 1 可逐款翻译。</p></div>
      <input data-pref="aiBatchSize" aria-label="批量请求数量" type="number" min="1" max="${maxAiBatchSize}" step="1" required value="${p.aiBatchSize}"></label>` +
    `<label class="line"><div>并发请求数<p>所有 AI 译名库合计同时请求 1～${maxAiConcurrency} 批。设为 1 可按顺序请求，遇到限流时可调低。</p></div>
      <input data-pref="aiConcurrency" aria-label="并发请求数" type="number" min="1" max="${maxAiConcurrency}" step="1" required value="${p.aiConcurrency}"></label>` +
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
export function repositoryHTML(repo) {
  const platform = repo.platform === "github" ? "GitHub" : "Gitee";
  return `<span class="tag">${platform}</span> ${escape(repo.repository)}<br>
    <small>${escape(repo.branch)} / ${escape(repo.path)}</small>`;
}
export function sourceHTML(lib, sourceId) {
  if (!sourceId || lib.sourceId === sourceId) return "主仓库";
  const index = lib.mirrors?.findIndex((m) => m.sourceId === sourceId) ?? -1;
  if (index < 0) return "原镜像（已移除）";
  return `镜像 ${index + 1}<br>${repositoryHTML(lib.mirrors[index])}`;
}
function repositoryDetails(l, offline, expanded) {
  const synced = l.synced && new Date(l.synced);
  const date = synced
    ? `上次同步 <time datetime="${synced.toISOString()}">${listDate.format(synced)}</time>`
    : "未同步";
  const push = offline ? "离线时暂停自动推送"
    : l.autoPushSha ? "每 5 分钟自动推送" : "等待主仓库同步后自动推送";
  return `<p><span class="tag">${l.platform === "github" ? "GitHub" : "Gitee"}</span> ${escape(l.repository)}</p>
    <small class="sync-status">${l.syncing ? "同步中" : date}</small>
    <small class="bad">${escape(l.error || l.sourceErrors?.join(" / "))}</small>
    ${l.autoPushError ? `<small class="bad">自动推送已暂停，${escape(l.autoPushError)}</small>` : ""}
    <details ${expanded ? "open" : ""}><summary>仓库详情</summary>
      <p>分支：${escape(l.branch)}<br>路径：${escape(l.path)}</p>
      ${l.mirrors?.length ? `<p class="mirror-status">镜像（${l.mirrors.length}）${l.synced ? `　最近读取${sourceHTML(l, l.activeSource)}` : ""}</p>` : ""}
      ${l.autoPushSince && !l.autoPushError ? `<small>${push}</small>` : ""}
    </details>`;
}
export function library(l, offline, expanded = false) {
  const title = `<b>${escape(l.name)}</b> <small class="count">${l.count.toLocaleString("zh-CN")} 条</small>`;
  const more = `<button type="button" class="icon" data-library-more="${escape(l.id)}" aria-label="更多操作「${escape(l.name)}」" data-tip="更多操作" aria-haspopup="menu" aria-controls="libraryMenu" popovertarget="libraryMenu">${icon("ellipsis")}</button>`;
  if (l.id === "manual")
    return `<div class="line" data-library="manual" data-fixed>
      ${icon("lock-keyhole")}${icon("hard-drive")}<div>${title}
      <p>内置本地词典</p></div>
      <div class="actions">${button("config", "pencil", "编辑词典", l.id, true)}${more}</div></div>`;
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
    return `<div class="line" data-library="${escape(l.id)}">${handle}${icon("globe")}<div>
      ${title}${status ? ` <span class="tag">${status}</span>` : ""}
      ${l.model ? `<p class="model-name">${escape(l.model)}</p>` : ""}
      <p>${l.platform === "ai" ? "Chat Completions" : escape(provider.name)}${l.endpoint ? `<span class="endpoint-host"><span aria-hidden="true"> · </span>${escape(new URL(l.endpoint).host)}</span>` : ""}</p>
      <small class="bad">${escape(l.blocked)}</small></div>
      <div class="actions">${button("config", "pencil", `编辑来源「${escape(l.name)}」`, l.id, true)}${more}</div>
      <input type="checkbox" role="switch" aria-label="启用${escape(l.name)}" data-lib="${l.id}" ${l.enabled ? "checked" : ""}></div>`;
  }
  const local = l.platform === "local";
  return `<div class="line" data-library="${escape(l.id)}">${handle}${icon(local ? "hard-drive" : "cloud")}<div>${title}
    ${local ? "<p>本地词典</p>" : `<span class="tag">${accessLabels[l.access || "public_read"]}</span>
      ${repositoryDetails(l, offline, expanded)}`}
    </div><div class="actions">
    ${local ? "" : button("sync", "refresh-cw", "同步", l.id, true, offline || !l.enabled || l.syncing)}
    ${button("config", "pencil", "编辑来源", l.id, true)}${more}</div>
    <input type="checkbox" role="switch" aria-label="启用 ${escape(l.name)}" data-lib="${l.id}" ${l.enabled ? "checked" : ""}></div>`;
}

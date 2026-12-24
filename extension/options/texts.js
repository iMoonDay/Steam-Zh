import {
  $,
  escape as esc,
  icon,
  button,
  picker,
  translationStatsHTML,
  setPickerValue,
} from "./view.js";
import { nameMatcher } from "../shared/search.js";
import { achievementTools } from "./achievement-tools.js";
import { families, kinds, hints } from "../shared/texts.js";
import { enhanceFields } from "../shared/ui/fields.js";

export function contentSettings(p) {
  return `<h2>成就汉化</h2>
    <label class="line"><div>启用成就汉化<p>自动同步本机已安装游戏和全部 DLC 的 Steam 官方成就数据。未安装游戏可手动拉取。</p></div><input type="checkbox" role="switch" data-text-group="achievement" ${p.textGroups.length ? "checked" : ""}></label>
    <label class="line"><div>允许后台自动汉化成就<p>每批向 AI 发送本游戏全部已有成就原文和译文作为参考，包含隐藏成就，可能产生费用。关闭后仍同步官方数据。</p></div><input type="checkbox" role="switch" data-pref="autoTranslateAchievements" ${p.autoTranslateAchievements ? "checked" : ""}></label>
    <label class="line">AI 翻译时跳过疑似中文内容<input type="checkbox" role="switch" data-pref="textSkip" ${p.textSkip ? "checked" : ""}></label>
    <div class="line">成就显示${picker('data-pref="textDisplay"', { zh: "仅译文", zhFirst: "译文（原文）", originalFirst: "原文（译文）", lines: "上下双语对照" }, p.textDisplay)}</div>
    <div class="line">成就翻译提示词${button("textPrompts", "pencil", "编辑提示词")}</div>`;
}
export function promptEditor(p, modal, call) {
  modal(
    "成就翻译提示词",
    "<p>通用要求与分类提示词一起使用。分类留空时使用内置要求。</p>" +
      Object.entries({ general: "通用要求", ...families })
        .map(
          ([k, label]) =>
            `<label>${label}<textarea name="${k}" rows="2" maxlength="2000" placeholder="${esc(hints[k] || "可选")}">${esc(p.textPrompts[k] || "")}</textarea></label>`,
        )
        .join(""),
    "保存",
    async (values) => {
      await call("set", {
        key: "textPrompts",
        value: Object.fromEntries(
          Object.entries(values).filter(([, v]) => v.trim()),
        ),
      });
      return "已保存成就翻译提示词";
    },
  );
}
function fieldRow(r, selected, revealed) {
  const hidden = r.hidden && !revealed.has(r.id);
  const [state, label] = r.keep
    ? ["original", "保留原文"]
    : r.locked
      ? ["locked", "已锁定"]
      : r.translation
        ? ["translated", "已汉化"]
        : ["missing", "未汉化"];
  const title = hidden ? "隐藏成就" : r.original;
  const actions = hidden
    ? button("reveal", "eye", "揭示隐藏成就", r.id, true)
    : button("edit", "pencil", "编辑", r.id, true) +
      button("achHistory", "history", "修改历史", r.id, true) +
      button("achClear", "eraser", "清除本地译文", r.id, true) +
      (r.hidden ? button("reveal", "eye-off", "遮盖", r.id, true) : "");
  return `<tr class="achievement-field">
    <td><input type="checkbox" data-field="${esc(r.id)}" ${selected.has(r.id) ? "checked" : ""} aria-label="选择${kinds[r.kind]} ${esc(title)}"></td>
    <td><div>${esc(title)}</div><small class="game-meta">${kinds[r.kind]}</small></td>
    <td>${hidden ? '<span class="muted">已遮盖</span>' : r.keep ? esc(r.original) : esc(r.translation) || '<span class="muted">—</span>'}</td>
    <td>${esc(r.keep ? "保留原文" : r.source || "—")}</td>
    <td><span class="tag ${state}">${label}</span></td>
    <td><div class="actions">${actions}</div></td></tr>`;
}
function gameSummary(id, name, info, disabled, installed, capability) {
  const { done = 0, total = 0, count = 0, kept = 0 } = info ?? {};
  const eligible = total - kept;
  const [style, state] = !total
    ? ["", "无成就"]
    : !eligible
      ? ["", "保留原文"]
      : done === eligible
        ? ["translated", "已汉化"]
        : ["missing", done ? "部分汉化" : "未汉化"];
  const label = name === "AppID " + id ? "" : `<small>AppID ${id}</small>`;
  return `<summary class="achievement-game">
  <span class="achievement-name"><strong>${esc(name)}</strong><span>${label}${installed ? "<small>已安装</small>" : ""}</span></span>
  <span class="achievement-count">${count} 个</span>
  <span class="achievement-rate"><progress aria-label="${esc(name)} 汉化进度" value="${done}" max="${eligible || 1}" data-state="${done === eligible ? "done" : "normal"}"></progress>${done} / ${eligible}</span>
  <span><span class="tag ${style}">${state}</span></span>
  <span class="actions">${button("pull", "refresh-cw", "刷新成就", id, true, disabled)}${button("translate", "languages", "AI 汉化当前游戏", id, true, disabled || !capability?.missing)}${button("achExportGame", "download", "导出此游戏成就", id, true, !capability?.translated)}</span>
 </summary>`;
}
function achievementTable(items, selected, revealed) {
  return `<table class="achievement-table">
    <thead><tr><th aria-label="选择"></th><th>原文</th><th>译文</th><th>翻译来源</th><th>状态</th><th>操作</th></tr></thead>
    <tbody>${items.map((r) => fieldRow(r, selected, revealed)).join("")}</tbody>
  </table>`;
}
export function textView(options) {
  const { call, modal, run, getState, notice } = options;
  const root = $("#texts");
  const states = {
    "": "全部状态",
    translated: "已汉化",
    missing: "未汉化",
    locked: "已锁定",
    keep: "保留原文",
    hidden: "隐藏成就",
  };
  const tabs = {
    all: "全部",
    base: "本体",
    dlc: "DLC",
    name: "名称",
    description: "描述",
    hidden: "隐藏成就",
  };
  const sortLabels = {
    id: "AppID",
    name: "游戏名称",
    latest: "修改时间",
    count: "成就数量",
    missing: "待译数量",
  };
  root.innerHTML = `<div class="game-controls">
    <div class="heading"><h1>成就</h1>
      ${button("achImport", "upload", "导入成就", "", true)}
      ${button("achExport", "download", "导出成就", "", true)}
      ${button("achBackup", "hard-drive", "备份成就", "", true)}
      ${button("achRepo", "cloud", "GitHub / Gitee 同步", "", true)}
      ${button("achAdd", "plus", "添加翻译")}
      <button type="button" data-action="pullInstalled" aria-label="拉取已安装游戏成就" data-tip="拉取已安装游戏及其 DLC 的成就">${icon("download")}拉取已安装</button>
      <button type="button" class="primary" data-action="translateAll" aria-label="AI 一键汉化所有成就" data-tip="用 AI 补齐所有已拉取游戏的成就译文">${icon("list-checks")}一键汉化</button>
    </div>
    <div id="achievementMetrics"></div>
    <div id="achievementProgress" role="status" hidden></div>
    <div class="achievement-filters">
      <label class="search">${icon("search")}<input id="textQuery" type="search" aria-label="搜索游戏或成就" placeholder="游戏、成就、译文、拼音或 AppID"></label>
      <div id="achievementStatusField">${picker('id="achievementFilter" aria-label="成就状态" popovertarget="pickerOptions"', states, "")}</div>
      <div id="achievementSourceField">${picker('id="achievementSource" aria-label="成就来源" popovertarget="pickerOptions"', { "": "全部来源" }, "")}</div>
      <button type="button" data-action="pullId" aria-label="拉取成就" data-tip="输入 AppID 拉取成就">${icon("download")}<span>拉取成就</span></button>
    </div>
    <div class="list-toolbar">
      <div class="tabs" id="achievementTabs" role="group" aria-label="成就分组">${Object.entries(
        tabs,
      )
        .map(
          ([id, label]) =>
            `<button type="button" data-scope="${id}" aria-pressed="false">${label}<small></small></button>`,
        )
        .join("")}</div>
      <div class="sort-controls">${picker('id="achievementSort" aria-label="成就排序" popovertarget="pickerOptions"', sortLabels, "id")}<button type="button" id="achievementDirection" data-tip="切换排序方向">↑ 升序</button></div>
    </div>
    <div id="achievementBulk" hidden></div>
  </div>
  <div class="content-scroll" id="achievementScroll" role="region" aria-label="游戏成就列表" tabindex="0">
    <div class="achievement-columns">
      <input id="allAchievementFields" type="checkbox" aria-label="全选已展开游戏中的字段" data-tip="全选已展开游戏中的字段">
      <span id="achievementGames">游戏</span><span>成就数量</span><span data-tip="已汉化字段 / 待处理字段总数，不含保留原文">汉化进度</span><span>状态</span><span>操作</span>
    </div>
    <div id="achievementList"></div>
  </div>`;
  let group = "all",
    descending = false;
  const collapsed = new Set();
  enhanceFields(root);
  const tools = achievementTools(options, refresh);
  const list = $("#achievementList");
  const revealed = new Set();
  let rows = [],
    summary = {},
    status,
    revision = 0;
  const expanded = new Set();
  list.addEventListener(
    "toggle",
    (e) => {
      const node = e.target;
      if (node.tagName !== "DETAILS" || !node.isConnected) return;
      const id = node.dataset.key;
      if (node.parentElement !== list) {
        if (node.open) collapsed.delete(id);
        else collapsed.add(id);
        return;
      }
      if (node.open === expanded.has(id)) return;
      if (node.open) expanded.add(id);
      else expanded.delete(id);
      run(refresh);
    },
    true,
  );
  let counts = {},
    stats,
    capabilities;
  const scopeButtons = root.querySelectorAll("#achievementTabs button");
  function render() {
    const keyword = $("#textQuery").value.trim();
    const { prefs, rows: apps } = getState();
    const disabled = prefs.offline || !prefs.textGroups.length;
    const names = new Map(
      apps.map((g) => [g.id, g.choice?.name || g.original]),
    );
    const title = (id) =>
      names.get(id) ||
      status.sync[id]?.chinese ||
      status.sync[id]?.english ||
      "AppID " + id;
    const filter =
      $("#achievementFilter").value ||
      $("#achievementSource").value ||
      keyword ||
      group !== "all";
    const groups = new Map(
      Object.keys(filter ? summary : { ...status.sync, ...summary }).map(
        (id) => [id, []],
      ),
    );
    for (const r of rows) groups.get(r.appId)?.push(r);
    const installed = new Set(status.installed);
    const metrics = $("#achievementMetrics"),
      open = metrics.querySelector("details")?.open;
    metrics.innerHTML = translationStatsHTML(
      stats,
      "成就名称和描述分别统计。保留原文不计入汉化率。",
    );
    if (open && metrics.querySelector("details"))
      metrics.querySelector("details").open = true;
    for (const b of scopeButtons) {
      const active = b.dataset.scope === group;
      b.classList.toggle("selected", active);
      b.setAttribute("aria-pressed", String(active));
      b.querySelector("small").textContent =
        counts[b.dataset.scope].toLocaleString("zh-CN");
    }
    $("#achievementGames").textContent = "游戏（" + groups.size + "）";
    $("#achievementDirection").textContent = descending ? "↓ 降序" : "↑ 升序";
    const progress = $("#achievementProgress");
    const jobs = status.jobs,
      done = jobs.filter((j) => j.status === "done").length;
    const running = jobs.filter((j) => j.status === "running"),
      failed = jobs.filter((j) => j.status === "failed"),
      paused = jobs.filter((j) => j.status === "paused");
    const noAI = prefs.autoTranslateAchievements && !status.service;
    progress.hidden = done === jobs.length && !noAI;
    progress.innerHTML =
      (noAI ? "<p>暂无可用的成就 AI 服务，请检查翻译源配置。</p>" : "") +
      (done !== jobs.length
        ? `<div><b>已完成 ${done} / ${jobs.length} 款</b>
      <progress aria-label="成就任务进度" max="${jobs.length}" value="${done}" data-state="${failed.length ? "error" : paused.length ? "paused" : "normal"}"></progress>
      <span>${running.map((j) => esc(title(j.id)) + " · " + (j.mode === "sync" ? "拉取中" : "第 " + (j.batch + 1) + " 批 · 待译 " + j.remaining + " 条")).join("　")}</span>
      ${paused.length ? "<small>已暂停 " + paused.length + " 款</small>" : ""}
      ${failed.map((j) => `<small class="bad">${esc(title(j.id))} · ${esc(j.error)}</small>`).join("")}</div>
      ${jobs.some((j) => ["running", "queued"].includes(j.status)) ? button("pause", "pause", "取消后续任务") : ""}
      ${paused.length ? button("resume", "play", "继续") : ""}
      ${failed.length ? button("retry", "refresh-cw", "重试失败游戏") : ""}`
        : "");
    for (const b of root.querySelectorAll(
      '[data-action="pullId"],[data-action="pullInstalled"],[data-action="translateAll"]',
    ))
      b.disabled =
        disabled ||
        (b.dataset.action === "translateAll" &&
          stats.total === stats.translated);
    const focus = document.activeElement;
    const restore = list.contains(focus)
      ? [
          focus.dataset.action,
          focus.dataset.id,
          focus.dataset.field,
          focus.closest("details")?.dataset.key,
        ]
      : null;
    const sorted = Array.from(groups).sort(([a], [b]) => {
      const x = summary[a] ?? {},
        y = summary[b] ?? {};
      switch ($("#achievementSort").value) {
        case "name":
          return title(a).localeCompare(title(b), "zh-CN");
        case "latest":
          return (x.latest || 0) - (y.latest || 0);
        case "count":
          return (x.count || 0) - (y.count || 0);
        case "missing":
          return (
            (x.total - x.done - x.kept || 0) - (y.total - y.done - y.kept || 0)
          );
        default:
          return Number(a) - Number(b);
      }
    });
    if (descending) sorted.reverse();
    list.innerHTML =
      sorted
        .map(([id, items]) => {
          const parts = new Map();
          for (const r of items) {
            const k = [id, r.dlcId || 0, r.groupId || 0].join(".");
            if (!parts.has(k)) parts.set(k, []);
            parts.get(k).push(r);
          }
          const body = Array.from(parts, ([key, fields]) => {
            const g = fields[0];
            const label =
              (g.dlcId ? "DLC " + g.dlcId : "本体") +
              (g.group ? " · " + g.group : "");
            return `<details class="achievement-section" data-key="${esc(key)}" ${collapsed.has(key) ? "" : "open"}>
          <summary>${esc(label)} <small>${fields.length} 条</small></summary>
          ${achievementTable(fields, tools.selected, revealed)}
        </details>`;
          }).join("");
          return `<details data-key="${id}" ${expanded.has(id) ? "open" : ""}>
        ${gameSummary(id, title(id), summary[id], disabled, installed.has(id), capabilities[id])}
        ${body || '<p class="muted no-fields">此游戏没有可显示的成就。</p>'}
      </details>`;
        })
        .join("") ||
      `<div id="textEmpty">${icon("list-checks")}<h2>${filter ? "未找到符合筛选条件的成就" : "暂无成就记录"}</h2>
      <p>${filter ? "试试其他关键词或清空筛选条件。" : "从 Steam 拉取已安装的游戏，或输入游戏的 AppID。"}</p>
      ${filter ? button("resetAchievements", "rotate-ccw", "清空筛选") : button("emptyPull", "download", "拉取成就", "", false, disabled)}</div>`;
    tools.update();
    if (restore)
      Array.from(list.querySelectorAll("button,summary,[data-field]"))
        .find(
          (el) =>
            el.dataset.action === restore[0] &&
            el.dataset.id === restore[1] &&
            el.dataset.field === restore[2] &&
            el.closest("details")?.dataset.key === restore[3],
        )
        ?.focus({ preventScroll: true });
  }
  async function refresh() {
    if (root.hidden) return;
    const rev = ++revision;
    const keyword = $("#textQuery").value.trim().toLowerCase();
    const info = await call("achievementStatus");
    if (rev !== revision || root.hidden) return;
    const query = nameMatcher(keyword);
    const matchingGames = new Set();
    if (query) {
      for (const g of getState().rows)
        if (
          [
            g.original,
            g.choice?.name,
            g.englishName,
            ...(g.organization?.aliases ?? []),
          ].some(query)
        )
          matchingGames.add(g.id);
      for (const [id, g] of Object.entries(info.sync))
        if (query(g.chinese) || query(g.english)) matchingGames.add(id);
    }
    const data = await call("textList", {
      expanded: [...expanded],
      source: $("#achievementSource").value,
      filter: $("#achievementFilter").value,
      keyword,
      matchingGames: [...matchingGames],
      group,
    });
    if (rev !== revision || root.hidden) return;
    const statusPicker = $("#achievementFilter");
    const statusHash = JSON.stringify(data.statuses);
    if (
      (statusPicker.dataset.counts !== statusHash ||
        statusPicker.dataset.current !== statusPicker.value) &&
      statusPicker.getAttribute("aria-expanded") !== "true"
    ) {
      const focus = statusPicker === document.activeElement;
      const badges = new Map(
        Object.entries({ "": data.stats.recognized, ...data.statuses }),
      );
      $("#achievementStatusField").innerHTML = picker(
        'id="achievementFilter" aria-label="成就状态" popovertarget="pickerOptions"',
        states,
        statusPicker.value,
        badges,
      );
      const updated = $("#achievementFilter");
      updated.dataset.counts = statusHash;
      updated.dataset.current = updated.value;
      if (focus) updated.focus();
    }
    const field = $("#achievementSource");
    const hash = JSON.stringify(data.sourceCounts);
    if (
      (field.dataset.choices !== hash ||
        field.dataset.current !== field.value) &&
      field.getAttribute("aria-expanded") !== "true"
    ) {
      const focused = field === document.activeElement;
      const choices = Object.fromEntries([
        ["", "全部来源"],
        ...data.sources.map((n) => [n, n]),
      ]);
      const badges = new Map(data.sourceCounts);
      badges.set("", data.sources.length);
      $("#achievementSourceField").innerHTML = picker(
        'id="achievementSource" aria-label="成就来源" popovertarget="pickerOptions"',
        choices,
        field.value,
        badges,
      );
      $("#achievementSource").dataset.choices = hash;
      $("#achievementSource").dataset.current = $("#achievementSource").value;
      if (focused) $("#achievementSource").focus();
      if (field.value && !data.sources.includes(field.value)) return refresh();
    }
    rows = data.rows;
    summary = data.summary;
    status = info;
    stats = data.stats;
    counts = data.counts;
    capabilities = data.capabilities;
    render();
  }
  async function editor(r) {
    const { local, sources } = await call("achievementDetails", {
      ids: [r.id],
    });
    const choices = { "": "自动选择" };
    if (local?.translation)
      choices.local = "本地 · " + local.translation.slice(0, 64);
    if (local?.official)
      choices.official = "Steam 官方 · " + local.official.slice(0, 64);
    for (const l of sources)
      choices[l.id] = l.name + " · " + l.translation.slice(0, 64);
    modal(
      "编辑" + kinds[r.kind],
      `<p>${esc(r.original)}</p><label>翻译来源${picker('name="preferred"', choices, r.preferred ?? "")}</label><p>直接修改译文会保存为手动翻译。</p>
    <label>译文<textarea name="translation" rows="4" maxlength="24000">${esc(r.translation)}</textarea></label>
    <div class="actions"><label><input type="checkbox" name="locked" ${r.locked ? "checked" : ""}>锁定译文</label>
    <label><input type="checkbox" name="keep" ${r.keep ? "checked" : ""}>保留原文</label></div>`,
      "保存",
      async (v) => {
        if (v.locked && !v.translation.trim()) throw Error("请先填写译文");
        await call("textEdit", {
          items: [r],
          translation: v.translation,
          preferred: v.preferred,
          locked: !!v.locked,
          keep: !!v.keep,
          time: r.time,
        });
        return "成就已保存";
      },
    );
  }
  function pull(ids) {
    if (!ids)
      return modal(
        "拉取成就",
        '<label>游戏本体 AppID<input name="id" required pattern="[1-9][0-9]{0,9}" inputmode="numeric"></label>',
        "拉取",
        (v) => call("achievementStart", { mode: "sync", ids: [v.id] }),
      );
    if (ids === "installed" || ids.length > 1)
      return modal(
        "拉取成就",
        `<p>从 Steam 获取${ids === "installed" ? "全部本机已安装游戏" : "所选 " + ids.length + " 款游戏"}的英文和官方简中，包含 DLC 和隐藏成就。仅已允许后台汉化的已安装游戏可能产生 AI 费用。</p>`,
        "开始拉取",
        () =>
          call("achievementStart", {
            mode: "sync",
            ...(ids === "installed" ? { scope: "installed" } : { ids }),
          }),
      );
    return call("achievementStart", { mode: "sync", ids }).then((message) =>
      notice(message),
    );
  }
  async function translate(scope, id) {
    const auto = scope === "installed";
    const request = { mode: "ai", scope, ids: id ? [id] : undefined };
    const plan = await call("achievementPlan", request);
    if (!auto && !plan.count) throw Error("没有需要补译的字段");
    if (!auto && !plan.source) throw Error("请配置允许翻译成就的 AI 服务");
    const libs = getState().libs.filter(
      (l) =>
        l.platform === "ai" &&
        l.enabled &&
        l.configured &&
        !l.blocked &&
        (!l.textGroups || l.textGroups.includes("achievement")),
    );
    const service = auto
      ? "按优先级选择可用服务，当前为 " +
        esc(plan.name || "暂无可用服务，配置后将自动启用")
      : picker(
          'name="source"',
          Object.fromEntries(libs.map((l) => [l.id, l.name])),
          plan.source,
        );
    modal(
      auto
        ? "允许后台自动汉化成就"
        : id
          ? "AI 汉化当前游戏"
          : "AI 一键汉化所有成就",
      `<label>翻译来源 ${service}</label><p>${auto ? "仅限本机已安装的游戏，含以后新增的游戏和成就。" : id ? "当前游戏及其 DLC。" : "范围包括已手动拉取的未安装游戏。"}当前待译 ${plan.games} 款游戏、${plan.count} 条、${plan.chars} 字符。</p>
      <p>按游戏分批发送名称、AppID、成就原文和术语，包含隐藏成就。每批附带该游戏全部已汉化成就的原文及译文，现有参考共 ${plan.referenceChars} 字符。重复发送参考会增加费用，AI 服务可能按用量收费。</p>`,
      auto ? "确认开启" : "开始汉化",
      async (v) => {
        if (!auto)
          return call("achievementStart", { ...request, source: v.source });
        await call("set", { key: "autoTranslateAchievements", value: true });
        return "已允许后台自动汉化成就";
      },
    );
  }
  function filterChanged() {
    tools.reset();
    $("#achievementScroll").scrollTop = 0;
    run(refresh);
  }
  $("#achievementSort").onchange = (e) => {
    descending = ["latest", "count", "missing"].includes(e.target.value);
    if (status) render();
  };
  $("#achievementDirection").onclick = () => {
    descending = !descending;
    if (status) render();
  };
  for (const b of scopeButtons)
    b.onclick = () => {
      group = b.dataset.scope;
      filterChanged();
    };
  $("#achievementSourceField").onchange =
    $("#achievementStatusField").onchange =
    $("#textQuery").oninput =
      filterChanged;
  function resetFilters() {
    $("#textQuery").value = "";
    group = "all";
    for (const selector of ["#achievementSource", "#achievementFilter"]) {
      const field = $(selector);
      setPickerValue(
        field,
        field.nextElementSibling.content.querySelector('[value=""]'),
      );
    }
    filterChanged();
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-action]");
    if (!b) return;
    if (b.closest("summary")) e.preventDefault();
    e.stopPropagation();
    const { action, id } = b.dataset;
    run(async () => {
      if (action.startsWith("ach")) return tools.handle(action, id);
      switch (action) {
        case "pullInstalled":
          return pull("installed");
        case "resetAchievements":
          return resetFilters();
        case "emptyPull":
        case "pullId":
          return pull();
        case "pull":
          return pull([id]);
        case "translateAll":
          return translate("all");
        case "translate":
          return translate("game", id);
        case "edit":
          return editor(rows.find((r) => r.id === id));
        case "reveal":
          if (!revealed.delete(id)) revealed.add(id);
          return render();
        default:
          await call("achievementControl", { action });
          await refresh();
      }
    });
  });
  let updateTimer;
  chrome.storage.local.onChanged.addListener((changes) => {
    if (!changes.achievementTasks || root.hidden) return;
    clearTimeout(updateTimer);
    updateTimer = setTimeout(() => run(refresh), 80);
  });
  return { refresh, pull, authorize: () => translate("installed") };
}

import { calendars } from "../shared/ui/calendar.js";
import { notifications, modalForm } from "../shared/ui/feedback.js";
import {enhanceFields,inlineValidation} from "../shared/ui/fields.js";
import { textView,contentSettings,promptEditor } from "./texts.js";
import {
  $,
  escape as esc,
  icon,
  button,
  picker,
  setPickerValue,
  listGames,
  statusNames,
  settings,
  library,
  accessLabels,
  statsHTML,
  fillLogHTML,
  sourceHTML,
  repositoryHTML,
} from "./view.js";
import { mirrorEditor } from "./editors/mirror-editor.js";
import { aiFields, bindAiEditor, editAiPrompt } from "./editors/ai-editor.js";
import {
  exportBackup,
  restoreBackup,
  saveSingle,
  undoImport,
} from "./backup-dialog.js";
import { overview } from "../shared/transfer.js";
import { libraryDrag } from "./library-drag.js";
import { libraryMenu, showCache } from "./library-menu.js";
import { gameSelection } from "./game-selection.js";
import { gameWindow } from "./game-window.js";
import { sortGames, nextExpiry } from "./list-order.js";
import { gameMenu, selectionActions } from "./game-menu.js";
import { logView } from "./logs/log-view.js";
import { manualFill } from "./manual-fill.js";
import { editLinks } from "./editors/link-editor.js";
import { reviewNames } from "./editors/retranslate.js";
import { unifySeries, editGlossary } from "./editors/glossary-editor.js";
import { editTemplate, editReplacements } from "./editors/name-editor.js";
import { sourcePicker, fieldPickers } from "./source-picker.js";
import { providers, online, canQuery, providerPermission } from "../shared/model.js";

globalThis.steamScrollbars(document.head);
globalThis.steamTooltips($("#tooltip"));
inlineValidation();
const selected = new Set();
const syncPicker = sourcePicker(
  $("#rows"),
  $("#sourceOptions"),
  (id) => state.rows.find((r) => r.id === id),
  (id, library, smartKey) =>
    run(async () => {
      if (library) await call("selectSource", { id, library, smartKey });
      else await call("edit", { id, action: "auto" });
      await reload();
      $(`[data-source-game="${id}"]`)?.focus({ preventScroll: true });
    }),
);
const gameList = gameWindow($("#rows"), selected);
const selection = gameSelection(
  $("#rows"),
  gameList,
  selected,
  renderSelection,
  (name, id) => run(() => action(name, id)),
);
const syncGameMenu = gameMenu(
  $("#rows"),
  $("#gameMenu"),
  selected,
  () => state,
  (name, id, button) => run(() => action(name, id, button)),
);
const syncLibraryMenu = libraryMenu($("#libraries"), $("#libraryMenu"), () => state);
const sorting = libraryDrag($("#libraries"), async (ids) => {
  try {
    await call("reorder", { ids });
  } catch (e) {
    notice(e.message, true);
  } finally {
    await reload();
  }
});
let state,
  group = "all",
  visible = [],
  generation = 0;
const dialog = $("dialog"),
  form = $("#form");
const syncFields = fieldPickers($("#pickerOptions"), form);
dialog.addEventListener("close", () => {
  if (!dialog.open) {
    form.onsubmit = null;
    dialog.removeAttribute("aria-labelledby");
  }
  for (const input of form.querySelectorAll("input[type=password]"))
    input.value = "";
});
const report = (r) =>
  "成功 " +
  r.ok +
  " · 跳过 " +
  r.skipped +
  " · 失败 " +
  r.failed +
  (r.error ? "\n" + r.error : "");
async function call(type, data = {}) {
  const result = await chrome.runtime.sendMessage({ type, ...data });
  if (result.error) throw new Error(result.error);
  return result.data;
}
const notice = notifications(dialog, $("#notice"));
async function run(fn) {
  try {
    await fn();
  } catch (e) {
    notice(e.message, true);
  }
}
let expiryTimer;
const order = { key: "id", descending: false };
const sortFields = {
  id: "AppID",
  original: "原名",
  name: "译名",
  source: "翻译来源",
  status: "状态",
  addedAt: "添加时间",
  modifiedAt: "修改时间",
};
$("#sortDirection").insertAdjacentHTML(
  "beforebegin",
  picker('id="sortField" aria-label="排序依据" popovertarget="pickerOptions"', sortFields, order.key),
);
const sortField = $("#sortField");
function renderGames() {
  const restoreFocus = selection.beforeRender();
  const time = Date.now();
  visible = sortGames(listGames(state, group, time), order, statusNames);
  clearTimeout(expiryTimer);
  const added = $("#addedPeriod").value;
  const modified = $("#modifiedPeriod").value;
  const expiry = nextExpiry(state.rows, time, added, modified);
  if (selected.size && (group === "recent" || added || modified)) {
    const remaining = new Set(visible.map((row) => row.id));
    for (const id of selected) if (!remaining.has(id)) selected.delete(id);
  }
  if (Number.isFinite(expiry))
    expiryTimer = setTimeout(renderGames, expiry - time);
  for (const button of document.querySelectorAll("[data-sort]")) {
    const active = order.key === button.dataset.sort;
    button.ariaPressed = String(active);
    button.dataset.direction = active
      ? order.descending
        ? "desc"
        : "asc"
      : "";
    button.dataset.tip =
      button.textContent +
      (active ? (order.descending ? "（降序）" : "（升序）") : "");
  }
  $("thead [aria-sort]")?.removeAttribute("aria-sort");
  $('thead [aria-pressed="true"]')?.closest("th")
    .setAttribute("aria-sort", order.descending ? "descending" : "ascending");
  const direction = $("#sortDirection");
  direction.textContent = order.descending ? "↓ 降序" : "↑ 升序";
  direction.dataset.tip = order.descending ? "切换为升序" : "切换为降序";
  syncFields();
  gameList.reset(visible, order.key);
  restoreFocus();
  syncGameMenu();
  syncPicker();
  $("#empty").hidden = !!visible.length;
  $("#empty").innerHTML =
    icon("gamepad-2") +
    (state.rows.length
      ? "<h2>未找到符合筛选条件的条目</h2><p></p>" +
        ($("#activeFilters").hidden ? button("reset", "list-filter", "清空筛选") : "")
      : "<h2>暂无应用名称记录</h2><p>已启用的来源共收录 " +
        state.libs.filter((l) => l.enabled&&l.content!=="achievements").reduce((a, l) => a + l.count, 0) +
        " 条译名</p>" +
        button("showLibs", "library-big", "查看翻译源"));
  renderSelection();
}
function renderSelection() {
  const all = $("#all");
  all.disabled = !visible.length;
  all.checked = !!visible.length && visible.every((r) => selected.has(r.id));
  all.indeterminate = !all.checked && visible.some((r) => selected.has(r.id));
  $("#bulk").hidden = !selected.size;
  $("#bulk").innerHTML =
    "已选 " +
    selected.size +
    " 项 " +
    selectionActions(state)
      .map(([a, i, t, disabled]) => button(a, i, t, "", false, disabled))
      .join("");
}
let cooldownTimer;
function renderJob(job) {
  clearTimeout(cooldownTimer);
  if (!state) return;
  state.job = job;
  const active = job && job.done < job.total;
  const start = $("#fillAll");
  start.hidden = !!active;
  start.disabled =
    !canQuery(state) ||
    !state.rows.some((r) => ["missing", "pending", "error"].includes(r.status));
  const panel = $("#job");
  panel.hidden = !job;
  if (!job) return;
  if (!panel.children.length)
    panel.innerHTML = `<div><b></b><progress aria-label="汉化进度"></progress>
    <span></span><small class="bad"></small></div>
    ${button("pause", "pause", "暂停")}${button("resume", "play", "继续")}${button("retry", "refresh-cw", "仅重试失败项")}${button("dismiss", "x", "关闭", "", true)}
    <details open aria-live="off"><summary>进度日志</summary><p></p><ol id="fillLog"></ol></details>`;
  const label = !active
    ? "汉化完成"
    : job.draining
      ? "当前批次结束后暂停"
      : job.paused
        ? "已暂停"
        : "正在汉化";
  panel.querySelector("b").textContent =
    `${label}（${job.done} / ${job.total}）`;
  const bar = panel.querySelector("progress");
  bar.dataset.state = job.error || (!active && job.failed) ? "error" : job.paused || job.draining ? "paused" : active ? "active" : "done";
  bar.max = job.total;
  bar.value = job.done;
  panel.querySelector("span").textContent =
    `成功 ${job.ok}　未找到译名 ${job.empty}　失败 ${job.failed}　跳过 ${job.skipped}`;
  const log = job.log ?? [];
  panel.querySelector("summary").textContent =
    job.done > log.length ? `进度日志（最近 ${log.length} 条）` : "进度日志";
  panel.querySelector("p").textContent = job.current.length
    ? "当前批次：" + job.current.join("、")
    : "";
  $("#fillLog").innerHTML = fillLogHTML(log);
  const pause = panel.querySelector("[data-action=pause]"),
    resume = panel.querySelector("[data-action=resume]"),
    dismiss = panel.querySelector("[data-action=dismiss]");
  pause.hidden = !active || job.paused;
  resume.hidden = !active || !job.paused;
  const retry = panel.querySelector("[data-action=retry]");
  retry.hidden = active || !job.retryCount;
  function updateWait() {
    const seconds =
      job.cooldown && Math.ceil((job.cooldown.until - Date.now()) / 1000);
    const waiting =
      seconds > 0 && canQuery(state) && (!retry.hidden || !resume.hidden);
    panel.querySelector("small").textContent = waiting
      ? `来源已暂停，${seconds} 秒后可重试\n${job.cooldown.reason}`
      : job.error || "";
    resume.disabled = retry.disabled =
      job.draining || !canQuery(state) || waiting;
    if (waiting) cooldownTimer = setTimeout(updateWait, 1000);
  }
  updateWait();
  dismiss.hidden = active && !job.paused;
  dismiss.disabled = job.draining;
  dismiss.dataset.tip = active ? "结束任务" : "关闭";
  dismiss.setAttribute("aria-label", dismiss.dataset.tip);
}
const modal = modalForm({ dialog, form, run, notice, reload });
const contents=textView({call,modal,run,notice,getState:()=>state,saveExport,saveSingle,action,editLib,backup:()=>exportBackup(modal,"texts")});
let logsPage;
function tab(key) {
  if (key==="games" || key==="texts") $("#translationNav").open=true;
  for (const node of document.querySelectorAll("main section"))
    node.hidden = node.id !== key;
  for (const b of document.querySelectorAll("[data-tab]")) {
    const active = b.dataset.tab === key;
    b.classList.toggle("active", active);
    if (active) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  if (key === "logs") {
    logsPage ??= logView($("#logs"), call);
    logsPage.refresh();
  } else if (logsPage) {
    logsPage.dispose();
    logsPage = null;
  }
}
async function reload() {
  const g = ++generation;
  const data = await call("snapshot");
  if (g !== generation) return;
  state = data;
  renderJob(data.job);
  if (selected.size) {
    const available = new Set(data.rows.map((row) => row.id));
    for (const id of selected) if (!available.has(id)) selected.delete(id);
  }
  const expanded = $("#stats details")?.open;
  $("#stats").innerHTML = statsHTML(data.rows);
  if (expanded && $("#stats details")) $("#stats details").open = true;
  $("#offline").checked = data.prefs.offline;
  if (!$("#settings .picker[aria-expanded=true], #settings .ui-stepper:focus-within")) {
    $("#settings").innerHTML = settings(data.prefs, contentSettings(data.prefs));
    enhanceFields($("#settings"));
  }
  if (!sorting()) {
    const openLibraries = new Set(Array.from(
      document.querySelectorAll("#libraries [data-library]:has(details[open])"),
      (el) => el.dataset.library,
    ));
    $("#libraries").innerHTML = data.libs
      .map((l) => library(l, data.prefs.offline, openLibraries.has(l.id))).join("") ||
      "<p>暂无翻译源</p>";
    syncLibraryMenu();
  }
  renderGames();
  await contents.refresh();
}
function confirmRemoval(title, body, submit, handler) {
  modal(title, body, submit, handler);
  form.querySelector("footer .primary").classList.add("danger");
}
function gameEditorInfo(row) {
  const { id, mode, choice } = row;
  const locked = mode === "locked";
  const actions = locked
    ? button("unlock", "lock-keyhole-open", "解锁", id)
    : (choice ? button("lock", "lock-keyhole", "锁定当前译名", id) : "") +
      (mode === "auto" ? "" : button("auto", "rotate-ccw", "恢复自动选择", id));
  return `<div class="actions edit-tools">
    ${button("organize", "list-filter", "别名与排序", id, true)}
    ${button("history", "book-open", "修改历史", id, true)}
  </div>
  <div class="edit-game">
    <div class="edit-meta"><span>AppID ${id}</span><div class="actions">${actions}</div></div>
    <p>${esc(row.original || "暂无原名")}</p>
    <small>添加时间：${new Date(row.addedAt).toLocaleString()}<br>修改时间：${new Date(row.modifiedAt).toLocaleString()}</small>
    ${locked ? `<p class="edit-locked">${icon("lock-keyhole")}<span class="tag locked">已锁定</span> ${esc(choice.name)}</p>` : ""}
  </div>`;
}
function editGame(row) {
  modal(
    row ? "编辑译名" : "添加译名",
    (row
      ? gameEditorInfo(row)
      : '<label>AppID<input required name="appid" pattern="[1-9][0-9]{0,9}" inputmode="numeric"></label>') +
      `<label>手动译名<input name="name" ${row ? "autofocus" : ""} required maxlength="512" value="${esc(row?.manualName ?? row?.choice?.name)}"></label>`,
    "保存到词典",
    async (v) => {
      await call("edit", {
        id: row?.id || v.appid,
        name: v.name,
        action: "manual",
      });
      return row?.mode === "locked"
        ? "词条已保存，当前译名仍锁定"
        : "已保存手动译名";
    },
    row?.manualName
      ? button("clearManualName", "trash-2", "清除手动译名", row.id)
      : "",
  );
}
async function permission(id, endpoint) {
  const origin = providerPermission(id, endpoint);
  if (origin && !(await chrome.permissions.request({ origins: [origin] })))
    throw new Error("未获得该来源的访问权限");
}
async function editLib(
  lib = {},
  type = lib.platform ?? "github",
  draftName = "",
) {
  const info = providers[type];
  const local = type === "local";
  const remote = !info && !local;
  const types = {
    github: "GitHub 仓库",
    gitee: "Gitee 仓库",
    local: "本地词典",
    ...Object.fromEntries(
      Object.entries(providers).map(([id, provider]) => [id, provider.name]),
    ),
  };
  const initialName = lib.name ?? (draftName || info?.name || "");
  const defaults = {
    name: initialName,
    branch: "main",
    path: lib.content==="achievements"?"achievements.json":"names.json",
    endpoint: info?.origin,
    field: "data.name",
    cacheDays: 7,
    threshold: 85,
  };
  const field = (label, key, placeholder = "", attrs = "") =>
    `<label>${label}<input name="${key}" ${attrs} required placeholder="${esc(placeholder)}" value="${esc(lib[key] ?? defaults[key])}"></label>`;
  const secret = (key, label) =>
    `<label>${label}<input name="${key}" type="password" autocomplete="new-password" placeholder="${lib.configured ? "留空以保留现有凭据" : ""}"></label>`;
  const selector =
    lib.id && !remote
      ? `<label>来源类型<input disabled value="${esc(types[type])}"></label>`
      : `<label>来源类型${picker('name="platform"', lib.id ? { github: types.github, gitee: types.gitee } : types, type)}</label>`;
  const contentField=remote||local?lib.id
    ? `<p>词典类型 · ${lib.content==="achievements"?"成就":"应用名称"}</p>`
    : `<label>词典类型${picker('name="content"',{names:"应用名称",achievements:"成就"},lib.content??"names")}</label>`:"";
  let fields = "";
  if (remote) {
    fields =
      field("仓库", "repository", "owner/repo") +
      field("分支", "branch") +
      field("文件路径", "path") +
      `<label>访问模式${picker('name="access"', accessLabels, lib.access)}</label>
      <label hidden>Token<input type="password" name="token" autocomplete="new-password" disabled></label>
      <label class="record wide" hidden><input type="checkbox" name="autoPush" disabled ${lib.autoPushSince ? "checked" : ""}><span>自动推送到 GitHub（每 5 分钟）<small>公开仓库中的译文和成就原文对所有人可见，包括隐藏成就。</small></span></label>
      <div id="mirrorEditor"></div>`;
  } else if (local) {
    const names = lib.id ? await call("localNames", { id: lib.id }) : {};
    fields = `<label class="wide"><span id="dictionaryLabel">词典内容（AppID 与译名）</span><textarea name="names" rows="12" required spellcheck="false" placeholder='{"220": "半条命2"}'>${lib.id ? esc(JSON.stringify(names, null, 2)) : ""}</textarea></label>`;
  } else {
    if (type === "ai") {
      fields += aiFields(lib, field, secret, state.prefs.aiPrompt);
    } else if (type === "json") {
      fields +=
        field(
          "请求地址（GET，支持 {appid} 和 {name}）",
          "endpoint",
          "https://example.org/games/{appid}",
          'type="url"',
        ) + field("译名字段路径", "field", "data.name");
    } else if (info.origin) {
      fields += field("接口基础地址", "endpoint", info.origin, 'type="url"');
    }
    if (type === "heybox")
      fields += `<label>查询方式${picker('name="lookupMode"', { auto: "优先查询 JSON 接口，未获取译名时读取分享页", json: "仅 JSON 接口", html: "仅分享页" }, lib.lookupMode)}</label>`;
    if (type === "mymemory")
      fields += field(
        "匹配度下限（%，不含该值）",
        "threshold",
        "",
        "type=number min=0 max=100",
      );
    if (type === "igdb") fields += secret("clientId", "Twitch Client ID");
    if (type !== "ai" && (info.secret || info.optionalSecret))
      fields += secret("key", info.secret ?? info.optionalSecret);
    fields += field("缓存天数", "cacheDays", "", "type=number min=1 max=365");
    if (lib.configured)
      fields +=
        '<label class="record"><input name="clearKey" type="checkbox">清除凭据并停用</label>';
  }
  let readMirrors;
  const value = (v) => {
    const data = {
      ...v,
      ...(lib.id&&lib.content?{content:lib.content}:{}),
      id: lib.id,
      platform: v.platform ?? type,
      enabled: lib.id === "manual" || (!!v.enabled && !v.clearKey),
      clearKey: !!v.clearKey,
    };
    if (type === "ai") {
      data.useGlobalPrompt = !!v.useGlobalPrompt;
      data.textGroups = new FormData(form).getAll("aiGroup");
      delete data.aiGroup;
    }
    if (remote) {
      data.mirrors = readMirrors();
      data.autoPush = !!v.autoPush && data.enabled;
    }
    if (local) {
      try {
        data.names = JSON.parse(v.names);
      } catch {
        throw new Error("词典内容须为有效的 JSON 对象");
      }
    }
    return data;
  };
  modal(
    lib.id === "manual" ? "编辑手动指定词典" : lib.id ? "编辑来源" : "添加来源",
    lib.id === "manual"
      ? fields
      : `<div class="source-head">${selector}${field("名称", "name", "来源名称", 'maxlength="512"')}</div>` +
          contentField + fields +
          `<label class="record wide"><input type="checkbox" name="enabled" ${(lib.enabled ?? true) ? "checked" : ""}>启用来源</label>`,
    "保存",
    async (v) => {
      const data = value(v);
      if (info && data.enabled) await permission(type, data.endpoint);
      const result = await call("save", { lib: data });
      return result.error
        ? "来源配置已保存，但同步失败，" + result.error
        : "来源配置已保存";
    },
    remote
      ? button("test", "globe", "测试连接", "", false, state.prefs.offline)
      : "",
  );
  const dictionaryType=form.elements.namedItem("content");
  const content=()=>dictionaryType?.value??lib.content??"names";
  function updateContent(){
    const achievements=content()==="achievements";
    if(remote){
      const path=form.elements.path;
      if(["names.json","achievements.json"].includes(path.value))path.value=achievements?"achievements.json":"names.json";
      path.dispatchEvent(new Event("input"));
    }else if(local){
      $("#dictionaryLabel").textContent=achievements?"成就词典 entries（建议通过导入添加词条）":"词典内容（AppID 与译名）";
      form.elements.names.placeholder=achievements?"{}":'{"220":"半条命2"}';
      if(!lib.id&&achievements&&!form.elements.names.value)form.elements.names.value="{}";
    }
  }
  if(dictionaryType)dictionaryType.onchange=updateContent;
  if(local)updateContent();
  if (!lib.id)
    form.elements.platform.onchange = (event) => {
      const name = form.elements.namedItem("name").value;
      run(() =>
        editLib({content:content()}, event.target.value, name === info?.name ? "" : name),
      );
    };
  if (info) {
    const { endpoint, key } = form.elements;
    if (type === "ai")
      bindAiEditor(form, lib, state.prefs.offline, permission, call);
    if (endpoint && key)
      endpoint.oninput = () => {
        key.value = "";
        key.placeholder =
          lib.configured && endpoint.value === (lib.endpoint ?? info.origin)
            ? "留空以保留现有凭据"
            : "当前接口的凭据";
      };
  }
  if (!remote) return;
  const test = form.querySelector("[data-action=test]");
  readMirrors = mirrorEditor(
    $("#mirrorEditor"),
    lib,
    state.prefs.offline,
    async (m) => call("test", { lib: {...m,content:content()}, parentId: lib.id }),
  );
  const { access, platform, repository, token, autoPush, branch, path } =
    form.elements;
  function pushChoice() {
    const eligible =
      access.value === "auth_write" && platform.value === "github";
    autoPush.parentElement.hidden = autoPush.disabled = !eligible;
    if (
      !eligible ||
      repository.value !== lib.repository ||
      branch.value !== lib.branch ||
      path.value !== lib.path
    )
      autoPush.checked = false;
  }
  branch.oninput = path.oninput = pushChoice;
  function auth() {
    pushChoice();
    const active = access.value !== "public_read";
    const reuse =
      lib.access?.startsWith("auth_") &&
      platform.value === lib.platform &&
      repository.value === lib.repository;
    token.parentElement.hidden = !active;
    token.disabled = !active;
    token.required = active && !reuse;
    token.placeholder = reuse ? "留空以保留现有令牌" : "当前仓库的访问令牌";
    token.value = "";
  }
  access.onchange = repository.oninput = auth;
  if (lib.id) platform.onchange = auth;
  auth();
  if (test)
    test.onclick = () =>
      run(async () => {
        if (!form.reportValidity()) return;
        test.disabled = true;
        try {
          const count = await call("test", {
            lib: value(Object.fromEntries(new FormData(form))),
          });
          notice("成功读取 " + count + (content()==="achievements"?" 条成就译文":" 条译名"));
        } finally {
          test.disabled = false;
        }
      });
}
async function previewPush(lib) {
  const { id } = lib;
  const data = await call("preview", { id });
  if (lib.revision !== data.revision)
    throw new Error("仓库配置已变更，请刷新页面后重试。");
  if (!data.rows.length) {
    notice(lib.content==="achievements"?"暂无待推送的成就译文":"暂无待推送的译名");
    return;
  }
  const changes = data.rows
    .map(
      (row, i) => lib.content==="achievements"?`<label class="diff-row">
      <input type="checkbox" value="${i}" name="change" aria-label="选择成就 ${i+1}">
      <span><small>AppID ${esc(row.appId)} · ${row.kind==="achievement.name"?"名称":"描述"} · ${row.hidden?"隐藏成就":esc(row.original)}</small>${row.hidden?"已遮盖":esc(row.before)||"新增"}</span>
      ${icon("chevron-right")}<strong>${row.hidden?"已遮盖":esc(row.name)}</strong></label>`:`<label class="diff-row">
    <input type="checkbox" value="${i}" name="change" aria-label="选择 ${row.id}">
    <span><small>AppID ${row.id}（${esc(state.libs.find((l) => l.id === row.source)?.name ?? "手动")}）</small>${esc(row.before) || "新增"}</span>
    ${icon("chevron-right")}<strong>${esc(row.name)}</strong></label>`,
    )
    .join("");
  modal(
    lib.content==="achievements"?"推送成就译文":"推送译名",
    `<p>${repositoryHTML(lib)}<br><small>提交版本：<code>${esc(data.sha.slice(0, 8))}</code></small></p>
    ${lib.content==="achievements"?"<p>将提交所选成就的原文与译文，包括选中的隐藏成就。公开仓库的历史记录对所有人可见。</p>":""}
    <label class="record"><input type="checkbox" name="selectAll">全选（${data.rows.length}）</label>
    <div class="diff-list">${changes}</div>`,
    "确认推送",
    async () => {
      const selected = [...form.querySelectorAll("[name=change]:checked")].map(
        (c) => data.rows[c.value],
      );
      const count = await call("push", {
        id,
        selected,
        sha: data.sha,
        revision: data.revision,
      });
      return "已推送 " + count + (lib.content==="achievements"?" 条成就译文":" 条译名");
    },
  );
  const submit = form.querySelector(".primary");
  const all = form.querySelector("[name=selectAll]");
  const boxes = form.querySelectorAll("[name=change]");
  const update = () => {
    const count = form.querySelectorAll("[name=change]:checked").length;
    all.checked = count === boxes.length;
    all.indeterminate = count > 0 && !all.checked;
    submit.disabled = !count;
    submit.textContent = "确认推送（" + count + "）";
  };
  all.onchange = () => {
    for (const box of boxes) box.checked = all.checked;
    update();
  };
  form.querySelector(".diff-list").onchange = update;
  update();
}
async function saveExport(data) {
  if (!window.showSaveFilePicker)
    throw new Error("当前环境不支持选择保存位置，无法导出文件。");
  let type = data.achievements?"exportAchievements":"export";
  let suggestedName = data.delta ? "steam-zh-changes.json" : "steam-zh.json";
  if(data.achievements)suggestedName=data.delta?"achievement-changes.json":"achievements.json";
  if (data.id) {
    type = "exportLibrary";
    const lib = state.libs.find((l) => l.id === data.id);
    if (!lib) throw new Error("翻译源不存在");
    const name = lib.name
      .replace(/\.json$/i, "")
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_");
    suggestedName = `steam-zh-${name.slice(0, 60)}.json`;
  }
  let handle;
  try {
    handle = await window.showSaveFilePicker({
      suggestedName,
      types: [
        { description: "JSON 文件", accept: { "application/json": [".json"] } },
      ],
    });
  } catch (error) {
    if (error.name === "AbortError") return "已取消导出";
    throw error;
  }
  const result = await call(type, data);
  const file = result.entries ? { 概览: overview(result), ...result } : result;
  const content = JSON.stringify(file, null, 2);
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
  return "已导出 " + Object.keys(file.entries).length + (file.format==="steam-zh-achievements"?" 条成就译文":" 条译名");
}
async function previewPull(lib) {
  const { id } = lib;
  const data = await call("previewPull", { id });
  const changes = data.rows
    .map(
      (
        r,
      ) => lib.content==="achievements"?`<div class="pull-row"><span><small>${esc(r.kind)} · AppID ${esc(r.appId)} · ${r.hidden?"隐藏成就":esc(r.original)}</small>${r.hidden?"已遮盖":esc(r.before)||"无"}</span>
      ${icon("chevron-right")}<strong>${r.hidden?"已遮盖":esc(r.after)||"无"}</strong>
      ${r.conflict?'<small class="bad">保留当前个人规则或官方译文</small>':""}</div>`:`<div class="pull-row"><span><small><span class="tag">${r.kind}</span> AppID ${r.id}</small>${esc(r.before) || "无"}</span>
    ${icon("chevron-right")}<strong>${esc(r.after) || "无"}</strong>
    ${r.conflict ? `<small class="bad">发生冲突，将保留个人规则「${esc(r.conflict)}」</small>` : ""}</div>`,
    )
    .join("");
  modal(
    "拉取预览",
    `<p><b>${esc(lib.name)}</b><br>${repositoryHTML(lib)}</p>
    <p>读取来源：${sourceHTML(lib, data.activeSource)}</p>
    <small class="bad">${esc(data.sourceErrors.join(" / "))}</small>
    <div class="diff-list">${changes || "译名未发生变更"}</div>`,
    "确认同步",
    async () => {
      const count = await call("applyPull", { id, key: data.key });
      return "同步完成，共 " + count + (lib.content==="achievements"?" 条成就译文":" 条译名");
    },
  );
}
async function showHistory(row) {
  const records = await call("history", { id: row.id });
  if (!records.length) return notice("暂无修改记录");
  const label = (v) =>
    v?.mode === "source"
      ? "指定来源：" +
        (v.library === "smart" ? `智能推荐（AppID ${esc(v.smartKey.split(":")[0])}）`
          : esc(state.libs.find((l) => l.id === v.library)?.name ?? "已移除"))
      : v?.mode === "locked" || v?.mode === "manual"
        ? `<span class="tag locked">已锁定</span> ${esc(v.name)}`
        : v?.mode === "original"
          ? "保留原名"
          : "自动选择";
  const describe = (r, key) =>
    label(r[key]) +
    (Object.hasOwn(r, key + "Manual")
      ? `<small>手动指定：${esc(r[key + "Manual"]?.name ?? "空")}</small>`
      : "") +
    (r.afterAI ? `<small>AI 缓存：${esc(r[key + "AI"]?.name ?? "空")}</small>` : "");
  const items = records
    .map(
      (
        r,
      ) => `<label class="record"><input type="radio" required name="history" value="${r.key}">
    <span class="history-change"><small>${new Date(r.time).toLocaleString()}</small>
      <span>${describe(r, "before")}</span>${icon("chevron-right")}<span>${describe(r, "after")}</span></span></label>`,
    )
    .join("");
  modal(
    "修改历史",
    `<p>${esc(row.original)}（AppID ${row.id}）</p><div class="diff-list">${items}</div>`,
    "恢复至所选修改前",
    async (v) => {
      await call("undo", { id: row.id, key: v.history });
      return "个人规则已恢复";
    },
  );
}
async function showBackups() {
  const copies = await call("backups");
  if (!copies.length) return notice("暂无自动备份");
  const items = copies
    .map(
      (
        x,
      ) => `<label class="record"><input type="radio" required name="backup" value="${x.id}">
    <span>${esc(x.label)}<small>${new Date(x.time).toLocaleString()}　${x.count} 条 · ${x.libs} 个翻译源</small></span></label>`,
    )
    .join("");
  modal(
    "恢复备份",
    `<div class="diff-list">${items}</div><p>系统将先备份当前数据，再使用所选备份覆盖对应的本地记录。</p>`,
    "确认恢复",
    async (v) => {
      await call("restore", { id: v.backup });
      selected.clear();
      return "备份已恢复";
    },
  );
}
function reset() {
  selection.reset();
  selected.clear();
  $("#games .scroll").scrollTop = 0;
  renderGames();
}
function clearAdvanced() {
  for (const input of document.querySelectorAll("#advancedSearch input"))
    input.value = "";
}
async function action(a, id, b) {
  const row = state.rows.find((r) => r.id === id),
    lib = state.libs.find((l) => l.id === id);
  switch (a) {
    case "pullAchievements":return contents.pull(id?[id]:[...selected]);
    case "textPrompts":
      return promptEditor(state.prefs,modal,call);
    case "editAiPrompt":
      return editAiPrompt(state.prefs, modal, call);
    case "glossary":
      return editGlossary(state.glossary, modal, call);
    case "unify":
      return unifySeries(state, modal, call);
    case "startRetranslation": {
      const source = state.libs.find((l) => l.id === b.dataset.library);
      if (!source?.canRetranslate || (source.revision ?? "") !== b.dataset.revision)
        throw new Error("AI 来源已变化，请重新选择");
      const ids = id ? [id] : [...selected];
      const items = await call("previewRetranslation", { ids, library: source.id, revision: source.revision });
      if (!$("#games").hidden && !$("#nameReview"))
        reviewNames({call, notice, reload, source, items, getState: () => state});
      return;
    }
    case "openLink":
      return chrome.tabs.create({ url: b.dataset.url });
    case "copyName":
    case "copyOriginal":
    case "copyId":
    case "copyLink": {
      const value = {
        copyName: row.choice?.name,
        copyOriginal: row.original,
        copyId: id,
        copyLink: `https://store.steampowered.com/app/${id}/`,
      }[a];
      await navigator.clipboard.writeText(value);
      return notice("已复制到剪贴板");
    }
    case "source":
      await call("selectSource", { id, library: b.dataset.library, smartKey: b.dataset.smartKey });
      break;
    case "selectAll":
      selection.reset();
      for (const r of visible) selected.add(r.id);
      return renderGames();
    case "toggleRow":
      selection.reset();
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      return renderGames();
    case "manualFill": {
      const ids = id ? new Set([id]) : selected;
      const rows = state.rows.filter((r) => ids.has(r.id));
      return manualFill(rows, modal, call, () => {
        if (!id) selected.clear();
      }, state);
    }
    case "start":
    case "compare":
    case "fill":
    case "pause":
    case "resume":
    case "retry":
    case "dismiss":
      b.disabled = true;
      try {
        const job = await call(
          "fillAll",
          a === "fill" || a === "compare"
            ? {
                action: a === "fill" ? "start" : "compare",
                ids: id ? [id] : [...selected],
              }
            : { action: a },
        );
        if ((a === "fill" || a === "compare") && !id) selected.clear();
        renderJob(job);
      } finally {
        b.disabled = false;
        await reload();
      }
      return;
    case "probe":
      b.disabled = true;
      try {
        const name = await call("testProvider", { id });
        notice(
          name
            ? `测试成功，返回译名「${name}」`
            : "连接成功，未查询到测试游戏的译文。",
        );
      } finally {
        await reload();
      }
      return;
    case "close":
      return dialog.close();
    case "history":
      return showHistory(row);
    case "logs": {
      form.innerHTML = '<div id="gameLogs"></div><p id="feedback" hidden></p>';
      form.onsubmit = (e) => e.preventDefault();
      const viewer = logView($("#gameLogs"), call, row);
      dialog.addEventListener("close", viewer.dispose, { once: true });
      dialog.showModal();
      viewer.refresh();
      return;
    }
    case "organize":
      return modal(
        "别名与排序",
        `<p>${esc(row.original || row.choice?.name)}（AppID ${row.id}）</p>
        <label>个人别名（以逗号分隔）<input name="aliases" value="${esc(row.organization?.aliases.join("，"))}"></label>
        <label>排序名<input name="sortName" maxlength="512" placeholder="${esc(row.choice?.name || "Steam 默认排序")}" value="${esc(row.organization?.sortName)}"></label>`,
        "保存",
        async (v) => {
          const aliases = v.aliases
            .split(/[,，]/)
            .map((a) => a.trim())
            .filter(Boolean);
          await call("organize", {
            id,
            value: { aliases, sortName: v.sortName },
          });
          return "别名与排序设置已保存";
        },
      );
    case "achRestore":
    case "achUndo":
      dialog.close();
      return action(a==="achRestore"?"backups":"undoImport");
    case "backups":
      return showBackups();
    case "editLinks":
      return editLinks(state.gameLinks, modal, call);
    case "editTemplate":
      return editTemplate(state.prefs, modal, call);
    case "editReplacements":
      return editReplacements(state.prefs, modal, call);
    case "saveBackup":
      return exportBackup(modal);
    case "undoImport":
      return undoImport(confirmRemoval, reset);
    case "import":
    case "importLibraries":
    case "loadPrefs":
    case "loadBackup":
      return $("#backupFile").click();
    case "savePrefs":
      return notice(await saveSingle("settings"));
    case "new":
    case "edit":
      return editGame(row);
    case "add":
    case "config":
      return editLib(lib);
    case "showLibs":
      return tab("libs");
    case "reset":
      $("#keyword").value = "";
      $("#ignoreUnowned").checked = false;
      clearAdvanced();
      for (const input of document.querySelectorAll(".time-filter input"))
        input.value = "";
      for (const field of document.querySelectorAll("#gameFilters .picker"))
        field.value = "";
      group = "all";
      return reset();
    case "clear":
      selection.reset();
      selected.clear();
      return renderGames();
    case "exportLibraries":
      return notice(await saveSingle("libraries"));
    case "importLibrary": {
      const input = $("#libraryFile");
      input.dataset.target = id ?? "";
      return input.click();
    }
    case "exportLibrary":
      return notice(await saveExport({ id }));
    case "viewCache":
      return showCache(dialog, form, lib, await call("libraryCache", { id }));
    case "copyLibrary":
    case "generateLocal":
      await call(a, { id, revision: lib.revision });
      notice(a === "copyLibrary"
        ? "已在下方创建停用的副本，未复制缓存或凭据"
        : "已在下方生成本地词典，默认停用");
      break;
    case "clearCache":
      return confirmRemoval(
        "清空缓存",
        `<p>清空「${esc(lib.name)}」的 ${lib.cacheCount ?? lib.count} 条${online(lib) ? "缓存记录" : "本地快照记录"}？</p>
         <p>来源配置和已锁定的译名会保留。下次${online(lib) ? "查询" : "同步"}时会重新获取数据。</p>`,
        "清空缓存",
        async () => {
          await call(a, { id, revision: lib.revision });
          return "缓存已清空";
        },
      );
    case "convertLocal":
      return confirmRemoval(
        "转为本地词典",
        `<p>将「${esc(lib.name)}」的 ${lib.count} 条译名转为本地词典？名称、位置和${lib.enabled ? "启用" : "停用"}状态保持不变。</p>
         <p>原来源的配置和凭据将被移除。若要保留原来源，请选择“生成本地词典”。</p>`,
        "转为本地词典",
        async () => {
          await call(a, { id, revision: lib.revision });
          return "已转为本地词典";
        },
      );
    case "export":
      return modal(
        "导出 JSON",
        `<label>导出范围${picker('name="scope"', { all: "全部生效译名", delta: "本地汉化增量", games: "游戏记录（含规则和历史）" })}</label>`,
        "选择保存位置",
        (v) =>
          v.scope === "games"
            ? saveSingle("games")
            : saveExport({ delta: v.scope === "delta" }),
      );
    case "download":
      return notice(await saveExport({ ids: id ? [id] : [...selected] }));
    case "clearManualName":
      await call("edit", { id, action: a });
      if (dialog.open) dialog.close();
      notice(
        row.mode === "locked"
          ? "已清除手动译名，当前译名仍锁定"
          : "已清除手动译名",
      );
      break;
    case "auto":
      await call("edit", { id, action: "auto" });
      dialog.close();
      break;
    case "deleteGames": {
      const ids = id ? [id] : [...selected];
      const target = id
        ? `「${esc(row.original || row.choice?.name || id)}」（AppID ${id}）`
        : `所选 ${ids.length} 条`;
      return confirmRemoval(
        "删除本地记录",
        `<p>是否删除${target}的本地记录？</p>
         <p>系统将在删除前自动备份。删除范围包括个人规则、别名、排序名、修改历史、汉化增量和在线缓存。</p>
         <p>此操作不影响 Steam 游戏及翻译源内容。再次识别时，系统将重新登记相关游戏。</p>`,
        "确认删除",
        async () => {
          await call("deleteGames", { ids });
          for (const key of ids) selected.delete(key);
          return `已删除 ${ids.length} 条本地记录`;
        },
      );
    }
    case "clearManual":
      return confirmRemoval(
        "清空手动指定词典",
        `<p>确认清空全部 ${lib.count} 条手动翻译？已锁定的译名将保留。</p>`,
        "清空",
        async () => {
          await call("save", {
            lib: { id: "manual", platform: "local", enabled: true, names: {} },
          });
          return "手动指定词典已清空";
        },
      );
    case "delete":
      return confirmRemoval(
        "删除来源",
        `<p>是否删除来源「${esc(lib.name)}」及其 ${lib.count} 条本地记录？</p>`,
        "删除",
        async () => {
          await call("remove", { lib });
          return "来源已删除";
        },
      );
    case "sync":
      b.disabled = true;
      try {
        await previewPull(lib);
      } finally {
        b.disabled = false;
      }
      return;
    case "preview":
      b.disabled = true;
      try {
        await previewPush(lib);
      } finally {
        b.disabled = false;
      }
      return;
    case "lock":
    case "unlock":
    case "original":
    case "refresh": {
      if (dialog.open) dialog.close();
      const ids = id ? [id] : [...selected];
      if (!id) $("#bulk").hidden = true;
      notice("正在处理 " + ids.length + " 项");
      const result = await call("batch", { ids, action: a });
      notice(report(result), !!result.failed);
      if (!id) selected.clear();
      break;
    }
  }
  await reload();
}
function sortBy(field) {
  order.descending = field === order.key
    ? !order.descending
    : field === "addedAt" || field === "modifiedAt";
  order.key = field;
  if (sortField.value !== field)
    setPickerValue(
      sortField,
      sortField.nextElementSibling.content.querySelector(`[value="${field}"]`),
    );
  selection.reset();
  $("#games .scroll").scrollTop = 0;
  renderGames();
}
$("#importMenu").addEventListener("toggle", (e) => {
  if (e.newState !== "open") return;
  const menu = e.target;
  const rect = $("#importMenuButton").getBoundingClientRect();
  menu.style.left = Math.min(rect.left, innerWidth - menu.offsetWidth - 8) + "px";
  menu.style.top = Math.min(rect.bottom + 4, innerHeight - menu.offsetHeight - 8) + "px";
  menu.querySelector("button").focus();
});
sortField.onchange = () => sortBy(sortField.value);
$("#sortDirection").onclick = () => sortBy(order.key);
$("#activeFilters").onclick = (e) => {
  const chip = e.target.closest("[data-remove-filter]");
  if (!chip) return;
  const field = $("#" + chip.dataset.removeFilter);
  if (field.type === "checkbox") field.checked = false;
  else if (chip.value) field.value = field.value.split(",").filter((v) => v !== chip.value).join(",");
  else field.value = "";
  field.dispatchEvent(new Event("input", { bubbles: true }));
  ($("#activeFilters button") || $("#keyword")).focus({ preventScroll: true });
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !state) return;
  const { tab: key, group: status, action: a, id } = b.dataset;
  if (b.dataset.sort) return sortBy(b.dataset.sort);
  if (b.closest("#importMenu")) $("#importMenu").hidePopover();
  if (key) {
    tab(key);
    if (key !== "logs") run(reload);
  }
  if (status) {
    group = status;
    if (status === "unowned") $("#ignoreUnowned").checked = false;
    reset();
  }
  if (a && a !== "test") run(() => action(a, id, b));
});
document.addEventListener("change", (e) =>
  run(async () => {
    const el = e.target,
      { pref, row, lib } = el.dataset;
    if(pref==="autoTranslateAchievements"&&el.checked){el.checked=false;return contents.authorize()}
    if (el.dataset.textGroup) {
      const value=Array.from(document.querySelectorAll("[data-text-group]:checked"),b=>b.dataset.textGroup);
      await call("set",{key:"textGroups",value});
      await reload();
    } else if (pref || lib) {
      if (el.type === "number" && !el.reportValidity()) return;
      try {
        if (pref)
          await call("set", {
            key: pref,
            value: el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value,
          });
        else {
          const source = state.libs.find((l) => l.id === lib);
          if (
            el.checked &&
            providers[source.platform]?.secret &&
            !source.configured
          ) {
            el.checked = false;
            return editLib({ ...source, enabled: true });
          }
          if (el.checked) await permission(source.platform, source.endpoint);
          const result = await call("save", {
            lib: {
              ...state.libs.find((l) => l.id === lib),
              enabled: el.checked,
            },
          });
          if (result.error) notice(result.error, true);
        }
      } finally {
        await reload();
      }
    } else if (row || el.id === "all") {
      if (!row) selection.reset();
      for (const { id } of row ? [{ id: el.dataset.row }] : visible) {
        if (el.checked) selected.add(id);
        else selected.delete(id);
      }
      if (!row)
        for (const input of document.querySelectorAll("#rows [data-row]"))
          input.checked = el.checked;
      renderSelection();
    } else if (el.id === "backupFile" && el.files.length) {
      const files = [...el.files];
      el.value = "";
      if (files.length === 1 && files[0].name.toLowerCase().endsWith(".json")) {
        const file = files[0];
        const data = JSON.parse(await file.text());
        if(data?.format==="steam-zh-achievements"){
          const summary=await call("importAchievements",{file:data});
          return modal("导入成就词典",`<p>${esc(file.name)}</p><p>将写入 ${summary.count} 条，其中更新 ${summary.conflicts} 条。跳过 ${summary.skipped} 条相同、锁定、保留原文、已指定或已有官方译文的记录。导入前会自动备份。</p>`,"确认导入",async()=>{
            const result=await call("importAchievements",{file:data,confirm:summary});
            return "已导入 "+result.count+" 条成就译文";
          });
        }
        if (
          data?.type === "steam-buff-names" ||
          (!data?.format && data?.entries)
        ) {
          const result = await call("import", { file: data, name: file.name });
          notice(
            "已导入 " +
              result.count +
              " 条译名" +
              (result.skipped !== undefined
                ? "，跳过 " + result.skipped + " 条无译名记录"
                : "，保留 " + result.conflicts + " 条个人规则"),
          );
          await reload();
          return tab("libs");
        }
      }
      await restoreBackup(files, modal, confirmRemoval, reset);
    } else if (el.id === "libraryFile" && el.files.length) {
      const file = el.files[0];
      const id = el.dataset.target || undefined;
      el.value = "";
      const data = JSON.parse(await file.text());
      const load = async () => {
        const { count, skipped } = await call("importLibrary", {
          id,
          file: data,
          name: file.name,
        });
        return (
          `已导入 ${count} 条${data.format==="steam-zh-achievements"?"成就译文":"译名"}` +
          (skipped ? `，跳过 ${skipped} 条无译名记录` : "")
        );
      };
      if (id) {
        const target = state.libs.find((l) => l.id === id);
        if (!target) throw new Error("翻译源不存在");
        modal(
          "导入到「" + target.name + "」",
          `<p>将「${esc(file.name)}」合并到此词典。相同标识的词条会被覆盖，其余词条保留。文件中的锁定标记将被忽略。</p>`,
          "确认导入",
          load,
        );
      } else {
        notice(await load());
        await reload();
      }
    }
  }),
);
for (const el of document.querySelectorAll("[data-icon]"))
  el.outerHTML = icon(el.dataset.icon);
$("#clearAdvanced").onclick = () => {
  clearAdvanced();
  reset();
  $("#searchOriginal").focus();
};
$(".filters").oninput = ({ target }) => {
  if (target.matches(".time-filter .picker") && !target.value)
    for (const input of target
      .closest(".time-filter")
      .querySelectorAll("input"))
      input.value = "";
  const ignore = $("#ignoreUnowned");
  const ownership = $("#ownership");
  if (target === ignore && ignore.checked) {
    if (group === "unowned") group = "all";
    ownership.value = ownership.value
      .split(",")
      .filter((key) => key !== "unowned")
      .join(",");
  } else if (
    target === ownership &&
    ownership.value.split(",").includes("unowned")
  ) {
    ignore.checked = false;
  }
  reset();
};
function sizeFilters() {
  const top = $("#moreFilters").getBoundingClientRect().bottom + 6;
  $("#extraFilters").style.setProperty("--filter-top", top + "px");
}
window.addEventListener("resize", () => {
  if ($("#extraFilters").matches(":popover-open")) sizeFilters();
});
$("#extraFilters").addEventListener("beforetoggle", (event) => {
  if (event.newState === "open") sizeFilters();
  $("#moreFilters").ariaExpanded = String(event.newState === "open");
});
let refreshTimer;
chrome.runtime.onMessage.addListener((m) => {
  if (m.type === "textsChanged") return run(contents.refresh);
  if (m.type === "progress") {
    renderJob(m.job);
    if (!m.job || m.job.paused || m.job.done === m.job.total) run(reload);
    return;
  }
  if (m.type === "changed" || (m.type === "logsChanged" && m.games)) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => run(reload), 150);
  }
});
window.addEventListener("focus", () => run(reload));
enhanceFields(document);
calendars(document);
tab("games");
run(reload);

import {enhanceFields} from "../shared/ui/fields.js";
import { online } from "../shared/model.js";
import { escape as esc, icon } from "./view.js";

export function showCache(dialog, form, lib, entries) {
  const date = new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "short",
    timeStyle: "short",
  });
  const lines = Object.entries(entries).map(([id, entry]) => {
    if(lib.content==="achievements")return entry.appId+"　"+(entry.hidden?"隐藏成就":entry.original+"　"+entry.translation);
    const status = entry.error
      ? "查询失败：" + entry.error
      : entry.skipped
        ? "已跳过：" + entry.skipped
        : !entry.name
          ? "未找到译名"
          : "";
    const expiry = entry.until
      ? (entry.until <= Date.now() ? "已过期 " : "有效至 ") +
        date.format(entry.until)
      : "";
    return [id, entry.name, status, expiry].filter(Boolean).join("　");
  });
  form.innerHTML = `<h2>查看缓存</h2>
    <p>${esc(lib.name)} · ${online(lib) ? "在线缓存" : "仓库快照"}（只读）</p>
    <input type="search" aria-label="搜索缓存" placeholder="搜索 AppID、译名或状态" autofocus>
    <textarea id="libraryCache" aria-label="缓存记录" rows="14" readonly spellcheck="false"></textarea>
    <footer><small></small><button type="button" class="primary" data-action="close">关闭</button></footer>`;
  enhanceFields(form);
  const search = form.querySelector("input");
  function render() {
    const keyword = search.value.trim().toLowerCase();
    const matches = keyword
      ? lines.filter((line) => line.toLowerCase().includes(keyword))
      : lines;
    form.querySelector("textarea").value =
      matches.join("\n") || (lines.length ? "没有匹配的缓存记录" : "暂无缓存");
    form.querySelector("small").textContent =
      `${matches.length} / ${lines.length} 条记录`;
  }
  form.onsubmit = (e) => e.preventDefault();
  search.oninput = render;
  render();
  dialog.showModal();
}

function items(lib, offline) {
  const { id, count, cacheCount = count, syncing } = lib;
  const local = lib.platform === "local";
  const unavailable = offline || !lib.enabled || syncing;
  function item(action, symbol, label, disabled = false) {
    return `<button type="button" role="menuitem" tabindex="-1" data-action="${action}"
      data-id="${esc(id)}" ${disabled ? "disabled" : ""}>${icon(symbol)}${label}</button>`;
  }
  return (
    `<div class="menu-title">${esc(lib.name)}</div>` +
    (online(lib) ? item("probe", "refresh-cw", "测试连接", unavailable) : "") +
    (lib.access === "auth_write"
      ? item("preview", "upload", "预览推送", unavailable)
      : "") +
    (local
      ? item("importLibrary", "upload", "导入到此词典")
      : item("viewCache", "eye", "查看缓存")) +
    item("exportLibrary", "download", "导出此翻译源", !count) +
    "<hr>" +
    item("copyLibrary", "copy", "复制") +
    (local
      ? ""
      : item("generateLocal", "book-open", "生成本地词典", !count) +
        item("convertLocal", "hard-drive", "转为本地词典", !count || syncing)) +
    "<hr>" +
    (local
      ? ""
      : item("clearCache", "eraser", "清空缓存", !cacheCount || syncing)) +
    (id === "manual"
      ? item("clearManual", "trash-2", "清空词典", !count)
      : item("delete", "trash-2", "删除来源"))
  );
}

export function libraryMenu(list, menu, getState) {
  let anchor, topOffset;
  const open = () => menu.matches(":popover-open");
  function close() {
    if (open()) menu.hidePopover();
  }
  menu.addEventListener("beforetoggle", (e) => {
    if (e.newState === "closed") anchor.removeAttribute("aria-expanded");
  });
  function position() {
    const rect = anchor.getBoundingClientRect();
    topOffset = rect.top;
    const below = rect.bottom + 4;
    const top =
      below + menu.offsetHeight <= innerHeight - 8
        ? below
        : rect.top - menu.offsetHeight - 4;
    menu.style.top = Math.max(8, top) + "px";
    menu.style.left = Math.max(8, rect.right - menu.offsetWidth) + "px";
  }
  list.addEventListener("click", (e) => {
    const button = e.target.closest("[data-library-more]");
    if (!button) return;
    e.preventDefault();
    if (open() && button === anchor) return close();
    close();
    const { libs, prefs } = getState();
    const lib = libs.find((l) => l.id === button.dataset.libraryMore);
    if (!lib) return;
    anchor = button;
    anchor.ariaExpanded = "true";
    menu.innerHTML = items(lib, prefs.offline);
    menu.showPopover({ source: anchor });
    position();
    menu.scrollTop = 0;
    menu.querySelector("button:enabled").focus({ preventScroll: true });
  });
  menu.addEventListener("click", (e) => {
    if (e.target.closest("button:enabled")) close();
  });
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "Tab") {
      close();
      anchor.focus({ preventScroll: true });
      if (e.key === "Escape") e.preventDefault();
      return;
    }
    const buttons = [...menu.querySelectorAll("button:enabled")];
    const index = buttons.indexOf(document.activeElement);
    const next = {
      ArrowDown: buttons[index + 1] ?? buttons[0],
      ArrowUp: buttons.at(index - 1),
      Home: buttons[0],
      End: buttons.at(-1),
    }[e.key];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  });
  window.addEventListener("resize", close);
  window.addEventListener("blur", close);
  window.addEventListener("scroll", () => {
    if (open() && anchor.getBoundingClientRect().top !== topOffset) close();
  });
  return () => {
    if (!open()) return;
    const id = anchor.dataset.libraryMore;
    const { libs, prefs } = getState();
    const lib = libs.find((l) => l.id === id);
    const button = list.querySelector(
      `[data-library-more="${CSS.escape(id)}"]`,
    );
    if (!button || !lib) return close();
    anchor = button;
    anchor.ariaExpanded = "true";
    const focused = document.activeElement.dataset.action;
    menu.innerHTML = items(lib, prefs.offline);
    position();
    (
      menu.querySelector(`[data-action="${focused}"]:enabled`) ??
      menu.querySelector("button:enabled")
    ).focus({ preventScroll: true });
  };
}

import { canQuery } from "../shared/model.js";
import { gameLinks } from "../shared/game-links.js";
import { escape as esc, icon, sourceItems, sourceText, smartAttribute } from "./view.js";

export function selectionActions(state) {
  const offline = !canQuery(state);
  return [
    [
      "fill",
      "list-checks",
      "汉化",
      offline || state.job?.done < state.job?.total,
    ],
    ["refresh", "refresh-cw", "刷新", offline],
    ["pullAchievements","download","拉取成就",state.prefs.offline||!state.prefs.textGroups.length],
    ["lock", "lock-keyhole", "锁定"],
    ["unlock", "lock-keyhole-open", "解锁"],
    ["original", "gamepad-2", "保留原名"],
    ["download", "download", "导出所选"],
    ["deleteGames", "trash-2", "删除本地记录"],
    ["clear", "x", "取消选择"],
  ];
}

// A background log alone does not change the available menu actions.
const menuState = ({ modifiedAt, ...row }) => JSON.stringify(row);

export function gameMenu(rows, menu, selected, getState, execute) {
  let row, anchor, x, y, batch, selection, viewport;
  const list = rows.closest(".scroll");
  const position = () => [
    scrollX,
    scrollY,
    innerWidth,
    innerHeight,
    list.scrollTop,
    list.scrollLeft,
  ];
  const open = () => menu.matches(":popover-open");
  const sub = document.createElement("div");
  sub.id = "gameSubmenu";
  sub.setAttribute("role", "menu");
  sub.hidden = true;
  let trigger, formatTrigger, hideTimer;
  function collapseFormats() {
    if (!formatTrigger) return;
    formatTrigger.setAttribute("aria-expanded", "false");
    formatTrigger.nextElementSibling.hidden = true;
    formatTrigger = null;
  }
  function collapse() {
    clearTimeout(hideTimer);
    collapseFormats();
    trigger?.setAttribute("aria-expanded", "false");
    trigger = null;
    sub.hidden = true;
    sub.replaceChildren();
  }
  menu.addEventListener("beforetoggle", (e) => {
    if (e.newState === "closed") {
      collapse();
      anchor?.removeAttribute("aria-expanded");
    }
  });
  function close() {
    if (open()) menu.hidePopover();
  }
  function item(key, symbol, label, disabled = false, extra = "") {
    const parent = ["sources", "copy", "fill", "links", "retranslate"].includes(key);
    const arrow =
      key === "fill"
        ? `<span class="fill-arrow">${icon("chevron-right")}</span>`
        : parent
          ? icon("chevron-right")
          : "";
    return `<button type="button" role="menuitem" tabindex="-1" data-command="${key}" ${disabled ? "disabled" : ""} ${extra}
      ${parent ? 'aria-haspopup="menu" aria-controls="gameSubmenu" aria-expanded="false"' : ""}>${icon(symbol)}<span>${esc(label)}</span>${arrow}</button>`;
  }
  let aiSources;
  function main() {
    const state = getState();
    aiSources = state.libs.filter((lib) => lib.canRetranslate);
    const reason = state.prefs.offline ? "离线模式下无法重译" :
      !aiSources.length ? "暂无可用 AI 来源，请检查配置、授权或暂停状态" : "";
    const group = selectionActions(getState()).map(
      ([key, symbol, label, disabled]) => {
        if (key === "clear")
          return selected.size ? item(key, symbol, label) : "";
        if (!batch) {
          if (key === "download") label = "导出译名";
          if (key === "lock") disabled = !row.choice || row.mode === "locked";
          if (key === "unlock") disabled = row.mode !== "locked";
          if (key === "original") return "";
        }
        return item(key, symbol, label, disabled, "data-group-action");
      },
    );
    group.splice(1, 0, item("retranslate", "languages", "AI 重译", !!reason,
      reason ? `data-tip="${reason}" aria-description="${reason}"` : ""));
    return (
      item("edit", "pencil", "编辑译名") +
      (row.manualName
        ? item("clearManualName", "trash-2", "清除手动译名")
        : "") +
      item("sources", "library-big", "翻译来源", row.mode === "locked") +
      item(
        "auto",
        "rotate-ccw",
        "恢复自动选择",
        ["auto", "locked"].includes(row.mode),
      ) +
      item("organize", "list-filter", "别名与排序") +
      item("history", "book-open", "修改历史") +
      item("logs", "history", "查看日志") +
      (getState().gameLinks.some((group) => group.links.length)
        ? item("links", "globe", "相关链接")
        : "") +
      item("copy", "file-json", "复制") +
      `<hr><small>${batch ? "已选 " + selected.size + " 条" : "当前条目"}</small>` +
      group.slice(0, -2).join("") +
      "<hr>" +
      item(
        "toggleRow",
        "check",
        selected.has(row.id) ? "取消选中此项" : "选中此项",
      ) +
      item("selectAll", "list-checks", "全选筛选结果") +
      group.at(-1) +
      "<hr>" +
      group.at(-2)
    );
  }
  function linkItem([label, url, formats], index) {
    const id = "linkFormats-" + index;
    const parent = formats
      ? `aria-haspopup="menu" aria-expanded="false" aria-controls="${id}"`
      : "";
    const arrow = formats
      ? `<span class="link-arrow">${icon("chevron-right")}</span>`
      : "";
    const button = `<button type="button" role="menuitem" tabindex="-1" data-command="openLink" data-url="${esc(url)}" data-tip="${esc(url)}" ${parent}>${esc(label)}${arrow}</button>`;
    if (!formats) return button;
    return (
      button +
      `<div class="link-options" role="menu" id="${id}" aria-label="${esc(label)}" hidden>${formats.map(linkItem).join("")}</div>`
    );
  }
  function submenuItems(page) {
    if (page === "retranslate")
      return aiSources.map((lib) =>
        `<button type="button" role="menuitem" tabindex="-1" data-command="startRetranslation"
          data-group-action data-library="${esc(lib.id)}" data-revision="${esc(lib.revision)}">
          ${icon("languages")}<span><b>${esc(lib.name)}</b><small>${esc(lib.model)}</small></span></button>`
      ).join("");
    if (page === "links")
      return gameLinks(row, getState().gameLinks)
        .map(
          ([group, symbol, links], groupIndex) =>
            `<small>${icon(symbol)}${esc(group)}</small>` +
            links
              .map((link, i) => linkItem(link, groupIndex + "-" + i))
              .join(""),
        )
        .join("");
    if (page === "fill")
      return [
        ["autoFill", "languages", "自动汉化"],
        ["compare", "library-big", "完整汉化"],
        ["manualFill", "pencil", "手动汉化"],
      ]
        .map(([key, symbol, label]) =>
          item(key, symbol, label, false, "data-group-action"),
        )
        .join("");
    if (page === "copy")
      return (
        item("copyName", "languages", "复制译名", !row.choice) +
        item("copyOriginal", "gamepad-2", "复制原名", !row.original) +
        item("copyId", "file-json", "复制 AppID") +
        item("copyLink", "globe", "复制商店链接")
      );
    return sourceItems(row)
      .map((entry) => {
        const { library, selected } = entry;
        const symbol = !library
          ? "rotate-ccw"
          : selected
            ? "check"
            : library === "original"
              ? "gamepad-2"
              : "library-big";
        return `<button type="button" role="menuitem" tabindex="-1"
        data-command="${library ? "source" : "auto"}" data-library="${esc(library)}"
        ${smartAttribute(entry)} ${selected ? library === "smart" ? 'data-current' : "disabled" : ""}>${icon(symbol)}${sourceText(entry)}</button>`;
      })
      .join("");
  }
  function expandFormats(button, focus) {
    const options = button.nextElementSibling;
    if (formatTrigger !== button) {
      collapseFormats();
      formatTrigger = button;
      button.setAttribute("aria-expanded", "true");
      options.hidden = false;
      options.scrollTop = 0;
      const arrow = button.querySelector(".link-arrow").getBoundingClientRect();
      const left = arrow.right + options.offsetWidth > innerWidth - 8;
      button.classList.toggle("opens-left", left);
      options.style.left =
        (left ? arrow.left - options.offsetWidth : arrow.right) + "px";
      options.style.top =
        Math.max(
          8,
          Math.min(arrow.top - 5, innerHeight - options.offsetHeight - 8),
        ) + "px";
    }
    if (focus) options.querySelector("button").focus();
  }
  function expand(button, focus = false) {
    clearTimeout(hideTimer);
    if (sub.contains(button)) return expandFormats(button, focus);
    collapseFormats();
    if (button !== trigger) {
      collapse();
      trigger = button;
      trigger.setAttribute("aria-expanded", "true");
      sub.setAttribute("aria-label", trigger.textContent.trim());
      sub.classList.toggle("game-links", trigger.dataset.command === "links");
      sub.innerHTML = submenuItems(trigger.dataset.command);
      if (trigger.dataset.command === "sources") globalThis.steamSmartMenu(sub);
      sub.hidden = false;
      sub.scrollTop = 0;
      const rect = menu.getBoundingClientRect();
      const left = menu.classList.contains("opens-left");
      sub.style.left =
        (left ? rect.left - sub.offsetWidth + 6 : rect.right - 6) + "px";
      sub.style.top =
        Math.max(
          8,
          Math.min(
            trigger.getBoundingClientRect().top - 6,
            innerHeight - sub.offsetHeight - 8,
          ),
        ) + "px";
    }
    if (focus) sub.querySelector("button:enabled").focus();
  }
  function show() {
    collapse();
    menu.innerHTML =
      `<div class="menu-title">${esc(row.choice?.name || row.original || "游戏")}<small>AppID ${row.id}</small></div>` +
      main();
    menu.append(sub);
    if (!open()) menu.showPopover();
    const rightmost = innerWidth - menu.offsetWidth - 8;
    if (anchor.hasAttribute("data-more")) x -= menu.offsetWidth;
    const room = Math.min(292, rightmost - 8);
    const left = x > rightmost - room && (x >= room + 8 || x > innerWidth / 2);
    menu.classList.toggle("opens-left", left);
    menu.style.left =
      (left
        ? Math.min(rightmost, Math.max(x, room + 8))
        : Math.max(8, Math.min(x, rightmost - room))) + "px";
    menu.style.top =
      Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8)) + "px";
    menu.scrollTop = 0;
    menu.querySelector("button:enabled").focus({ preventScroll: true });
  }
  function openRow(box, opener, clientX, clientY) {
    if (open()) close();
    anchor = opener || box;
    if (opener) opener.ariaExpanded = "true";
    viewport = position();
    row = getState().rows.find((r) => r.id === box.dataset.row);
    selection = new Set(selected);
    // The row action button always operates on a single game.
    batch = !opener && selected.has(row.id) && selected.size > 1;
    const rect = anchor.getBoundingClientRect();
    x = clientX || rect.right;
    y = clientY || rect.bottom;
    show();
  }
  rows.addEventListener("contextmenu", (e) => {
    if (e.shiftKey) return;
    const box = e.target.closest("tr")?.querySelector("[data-row]");
    if (!box) return;
    e.preventDefault();
    openRow(box, null, e.clientX, e.clientY);
  });
  rows.addEventListener("click", (e) => {
    const more = e.target.closest("[data-more]");
    if (more) openRow(more.closest("tr").querySelector("[data-row]"), more);
  });
  function targetsSubmenu(button, target) {
    return (
      button?.matches("[aria-haspopup]:enabled:not([data-smart-key])") &&
      (!button.matches('[data-command="fill"], [data-command="openLink"]') ||
        target.closest(".fill-arrow, .link-arrow"))
    );
  }
  menu.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    clearTimeout(hideTimer);
    if (e.target.closest(".link-options")) return;
    const button = e.target.closest("button");
    if (targetsSubmenu(button, e.target)) expand(button);
    else if (sub.contains(e.target)) {
      if (button === formatTrigger) collapseFormats();
      else if (formatTrigger) hideTimer = setTimeout(collapseFormats, 200);
    } else if (trigger) hideTimer = setTimeout(collapse, 200);
  });
  menu.addEventListener("pointerleave", () => {
    clearTimeout(hideTimer);
    if (trigger && !sub.contains(document.activeElement))
      hideTimer = setTimeout(collapse, 200);
  });
  menu.addEventListener("scroll", () => {
    if (trigger) collapse();
  });
  sub.addEventListener("scroll", collapseFormats);
  menu.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled || b.hasAttribute("data-current")) return;
    const key = b.dataset.command;
    if (targetsSubmenu(b, e.target)) return expand(b, true);
    const id = batch && b.hasAttribute("data-group-action") ? "" : row.id;
    close();
    execute(key === "autoFill" ? "fill" : key, id, b);
  });
  menu.addEventListener("keydown", (e) => {
    const level = e.target.closest('[role="menu"]');
    const buttons = [...level.querySelectorAll(":scope > button:enabled")];
    const index = buttons.indexOf(document.activeElement);
    if (e.key === "Escape" || e.key === "Tab") {
      close();
      anchor.focus({ preventScroll: true });
    } else if (e.key === "ArrowLeft" && formatTrigger) {
      formatTrigger.focus();
      collapseFormats();
    } else if (e.key === "ArrowLeft" && trigger) {
      trigger.focus({ preventScroll: true });
      collapse();
    } else if (e.key === "ArrowRight" && e.target.hasAttribute("aria-haspopup"))
      expand(e.target, true);
    else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      if (level === menu) collapse();
      else if (level === sub) collapseFormats();
      const next =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? buttons.length - 1
            : (index + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
              buttons.length;
      buttons[next].focus();
    } else return;
    e.preventDefault();
  });
  function viewportChanged() {
    if (open() && position().some((value, i) => value !== viewport[i])) close();
  }
  window.addEventListener("resize", viewportChanged);
  window.addEventListener("blur", close);
  window.addEventListener("scroll", viewportChanged);
  list.addEventListener("scroll", viewportChanged);
  return () => {
    if (!open()) return;
    const current = getState().rows.find((r) => r.id === row.id);
    anchor = rows.querySelector(`[${anchor.hasAttribute("data-more") ? "data-more" : "data-row"}="${row.id}"]`);
    if (
      !anchor ||
      selection.size !== selected.size ||
      [...selection].some((id) => !selected.has(id)) ||
      menuState(current) !== menuState(row)
    )
      close();
  };
}

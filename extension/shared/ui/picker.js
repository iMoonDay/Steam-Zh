import { escape, icon } from "./markup.js";
import { normalize, searchKeys } from "../search.js";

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

const visibleOption = '[role="option"]:not([hidden])';

export function bindPicker(panel, choose) {
  const list = panel.querySelector('[role="listbox"]') || panel;
  const search = panel.querySelector(".search");
  let anchor, anchorRect;
  function close() {
    if (panel.matches(":popover-open")) panel.hidePopover();
  }
  panel.addEventListener("beforetoggle", (e) => {
    if (e.newState === "closed") anchor?.setAttribute("aria-expanded", "false");
  });
  function position() {
    const rect = anchor.getBoundingClientRect();
    anchorRect = rect;
    const below = innerHeight - rect.bottom - 14;
    const above = rect.top - 14;
    panel.style.maxHeight = Math.min(440, Math.max(below, above)) + "px";
    if (
      search?.hidden &&
      anchor.closest("#gameFilters") &&
      list.scrollHeight > list.clientHeight
    ) {
      search.hidden = false;
      panel.style.minWidth = panel.offsetWidth + "px";
    }
    const top =
      below >= panel.offsetHeight
        ? rect.bottom + 6
        : rect.top - panel.offsetHeight - 6;
    panel.style.left =
      Math.max(8, Math.min(rect.left, innerWidth - panel.offsetWidth - 8)) +
      "px";
    panel.style.top = Math.max(8, top) + "px";
  }
  function open(button) {
    anchor = button;
    anchor.setAttribute("aria-expanded", "true");
    panel.showPopover({ source: anchor });
    position();
    list.scrollTop = 0;
    if (search && !search.hidden) {
      search.querySelector("input").focus({ preventScroll: true });
      return;
    }
    (
      list.querySelector('[aria-selected="true"]') || list.firstElementChild
    ).focus({ preventScroll: true });
    const selected = document.activeElement.getBoundingClientRect();
    const bottom = list.getBoundingClientRect().bottom;
    if (selected.bottom > bottom)
      list.scrollTop += selected.bottom - bottom + 4;
  }
  panel.addEventListener("click", (e) => {
    const option = e.target.closest('[role="option"], .smart-options button');
    if (!option) return;
    if (e.target.matches('input[type="checkbox"]')) {
      choose(anchor, option, true);
      return;
    }
    close();
    anchor.focus({ preventScroll: true });
    if (
      option.getAttribute("aria-selected") !== "true" ||
      anchor.closest("#gameFilters")
    )
      choose(anchor, option);
  });
  panel.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    const option = e.target.closest('[role="option"]');
    if (option?.matches(".filter-option") && [" ", "Enter"].includes(e.key)) {
      e.preventDefault();
      if (e.key === " ") option.querySelector("input").click();
      else option.click();
      return;
    }
    if (e.key === "Escape" || e.key === "Tab") {
      close();
      anchor.focus({ preventScroll: true });
      if (e.key === "Escape") e.preventDefault();
      return;
    }
    if (
      !option &&
      e.key === "Enter" &&
      e.target.matches("input[type=search]")
    ) {
      e.preventDefault();
      list.querySelector(visibleOption)?.click();
      return;
    }
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    if (!option && ["Home", "End"].includes(e.key)) return;
    const options = Array.from(list.querySelectorAll(visibleOption));
    const index = options.indexOf(option);
    const input =
      search && !search.hidden ? search.querySelector("input") : null;
    const next = {
      ArrowUp:
        index > 0 ? options[index - 1] : (option && input) || options.at(-1),
      ArrowDown: options[index + 1] || options[0],
      Home: options[0],
      End: options.at(-1),
    }[e.key];
    e.preventDefault();
    next?.focus();
  });
  window.addEventListener("resize", close);
  window.addEventListener("blur", close);
  window.addEventListener(
    "scroll",
    (e) => {
      if (!anchor || !panel.matches(":popover-open")) return;
      if (e.target === panel.parentElement && e.target.id === "extraFilters")
        position();
      // The scroll that brought the button into view can arrive after open().
      else if (e.target === document || e.target.contains(anchor)) {
        const rect = anchor.getBoundingClientRect();
        if (rect.x !== anchorRect.x || rect.y !== anchorRect.y) close();
      }
    },
    true,
  );
  return {
    open,
    close,
    sync(button = anchor) {
      if (!panel.matches(":popover-open")) return;
      if (!button?.isConnected) return close();
      anchor = button;
      anchor.setAttribute("aria-expanded", "true");
      position();
    },
  };
}

export function fieldPickers(panel, form) {
  const list = panel.querySelector('[role="listbox"]');
  const search = panel.querySelector('input[type="search"]');
  const empty = panel.querySelector('[role="status"]');
  let filterId;
  const picker = bindPicker(panel, (button, option, toggle) => {
    if (button.closest("#gameFilters")) {
      const key = option.getAttribute("value");
      const values = new Set(
        toggle ? button.value.split(",").filter(Boolean) : [],
      );
      if (values.has(key)) values.delete(key);
      else if (key) values.add(key);
      button.value = [...values].join(",");
      button.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    setPickerValue(button, option);
    button.dispatchEvent(new Event("input", { bubbles: true }));
    button.dispatchEvent(new Event("change", { bubbles: true }));
  });
  // Non-submit buttons are omitted from FormData by default.
  form.addEventListener("formdata", (e) => {
    for (const field of form.querySelectorAll(".picker[name]"))
      e.formData.set(field.name, field.value);
  });
  function filterOptions() {
    const keyword = normalize(search.value);
    for (const option of list.children)
      option.hidden =
        !!keyword &&
        !searchKeys([option.querySelector("span").textContent]).includes(
          keyword,
        );
    empty.hidden = !!list.querySelector(visibleOption);
  }
  search.addEventListener("input", (e) => {
    e.stopPropagation();
    filterOptions();
    list.scrollTop = 0;
    picker.sync();
  });
  function populate(button) {
    list.setAttribute(
      "aria-multiselectable",
      String(
        !!button.nextElementSibling.content.querySelector(".filter-option"),
      ),
    );
    list.replaceChildren(button.nextElementSibling.content.cloneNode(true));
    for (const option of list.children)
      option.setAttribute(
        "aria-selected",
        String(
          option.querySelector("input")?.checked ??
            option.value === button.value,
        ),
      );
    if (search.value) filterOptions();
  }
  function open(button) {
    // Steam's Chromium 126 needs DOM nesting to keep the parent popover open.
    const host = button.closest("dialog, #extraFilters") || document.body;
    filterId = button.closest("#gameFilters") ? button.id : null;
    if (panel.parentElement !== host) host.append(panel);
    panel.setAttribute(
      "aria-label",
      button.getAttribute("aria-label") ||
        button.labels[0].firstChild.textContent,
    );
    list.ariaLabel = panel.ariaLabel;
    panel.style.minWidth = button.offsetWidth + "px";
    search.closest(".search").hidden = true;
    search.value = "";
    empty.hidden = true;
    populate(button);
    picker.open(button);
  }
  document.addEventListener("click", (e) => {
    const button = e.target.closest(".picker");
    if (!button) return;
    if (button.popoverTargetElement === panel) {
      e.preventDefault();
      const expanded = button.ariaExpanded === "true";
      picker.close();
      if (expanded) return;
    }
    open(button);
  });
  document.addEventListener("keydown", (e) => {
    if (
      e.target.matches(".picker") &&
      ["ArrowDown", "ArrowUp"].includes(e.key)
    ) {
      e.preventDefault();
      open(e.target);
    }
  });
  return () => {
    if (!panel.matches(":popover-open") || !filterId) return picker.sync();
    const current = document.activeElement
      .closest('[role="option"]')
      ?.getAttribute("value");
    const button = document.getElementById(filterId);
    const scroll = list.scrollTop;
    populate(button);
    picker.sync(button);
    list.scrollTop = scroll;
    if (document.activeElement === search) return;
    (
      Array.from(list.children).find(
        (el) => !el.hidden && el.getAttribute("value") === current,
      ) ||
      list.querySelector(visibleOption) ||
      search
    ).focus({ preventScroll: true });
  };
}

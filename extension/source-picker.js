import { sourceOptionsHTML } from "./view.js";

function bindPicker(panel, choose) {
  let anchor;
  function close() {
    if (panel.matches(":popover-open")) panel.hidePopover();
  }
  panel.addEventListener("beforetoggle", (e) => {
    if (e.newState === "closed") anchor?.setAttribute("aria-expanded", "false");
  });
  function position() {
    const rect = anchor.getBoundingClientRect();
    const below = innerHeight - rect.bottom - 14;
    const above = rect.top - 14;
    panel.style.maxHeight = Math.min(440, Math.max(below, above)) + "px";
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
    panel.scrollTop = 0;
    (
      panel.querySelector('[aria-selected="true"]') || panel.firstElementChild
    ).focus({ preventScroll: true });
    const selected = document.activeElement.getBoundingClientRect();
    const bottom = panel.getBoundingClientRect().bottom;
    if (selected.bottom > bottom)
      panel.scrollTop += selected.bottom - bottom + 4;
  }
  panel.addEventListener("click", (e) => {
    const option = e.target.closest('[role="option"]');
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
    const next = {
      ArrowUp: option?.previousElementSibling || panel.lastElementChild,
      ArrowDown: option?.nextElementSibling || panel.firstElementChild,
      Home: panel.firstElementChild,
      End: panel.lastElementChild,
    }[e.key];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  });
  window.addEventListener("resize", close);
  window.addEventListener("blur", close);
  window.addEventListener(
    "scroll",
    (e) => {
      if (!anchor || !panel.matches(":popover-open")) return;
      if (e.target === panel.parentElement && e.target.id === "extraFilters")
        position();
      else if (e.target === document || e.target.contains(anchor)) close();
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

export function sourcePicker(rows, panel, findRow, choose) {
  let row;
  const picker = bindPicker(panel, (_, option) =>
    choose(row.id, option.dataset.library),
  );
  rows.addEventListener("click", (e) => {
    const button = e.target.closest("[data-source-game]");
    if (!button) return;
    row = findRow(button.dataset.sourceGame);
    panel.innerHTML = sourceOptionsHTML(row);
    picker.open(button);
  });
  return () => {
    if (!panel.matches(":popover-open")) return;
    const button = rows.querySelector(`[data-source-game="${row.id}"]`);
    if (
      !button ||
      sourceOptionsHTML(findRow(row.id)) !== sourceOptionsHTML(row)
    )
      return picker.close();
    picker.sync(button);
  };
}

export function fieldPickers(panel, form) {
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
    button.value = option.value;
    button.dataset.tip = option.querySelector("span").textContent;
    button.querySelector("span").textContent = button.dataset.tip;
    button.dispatchEvent(new Event("input", { bubbles: true }));
    button.dispatchEvent(new Event("change", { bubbles: true }));
  });
  // Non-submit buttons are omitted from FormData by default.
  form.addEventListener("formdata", (e) => {
    for (const field of form.querySelectorAll(".picker[name]"))
      e.formData.set(field.name, field.value);
  });
  function populate(button) {
    panel.setAttribute(
      "aria-multiselectable",
      String(
        !!button.nextElementSibling.content.querySelector(".filter-option"),
      ),
    );
    panel.style.minWidth = button.offsetWidth + "px";
    panel.replaceChildren(button.nextElementSibling.content.cloneNode(true));
    for (const option of panel.children)
      option.setAttribute(
        "aria-selected",
        String(
          option.querySelector("input")?.checked ??
            option.value === button.value,
        ),
      );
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
    const scroll = panel.scrollTop;
    populate(button);
    picker.sync(button);
    panel.scrollTop = scroll;
    (
      Array.from(panel.children).find(
        (el) => el.getAttribute("value") === current,
      ) || panel.firstElementChild
    ).focus({ preventScroll: true });
  };
}

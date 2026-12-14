export function gameSelection(
  body,
  gameList,
  selected,
  renderSelection,
  execute,
) {
  const list = body.closest(".scroll");
  const header = list.querySelector("thead");
  const search = document.querySelector("#keyword");
  let drag, frame;
  let anchorId, rangeBase;
  const { boxAt, indexOf } = gameList;
  const find = (id) => id && body.querySelector(`[data-row="${id}"]`);
  const anchorIndex = () =>
    gameList.rows.findIndex((row) => row.id === anchorId);
  function anchor(box) {
    anchorId = box?.dataset.row;
    rangeBase = undefined;
  }
  function focus(box) {
    box.focus({ preventScroll: true });
    box.closest("tr").scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function replace(ids) {
    selected.clear();
    for (const id of ids) selected.add(id);
    for (const box of body.querySelectorAll("[data-row]"))
      box.checked = selected.has(box.dataset.row);
    renderSelection();
  }
  function select(box, extend, additive) {
    const id = box.dataset.row;
    if (extend) {
      if (anchorIndex() < 0) anchor(box);
      // Rebuild from the original selection so reversing Shift shrinks the range.
      if (!rangeBase || rangeBase.additive !== additive)
        rangeBase = { additive, ids: additive ? [...selected] : [] };
      const ids = [...rangeBase.ids];
      const a = anchorIndex(),
        b = indexOf(box);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++)
        ids.push(gameList.rows[i].id);
      replace(ids);
    } else {
      anchor(box);
      if (additive) {
        box.checked = !selected.has(id);
        if (box.checked) selected.add(id);
        else selected.delete(id);
        renderSelection();
      } else replace([id]);
    }
    focus(box);
  }
  body.addEventListener("click", (e) => {
    if (e.target.closest("button,select,a")) return;
    const box = e.target.closest("tr")?.querySelector("[data-row]");
    if (!box) return;
    if (e.target === box && !e.shiftKey) {
      // The native checkbox change handler already toggles this one row.
      anchor(box);
      return;
    }
    const additive = e.ctrlKey || e.metaKey;
    if (!selected.size && !e.shiftKey && !additive) return;
    select(box, e.shiftKey, additive);
  });

  function bounds() {
    return {
      top: header.getBoundingClientRect().bottom,
      bottom: list.getBoundingClientRect().top + list.clientHeight,
    };
  }

  function preview() {
    const { start, before, checking } = drag;
    const { top, bottom } = bounds();
    const y = Math.max(top + 1, Math.min(drag.y, bottom - 1));
    const end = gameList.indexAt(y);
    if (end === drag.end) return;
    const low = Math.min(start, end),
      high = Math.max(start, end);
    // Only revisit the rows crossed since the last pointer move.
    const last = drag.end ?? start;
    for (let i = Math.min(last, end); i <= Math.max(last, end); i++) {
      const id = gameList.rows[i].id;
      if (!before.has(id)) before.set(id, selected.has(id));
      if (i >= low && i <= high ? checking : before.get(id)) selected.add(id);
      else selected.delete(id);
    }
    for (const box of body.querySelectorAll("[data-row]"))
      box.checked = selected.has(box.dataset.row);
    drag.end = end;
  }

  function scroll() {
    frame = 0;
    const { top, bottom } = bounds();
    const edge = Math.min(40, (bottom - top) / 4);
    const dy = drag.y < top + edge ? -12 : drag.y > bottom - edge ? 12 : 0;
    if (!dy) return;
    const previous = list.scrollTop;
    list.scrollTop += dy;
    if (list.scrollTop === previous) return;
    preview();
    frame = requestAnimationFrame(scroll);
  }

  function finish(commit) {
    if (!drag) return;
    const { id, before, start, end } = drag;
    drag = null;
    cancelAnimationFrame(frame);
    frame = 0;
    if (body.hasPointerCapture(id)) body.releasePointerCapture(id);
    body.classList.remove("selecting");
    if (!commit) {
      for (const [id, checked] of before) {
        if (checked) selected.add(id);
        else selected.delete(id);
      }
      for (const box of body.querySelectorAll("[data-row]"))
        box.checked = selected.has(box.dataset.row);
    }
    if (commit && before.size) {
      anchorId = gameList.rows[start].id;
      rangeBase = undefined;
      boxAt(end).focus({ preventScroll: true });
      renderSelection();
    }
  }
  body.addEventListener("pointerdown", (e) => {
    if (
      drag ||
      !e.isPrimary ||
      e.button !== 0 ||
      e.target.closest("button, select")
    )
      return;
    const row = e.target.closest("tr");
    if (
      !row ||
      (e.pointerType === "touch" && !e.target.closest("td:first-child"))
    )
      return;
    drag = {
      id: e.pointerId,
      y: e.clientY,
      start: indexOf(row),
      checking: !row.querySelector("[data-row]").checked,
      before: new Map(),
    };
  });
  window.addEventListener("pointermove", (e) => {
    if (drag?.id !== e.pointerId) return;
    if (drag.end === undefined) {
      if (Math.abs(e.clientY - drag.y) < 5) return;
      body.setPointerCapture(e.pointerId);
      body.classList.add("selecting");
    }
    drag.y = e.clientY;
    preview();
    if (!frame) frame = requestAnimationFrame(scroll);
  });
  window.addEventListener("pointerup", (e) => {
    if (drag?.id === e.pointerId) finish(true);
  });
  window.addEventListener("pointercancel", (e) => {
    if (drag?.id === e.pointerId) finish(false);
  });
  function moveTo(key, box) {
    const last = gameList.rows.length - 1;
    const current = box ? indexOf(box) : -1;
    switch (key) {
      case "Home":
        return 0;
      case "End":
        return last;
      case "ArrowUp":
        return Math.max(0, current - 1);
      case "ArrowDown":
        return Math.min(last, current + 1);
      case "PageUp":
      case "PageDown": {
        const { top, bottom } = bounds();
        const height = boxAt(Math.max(0, current))
          .closest("tr")
          .getBoundingClientRect().height;
        const step = Math.max(1, Math.floor((bottom - top) / height) - 1);
        return key === "PageUp"
          ? Math.max(0, current - step)
          : Math.min(last, current + step);
      }
    }
  }
  document.addEventListener("keydown", (e) => {
    if (drag) {
      if (e.key === "Escape") finish(false);
      return;
    }
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.altKey ||
      list.closest("[hidden]") ||
      document.querySelector("dialog[open], :popover-open:not(#tooltip)")
    )
      return;
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key;
    if (e.target === search && key === "ArrowDown" && body.rows.length) {
      e.preventDefault();
      focus(boxAt(0));
      return;
    }
    const box = e.target.closest("[data-row]");
    if (
      !box &&
      e.target !== list &&
      e.target !== document.body &&
      e.target.id !== "all"
    )
      return;
    if (ctrl && key.toLowerCase() === "f") {
      e.preventDefault();
      search.focus();
      search.select();
      return;
    }
    if (!body.rows.length) return;
    if (ctrl && key.toLowerCase() === "a") {
      e.preventDefault();
      replace(gameList.rows.map((row) => row.id));
      anchor(box || boxAt(0));
      if (!box) focus(boxAt(0));
      return;
    }
    if (key === "Escape" && selected.size) {
      e.preventDefault();
      replace([]);
      anchor(box);
      return;
    }
    if (!box && e.target !== list) return;
    const next = moveTo(key, box);
    if (next !== undefined) {
      e.preventDefault();
      if (e.shiftKey && anchorIndex() < 0) anchor(box || boxAt(0));
      const target = boxAt(next);
      if (ctrl && !e.shiftKey) {
        anchor(target);
        focus(target);
      } else {
        select(target, e.shiftKey, ctrl);
      }
      return;
    }
    const current = box || boxAt(0);
    if (key === " ") {
      e.preventDefault();
      if (!e.repeat) select(current, e.shiftKey, ctrl || !e.shiftKey);
    } else if (!ctrl && (key === "Enter" || key === "F2")) {
      e.preventDefault();
      execute("edit", current.dataset.row);
    } else if (!ctrl && key === "Delete") {
      e.preventDefault();
      execute("deleteGames", selected.size ? "" : current.dataset.row);
    } else if (key === "ContextMenu" || (key === "F10" && e.shiftKey)) {
      e.preventDefault();
      current.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
    }
  });
  const cancel = () => finish(false);
  window.addEventListener("blur", cancel);
  return {
    reset() {
      anchor(null);
    },
    beforeRender() {
      cancel();
      const id = document.activeElement.dataset.row;
      return () => {
        if (id) (find(id) || list).focus({ preventScroll: true });
      };
    },
  };
}

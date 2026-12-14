export function libraryDrag(list, save) {
  let drag = null,
    frame = 0,
    saving = false;
  const ids = () => Array.from(list.children, (row) => row.dataset.library);
  async function commit() {
    saving = true;
    try {
      await save(ids());
    } finally {
      saving = false;
    }
  }
  function place() {
    const { row, y } = drag;
    const next =
      [...list.children].find((el) => {
        if (el === row || el.hasAttribute("data-fixed")) return false;
        const rect = el.getBoundingClientRect();
        return y < rect.top + rect.height / 2;
      }) ?? null;
    if (row.nextElementSibling !== next) list.insertBefore(row, next);
  }
  function scroll() {
    if (!drag) return;
    const dy = drag.y < 46 ? -14 : drag.y > innerHeight - 46 ? 14 : 0;
    if (dy) {
      window.scrollBy(0, dy);
      place();
    }
    frame = requestAnimationFrame(scroll);
  }
  function finish(cancel) {
    if (!drag) return;
    const { row, next, id } = drag;
    drag = null;
    cancelAnimationFrame(frame);
    frame = 0;
    if (list.hasPointerCapture(id)) list.releasePointerCapture(id);
    list.classList.remove("sorting");
    row.classList.remove("dragging");
    if (cancel) list.insertBefore(row, next);
    else if (row.nextElementSibling !== next) void commit();
  }
  list.addEventListener("pointerdown", (e) => {
    const handle = e.target.closest(".grip");
    if (!handle || drag || saving || e.button !== 0 || !e.isPrimary) return;
    const row = handle.closest("[data-library]");
    e.preventDefault();
    list.setPointerCapture(e.pointerId);
    drag = { row, next: row.nextElementSibling, id: e.pointerId, y: e.clientY };
    list.classList.add("sorting");
    row.classList.add("dragging");
  });
  list.addEventListener("pointermove", (e) => {
    if (drag?.id !== e.pointerId) return;
    drag.y = e.clientY;
    place();
    if (!frame) frame = requestAnimationFrame(scroll);
  });
  list.addEventListener("pointerup", (e) => {
    if (e.pointerId === drag?.id) finish(false);
  });
  list.addEventListener("lostpointercapture", (e) => {
    if (e.pointerId === drag?.id) finish(true);
  });
  list.addEventListener("pointercancel", (e) => {
    if (e.pointerId === drag?.id) finish(true);
  });
  window.addEventListener("blur", () => finish(true));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") finish(true);
  });
  list.addEventListener("keydown", async (e) => {
    const row = e.target.closest(".grip")?.closest("[data-library]");
    if (!row || drag || saving || !["ArrowUp", "ArrowDown"].includes(e.key))
      return;
    e.preventDefault();
    const offset = e.key === "ArrowUp" ? -1 : 1;
    const index = ids().indexOf(row.dataset.library);
    const other = list.children[index + offset];
    if (!other || other.hasAttribute("data-fixed")) return;
    list.insertBefore(row, offset < 0 ? other : other.nextElementSibling);
    await commit();
    list
      .querySelector(
        `[data-library="${CSS.escape(row.dataset.library)}"] .grip`,
      )
      ?.focus();
  });
  return () => !!drag;
}

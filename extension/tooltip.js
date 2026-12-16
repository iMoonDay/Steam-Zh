export function tooltips(tip) {
  let anchor, timer;
  const observer = new ResizeObserver(() => {
    if (anchor && !anchor.getClientRects().length) hide();
  });

  function hide() {
    clearTimeout(timer);
    observer.disconnect();
    anchor?.removeAttribute("aria-describedby");
    anchor = null;
    if (tip.matches(":popover-open")) tip.hidePopover();
  }

  function show() {
    if (!anchor.getClientRects().length || !anchor.dataset.tip) return hide();
    const host = anchor.closest("dialog") || document.body;
    if (tip.parentElement !== host) host.append(tip);
    tip.textContent = anchor.dataset.tip;
    anchor.setAttribute("aria-describedby", tip.id);
    const rect = anchor.getBoundingClientRect();
    const { clientWidth: width, clientHeight: height } =
      document.documentElement;
    const above = rect.top - 14;
    const below = height - rect.bottom - 14;
    tip.style.maxHeight = Math.max(above, below) + "px";
    tip.showPopover();
    tip.classList.toggle(
      "pass-through",
      anchor.dataset.command === "openLink" ||
        tip.scrollHeight <= tip.clientHeight,
    );
    tip.scrollTop = 0;
    const left = rect.left + (rect.width - tip.offsetWidth) / 2;
    const top =
      below >= tip.offsetHeight
        ? rect.bottom + 6
        : rect.top - tip.offsetHeight - 6;
    tip.style.left =
      Math.max(8, Math.min(left, width - tip.offsetWidth - 8)) + "px";
    tip.style.top = Math.max(8, top) + "px";
    observer.observe(anchor);
  }

  function enter(e) {
    if (e.pointerType === "touch" || e.buttons) return;
    if (e.target === tip) return clearTimeout(timer);
    const next = e.target.closest("[data-tip]");
    if (!next?.dataset.tip) return;
    if (next.matches('[aria-expanded="true"]')) return hide();
    if (next === anchor && tip.matches(":popover-open"))
      return clearTimeout(timer);
    hide();
    anchor = next;
    timer = setTimeout(show, 400);
  }
  document.addEventListener("pointerover", enter);
  document.addEventListener("pointerout", (e) => {
    if (!anchor || (e.target !== tip && !anchor.contains(e.target))) return;
    if (anchor.contains(e.relatedTarget) || e.relatedTarget === tip) return;
    clearTimeout(timer);
    // Leave time to cross the gap and scroll a long message.
    timer = setTimeout(hide, 180);
  });
  document.addEventListener("focusin", (e) => {
    if (e.target.matches(":focus-visible")) enter(e);
  });
  document.addEventListener("focusout", hide);
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.target !== tip) hide();
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && tip.matches(":popover-open"))
        e.preventDefault();
      hide();
    },
    true,
  );
  document.addEventListener(
    "scroll",
    (e) => {
      if (e.target !== tip) hide();
    },
    true,
  );
  window.addEventListener("resize", hide);
  window.addEventListener("blur", hide);
}

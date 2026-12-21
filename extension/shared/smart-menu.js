// Shared by the management page and Steam's isolated content script.
globalThis.steamSmartMenu = function (list) {
  const buttons = list.querySelectorAll("button[data-smart-key]");
  const doc = list.ownerDocument;
  for (const button of buttons) {
    const badge = doc.createElement("em");
    badge.className = "smart-score";
    badge.textContent = "匹配度 " + button.dataset.relevance + "%";
    const origin = doc.createElement("bdi");
    origin.className = "smart-origin";
    origin.textContent = "来源原名：" + button.dataset.baseOriginal;
    button.querySelector("small").append(badge, origin);
  }
  const [main, ...others] = buttons;
  if (!others.length) return;
  const view = doc.defaultView;
  const root = list.getRootNode();
  const arrow = doc.createElement("span");
  arrow.className = "smart-arrow";
  arrow.setAttribute("aria-hidden", "true");
  main.append(arrow);
  main.setAttribute("aria-haspopup", "menu");
  main.setAttribute("aria-expanded", "false");
  const panel = doc.createElement("div");
  panel.className = "smart-options";
  panel.setAttribute("role", "menu");
  panel.setAttribute("aria-label", "其他智能推荐");
  for (const button of others) {
    button.setAttribute("role", "menuitem");
    button.tabIndex = -1;
    panel.append(button);
  }
  let timer;
  function close() {
    clearTimeout(timer);
    panel.remove();
    main.setAttribute("aria-expanded", "false");
    main.classList.remove("smart-left");
    root.removeEventListener("scroll", scroll, true);
  }
  function scroll(e) {
    if (!panel.contains(e.target)) close();
  }
  function delay() {
    clearTimeout(timer);
    timer = setTimeout(close, 200);
  }
  function open() {
    clearTimeout(timer);
    if (panel.isConnected) return;
    main.after(panel);
    main.setAttribute("aria-expanded", "true");
    const rect = list.getBoundingClientRect();
    const anchor = arrow.getBoundingClientRect();
    const left = rect.right + panel.offsetWidth > view.innerWidth - 8;
    main.classList.toggle("smart-left", left);
    panel.style.left =
      Math.max(8, left ? rect.left - panel.offsetWidth + 1 : rect.right - 1) +
      "px";
    panel.style.top =
      Math.max(
        8,
        Math.min(anchor.top - 5, view.innerHeight - panel.offsetHeight - 8),
      ) + "px";
    panel.scrollTop = 0;
    root.addEventListener("scroll", scroll, true);
  }
  arrow.onpointerenter = (event) => {
    if (event.pointerType !== "touch") open();
  };
  arrow.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  arrow.onpointerleave = panel.onpointerleave = delay;
  // Allow a slow crossing of the main item towards a left-opening menu.
  main.onpointermove = (e) => {
    if (
      e.target !== arrow &&
      e.movementX < 0 &&
      main.classList.contains("smart-left")
    )
      delay();
  };
  panel.addEventListener("click", () => setTimeout(close, 0));
  panel.onpointerenter = () => clearTimeout(timer);
  panel.onpointerover = (event) => event.stopPropagation();
  panel.onfocusin = () => clearTimeout(timer);
  panel.onfocusout = (e) => {
    if (!panel.contains(e.relatedTarget)) delay();
  };
  main.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    open();
    others[0].focus();
  });
  panel.onkeydown = (event) => {
    const index = others.indexOf(event.target);
    if (event.key === "ArrowLeft" || event.key === "Escape") {
      main.focus({ preventScroll: true });
      close();
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const step = event.key === "ArrowUp" ? -1 : 1;
      others[(index + others.length + step) % others.length].focus();
    } else if (event.key === "Home") others[0].focus();
    else if (event.key === "End") others.at(-1).focus();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
};

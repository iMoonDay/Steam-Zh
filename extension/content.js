(() => {
  const { page, identify, elements, changedElements } = globalThis.steamTitles;
  const mounted = new WeakSet();
  function mount(window) {
    const document = window.document;
    if (mounted.has(document)) return;
    mounted.add(document);
    let disposed = false;
    const events = new AbortController();
    const listen = (type, handler, capture = false) =>
      window.addEventListener(type, handler, {
        capture,
        signal: events.signal,
      });
    const records = new Map();
    const recent = new Map();
    let prefs,
      formatName,
      temporary = false,
      revision = 0,
      timer,
      lastPage;
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `<style>
:host{all:initial}*{box-sizing:border-box}
section{position:fixed;z-index:2147483647;background:#202930;border:1px solid #44535d;color:#f0f5f4;border-radius:6px;padding:5px;box-shadow:0 6px 24px #0006;font:14px/1.5 "Microsoft YaHei",sans-serif;width:min(208px,95vw);max-height:95vh;overflow:auto}
section:has(form:not([hidden])){width:min(350px,95vw)}
header{padding:5px 9px 8px;border-bottom:1px solid #ffffff24;margin-bottom:4px;overflow-wrap:anywhere}
small{display:block;color:#9cb4c3;font-size:12px}
button,input{font:inherit;color:inherit;border:0;border-radius:3px;padding:6px 10px}
button{background:transparent;text-align:left;cursor:pointer}
[role=menu]:not([hidden]){display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:4px}
[role=menu] button:not([hidden]){display:grid;place-items:center;height:34px}
svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
[role=menu] button:disabled{opacity:.45;cursor:default}
button:enabled:hover,button:focus-visible{background:#405463}
button[type=submit]{background:#14745c}
form{padding:5px;text-align:right}
input{width:100%;background:#111c23;margin-bottom:10px;outline-color:#78c7ef}
[role=alert]{color:#ffb1a7;overflow-wrap:anywhere;padding:0 8px}
</style><section hidden aria-label="游戏译名">
<header><span></span><small></small></header>
<div role="menu" aria-label="译名操作" aria-orientation="horizontal">
<button role="menuitem" id="edit" title="编辑" aria-label="编辑">
<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>
</button>
<button role="menuitem" id="clearManualName" title="清除手动译名" aria-label="清除手动译名">
<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21"/><path d="m5.082 11.09 8.828 8.828"/></svg>
</button>
<button role="menuitem" id="fill" title="汉化" aria-label="汉化">
<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>
</button>
<button role="menuitem" id="open" title="管理中心" aria-label="管理中心">
<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>
</button>
</div>
<form hidden>
<input maxlength="512" required aria-label="手动译名">
<button type="button" id="clearInEditor">清除手动译名</button>
<button type="button" id="close">取消</button>
<button type="submit">保存到手动指定</button></form><div role="alert"></div></section>`;
    const box = shadow.querySelector("section"),
      form = shadow.querySelector("form"),
      input = shadow.querySelector("input");
    const editButton = shadow.getElementById("edit");
    const clearButton = shadow.getElementById("clearManualName");
    const clearInEditor = shadow.getElementById("clearInEditor");
    const fillButton = shadow.getElementById("fill");
    const menu = shadow.querySelector('[role="menu"]');
    const error = shadow.querySelector('[role="alert"]');
    let target, anchor;
    const close = () => {
      box.hidden = true;
      form.hidden = true;
      menu.hidden = false;
      error.textContent = "";
      target = null;
    };
    function show(record, event) {
      close();
      if (!host.isConnected) document.documentElement.append(host);
      target = { record, id: record.id, saving: false };
      shadow.querySelector("span").textContent = record.original;
      shadow.querySelector("small").textContent = "AppID " + record.id;
      clearButton.hidden = clearInEditor.hidden = !record.data?.manualName;
      fillButton.disabled =
        prefs.offline ||
        !!record.data?.name ||
        record.data?.mode === "original";
      anchor = { x: event.clientX, y: event.clientY };
      box.hidden = false;
      position();
      editButton.focus({ preventScroll: true });
    }
    function position() {
      box.style.left =
        Math.max(
          0,
          Math.min(anchor.x, window.innerWidth - box.offsetWidth - 6),
        ) + "px";
      box.style.top =
        Math.max(
          0,
          Math.min(anchor.y, window.innerHeight - box.offsetHeight - 6),
        ) + "px";
    }
    async function call(type, fields = {}) {
      const reply = await chrome.runtime.sendMessage({ type, ...fields });
      if (reply.error) throw new Error(reply.error);
      return reply.data;
    }
    editButton.onclick = () => {
      const { record } = target;
      error.textContent = "";
      menu.hidden = true;
      form.hidden = false;
      input.value =
        record.data?.manualName || record.data?.name || record.original;
      position();
      input.focus({ preventScroll: true });
      input.select();
    };
    shadow.getElementById("open").onclick = () => {
      close();
      call("options");
    };
    shadow.getElementById("close").onclick = close;
    async function save(action) {
      const session = target;
      if (!session || session.saving) return;
      session.saving = true;
      try {
        // A virtualized row can be replaced while the user is typing.
        scan();
        if (session !== target) return;
        const { id } = session;
        const sameGame = [...records.values()].some(
          (r) => r.id === id && current(r),
        );
        if (!sameGame)
          throw new Error("当前列表未显示该游戏。请滚动至该游戏后重新保存。");
        const result = await call("edit", {
          id,
          action,
          name: action === "manual" ? input.value : undefined,
        });
        if (result.failed) throw new Error(result.error);
        // Steam desktop windows may not receive chrome.tabs broadcasts.
        recent.delete(id);
        for (const r of records.values()) if (r.id === id) r.version = -1;
        scan();
        if (target === session) close();
      } catch (e) {
        if (target === session) {
          error.textContent = e.message;
          position();
        }
      } finally {
        session.saving = false;
      }
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      save("manual");
    };
    fillButton.onclick = () => save("fill");
    clearButton.onclick = clearInEditor.onclick = () => save("clearManualName");

    function current(r) {
      return (
        records.get(r.el) === r &&
        r.el.isConnected &&
        r.text.parentNode === r.el &&
        r.text.data === r.written &&
        identify(r.el) === r.id
      );
    }
    function reveal(r) {
      r.hold?.cancel();
      r.hold = undefined;
    }
    function paint(r) {
      if (!current(r)) return;
      reveal(r);
      const value =
        temporary || !r.data || r.data.mode === "original" || r.data.skipped
          ? r.original
          : formatName(r.data.name, r.original, r.data.englishName);
      if (value !== r.written) r.text.data = r.written = value;
    }
    function release(r) {
      reveal(r);
      if (r === target?.record && form.hidden) close();
      if (r.text.data === r.written && r.text.parentNode === r.el)
        r.text.data = r.original;
      records.delete(r.el);
    }
    function scan(changes) {
      if (disposed) return;
      const scope = page();
      if (target && (!prefs?.[scope] || scope !== lastPage)) close();
      if (scope !== lastPage) {
        lastPage = scope;
        changes = undefined;
        recent.clear();
        revision++;
      }
      const enabled = !prefs || prefs[scope];
      const found = !enabled
        ? new Set()
        : changes
          ? changedElements(changes, records)
          : elements(document);
      if (changes && !found.size && !changes.some((m) => m.removedNodes.length))
        return;
      for (const r of records.values())
        if (
          (!changes && !found.has(r.el)) ||
          !r.el.isConnected ||
          (found.has(r.el) && !current(r)) ||
          r.scope !== scope
        ) {
          release(r);
        }
      const pending = [];
      for (const el of found) {
        let r = records.get(el);
        if (!r) {
          if (!el.getClientRects().length) continue;
          const id = identify(el);
          const text = [...el.childNodes].find(
            (n) => n.nodeType === 3 && n.data.trim(),
          );
          if (!id || !text || text.data.length > 512) continue;
          r = {
            id,
            scope,
            text,
            el,
            original: text.data,
            written: text.data,
            ticket: 0,
          };
          records.set(el, r);
          const cached = recent.get(id);
          if (cached?.original === r.original) {
            r.data = cached.data;
            paint(r);
          } else if (!temporary) {
            // Reserve the title's space until the local lookup returns. The
            // browser reveals it even if the extension stops responding.
            r.hold = el.animate({ visibility: ["hidden", "hidden"] }, 120);
          }
        }
        if (prefs && r.version !== revision) {
          r.ticket++;
          r.version = revision;
          pending.push({ ...r, record: r });
        }
      }
      if (pending.length) fetchNames(pending, revision, scope);
    }
    async function fetchNames(pending, version, scope) {
      const items = [
        ...new Map(
          pending.map(({ id, original }) => [id, { id, original }]),
        ).values(),
      ];
      try {
        const rows = await call("query", { items, page: scope });
        if (version !== revision || scope !== page()) return;
        for (const { record: r, ticket } of pending)
          if (ticket === r.ticket && current(r)) {
            r.data = rows[r.id];
            recent.set(r.id, { original: r.original, data: r.data });
            paint(r);
          }
      } catch (e) {
        for (const { record: r, ticket } of pending)
          if (ticket === r.ticket) reveal(r);
        console.error("Steam-Zh", e);
      }
    }
    function enqueue() {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        scan();
      }, 60);
    }
    const observer = new MutationObserver(scan);
    let settingsVersion = 0,
      refreshing = false;
    async function refresh() {
      const v = ++settingsVersion;
      refreshing = true;
      const next = await call("prefs");
      if (disposed || v !== settingsVersion) return;
      refreshing = false;
      recent.clear();
      prefs = next;
      formatName = globalThis.steamNameFormatter(prefs);
      revision++;
      observer.disconnect();
      if (
        prefs[page()] ||
        (page() !== "library" && (prefs.wishlist || prefs.store))
      ) {
        observer.observe(document, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: [
            "src",
            "href",
            "data-appid",
            "data-app-id",
            "data-ds-appid",
          ],
        });
      }
      scan();
    }
    function toggle(on) {
      if (temporary === on) return;
      temporary = on;
      for (const r of records.values()) paint(r);
    }
    listen(
      "contextmenu",
      (e) => {
        if (e.shiftKey || e.target === host || !prefs?.[page()]) return;
        let node = e.target;
        while (node && !records.has(node)) node = node.parentElement;
        const record = records.get(node);
        if (!record || !current(record)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        show(record, e);
      },
      true,
    );
    listen(
      "pointerdown",
      (e) => {
        if (target && e.target !== host) close();
      },
      true,
    );
    shadow.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === "Escape") close();
      if (
        menu.hidden ||
        !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
      )
        return;
      e.preventDefault();
      const items = [...menu.querySelectorAll("button:enabled:not([hidden])")];
      const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
      items[
        (items.indexOf(shadow.activeElement) + step + items.length) %
          items.length
      ].focus();
    });
    listen("keydown", (e) => {
      if (e.key === "Escape" && !e.isComposing) close();
      if (
        e.code === "AltRight" &&
        !e.repeat &&
        prefs?.[page()] &&
        e.target !== host &&
        !e.target.closest?.("input,textarea,[contenteditable]")
      )
        toggle(true);
    });
    listen("keyup", (e) => {
      if (e.code === "AltRight") toggle(false);
    });
    listen("blur", () => {
      if (form.hidden) close();
      toggle(false);
    });
    listen("popstate", enqueue);
    listen("resize", () => {
      if (target) position();
      enqueue();
    });
    listen(
      "scroll",
      () => {
        if (target && form.hidden) close();
        enqueue();
      },
      true,
    );
    function onMessage(m) {
      if (m.type !== "changed") return;
      if (!m.ids) refresh();
      else {
        const ids = new Set(m.ids);
        for (const id of ids) recent.delete(id);
        for (const r of records.values()) {
          if (!ids.has(r.id)) continue;
          r.ticket++;
          if (m.removed) {
            r.data = undefined;
            paint(r);
          } else r.version = -1;
        }
        if (!m.removed) enqueue();
      }
    }
    function onNameSettings(changes) {
      if (
        changes.englishNamesChanged &&
        prefs?.display === "custom" &&
        prefs.nameTemplate.includes("{英文原名}")
      )
        onMessage({
          type: "changed",
          ids: changes.englishNamesChanged.newValue.ids,
        });
      const next = changes.nameSettings?.newValue;
      if (!next) return;
      if (
        refreshing ||
        !prefs ||
        next.skip !== prefs.skip ||
        (next.display === "custom" &&
          next.nameTemplate.includes("{英文原名}") &&
          (prefs.display !== "custom" ||
            !prefs.nameTemplate.includes("{英文原名}")))
      ) {
        refresh();
        return;
      }
      Object.assign(prefs, next);
      formatName = globalThis.steamNameFormatter(prefs);
      for (const r of records.values()) if (r.data) paint(r);
    }
    chrome.storage.local.onChanged.addListener(onNameSettings);
    chrome.runtime.onMessage.addListener(onMessage);
    listen("pagehide", (event) => {
      if (event.persisted) return;
      disposed = true;
      events.abort();
      observer.disconnect();
      clearTimeout(timer);
      close();
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.storage.local.onChanged.removeListener(onNameSettings);
      for (const r of records.values()) release(r);
      host.remove();
      mounted.delete(document);
    });
    observer.observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    scan();
    refresh();
  }

  mount(window);
  if (page() !== "library" || window !== window.top) return;
  // Match queries in the isolated world so the page never receives the index.
  let index = { keys: {}, sort: {} },
    generation = 0,
    indexTimer;
  function answer(raw) {
    const query = raw
      .replace(/[®™]/g, "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\s·_-]+/g, "");
    const ids = [];
    if (query)
      for (const [id, keys] of Object.entries(index.keys))
        if (keys.includes(query)) ids.push(Number(id));
    document.dispatchEvent(
      new CustomEvent("steam-zh:matches", {
        detail: JSON.stringify({ raw, ids }),
      }),
    );
  }
  document.addEventListener("steam-zh:search", (event) => {
    if (typeof event.detail === "string") answer(event.detail);
  });
  let catalogEnabled = false;
  const requestCatalog = () =>
    document.dispatchEvent(new Event("steam-zh:read-catalog"));
  document.addEventListener("steam-zh:catalog", async (event) => {
    if (!catalogEnabled || typeof event.detail !== "string") return;
    try {
      const result = await chrome.runtime.sendMessage({
        type: "catalog",
        items: JSON.parse(event.detail),
      });
      if (result.error) throw new Error(result.error);
      fullIndex = true;
      await loadIndex();
    } catch (error) {
      document.dispatchEvent(new Event("steam-zh:reset-catalog"));
      console.error("Steam-Zh", error);
    }
  });
  const pendingIds = new Set();
  let fullIndex = true;
  async function loadIndex() {
    clearTimeout(indexTimer);
    const version = ++generation;
    const patch = fullIndex ? undefined : [...pendingIds];
    const result = await chrome.runtime.sendMessage({
      type: "libraryIndex",
      ids: patch,
    });
    if (version !== generation) return;
    if (result.error) throw new Error(result.error);
    fullIndex = false;
    pendingIds.clear();
    if (patch) {
      for (const id of patch) {
        delete index.keys[id];
        delete index.sort[id];
      }
      Object.assign(index.keys, result.data.keys);
      Object.assign(index.sort, result.data.sort);
    } else index = result.data;
    if (catalogEnabled !== index.enabled) {
      catalogEnabled = index.enabled;
      scheduleScans();
      if (catalogEnabled) requestCatalog();
      else document.dispatchEvent(new Event("steam-zh:reset-catalog"));
    }
    document.dispatchEvent(
      new CustomEvent("steam-zh:sort", {
        detail: JSON.stringify({
          sort: result.data.sort,
          ids: patch,
          searchEnabled: index.searchEnabled,
          sortEnabled: index.sortEnabled,
        }),
      }),
    );
  }
  function changed(message) {
    if (message.type !== "changed") return;
    generation++;
    clearTimeout(indexTimer);
    if (!message.ids) fullIndex = true;
    else for (const id of message.ids) pendingIds.add(id);
    indexTimer = setTimeout(loadIndex, 180);
  }
  chrome.runtime.onMessage.addListener(changed);
  function onNameIndexChange({ nameSettings }) {
    if (
      nameSettings &&
      nameSettings.oldValue?.skip !== nameSettings.newValue?.skip
    )
      changed({ type: "changed" });
  }
  chrome.storage.local.onChanged.addListener(onNameIndexChange);
  loadIndex();
  document.addEventListener("steam-zh:desktop", ({ view }) => {
    if (!view || view.closed || view.opener !== window) return;
    try {
      if (view.origin === location.origin) mount(view);
    } catch (error) {
      if (error.name !== "SecurityError") throw error;
    }
  });
  // Steam can create or replace the desktop long after index.html loads.
  const discover = () =>
    document.dispatchEvent(new Event("steam-zh:find-desktop"));
  let discovery, catalogTimer;
  function scheduleScans() {
    clearInterval(discovery);
    clearInterval(catalogTimer);
    if (!catalogEnabled) return;
    discover();
    discovery = setInterval(discover, document.hidden ? 6000 : 1500);
    catalogTimer = setInterval(requestCatalog, document.hidden ? 60000 : 10000);
  }
  document.addEventListener("visibilitychange", () => {
    scheduleScans();
    if (catalogEnabled && !document.hidden) requestCatalog();
  });
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    clearInterval(discovery);
    clearInterval(catalogTimer);
    clearTimeout(indexTimer);
    chrome.runtime.onMessage.removeListener(changed);
    chrome.storage.local.onChanged.removeListener(onNameIndexChange);
  });
})();

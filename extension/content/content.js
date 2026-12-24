(() => {
  const { page, identify, elements, changedElements, readTitle, visible } =
    globalThis.steamTitles;
  // Steam keeps the app overview in the launcher, even for desktop popups.
  function libraryOriginal(id, text) {
    if (!text.endsWith("]")) return text;
    let original = text;
    function readBranch({ detail }) {
      const [name, branch] = JSON.parse(detail);
      if (text === `${name} [${branch}]`) original = name;
    }
    document.addEventListener("steam-zh:branch", readBranch);
    document.dispatchEvent(
      new CustomEvent("steam-zh:read-branch", { detail: Number(id) }),
    );
    document.removeEventListener("steam-zh:branch", readBranch);
    return original;
  }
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
    if(["library","community"].includes(page()))
      globalThis.mountAchievements(window,page(),events.signal);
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
:host{all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none}*{box-sizing:border-box}
section{position:fixed;z-index:2;pointer-events:auto;background:#202930;border:1px solid #44535d;color:#f0f5f4;border-radius:6px;padding:5px;box-shadow:0 6px 24px #0006;font:14px/1.5 "Microsoft YaHei",sans-serif;width:min(208px,95vw);max-height:95vh;overflow:auto}
#backdrop{position:fixed;inset:0;z-index:1;pointer-events:auto;background:transparent;touch-action:none}
#namesPopup{width:min(330px,95vw)}
#names button[data-smart-key]{overflow-wrap:anywhere}
#names button[data-smart-key] small{margin-top:3px;text-align:left}
#names .smart-score{display:inline-block;white-space:nowrap;font:inherit;color:#8fe4c6;background:#26463f;padding:1px 5px;border-radius:4px;margin-left:6px}
#names .smart-origin{display:block;margin-top:3px}
#names [data-smart-key] > span:first-child{flex:1;min-width:0}
#names button[aria-expanded]{padding-right:0}
#names .smart-arrow{align-self:stretch;display:grid;place-items:center;flex:none;width:32px;border-left:1px solid #ffffff24;margin-block:-6px}
.smart-arrow::before{content:"";width:7px;height:7px;border:solid currentColor;border-width:2px 2px 0 0;transform:rotate(45deg)}
.smart-left .smart-arrow::before{transform:rotate(-135deg)}
.smart-arrow:hover,#names [aria-current=true]{background:#226655}
.smart-options{position:fixed;z-index:3;max-height:calc(100vh - 16px);overflow:auto;background:#202930;border:1px solid #44535d;border-radius:6px;padding:5px;width:min(260px,48vw);box-shadow:0 6px 24px #0006}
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
form:not([hidden]){display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:4px;padding:5px}
#clearInEditor:not([hidden]){display:grid;grid-column:1;place-items:center;width:30px;height:30px;padding:4px}
#clearInEditor svg{width:17px;height:17px}
#close{grid-column:2}
form button[type=submit]{grid-column:3}
form input{grid-column:1/-1;margin:0 0 5px}
#namesTools{display:flex;align-items:center;gap:3px;padding:2px 4px}
#namesStatus{margin-right:auto;margin-left:11px;min-width:0;overflow:hidden;color:#9cb4c3;font-size:12px;text-overflow:ellipsis;white-space:nowrap}
#namesTools button{display:grid;place-items:center;width:30px;height:30px;padding:4px}
#namesTools svg{width:17px;height:17px}
#names{display:grid;gap:4px;padding:5px}#names button{display:flex;align-items:center;gap:8px;width:100%;text-align:left}#names button small{margin-left:auto;text-align:right}#names [role=status]{padding:5px 8px;color:#9cb4c3}
input{width:100%;background:#111c23;margin-bottom:10px;outline-color:#78c7ef}
[role=alert]{color:#ffb1a7;overflow-wrap:anywhere;padding:0 8px}
</style><div id="backdrop" hidden aria-hidden="true"></div>
<section id="gameMenu" hidden aria-label="应用名称翻译">
<header><span></span><small></small></header>
<div role="menu" aria-label="译名操作" aria-orientation="horizontal">
<button role="menuitem" id="edit" data-tip="编辑" aria-label="编辑">
<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>
</button>
<button role="menuitem" id="fill" data-tip="汉化" aria-label="汉化">
<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>
</button>
<button role="menuitem" id="getAchievements" data-tip="拉取成就" aria-label="拉取成就">
<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v5a5 5 0 0 1-10 0zM7 5H3v2q0 4 5 4M17 5h4v2q0 4-5 4M12 13v7M7 21h10"/></svg>
</button>
<button role="menuitem" id="open" data-tip="管理中心" aria-label="管理中心">
<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>
</button>
</div>
<form hidden>
<input maxlength="512" required aria-label="手动翻译">
<button type="button" id="clearInEditor" data-tip="重置" aria-label="重置" hidden>
<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 2v6h6"/><path d="M3.05 11a9 9 0 1 0 .5-4.5L3 8"/></svg>
</button>
<button type="button" id="close">取消</button>
<button type="submit">保存</button></form><div role="alert"></div></section>
<section id="namesPopup" hidden role="dialog" aria-label="生效译文">
<div id="namesTools">
<span id="namesStatus" role="status">选择译文</span>
<button type="button" id="refreshNames" data-tip="重新查询" aria-label="重新查询">
<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M5.64 5.64A9 9 0 0 1 20 12"/><path d="M4 12a9 9 0 0 0 14.36 6.36"/></svg>
</button>
<button type="button" id="closeNames" data-tip="关闭" aria-label="关闭">
<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 6-12 12"/><path d="m6 6 12 12"/></svg>
</button>
</div>
<div id="names" aria-label="生效译文列表" role="list"></div>
</section>`;
    globalThis.steamPanel(shadow, events.signal);
    const box = shadow.getElementById("gameMenu"),
      backdrop = shadow.getElementById("backdrop"),
      form = shadow.querySelector("form"),
      input = shadow.querySelector("input");
    const editButton = shadow.getElementById("edit");
    const clearInEditor = shadow.getElementById("clearInEditor");
    const fillButton = shadow.getElementById("fill");
    const names = shadow.getElementById("names");
    const namesStatus = shadow.getElementById("namesStatus");
    const namesPopup = shadow.getElementById("namesPopup");
    const refreshNamesButton = shadow.getElementById("refreshNames");
    const menu = shadow.querySelector('[role="menu"]');
    const error = shadow.querySelector('[role="alert"]');
    let target,
      anchor,
      latestNameResult,
      namesResultKey = "";
    const close = () => {
      box.hidden = true;
      backdrop.hidden = true;
      form.hidden = true;
      menu.hidden = false;
      namesPopup.hidden = true;
      names.replaceChildren();
      namesStatus.textContent = "选择译文";
      latestNameResult = undefined;
      namesResultKey = "";
      error.textContent = "";
      target = null;
    };
    function show(record, event) {
      close();
      if (!host.isConnected) document.documentElement.append(host);
      target = { record, id: record.id, saving: false };
      shadow.querySelector("span").textContent = record.original;
      shadow.querySelector("small").textContent = "AppID " + record.id;
      fillButton.disabled = (prefs.offline && !record.data?.hasSmart) || record.data?.mode === "locked";
      shadow.getElementById("getAchievements").disabled=prefs.offline||!prefs.textGroups.includes("achievement");
      anchor = { x: event.clientX, y: event.clientY };
      backdrop.hidden = false;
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
    function positionNamesPopup() {
      const rect = box.getBoundingClientRect();
      const width = namesPopup.offsetWidth;
      const height = namesPopup.offsetHeight;
      const gap = 8;
      const right = rect.right + gap;
      const left = rect.left - width - gap;
      let x, y;
      if (right + width <= window.innerWidth - 6) {
        x = right;
        y = rect.top;
      } else if (left >= 6) {
        x = left;
        y = rect.top;
      } else {
        x = Math.max(
          6,
          Math.min(rect.right - width, window.innerWidth - width - 6),
        );
        const below = rect.bottom + gap;
        const above = rect.top - height - gap;
        y =
          below + height <= window.innerHeight - 6
            ? below
            : above >= 6
              ? above
              : Math.max(
                  6,
                  Math.min(rect.top, window.innerHeight - height - 6),
                );
      }
      namesPopup.style.left = x + "px";
      namesPopup.style.top =
        Math.max(6, Math.min(y, window.innerHeight - height - 6)) + "px";
    }
    async function call(type, fields = {}) {
      const reply = await chrome.runtime.sendMessage({ type, ...fields });
      if (reply.error) throw new Error(reply.error);
      return reply.data;
    }
    backdrop.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      close();
    });
    backdrop.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const { clientX, clientY, shiftKey } = e;
      close();
      const underlying = document
        .elementsFromPoint(clientX, clientY)
        .find((element) => element !== host && !host.contains(element));
      if (!underlying) return;
      underlying.dispatchEvent(
        new window.MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window,
          clientX,
          clientY,
          button: 2,
          buttons: 0,
          shiftKey,
        }),
      );
    });
    backdrop.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
      },
      { passive: false },
    );
    editButton.onclick = () => {
      const { record } = target;
      error.textContent = "";
      namesPopup.hidden = true;
      names.replaceChildren();
      namesStatus.textContent = "选择译文";
      latestNameResult = undefined;
      namesResultKey = "";
      menu.hidden = true;
      form.hidden = false;
      input.removeAttribute("aria-invalid");
      input.value =
        record.data?.manualName || record.data?.name || record.original;
      updateResetButton();
      position();
      input.focus({ preventScroll: true });
      input.select();
    };
    shadow.getElementById("getAchievements").onclick=async e=>{
      if(!target||!e.isTrusted)return;
      const game=target;
      try{
        const message=await call("achievementStart",{mode:"sync",ids:[game.id]});
        if(target===game)error.textContent=message;
      }catch(e){if(target===game)error.textContent=e.message}
      if(target===game)position();
    };
    shadow.getElementById("open").onclick = () => {
      close();
      call("options");
    };
    shadow.getElementById("close").onclick = close;
    shadow.getElementById("closeNames").onclick = () => {
      namesPopup.hidden = true;
      names.replaceChildren();
      namesStatus.textContent = "选择译文";
      latestNameResult = undefined;
      namesResultKey = "";
      fillButton.focus({ preventScroll: true });
    };
    refreshNamesButton.onclick = () => lookupNames(target, true);
    function updateResetButton() {
      clearInEditor.hidden =
        input.value.trim() === target?.record.original.trim();
    }
    input.addEventListener("invalid", e => {
      e.preventDefault();
      error.textContent = "请填写译文";
      input.setAttribute("aria-invalid","true");
      input.focus();
      position();
    });
    input.addEventListener("input", () => {
      input.removeAttribute("aria-invalid");
      error.textContent = "";
      updateResetButton();
    });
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
      save(
        input.value.trim() === target?.record.original.trim()
          ? "clearManualName"
          : "manual",
      );
    };
    clearInEditor.onclick = () => {
      if (!target) return;
      input.value = target.record.original;
      updateResetButton();
      input.focus({ preventScroll: true });
    };
    async function lookupNames(session = target, refresh = false) {
      if (!session || session.saving) return;
      session.saving = true;
      refreshNamesButton.disabled = true;
      namesPopup.hidden = false;
      namesStatus.textContent = "正在查询所有翻译来源…";
      positionNamesPopup();
      refreshNamesButton.focus({ preventScroll: true });
      try {
        const result = await call(refresh ? "previewNames" : "availableNames", {
          id: session.id,
        });
        if (target !== session || box.hidden || namesPopup.hidden) return;
        namesStatus.textContent = "选择译文";
        latestNameResult = result;
        const resultKey = JSON.stringify(
          result.candidates.map(({ library, label, name, smartKey, relevance, baseOriginal }) => ({
            smartKey,
            relevance,
            baseOriginal,
            selected: smartKey && result.smartKey === smartKey,
            library,
            label,
            name,
          })),
        );
        if (resultKey === namesResultKey) {
          positionNamesPopup();
          return;
        }
        namesResultKey = resultKey;
        names.replaceChildren();
        refreshNamesButton.focus({ preventScroll: true });
        positionNamesPopup();
        if (!result.candidates.length) {
          const empty = document.createElement("span");
          empty.setAttribute("role", "status");
          empty.textContent = "未找到译名";
          names.append(empty);
          positionNamesPopup();
          return;
        }
        for (const candidate of result.candidates) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = candidate.name;
          const source = document.createElement("small");
          source.textContent = candidate.label;
          if (candidate.library === "smart") {
            button.dataset.smartKey = candidate.smartKey;
            button.dataset.relevance = candidate.relevance;
            button.dataset.baseOriginal = candidate.baseOriginal;
            const text = document.createElement("span");
            text.append(button.firstChild, source);
            button.append(text);
            if (result.smartKey === candidate.smartKey) {
              button.setAttribute("aria-current", "true");
              text.prepend("✓ ");
            }
          } else button.append(source);
          button.onclick = async () => {
            if (session !== target) return;
            button.disabled = true;
            session.saving = true;
            refreshNamesButton.disabled = true;
            try {
              await call("applyNames", {
                items: [
                  {
                    id: session.id,
                    entries: latestNameResult.entries,
                    library: candidate.library,
                    smartKey: candidate.smartKey,
                    name: candidate.name,
                  },
                ],
              });
              recent.delete(session.id);
              for (const record of records.values())
                if (record.id === session.id) record.version = -1;
              scan();
              close();
            } catch (error) {
              const status =
                names.querySelector('[role="status"]') ||
                document.createElement("span");
              status.setAttribute("role", "status");
              status.textContent = error.message;
              names.append(status);
              positionNamesPopup();
              button.disabled = false;
            } finally {
              session.saving = false;
              refreshNamesButton.disabled = prefs.offline;
            }
          };
          names.append(button);
        }
        globalThis.steamSmartMenu(names);
        positionNamesPopup();
      } catch (error) {
        if (target !== session || box.hidden || namesPopup.hidden) return;
        namesStatus.textContent = "查询失败";
        positionNamesPopup();
      } finally {
        session.saving = false;
        refreshNamesButton.disabled = prefs.offline;
      }
    }
    fillButton.onclick = () => lookupNames();

    function current(r) {
      return (
        records.get(r.el) === r &&
        r.el.isConnected &&
        r.text.parentNode === r.el &&
        r.text.data === r.written &&
        identify(r.el, r.original) === r.id
      );
    }
    function reveal(r) {
      r.hold?.cancel();
      r.hold = undefined;
    }
    function paint(r) {
      if (!current(r)) return;
      reveal(r);
      const name =
        temporary || !r.data || r.data.mode === "original" || r.data.skipped
          ? r.original
          : formatName(r.data.name, r.original, r.data.englishName);
      const value = r.prefix + name + r.suffix;
      if (value !== r.written) r.text.data = r.written = value;
    }
    function release(r) {
      reveal(r);
      if (r === target?.record && form.hidden) close();
      if (r.text.data === r.written && r.text.parentNode === r.el)
        r.text.data = r.prefix + r.original + r.suffix;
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
          if (!visible(el, observer)) continue;
          const id = identify(el);
          if (!id) continue;
          const title = readTitle(el, records);
          if (!title) continue;
          const { text, prefix } = title;
          const original =
            scope === "library"
              ? libraryOriginal(id, title.original)
              : title.original;
          r = {
            id,
            scope,
            text,
            el,
            original,
            prefix,
            suffix: text.data.slice(prefix.length + original.length),
            written: text.data,
            ticket: 0,
          };
          records.set(el, r);
          const cached = recent.get(id);
          if (cached?.original === r.original) {
            r.data = cached.data;
            paint(r);
          } else if (
            !temporary &&
            el.localName !== "title" &&
            !el.querySelector("a")
          ) {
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
      if (!prefs.translateApps)
        for (const key of ["community", "store", "wishlist", "library"])
          prefs[key] = false;
      formatName = globalThis.steamNameFormatter(prefs);
      revision++;
      observer.disconnect();
      if (
        prefs[page()] ||
        (["store", "wishlist"].includes(page()) && (prefs.wishlist || prefs.store))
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
            "data-background-image-url",
            "id",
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
        // The details block also contains publisher, genre and developer links.
        if (node !== e.target && node.querySelector("a")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        show(record, e);
      },
      true,
    );
    listen(
      "pointerdown",
      (e) => {
        if (target && (e.button === 1 || e.button === 2)) {
          close();
          return;
        }
        if (target && e.target !== host) close();
      },
      true,
    );
    listen(
      "mousedown",
      (e) => {
        if (target && (e.button === 1 || e.button === 2)) close();
      },
      true,
    );
    shadow.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === "Escape") {
        if (!namesPopup.hidden) {
          namesPopup.hidden = true;
          names.replaceChildren();
          namesStatus.textContent = "选择译文";
          latestNameResult = undefined;
          namesResultKey = "";
          fillButton.focus({ preventScroll: true });
        } else close();
      }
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
    listen(
      "keydown",
      (e) => {
        if (e.key !== "Tab" || !target) return;
        const panel = !namesPopup.hidden
          ? namesPopup
          : !form.hidden
            ? form
            : menu;
        const controls = [
          ...panel.querySelectorAll(
            "button:enabled:not([hidden]),input:enabled:not([hidden])",
          ),
        ];
        if (!controls.length) return;
        const index = controls.indexOf(shadow.activeElement);
        const next =
          index < 0
            ? e.shiftKey
              ? controls.length - 1
              : 0
            : (index + (e.shiftKey ? -1 : 1) + controls.length) %
              controls.length;
        e.preventDefault();
        controls[next].focus({ preventScroll: true });
      },
      true,
    );
    listen("keyup", (e) => {
      if (e.code === "AltRight") toggle(false);
    });
    listen("blur", () => {
      if (form.hidden) close();
      toggle(false);
    });
    listen("popstate", enqueue);
    listen("resize", () => {
      if (target) {
        position();
        if (!namesPopup.hidden) positionNamesPopup();
      }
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
  let catalogEnabled = false, discoverWindows = false;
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
      // Ownership, collection and type changes do not affect search or sort.
      if (!result.data?.length) return;
      for (const id of result.data) pendingIds.add(id);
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
    if (catalogEnabled !== index.enabled || discoverWindows !== index.discoverWindows) {
      discoverWindows = index.discoverWindows;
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
  let discovery, catalogTimer, initialScan;
  document.addEventListener("steam-zh:installed",({detail})=>{
    if(discoverWindows&&typeof detail==="string")
      chrome.runtime.sendMessage({type:"installedGames",ids:JSON.parse(detail)}).catch(()=>{});
  });
  function scanGames(){
    document.dispatchEvent(new Event("steam-zh:read-installation"));
    if(catalogEnabled)requestCatalog();
  }
  function scheduleScans() {
    clearInterval(discovery);
    clearInterval(catalogTimer);
    clearTimeout(initialScan);
    if (!discoverWindows) return;
    discover();
    discovery = setInterval(discover, document.hidden ? 6000 : 1500);
    scanGames();
    initialScan=setTimeout(scanGames,2000);
    catalogTimer = setInterval(scanGames, document.hidden ? 60000 : 10000);
  }
  document.addEventListener("visibilitychange", () => {
    scheduleScans();
    if (catalogEnabled && !document.hidden) requestCatalog();
  });
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    clearInterval(discovery);
    clearInterval(catalogTimer);
    clearTimeout(initialScan);
    clearTimeout(indexTimer);
    chrome.runtime.onMessage.removeListener(changed);
    chrome.storage.local.onChanged.removeListener(onNameIndexChange);
  });
})();

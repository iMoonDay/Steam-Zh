globalThis.mountAchievements = function (window, page, life) {
  const { document, location } = window;
  const client = page === "library";
  const exclude =
    "[hidden],[aria-hidden=true],.bb_spoiler,.spoiler,script,style,textarea,input,button,[contenteditable]";
  const active = () =>
    prefs?.[page] && prefs.textGroups.includes("achievement");
  const listen = (name, fn, capture = false) =>
    window.addEventListener(name, fn, { capture, signal: life });
  const records = new Map();
  let prefs,
    generation = 0,
    timer,
    alt = false,
    currentURL,
    popup;
  async function call(type, data = {}) {
    const result = await chrome.runtime.sendMessage({ type, ...data });
    if (result.error) throw Error(result.error);
    return result.data;
  }
  function paint(node, r, restore = false) {
    if (node.data !== r.last) {
      if (r.style?.[0].style.whiteSpace === "pre-line")
        r.style[0].style.whiteSpace = r.style[1];
      return;
    }
    const value =
      restore || alt ? r.item.original : (r.row?.display ?? r.item.original);
    const next = r.raw.replace(r.item.original, () => value);
    if (next !== r.last) node.data = r.last = next;
    if (
      !restore &&
      !alt &&
      value.includes("\n") &&
      prefs.textDisplay === "lines" &&
      node.parentElement?.childNodes.length === 1
    ) {
      if (!r.style)
        r.style = [node.parentElement, node.parentElement.style.whiteSpace];
      node.parentElement.style.whiteSpace = "pre-line";
    } else if (r.style) {
      const [el, previous] = r.style;
      if (el.style.whiteSpace === "pre-line") el.style.whiteSpace = previous;
      r.style = undefined;
    }
  }
  function discover() {
    const found = new Map();
    if (!active() || !prefs.textGroups.length) return found;
    const path = location.pathname;
    const appId =
      path.match(/\/(?:achievements|stats|games)\/(\d+)(?:\/|$)/)?.[1] ??
      document
        .querySelector('a[href*="steampowered.com/app/"]')
        ?.href.match(/\/app\/(\d+)/)?.[1];
    function add(el, kind, icon) {
      if (!el || el.closest(exclude)) return;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) {
        const parent = node.parentElement;
        if (
          found.has(node) ||
          parent.closest(exclude) ||
          !parent.checkVisibility({
            checkVisibilityCSS: true,
            checkOpacity: true,
          })
        )
          continue;
        const old = records.get(node);
        const raw = node.data === old?.last ? old.raw : node.data;
        const original = raw.trim();
        if (
          !original ||
          original.length > 12000 ||
          !/\p{L}/u.test(original) ||
          /^https?:\/\/\S+$/.test(original)
        )
          continue;
        const item = { kind, original, appId, icon };
        if (client) {
          let info;
          const receive = (e) => {
            info = JSON.parse(e.detail);
          };
          parent.addEventListener("steam-zh:achievement", receive);
          parent.dispatchEvent(
            new window.CustomEvent("steam-zh:read-achievement", {
              detail: JSON.stringify([
                kind.endsWith(".name") ? "strName" : "strDescription",
                original,
              ]),
            }),
          );
          parent.removeEventListener("steam-zh:achievement", receive);
          if (!info?.appId || !/^[1-9]\d{0,9}$/.test(info.appId)) continue;
          Object.assign(item, info);
        }
        found.set(node, item);
      }
    }
    if (client) {
      // Current Steam panel and tooltip use schema fields. Only accept text
      // matching the achievement object, never the hidden placeholder.
      for (const el of document.querySelectorAll(
        ".FG2fskqwjdY-:not(.jAdOiQfiTMg-),._2KGKjN-sgQI-",
      )) {
        add(el, "achievement.name");
        add(el, "achievement.description");
      }
      for (const el of document.querySelectorAll(
        ".wbX1SNFc-dk-,._2OfsOk14b-E-,[class*='AchievementName']",
      ))
        add(el, "achievement.name");
      for (const el of document.querySelectorAll(
        ".ZwALGlXkFIw-,.z5xp6jmsVUo-,.yierbQ6Y0bU-,[class*='AchievementDescription']",
      ))
        add(el, "achievement.description");
    } else if (appId) {
      for (const el of document.querySelectorAll(
        ".achieveTxt h3, .achieveTxtHolder h3, .achieveRow .achieveName",
      ))
        add(el, "achievement.name");
      for (const el of document.querySelectorAll(
        ".achieveTxt h5, .achieveTxtHolder h5, .achieveRow .achieveDesc",
      ))
        add(el, "achievement.description");
      if (/^\/achievements\/\d+/.test(path))
        for (const title of document.querySelectorAll("div > div > h1")) {
          const text = title.parentElement.parentElement,
            card = text.parentElement;
          const img = card?.querySelector(
            'img[src*="/images/apps/' + appId + '/"]',
          );
          if (!img || card.querySelectorAll("h1").length !== 1) continue;
          const icon = new URL(img.src).pathname.split("/").pop();
          add(title, "achievement.name", icon);
          add(
            text.querySelector(":scope > span"),
            "achievement.description",
            icon,
          );
        }
    }
    return found;
  }
  function schedule() {
    // A continuously animated hover panel must not postpone discovery forever.
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      scan();
    }, 100);
  }
  async function scan() {
    if (!chrome.runtime?.id) return;
    if (currentURL !== location.href) {
      currentURL = location.href;
      generation++;
      close();
    }
    const found = discover();
    for (const [node, r] of records) {
      const item = found.get(node);
      if (
        !item ||
        r.last !== node.data ||
        JSON.stringify(r.item) !== JSON.stringify(item)
      ) {
        paint(node, r, true);
        records.delete(node);
      }
    }
    const pending = [];
    for (const [node, item] of found) {
      let r = records.get(node);
      if (!r) {
        r = { item, last: node.data, raw: node.data };
        records.set(node, r);
      }
      if (r.generation === generation) continue;
      r.generation = generation;
      pending.push([node, r]);
    }
    const rev = generation;
    for (let i = 0; i < pending.length; i += 50) {
      if (generation !== rev) return;
      const part = pending.slice(i, i + 50);
      try {
        const rows = await call("textRead", {
          items: part.map(([, r]) => r.item),
        });
        if (generation !== rev) return;
        for (const [j, [node, r]] of part.entries()) {
          if (records.get(node) !== r) continue;
          r.row = rows[j];
          paint(node, r);
        }
      } catch (e) {
        if (rev === generation) console.warn("Steam-Zh", e.message);
      }
    }
  }
  let editorEvents;
  function close() {
    editorEvents?.abort();
    popup?.remove();
    popup = null;
  }
  function show(event, r) {
    close();
    const host = document.createElement("div");
    popup = host;
    host.dataset.steamZhEditor = "";
    host.style.cssText = "all:initial;position:fixed;z-index:2147483647";
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `<style>
      form{background:#202930;color:#f1f5f7;border:1px solid #485761;border-radius:10px;
      box-shadow:0 10px 32px #0006;font:14px/1.55 "Microsoft YaHei UI",sans-serif;padding:14px;
      box-sizing:border-box;width:min(360px,94vw);max-height:92vh;overflow:auto}
      header,footer,form>div{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      b{flex:1}p{margin:10px 0;max-height:18vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
      textarea{box-sizing:border-box;width:100%;color:inherit;resize:vertical;font:inherit;background:#161e24;
      border:1px solid #43555d;border-radius:5px;padding:8px}
      form>div,footer{margin-top:9px}button{font:inherit;cursor:pointer;border:none;background:#35464f;color:inherit;border-radius:5px;padding:5px 10px}
      button:hover{background:#415862}button:disabled{opacity:.5;cursor:default}
      button[type=submit]{margin-left:auto;background:#087859}small{display:block;margin-top:10px;color:#a6bdca}
      </style><form>
      <header><b></b><button type="button" id="copy">复制原文</button><button type="button" id="close" aria-label="关闭">×</button></header>
      <p></p><textarea aria-label="译文" rows="4" maxlength="24000" placeholder="输入中文译文"></textarea>
      <div><label><input type="checkbox" id="lock">锁定译文</label><label><input type="checkbox" id="keep">保留原文</label></div>
      <small role="status"></small>
      <footer><button type="button" id="ai">AI 汉化当前游戏</button><button type="button" id="copyText">复制译文</button>
      <button type="submit">保存</button></footer></form>`;
    editorEvents = new AbortController();
    const { signal } = editorEvents;
    globalThis.steamPanel(shadow, signal);
    const $ = (s) => shadow.querySelector(s);
    const row = r.row;
    let expected = row.revision;
    $("b").textContent = row.label;
    $("p").textContent = r.item.original;
    const value = $("textarea"),
      status = $("small");
    value.value = row.translation;
    $("#keep").checked = row.keep;
    $("#lock").checked = row.locked;
    $("#ai").disabled = prefs.offline;
    status.textContent =
      (row.source ? row.source + " · " : "") +
      (prefs.offline ? "离线模式" : "AI 将补译当前游戏全部缺译成就。");
    $("#close").onclick = close;
    const copy = async (text) => {
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = "已复制";
      } catch {
        status.textContent = "无法访问剪贴板";
      }
    };
    $("#copy").onclick = () => copy(r.item.original);
    $("#copyText").onclick = () => copy(value.value);
    function busy(on) {
      for (const el of shadow.querySelectorAll(
        "button:not(#close),input,textarea",
      ))
        el.disabled = on;
      if (!on) $("#ai").disabled = prefs.offline;
    }
    $("#ai").onclick = async (e) => {
      if (!e.isTrusted) return;
      busy(true);
      try {
        const task = { mode: "ai", ids: [r.item.appId] };
        const plan = await call("achievementPlan", task);
        if (signal.aborted) return;
        if (!plan.count) throw Error("没有待补译的成就，请先拉取成就");
        if (!plan.source) throw Error("请配置适用于成就的 AI 服务");
        if (
          await globalThis.steamConfirm(shadow, signal, {
            ...plan,
            source: plan.name,
          })
        )
          status.textContent = await call("achievementStart", {
            ...task,
            source: plan.source,
          });
      } catch (e) {
        status.textContent = e.message;
      } finally {
        busy(false);
      }
    };
    value.oninput = () => {
      if (value.hasAttribute("aria-invalid")) {
        value.removeAttribute("aria-invalid");
        status.textContent = "";
      }
    };
    value.onkeydown = (e) => {
      if (e.ctrlKey && e.key === "Enter") $("form").requestSubmit();
    };
    $("form").onsubmit = async (e) => {
      e.preventDefault();
      if ($("#lock").checked && !value.value.trim()) {
        status.textContent = "请先填写译文";
        value.setAttribute("aria-invalid", "true");
        value.focus();
        return;
      }
      busy(true);
      try {
        await call("textEdit", {
          items: [r.item],
          translation: value.value,
          locked: $("#lock").checked,
          keep: $("#keep").checked,
          time: expected,
        });
        if (popup === host) close();
      } catch (error) {
        status.textContent = error.message;
        busy(false);
      }
    };
    document.documentElement.append(host);
    host.style.left =
      Math.max(
        4,
        Math.min(event.clientX, window.innerWidth - host.offsetWidth - 8),
      ) + "px";
    host.style.top =
      Math.max(
        4,
        Math.min(event.clientY, window.innerHeight - host.offsetHeight - 8),
      ) + "px";
    value.focus({ preventScroll: true });
  }
  listen(
    "contextmenu",
    (event) => {
      if (
        !event.isTrusted ||
        event.shiftKey ||
        event.defaultPrevented ||
        !active() ||
        event.target === popup
      )
        return;
      const pos = document.caretPositionFromPoint?.(
        event.clientX,
        event.clientY,
      );
      const node = pos?.offsetNode;
      const find = () =>
        records.has(node)
          ? node
          : Array.from(records.keys()).find(
              (n) => n.parentElement === event.target,
            );
      let target = find();
      let pending;
      if (!target || records.get(target).last !== target.data) {
        pending = scan();
        target = find();
      }
      if (!target) return;
      const r = records.get(target);
      event.preventDefault();
      if (r.row) show(event, r);
      else
        Promise.resolve(
          pending ??
            call("textRead", { items: [r.item] }).then(
              ([row]) => (r.row = row),
            ),
        )
          .then(() => {
            if (r.row && records.get(target) === r && target.data === r.last)
              show(event, r);
          })
          .catch(console.warn);
    },
    true,
  );
  listen(
    "pointerdown",
    (e) => {
      if (popup && e.target !== popup) close();
    },
    true,
  );
  function toggle(value) {
    if (value === alt) return;
    alt = value;
    for (const [node, r] of records) paint(node, r);
  }
  listen(
    "keydown",
    (e) => {
      if (e.key === "Escape" && !popup?.hasAttribute("data-confirming"))
        close();
      if (e.code === "AltRight") toggle(true);
    },
    true,
  );
  listen(
    "keyup",
    (e) => {
      if (e.code === "AltRight") toggle(false);
    },
    true,
  );
  listen("blur", () => toggle(false));
  let request = 0;
  async function refresh() {
    const id = ++request;
    const next = await call("prefs");
    if (id !== request) return;
    prefs = next;
    generation++;
    if (!active() || !prefs.textGroups.length) close();
    schedule();
  }
  const observer = new MutationObserver(schedule);
  observer.observe(document, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: [
      "hidden",
      "aria-hidden",
      "open",
      "href",
      "alt",
      "class",
      "style",
      "src",
    ],
  });
  const onMessage = (m) => {
    if (m.type === "changed" && !m.ids) refresh();
  };
  const onStorage = (changes) => {
    if (changes.textRevision) {
      generation++;
      schedule();
    }
  };
  chrome.runtime.onMessage.addListener(onMessage);
  chrome.storage.local.onChanged.addListener(onStorage);
  life.addEventListener("abort", () => {
    generation++;
    request++;
    observer.disconnect();
    clearTimeout(timer);
    close();
    chrome.runtime.onMessage.removeListener(onMessage);
    chrome.storage.local.onChanged.removeListener(onStorage);
    for (const [node, r] of records) paint(node, r, true);
  });
  listen("pageshow", refresh);
  refresh();
};

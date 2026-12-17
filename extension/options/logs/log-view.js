import { escape as esc, icon, picker, setPickerValue } from "../view.js";
import { categories, kinds, origins, logDate } from "../../shared/log-diff.js";
import { showLogExport } from "./log-export.js";

function filterPicker(name, label, items) {
  return picker(
    `name="${name}" aria-label="${label}" popovertarget="pickerOptions"`,
    {
      "": "全部" + label,
      ...Object.fromEntries(items.map((item) => [item, item])),
    },
    "",
  );
}

function controls(game) {
  const title = game
    ? `<h2>${esc(game.choice?.name || game.original || "游戏")} <small>AppID ${game.id}</small></h2>`
    : "<h1>操作日志</h1>";
  return `<div class="log-controls">
    <div class="heading">${title}
      <button type="button" class="log-reset">${icon("rotate-ccw")}重置筛选</button>
      <button type="button" class="log-refresh">${icon("refresh-cw")}<span>刷新日志</span></button>
      <button type="button" class="log-export primary">${icon("download")}导出日志</button>
      ${game ? `<button type="button" class="icon" data-action="close" aria-label="关闭日志">${icon("x")}</button>` : ""}
    </div>
    <div class="log-filters">
      <label class="search">${icon("search")}<input type="search" name="keyword" aria-label="搜索日志" placeholder="搜索游戏、AppID、操作或变动内容"></label>
      ${filterPicker("category", "分类", categories)}${filterPicker("kind", "变动类型", kinds)}${filterPicker("origin", "触发来源", origins)}
      <div class="log-dates">
        <input type="date" name="from" aria-label="开始日期"><span>至</span>
        <input type="date" name="to" aria-label="结束日期">
      </div>
    </div>
    <div class="log-status" role="status"><span></span><span class="log-saved"></span></div>
    </div>
    <div class="log-list" role="region" aria-label="日志明细" tabindex="0">
      <div class="log-space"></div><div class="log-rows"></div><div class="log-space"></div>
    </div>`;
}
function target(row) {
  return row.appId
    ? [row.game, "AppID " + row.appId].filter(Boolean).join(" · ")
    : row.object;
}

function summary(card) {
  const label =
    card.gameCount > 1 && !card.scoped
      ? card.gameCount + " 款游戏"
      : target(card);
  const date = logDate(card.time);
  const count =
    card.open && card.cursor === null
      ? card.details.reduce((sum, row) => sum + row.fields.length, 0)
      : card.count;
  return `<div class="log-head"><button type="button" class="log-summary" aria-expanded="${card.open}">
    ${icon("chevron-right")}
    <strong>${esc(card.action)}</strong>
    <span class="log-subject">${esc(label)}</span>
    <span class="log-origin">${card.origin}</span>
    <span class="log-count">${count === card.count ? "共" : "匹配"} ${count} 项</span>
    <time>${card.open ? date : date.slice(0, 19)}</time>
  </button></div>`;
}

function detail(row, card) {
  return `<div class="log-object">
    <div class="log-target"><em>${row.category}</em>
      ${row.appId && (row.appId !== card.appId || (card.gameCount > 1 && !card.scoped)) ? `<b>${esc(target(row))}</b>` : ""}<span>${esc(row.object)}</span></div>
    <div class="log-changes">${row.fields
      .map(
        (f) => `<div class="log-change">
        <div><small>${f.kind}</small><b>${esc(f.field)}</b></div>
        <div class="log-before"><span>变动前</span><div>${esc(f.before)}</div></div>
        <div class="log-after"><span>变动后</span><div>${esc(f.after)}</div></div>
      </div>`,
      )
      .join("")}</div>
  </div>`;
}

// Only the visible portion of each card is mounted, including for large imports.
function logWindow(list, more, loadDetails) {
  const content = list.querySelector(".log-rows");
  const cards = new Map();
  const rows = [],
    offsets = [0];
  let first = 0,
    last = 0;
  function position(i) {
    for (; i < rows.length; i++) {
      const row = rows[i];
      offsets[i + 1] =
        offsets[i] +
        (row.height ?? (row.fields ? 60 + row.fields.length * 100 : 62));
    }
  }
  function index(y) {
    let lo = 0,
      hi = rows.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (offsets[mid] <= y) lo = mid;
      else hi = mid;
    }
    return lo;
  }
  function rebuild() {
    const start = index(list.scrollTop);
    const anchor = rows[start],
      delta = list.scrollTop - offsets[start];
    rows.length = 0;
    for (const card of cards.values()) {
      rows.push(card);
      if (!card.open) continue;
      for (const item of card.details) rows.push(item);
      if (card.cursor !== null) rows.push(card.tail);
    }
    offsets.length = rows.length + 1;
    position(0);
    const current = rows.indexOf(anchor);
    const parent =
      current < 0 && anchor ? rows.indexOf(cards.get(anchor.operation)) : -1;
    draw(
      true,
      current >= 0
        ? offsets[current] + delta
        : parent >= 0
          ? offsets[parent]
          : list.scrollTop,
    );
  }
  function draw(force = false, top = list.scrollTop) {
    if (!list.clientHeight) return;
    const start = index(top),
      end = index(top + list.clientHeight);
    if (
      force ||
      (first && start - first < 3) ||
      (last < rows.length && last - end < 3)
    ) {
      first = Math.max(0, start - 8);
      last = Math.min(rows.length, end + 9);
      const anchor = offsets[start];
      const focus =
        document.activeElement.closest(".log-rows article")?.dataset.log;
      const visible = new Map();
      for (const row of rows.slice(first, last)) {
        const card = cards.get(row.operation);
        if (!visible.has(card)) visible.set(card, []);
        visible.get(card).push(row);
      }
      // Keep the active operation's collapse button mounted above the
      // virtualized details. Its height already belongs to the top spacer.
      const continuation =
        rows[first] && cards.get(rows[first].operation) !== rows[first];
      content.innerHTML = Array.from(visible, ([card, items]) => {
        const parts = items.map((row) => {
          if (row === card) return "";
          if (row === card.tail)
            return `<div class="log-loading" role="status">${esc(card.error || "正在加载变动…")}</div>`;
          return detail(row, card);
        });
        return `<article data-log="${card.operation}" class="${card.open ? "expanded" : ""}">${summary(card)}${parts.join("")}</article>`;
      }).join("");
      const nodes = Array.from(content.querySelectorAll("article > div"));
      const pinnedHeight = continuation
        ? nodes.shift().getBoundingClientRect().height
        : 0;
      nodes.forEach(
        (node, i) =>
          (rows[first + i].height = node.getBoundingClientRect().height),
      );
      position(first);
      content.previousElementSibling.style.height =
        offsets[first] - pinnedHeight + "px";
      content.nextElementSibling.style.height =
        offsets.at(-1) - offsets[last] + "px";
      list.scrollTop = top + offsets[start] - anchor;
      if (focus)
        content
          .querySelector(`[data-log="${focus}"] .log-summary`)
          ?.focus({ preventScroll: true });
      for (const [card, items] of visible)
        if (items.includes(card.tail) && !card.loading && !card.error)
          loadDetails(card);
    }
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 450) more();
  }
  content.onclick = (event) => {
    const button = event.target.closest(".log-summary");
    if (!button) return;
    const card = cards.get(button.closest("article").dataset.log);
    card.open = !card.open;
    card.error = "";
    rebuild();
  };
  const observer = new ResizeObserver(() => {
    if (!list.clientHeight) return;
    for (const row of rows) delete row.height;
    rebuild();
  });
  observer.observe(list);
  list.onscroll = () => draw();
  return {
    reset() {
      cards.clear();
      rows.length = first = last = 0;
      offsets.length = 1;
      content.replaceChildren();
      for (const spacer of list.querySelectorAll(".log-space"))
        spacer.style.height = "0px";
      list.scrollTop = 0;
    },
    append(items, scoped) {
      for (const item of items)
        cards.set(item.operation, {
          ...item,
          scoped,
          open: false,
          details: [],
          tail: { operation: item.operation },
        });
      rebuild();
    },
    rebuild,
    close() {
      observer.disconnect();
      list.onscroll = null;
    },
  };
}

export function logView(root, call, game) {
  root.innerHTML = controls(game);
  if (game)
    root.onkeydown = (event) => {
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        root.closest("dialog").close();
      }
    };
  const find = (selector) => root.querySelector(selector);
  const status = find(".log-status span"),
    saved = find(".log-saved"),
    refreshButton = find(".log-refresh");
  const list = logWindow(find(".log-list"), load, loadDetails);
  const fields = Array.from(root.querySelectorAll("input,.picker"));
  const readFilters = () =>
    Object.fromEntries(fields.map((el) => [el.name, el.value]));
  let batch, timer;
  function refresh() {
    clearTimeout(timer);
    batch = null;
    list.reset();
    saved.textContent = "";
    const filters = readFilters();
    if (filters.from && filters.to && filters.from > filters.to) {
      status.textContent = "开始日期不能晚于结束日期";
      return;
    }
    filters.from = filters.from ? +new Date(filters.from + "T00:00:00") : 0;
    filters.to = filters.to
      ? +new Date(filters.to + "T23:59:59.999")
      : Number.MAX_SAFE_INTEGER;
    if (game) filters.appId = game.id;
    batch = { filters, count: 0 };
    refreshButton.classList.remove("primary");
    refreshButton.querySelector("span").textContent = "刷新日志";
    load();
  }
  async function loadDetails(card) {
    const current = batch;
    if (!current) return;
    card.loading = true;
    try {
      const result = await call("queryLogs", {
        ...current.filters,
        from: card.time,
        to: card.time,
        operation: card.operation,
        cursor: card.cursor,
      });
      card.cursor = result.cursor;
      card.details.push(...result.rows);
    } catch (error) {
      card.error = "加载失败，请收起后重试 · " + error.message;
    } finally {
      card.loading = false;
      if (current === batch && card.open) list.rebuild();
    }
  }
  async function load() {
    const current = batch;
    if (!current || current.loading || current.cursor === null) return;
    current.loading = true;
    status.textContent = "正在查询日志…";
    try {
      const result = await call("queryLogs", {
        ...current.filters,
        summary: true,
        cursor: current.cursor,
      });
      if (current !== batch) return;
      current.cursor = result.cursor;
      current.count += result.rows.length;
      current.loading = false;
      status.textContent = current.cursor
        ? "已加载 " + current.count + " 条日志"
        : current.count
          ? "共 " + current.count + " 条日志"
          : "暂无符合条件的日志";
      list.append(result.rows, !!game);
    } catch (error) {
      if (current === batch)
        status.textContent = "查询失败，请刷新重试 · " + error.message;
    }
  }
  function changed(message) {
    if (message.type !== "logsChanged") return;
    refreshButton.classList.add("primary");
    refreshButton.querySelector("span").textContent = "有新日志，点击刷新";
  }
  chrome.runtime.onMessage.addListener(changed);
  find(".log-filters").oninput = (e) => {
    if (e.target.type !== "search") return refresh();
    clearTimeout(timer);
    timer = setTimeout(refresh, 180);
  };
  find(".log-reset").onclick = () => {
    for (const el of fields) {
      if (el.classList.contains("picker"))
        setPickerValue(el, el.nextElementSibling.content.firstElementChild);
      else el.value = "";
    }
    refresh();
  };
  refreshButton.onclick = refresh;
  find(".log-export").onclick = () => {
    saved.textContent = "";
    showLogExport(call, readFilters(), game?.id, (count) => {
      saved.textContent = "已导出 " + count + " 条日志";
    });
  };
  return {
    refresh,
    dispose() {
      batch = null;
      clearTimeout(timer);
      chrome.runtime.onMessage.removeListener(changed);
      list.close();
      root.replaceChildren();
    },
  };
}

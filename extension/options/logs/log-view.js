import { calendars } from "../../shared/ui/calendar.js";
import {enhanceFields} from "../../shared/ui/fields.js";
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
      ${filterPicker("category", "分类", categories)}${filterPicker("kind", "变动类型", kinds)}${filterPicker("origin", "触发方式", origins)}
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
    ? (row.game ? `${row.game}（AppID ${row.appId}）` : `AppID ${row.appId}`)
    : row.object;
}

function dayHeading({ day, count, partial }) {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const prefix =
    day === logDate(today).slice(0, 10)
      ? "今天"
      : day === logDate(yesterday).slice(0, 10)
        ? "昨天"
        : "";
  return `<h3 class="log-day">${prefix ? `${prefix}（${day}）` : day}<span>${partial ? "已加载 " : ""}${count} 条</span></h3>`;
}

function summary(card) {
  const label = card.bulk ? "影响 " + card.gameCount + " 条"
    : !card.appId && card.action.endsWith(card.object) ? "" : target(card);
  const date = logDate(card.time);
  const count =
    card.open && card.cursor === null
      ? card.details.reduce((sum, row) => sum + row.fields.length, 0)
      : card.count;
  return `<div class="log-head"><button type="button" class="log-summary" aria-expanded="${card.open}">
    ${icon("chevron-right")}
    <span class="log-main">
      <span class="log-title"><strong>${esc(card.action)}</strong>
        ${label ? `<span class="log-subject" data-tip="${esc(label)}">${esc(label)}</span>` : ""}</span>
      ${card.preview ? `<span class="log-preview" data-tip="${esc(card.preview)}">${esc(card.preview)}</span>` : ""}
    </span>
    <span class="log-origin">${card.origin}</span>
    <span class="log-count">${count === card.count ? "" : "匹配 "}${count} 个字段变动</span>
    <time data-tip="${date}">${card.open ? date : date.slice(11, 19)}</time>
  </button></div>`;
}

const metadata = /时间$|标识$|^最新记录$|^via$|^推荐依据/;
const absent = '<span class="log-absent" aria-label="不存在">—</span>';

function change(f, row) {
  function value(raw, name) {
    if (f.field !== "指定来源" || !name) return esc(raw);
    return `<span data-tip="${esc(raw)}">${esc(name)}</span>${row.extra ? `<span class="log-id">${esc(raw)}</span>` : ""}`;
  }
  return `<div role="row" class="log-change">
    <div role="cell"><span class="log-kind" data-kind="${f.kind}">${f.kind}</span></div>
    <div role="cell" class="log-field">${esc(f.field)}</div>
    <div role="cell" class="log-before"><span>${f.kind === "新增" ? absent : value(f.before, row.fromName)}</span></div>
    <div role="cell" class="log-after"><span>${f.kind === "删除" ? absent : value(f.after, row.toName)}</span></div>
  </div>`;
}

function detail(row, card) {
  const game =
    row.appId && (row.appId !== card.appId || card.bulk) ? target(row) : "";
  const singleKind = row.fields.every((f) => f.kind === row.fields[0].kind);
  const heading = `<button type="button" class="log-target" data-row-id="${row.seq}" aria-expanded="${row.open}">
    ${icon("chevron-right")}<b>${esc(row.object)}</b><span>${row.category}</span>
    ${game ? `<span>${esc(game)}</span>` : ""}
    <span class="log-total">${singleKind ? row.fields[0].kind + " " : ""}${row.fields.length} 个字段</span>
  </button>`;
  if (!row.open) return `<div class="log-object">${heading}</div>`;
  const extra = row.fields.filter((f) => metadata.test(f.field));
  const main =
    extra.length < row.fields.length
      ? row.fields.filter((f) => !metadata.test(f.field))
      : row.fields;
  const hidden = row.fields.length - main.length;
  const showIds =
    (row.fromName || row.toName) && main.some((f) => f.field === "指定来源");
  return `<div class="log-object">${heading}
    <div class="log-changes" role="table" aria-label="${esc(row.object)}">
      <div role="row" class="log-columns">
        <div role="columnheader">变动</div><div role="columnheader">字段</div>
        <div role="columnheader">变动前</div><div role="columnheader">变动后</div>
      </div>
      ${main.map((f) => change(f, row)).join("")}
      ${hidden && row.extra ? extra.map((f) => change(f, row)).join("") : ""}
    </div>
    ${
      hidden || showIds
        ? `<button type="button" class="log-extra" data-row-id="${row.seq}" aria-expanded="${row.extra}">
      ${icon("chevron-right")}${row.extra ? "收起" : "查看"}技术字段</button>`
        : ""
    }
  </div>`;
}

// Only the visible portion of each card is mounted, including for large imports.
function logWindow(list, more, loadDetails) {
  const content = list.querySelector(".log-rows");
  const cards = new Map();
  const rows = [],
    offsets = [0];
  let group,
    first = 0,
    last = 0;
  function position(i) {
    for (; i < rows.length; i++) {
      const row = rows[i];
      offsets[i + 1] =
        offsets[i] +
        (row.height ??
          (row.fields
            ? row.open
              ? 84 + row.fields.length * 36
              : 44
            : (row.group ? 36 : 0) + (row.preview ? 74 : 62)));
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
      const active = document.activeElement;
      const focus = active.closest(".log-rows article")?.dataset.log;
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
        const heading =
          card.group && items[0] === card ? dayHeading(card.group) : "";
        return `${heading}<article data-log="${card.operation}" class="${card.open ? "expanded" : ""}">${summary(card)}${parts.join("")}</article>`;
      }).join("");
      const nodes = Array.from(content.querySelectorAll("article > div"));
      const pinnedHeight = continuation
        ? nodes.shift().getBoundingClientRect().height
        : 0;
      nodes.forEach((node, i) => {
        const row = rows[first + i];
        row.height = node.getBoundingClientRect().height;
        if (row.group)
          row.height += node.parentElement.previousElementSibling.offsetHeight;
      });
      position(first);
      content.previousElementSibling.style.height =
        offsets[first] - pinnedHeight + "px";
      content.nextElementSibling.style.height =
        offsets.at(-1) - offsets[last] + "px";
      list.scrollTop = top + offsets[start] - anchor;
      if (focus) {
        const selector = active.dataset.rowId
          ? `.${active.className}[data-row-id="${active.dataset.rowId}"]`
          : ".log-summary";
        content
          .querySelector(`[data-log="${focus}"] ${selector}`)
          ?.focus({ preventScroll: true });
      }
      for (const [card, items] of visible)
        if (items.includes(card.tail) && !card.loading && !card.error)
          loadDetails(card);
    }
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 450) more();
  }
  content.onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const card = cards.get(button.closest("article").dataset.log);
    if (button.dataset.rowId) {
      const row = card.details.find(
        (r) => r.seq === Number(button.dataset.rowId),
      );
      if (button.matches(".log-extra")) row.extra = !row.extra;
      else row.open = !row.open;
    } else {
      card.open = !card.open;
      card.error = "";
    }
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
      group = null;
      rows.length = first = last = 0;
      offsets.length = 1;
      content.replaceChildren();
      for (const spacer of list.querySelectorAll(".log-space"))
        spacer.style.height = "0px";
      list.scrollTop = 0;
    },
    append(items, scoped, partial) {
      for (const item of items) {
        const day = logDate(item.time).slice(0, 10);
        const startsDay = group?.day !== day;
        if (startsDay) {
          if (group) group.partial = false;
          group = { day, count: 0 };
        }
        group.count++;
        cards.set(item.operation, {
          ...item,
          group: startsDay ? group : null,
          bulk: item.gameCount > 1 && !scoped,
          open: false,
          details: [],
          tail: { operation: item.operation },
        });
      }
      if (group) group.partial = partial;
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
  enhanceFields(root);
  calendars(root);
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
      const { keyword, category, kind } = current.filters;
      for (const row of result.rows) {
        const related = ["修改历史", "汉化增量", "游戏登记"].includes(
          row.object,
        );
        row.related = related;
        row.open = !related || !!(keyword.trim() || category || kind);
        row.extra = !!keyword.trim();
      }
      if (!card.bulk && !card.cursor && !card.details.length)
        result.rows.sort((a, b) => Number(a.related) - Number(b.related));
      card.details.push(...result.rows);
    } catch (error) {
      card.error = "加载失败（" + error.message + "），请收起后重试";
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
      list.append(result.rows, !!game, !!current.cursor);
    } catch (error) {
      if (current === batch)
        status.textContent = "查询失败（" + error.message + "），请刷新重试";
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

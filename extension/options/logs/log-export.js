import { calendars } from "../../shared/ui/calendar.js";
import { midnight } from "../list-order.js";
import { logDate } from "../../shared/log-diff.js";
import { picker, icon, escape as esc } from "../view.js";

const periods = {
  all: "全部时间",
  today: "今天",
  yesterday: "昨天",
  recent: "近 24 小时",
  week: "近 7 天",
  month: "近 30 天",
  custom: "自定义时间",
};

export function exportRange(period, start, end, now) {
  switch (period) {
    case "all":
      return { from: 0, to: now };
    case "today":
      return { from: midnight(now, 0), to: now };
    case "yesterday":
      return { from: midnight(now, -1), to: midnight(now, 0) - 1 };
    case "recent":
      return { from: now - 86400000 + 1, to: now };
    case "week":
      return { from: midnight(now, -6), to: now };
    case "month":
      return { from: midnight(now, -29), to: now };
    case "custom": {
      if (!start && !end) throw new Error("请至少选择开始时间或结束时间");
      const from = start ? Date.parse(start) : 0;
      const to = end ? Date.parse(end) + 59999 : Infinity;
      if (!Number.isFinite(from) || Number.isNaN(to))
        throw new Error("请选择有效的时间");
      if (from > to) throw new Error("开始时间不能晚于结束时间");
      return { from, to: Math.min(now, to) };
    }
    default:
      throw new Error("导出时间范围无效");
  }
}

// An operation can span many pages. Only buffer one page, even for a full import.
export async function writeLogs(
  handle,
  call,
  { filters, first, time },
  progress,
) {
  const writer = await handle.createWritable();
  let count = 0,
    current;
  const metadata = {
    format: "steam-zh-logs",
    version: 1,
    exportedAt: new Date(time).toISOString(),
    filters,
  };
  try {
    await writer.write(
      JSON.stringify(metadata, null, 2).slice(0, -2) + ',\n  "logs": [',
    );
    let page = first;
    while (true) {
      let chunk = "";
      for (const row of page.rows) {
        const {
          operation,
          time,
          action,
          origin,
          category,
          object,
          appId,
          game,
          fields,
        } = row;
        if (current !== operation) {
          if (count) chunk += "\n    ]},";
          const header = JSON.stringify({
            operation,
            time: new Date(time).toISOString(),
            action,
            origin,
          });
          chunk += "\n    " + header.slice(0, -1) + ',"details":[';
          current = operation;
          count++;
        } else chunk += ",";
        chunk +=
          "\n      " +
          JSON.stringify({ category, object, appId, game, fields });
      }
      if (chunk) await writer.write(chunk);
      progress(count);
      if (!page.cursor) break;
      page = await call("queryLogs", {
        ...filters,
        cursor: page.cursor,
        limit: 100,
      });
    }
    await writer.write((count ? "\n    ]}" : "") + "\n  ]\n}\n");
    await writer.close();
    return count;
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}

export function showLogExport(
  call,
  { keyword, category, origin, kind, from, to },
  appId,
  saved,
) {
  const dialog = document.createElement("dialog");
  dialog.className = "log-export-dialog";
  dialog.setAttribute("aria-labelledby", "log-export-title");
  const scope = [
    appId && "AppID " + appId,
    keyword && "关键词「" + keyword + "」",
    category,
    origin,
    kind,
  ].filter(Boolean);
  dialog.innerHTML = `<form>
    <h2 id="log-export-title">导出日志</h2>
    <p class="export-scope">${esc(scope.join(" · ") || "全部日志")}<br>按所选时间导出匹配的完整明细，保存为 JSON 文件。</p>
    <label>时间范围${picker('name="period" aria-label="时间范围" popovertarget="pickerOptions"', periods, from || to ? "custom" : "all")}</label>
    <div class="export-dates" hidden>
      <label>开始时间<input type="datetime-local" name="start"></label>
      <label>结束时间<input type="datetime-local" name="end"></label>
    </div>
    <p role="status"></p>
    <footer><button type="button" class="cancel">取消</button>
      <button type="submit" class="primary" disabled>${icon("download")}保存文件</button>
    </footer>
  </form>`;
  calendars(dialog);
  const form = dialog.querySelector("form");
  const { period, start, end } = form.elements;
  const status = form.querySelector('[role="status"]');
  const submit = form.querySelector('[type="submit"]');
  const cancel = form.querySelector(".cancel");
  const dates = form.querySelector(".export-dates");
  if (from) start.value = from + "T00:00";
  if (to) end.value = to + "T23:59";
  let version = 0,
    ready,
    busy = false;
  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle("bad", error);
  }
  async function preview() {
    const request = ++version;
    submit.disabled = true;
    ready = null;
    dates.hidden = start.disabled = end.disabled = period.value !== "custom";
    if (!start.validity.valid || !end.validity.valid)
      return message("请选择有效的时间", true);
    try {
      const time = Date.now();
      const range = exportRange(period.value, start.value, end.value, time);
      const filters = { appId, keyword, category, origin, kind, ...range };
      if (range.from > range.to) return message("所选时间内没有匹配的日志");
      message("正在查询日志…");
      let first;
      do {
        first = await call("queryLogs", {
          ...filters,
          cursor: first?.cursor,
          limit: 100,
        });
        if (request !== version) return;
      } while (!first.rows.length && first.cursor);
      if (!first.rows.length) return message("所选时间内没有匹配的日志");
      const date = (t) => logDate(t).slice(0, 16);
      message(
        (range.from ? date(range.from) : "最早记录") +
          " 至 " +
          date(range.to) +
          "（本地时间）",
      );
      ready = { filters, first, time };
      submit.disabled = false;
    } catch (error) {
      if (request === version) message(error.message, true);
    }
  }
  form.oninput = preview;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!ready || busy) return;
    if (!window.showSaveFilePicker)
      return message("当前环境不支持选择保存位置，无法导出文件。", true);
    const { time } = ready;
    busy = true;
    for (const field of form.elements) field.disabled = true;
    try {
      const suffix = logDate(time)
        .slice(0, 19)
        .replaceAll(":", "-")
        .replace(" ", "_");
      const handle = await window.showSaveFilePicker({
        suggestedName: `steam-zh-logs${appId ? "-" + appId : ""}-${suffix}.json`,
        types: [
          {
            description: "JSON 文件",
            accept: { "application/json": [".json"] },
          },
        ],
      });
      const count = await writeLogs(handle, call, ready, (n) =>
        message("正在导出 " + n + " 条日志"),
      );
      dialog.close();
      saved(count);
    } catch (error) {
      if (error.name === "AbortError") message("已取消导出");
      else message("导出失败，" + error.message, true);
    } finally {
      busy = false;
      for (const field of form.elements) field.disabled = false;
      start.disabled = end.disabled = dates.hidden;
    }
  };
  cancel.onclick = () => dialog.close();
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  dialog.onclose = () => {
    version++;
    // The shared picker and tooltip move into the current modal while open.
    for (const node of dialog.querySelectorAll("#pickerOptions,#tooltip"))
      document.body.append(node);
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();
  preview();
}

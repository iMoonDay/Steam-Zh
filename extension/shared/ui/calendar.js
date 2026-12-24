import { enhanceFields } from "./fields.js";

// Work in local calendar days, including months that cross a daylight saving change.
const pad = (n) => String(n).padStart(2, "0");
export function dayKey(date) {
  return [
    String(date.getFullYear()).padStart(4, "0"),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-");
}
function parse(day) {
  return new Date(day.slice(0, 10) + "T12:00:00");
}
export function shiftDay(day, days, months = 0) {
  const date = parse(day);
  if (months) {
    const d = date.getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + months);
    const last = new Date(date);
    last.setMonth(last.getMonth() + 1, 0);
    date.setDate(Math.min(d, last.getDate()));
  }
  date.setDate(date.getDate() + days);
  return date.getFullYear() < 1 || date.getFullYear() > 9999
    ? day
    : dayKey(date);
}
const calendarIcon =
  '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 14h1m3 0h1m3 0h1M8 17h1m3 0h1"/></svg>';
let current;
export function calendars(root) {
  for (const field of root.querySelectorAll(
    "input[type=date],input[type=datetime-local]",
  )) {
    if (field.closest(".ui-date")) continue;
    const wrap = document.createElement("span");
    wrap.className = "ui-date";
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.ariaLabel =
      "选择" +
      (field.ariaLabel || field.labels[0]?.textContent.trim() || "日期");
    trigger.ariaExpanded = "false";
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.innerHTML = calendarIcon;
    field.before(wrap);
    wrap.append(field, trigger);
    const open = () => {
      if (field.disabled) return;
      if (current?.trigger === trigger) return current.close();
      current?.close();
      openCalendar(field, trigger);
    };
    // A light dismiss can fire before the click that toggles the same trigger.
    let dismissing = false;
    trigger.onpointerdown = () => {
      dismissing = current?.trigger === trigger;
    };
    trigger.onclick = (e) => {
      e.preventDefault();
      if (e.detail && dismissing) current?.close();
      else open();
      dismissing = false;
    };
    field.addEventListener("keydown", (e) => {
      if (e.key === "F4" || (e.altKey && e.key === "ArrowDown")) {
        e.preventDefault();
        open();
      }
    });
  }
}

function openCalendar(field, trigger) {
  const range = field.closest(".date-range,.log-dates,.export-dates");
  const fields = range
    ? [...range.querySelectorAll("input[type=date],input[type=datetime-local]")]
    : [field];
  const timed = field.type === "datetime-local";
  const pair = fields.length === 2;
  const today = dayKey(new Date());
  const values = fields.map((f) => f.value.slice(0, 10));
  const times = fields.map(
    (f, i) => f.value.slice(11, 16) || (i ? "23:59" : "00:00"),
  );
  let active = fields.indexOf(field);
  let cursor = values[active] || values[1 - active] || today;
  const panel = document.createElement("div");
  panel.className = "ui-calendar";
  panel.popover = "auto";
  panel.role = "dialog";
  panel.ariaLabel = timed ? "选择时间范围" : pair ? "选择日期范围" : "选择日期";
  panel.innerHTML = `
    <div class="cal-ends" ${pair ? "" : "hidden"}><button type="button" data-end="0"></button><button type="button" data-end="1"></button></div>
    <div class="cal-nav"><button type="button" data-month="-12" aria-label="上一年">«</button>
    <button type="button" data-month="-1" aria-label="上个月">‹</button>
    <strong aria-live="polite"></strong>
    <button type="button" data-month="1" aria-label="下个月">›</button>
    <button type="button" data-month="12" aria-label="下一年">»</button></div>
    <div class="cal-week" aria-hidden="true">${Array.from("一二三四五六日", (v) => "<span>" + v + "</span>").join("")}</div>
    <div class="cal-days" role="group" aria-label="日期"></div>
    ${timed ? `<div class="cal-time"><span>时间</span><input type="number" min="0" max="23" required aria-label="小时"><b>:</b><input type="number" min="0" max="59" required aria-label="分钟"></div>` : ""}
    <div class="cal-quick"><button type="button" data-range="1">今天</button><button type="button" data-range="0">昨天</button>
    ${pair ? '<button type="button" data-range="7">近 7 天</button><button type="button" data-range="30">近 30 天</button>' : ""}</div>
    <small role="alert" hidden></small>
    <div class="cal-actions"><button type="button" data-clear>清空</button><button type="button" data-cancel>取消</button><button type="button" class="primary" data-apply>确定</button></div>`;
  const find = (selector) => panel.querySelector(selector);
  const days = find(".cal-days");
  const timeInputs = [...panel.querySelectorAll(".cal-time input")];
  const submit = find("[data-apply]");
  const cleanup = new AbortController();
  const { signal } = cleanup;
  enhanceFields(panel);
  function close(focus = true) {
    if (signal.aborted) return;
    cleanup.abort();
    current = null;
    trigger.ariaExpanded = "false";
    if (panel.matches(":popover-open")) panel.hidePopover();
    panel.remove();
    if (focus && trigger.isConnected) trigger.focus({ preventScroll: true });
  }
  current = { trigger, close };
  const host = field.closest("dialog,#extraFilters") || document.body;
  host.append(panel);
  trigger.ariaExpanded = "true";
  panel.onbeforetoggle = (e) => {
    if (e.newState === "closed") queueMicrotask(() => close(false));
  };
  function place() {
    const box = trigger.getBoundingClientRect();
    const gap = 6;
    const { offsetWidth: w, offsetHeight: h } = panel;
    const side = host.id === "extraFilters" && host.getBoundingClientRect();
    if (side && side.left >= w + 16) {
      panel.style.left = side.left - w - 8 + "px";
      panel.style.top =
        Math.max(8, Math.min(side.top, innerHeight - h - 8)) + "px";
      return;
    }
    const below = innerHeight - box.bottom - gap;
    const top =
      below >= h + 8
        ? box.bottom + gap
        : box.top >= h + gap + 8
          ? box.top - h - gap
          : (innerHeight - h) / 2;
    panel.style.left =
      Math.max(8, Math.min(box.right - w, innerWidth - w - 8)) + "px";
    panel.style.top = Math.max(8, top) + "px";
  }
  function result(i) {
    return values[i] && timed ? values[i] + "T" + times[i] : values[i];
  }
  function update() {
    panel.querySelectorAll("[data-end]").forEach((b, i) => {
      b.ariaPressed = String(i === active);
      b.textContent = (i ? "至 " : "从 ") + (values[i] || "不限");
    });
    const invalid = timeInputs.some((input) => !input.validity.valid);
    const reversed = pair && values.every(Boolean) && result(0) > result(1);
    const message = find("[role=alert]");
    submit.disabled = invalid || reversed;
    message.hidden = !submit.disabled;
    message.textContent = invalid
      ? "小时为 0–23，分钟为 0–59"
      : reversed
        ? "开始时间不能晚于结束时间"
        : "";
    if (panel.matches(":popover-open")) place();
  }
  function render(focus = false) {
    const month = cursor.slice(0, 7);
    find("strong").textContent =
      Number(month.slice(0, 4)) + " 年 " + Number(month.slice(5)) + " 月";
    const first = month + "-01";
    const offset = (parse(first).getDay() + 6) % 7;
    days.innerHTML = Array.from({ length: 42 }, (_, i) => {
      const day = shiftDay(first, i - offset);
      if (i !== offset && day === first) return "<span></span>";
      const selected = values.includes(day);
      const inside = pair && values[0] && day > values[0] && day < values[1];
      return `<button type="button" tabindex="${day === cursor ? 0 : -1}" data-day="${day}" aria-label="${day}" aria-pressed="${selected}" class="${inside ? "inside " : ""}${day.startsWith(month) ? "" : "outside"}" ${day === today ? 'aria-current="date"' : ""}>${Number(day.slice(-2))}</button>`;
    }).join("");
    for (const [i, input] of timeInputs.entries()) {
      input.value = times[active].split(":")[i];
      input.dispatchEvent(new Event("input"));
    }
    update();
    if (focus) find('[data-day][tabindex="0"]').focus({ preventScroll: true });
  }
  function selectDay(day) {
    values[active] = day;
    if (pair && values[0] && values[1] && values[0] > values[1])
      values[1 - active] = day;
    if (pair && !active) active = 1;
    cursor = day;
    render(true);
  }
  panel.oninput = (e) => {
    e.stopPropagation();
    if (!timeInputs.includes(e.target)) return;
    if (timeInputs.every((input) => input.validity.valid)) {
      times[active] = timeInputs
        .map((input) => pad(input.valueAsNumber))
        .join(":");
      if (!values[active]) {
        values[active] = cursor;
        find('[data-day][tabindex="0"]').ariaPressed = "true";
      }
    }
    update();
  };
  panel.onchange = (e) => e.stopPropagation();
  panel.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.month) {
      cursor = shiftDay(cursor, 0, Number(d.month));
      render();
    } else if (d.day) selectDay(d.day);
    else if (d.end !== undefined) {
      active = Number(d.end);
      cursor = values[active] || values[1 - active] || today;
      render();
    } else if (d.range !== undefined) {
      const n = Number(d.range);
      values[0] = shiftDay(today, n ? 1 - n : -1);
      if (pair) values[1] = n ? today : values[0];
      times[0] = "00:00";
      times[1] = "23:59";
      cursor = values[active];
      render();
    } else if (b.hasAttribute("data-clear")) {
      values.fill("");
      times[0] = "00:00";
      times[1] = "23:59";
      cursor = today;
      render();
    } else if (b.hasAttribute("data-cancel")) close();
    else if (b === submit) {
      const changed = fields.filter((f, i) => f.value !== result(i));
      fields.forEach((f, i) => {
        f.value = result(i);
      });
      close();
      // Both endpoints are committed before the existing filter runs.
      if (changed.length) {
        changed[0].dispatchEvent(new Event("input", { bubbles: true }));
        for (const f of changed)
          f.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  };
  panel.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === "Enter" && timeInputs.includes(e.target)) {
      e.preventDefault();
      submit.click();
      return;
    }
    if (!e.target.dataset.day) return;
    const offset = (parse(cursor).getDay() + 6) % 7;
    const move = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -offset,
      End: 6 - offset,
    };
    if (Object.hasOwn(move, e.key)) cursor = shiftDay(cursor, move[e.key]);
    else if (["PageUp", "PageDown"].includes(e.key))
      cursor = shiftDay(
        cursor,
        0,
        (e.shiftKey ? 12 : 1) * (e.key === "PageUp" ? -1 : 1),
      );
    else return;
    e.preventDefault();
    e.stopPropagation();
    render(true);
    find('[data-day][tabindex="0"]').scrollIntoView({ block: "nearest" });
  };
  panel.addEventListener("focusout", () =>
    queueMicrotask(() => {
      if (
        !signal.aborted &&
        !panel.contains(document.activeElement) &&
        document.activeElement !== document.body
      )
        close(false);
    }),
  );
  window.addEventListener("resize", place, { signal });
  window.addEventListener(
    "scroll",
    (e) => {
      if (!panel.contains(e.target)) place();
    },
    { capture: true, signal },
  );
  if (host.tagName === "DIALOG")
    host.addEventListener("close", () => close(false), { signal });
  panel.showPopover({ source: trigger });
  render(true);
}

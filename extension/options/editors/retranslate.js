import { tableWindow } from "../game-window.js";
import { $, escape as esc, icon, picker } from "../view.js";
import { defaultRetranslatePrompt } from "../../shared/model.js";
import { runBatches } from "../retranslation-task.js";

const filters = {
  all: "全部",
  changed: "仅有变化",
  unchanged: "无变化",
  manual: "手动编辑",
  failed: "失败项",
};

function changed(item) {
  const name = item.name.trim();
  return !item.skip && !!name && name !== item.before;
}
function valid(item) {
  return changed(item) && item.name.length <= 512;
}
function matches(item, filter) {
  switch (filter) {
    case "changed":
      return changed(item);
    case "unchanged":
      return !!item.name.trim() && item.name.trim() === item.before;
    case "manual":
      return item.edited;
    case "failed":
      return !!item.error;
    default:
      return true;
  }
}

function rowHTML(item) {
  const { id, skip, original, before, source, manual } = item;
  return `<tr class="check-row" data-app="${id}">
    <td>${skip ? icon("lock-keyhole") : `<input type="checkbox" aria-label="选择 ${id}">`}</td>
    <td><b>${esc(original || "暂无原名")}</b><small>AppID ${id}</small></td>
    <td><span class="check-before">${esc(before || "—")}</span><small>${esc(source)}</small>
      <small class="review-base" hidden></small></td>
    <td>${
      skip
        ? `<small>已跳过 · ${esc(skip)}</small>`
        : `
      <div class="check-edit">
        <input id="proposal${id}" aria-label="${id} 新译名" autocomplete="off" spellcheck="false">
        <button type="button" class="use-ai" aria-label="采用 ${id} AI 结果" data-tip="采用 AI 结果" hidden>采用 AI</button>
      </div>
      <small class="review-status"></small>
      <small class="review-ai" hidden></small>
      ${manual ? `<small class="check-warning" hidden>将覆盖已有手动译名「${esc(manual)}」</small>` : ""}
    `
    }</td>
  </tr>`;
}

function syncRow(row, item) {
  if (item.skip) return;
  const base = row.querySelector(".review-base");
  base.hidden = !item.baseTranslation;
  base.textContent = item.baseTranslation ? "本体参考：" + item.baseTranslation : "";
  const input = row.querySelector(".check-edit input");
  if (input.value !== item.name) input.value = item.name;
  const box = row.querySelector('[type="checkbox"]');
  box.disabled = !valid(item);
  box.checked = !box.disabled && item.selected;
  const status = row.querySelector(".review-status");
  const saved = item.name.trim();
  const explanation =
    item.name.length > 512
      ? "超过 512 字，无法应用"
      : saved && saved === item.before
        ? "无变化"
        : item.edited && !saved
          ? "已清空"
          : item.edited
            ? "手动编辑"
            : item.ai
              ? "已重译"
              : "";
  const task = item.error
    ? "失败 · " + item.error
    : item.busy
      ? "重译中…"
      : !item.ai
        ? "等待重译"
        : "";
  status.textContent = [explanation, task].filter(Boolean).join(" · ");
  status.classList.toggle("bad", !!item.error || item.name.length > 512);
  const fallback = row.querySelector(".review-ai");
  fallback.hidden = row.querySelector("button").hidden =
    !item.edited || !item.ai;
  fallback.textContent = fallback.hidden ? "" : "AI 结果：" + item.ai;
  const warning = row.querySelector(".check-warning");
  if (warning)
    warning.hidden = !box.checked || !item.edited || saved === item.manual;
}

export function reviewNames({ call, notice, reload, source, items, getState }) {
  const games = $("#games"),
    controls = $("#games > .game-controls"),
    gamesList = $("#games > .scroll");
  const position = [
    controls.scrollTop,
    gamesList.scrollTop,
    gamesList.scrollLeft,
  ];
  const initial = getState();
  const autoPush = initial.libs.some(
    (l) => l.autoPushSince && l.content !== "achievements",
  );
  const eligible = items.filter((item) => !item.skip);
  const byId = new Map(items.map((item) => [item.id, item]));
  for (const item of items)
    Object.assign(item, { name: "", edited: false, selected: true });
  const review = document.createElement("div");
  review.id = "nameReview";
  review.innerHTML = `
    <div class="check-tools">
      <div class="check-heading">
        <button type="button" id="checkBack" class="icon" aria-label="返回应用名称" data-tip="返回应用名称（Esc）">${icon("arrow-left")}</button>
        <h1>AI 重译</h1>
        <button type="button" id="retryNames" hidden>仅重试失败项</button>
        <button type="button" id="checkStart">开始重译</button>
        <button type="button" class="primary" disabled>应用译名（0）</button>
      </div>
      <div id="checkControls">
        <b>${esc(source.name)} · ${esc(source.model)}</b>
        <span>共 ${items.length} 项 · 可重译 ${eligible.length} 项 · 跳过 ${items.length - eligible.length} 项</span>
        ${picker('name="reviewFilter" aria-label="筛选重译结果" popovertarget="pickerOptions"', filters, "all")}
      </div>
      <details id="reviewPrompt">
        <summary>重译提示词</summary>
        <div class="prompt-heading"><label for="retranslatePrompt">独立提示词（最多 4000 字）</label>
          <button type="button">${icon("rotate-ccw")}恢复默认</button></div>
        <textarea id="retranslatePrompt" maxlength="4000" rows="6" spellcheck="false"></textarea>
      </details>
      <small class="review-cost">将发送 AppID、原名、原译名、可用的 DLC 本体译名及提示词至 ${esc(new URL(source.endpoint).host)}，可能产生费用。开始后记住本次提示词。</small>
      <div id="reviewProgress" hidden>
        <progress aria-label="重译进度" max="${eligible.length || 1}" value="0"></progress>
        <span role="status"></span>
      </div>
      <div id="discardCheck" class="actions" hidden>
        <span>退出将停止重译并放弃未保存的结果。</span>
        <button type="button">继续审阅</button><button type="button">放弃并返回</button>
      </div>
      <div id="checkError" class="bad" role="alert" hidden></div>
    </div>
    <div id="checkList" class="content-scroll" tabindex="0" role="region" aria-label="重译清单">
      <table><thead><tr>
        <th><input id="checkAll" type="checkbox" aria-label="全选当前筛选中可应用项" data-tip="全选当前筛选中可应用项"><label for="checkAll">全选当前筛选中可应用项</label></th>
        <th>原名</th><th>原译名</th><th>新译名</th>
      </tr></thead><tbody id="checkRows"></tbody></table>
      <div id="checkEmpty" hidden>没有符合筛选条件的条目</div>
    </div>
    <small class="check-note">应用全部勾选项，包含筛选外的结果。AI 结果切换到所选来源，手动编辑写入「手动指定」。应用前自动备份。${autoPush ? "已开启 GitHub 自动推送。" : ""}</small>`;
  controls.hidden = gamesList.hidden = true;
  games.append(review);

  const submit = $("#nameReview .primary"),
    back = $("#checkBack"),
    start = $("#checkStart"),
    retry = $("#retryNames");
  const discard = $("#discardCheck"),
    error = $("#checkError"),
    filter = $("#checkControls .picker");
  const list = $("#checkList"),
    body = $("#checkRows"),
    all = $("#checkAll");
  const empty = $("#checkEmpty"),
    progress = $("#reviewProgress");
  const prompt = $("#retranslatePrompt"),
    reset = $("#reviewPrompt button");
  prompt.value = initial.prefs.retranslatePrompt;
  reset.onclick = () => {
    prompt.value = defaultRetranslatePrompt;
    prompt.focus();
  };
  const viewport = tableWindow(body, {
    render: rowHTML,
    sync: syncRow,
    estimate: () => (matchMedia("(max-width: 740px)").matches ? 140 : 80),
  });
  let task,
    started = false,
    visible = items;
  const selected = () =>
    eligible.filter((item) => valid(item) && item.selected);
  function report(message) {
    error.textContent = message;
    error.hidden = false;
  }
  function stats() {
    const ready = visible.filter(valid);
    const count = ready.filter((i) => i.selected).length;
    all.disabled = !ready.length;
    all.checked = !!count && count === ready.length;
    all.indeterminate = !!count && !all.checked;
    const total = selected().length;
    submit.disabled = !!task || !started || !total || !discard.hidden;
    submit.textContent = `应用译名（${total}）`;
    const failed = eligible.filter((i) => i.error).length;
    const done = eligible.filter((i) => i.ai || i.error).length;
    const pending = eligible.length - done;
    start.disabled = !discard.hidden || !eligible.length;
    start.hidden = !task && started && !pending;
    start.textContent = task ? "停止重译" : started ? "继续重译" : "开始重译";
    retry.hidden = !!task || !failed;
    retry.disabled = !discard.hidden;
    reset.disabled = prompt.disabled = !!task;
    progress.hidden = !started;
    progress.querySelector("progress").value = done;
    progress.querySelector("progress").dataset.state = task
      ? "active"
      : pending
        ? "paused"
        : failed
          ? "error"
          : "done";
    progress.querySelector("span").textContent =
      `已完成 ${done} / ${eligible.length} · 变化 ${eligible.filter(valid).length} · 失败 ${failed} · 跳过 ${items.length - eligible.length}`;
  }
  function update() {
    // Keep the active input mounted while a filter's membership is changing.
    const active = document.activeElement.closest("#checkRows tr");
    visible = items.filter(
      (item) => matches(item, filter.value) || item.id === active?.dataset.app,
    );
    empty.hidden = !!visible.length;
    body.parentElement.hidden = !visible.length;
    viewport.reset(visible);
    stats();
  }
  filter.onchange = () => {
    list.scrollTop = 0;
    update();
  };
  all.onchange = () => {
    for (const item of visible) if (valid(item)) item.selected = all.checked;
    update();
  };
  body.oninput = ({ target }) => {
    const row = target.closest("tr"),
      item = byId.get(row.dataset.app);
    if (target.type === "checkbox") item.selected = target.checked;
    else {
      item.name = target.value;
      item.edited = true;
    }
    syncRow(row, item);
    stats();
  };
  body.onfocusout = () => {
    if (filter.value !== "all")
      requestAnimationFrame(() => {
        if (review.isConnected) update();
      });
  };
  body.onclick = (event) => {
    const adopt = event.target.closest("button");
    if (!adopt) return;
    const item = byId.get(adopt.closest("tr").dataset.app);
    item.edited = false;
    item.name = item.ai;
    adopt.previousElementSibling.focus();
    update();
  };

  function stop() {
    task?.abort();
    task = null;
    for (const item of eligible) item.busy = false;
  }
  async function begin(failures) {
    if (task) {
      stop();
      update();
      return;
    }
    const pending = eligible.filter((i) =>
      failures ? i.error : !i.ai && !i.error,
    );
    if (!pending.length) return;
    error.hidden = true;
    const state = getState();
    const current = state.libs.find((lib) => lib.id === source.id);
    if (!current?.canRetranslate || current.revision !== source.revision)
      return report("AI 来源不可用或已变更，请检查设置或返回重新选择");
    const instruction = prompt.value.trim() || defaultRetranslatePrompt;
    prompt.value = instruction;
    const controller = new AbortController();
    task = controller;
    started = true;
    $("#reviewPrompt").open = false;
    stats();
    try {
      if (instruction !== state.prefs.retranslatePrompt)
        await call("set", { key: "retranslatePrompt", value: instruction });
      if (controller.signal.aborted) return;
      await runBatches({
        items: pending,
        source,
        prompt: instruction,
        prefs: state.prefs,
        signal: controller.signal,
        update,
        report,
      });
    } catch (e) {
      if (!controller.signal.aborted) report(e.message);
    } finally {
      if (task === controller) {
        stop();
        update();
      }
    }
  }
  start.onclick = () => begin(false);
  retry.onclick = () => begin(true);

  function close() {
    stop();
    window.removeEventListener("pagehide", stop);
    viewport.dispose();
    review.remove();
    controls.hidden = gamesList.hidden = false;
    controls.scrollTop = position[0];
    gamesList.scrollTop = position[1];
    gamesList.scrollLeft = position[2];
    if (!games.hidden) gamesList.focus({ preventScroll: true });
  }
  window.addEventListener("pagehide", stop);
  submit.onclick = async () => {
    if (task || !started) return;
    review.inert = true;
    error.hidden = true;
    try {
      const count = await call("applyRetranslation", {
        library: source.id,
        revision: source.revision,
        items: selected().map(({ id, name, revision, edited }) => ({
          id,
          name,
          revision,
          manual: edited,
        })),
      });
      close();
      notice(`已应用 ${count} 个译名`);
      await reload();
    } catch (e) {
      if (review.isConnected) report(e.message);
      else notice(e.message, true);
    } finally {
      review.inert = false;
    }
  };
  const [keep, drop] = discard.querySelectorAll("button");
  back.onclick = () => {
    if (!task && !items.some((i) => i.ai || i.edited)) return close();
    discard.hidden = false;
    list.inert = filter.disabled = back.disabled = true;
    stats();
    keep.focus();
  };
  keep.onclick = () => {
    discard.hidden = true;
    list.inert = filter.disabled = back.disabled = false;
    stats();
    back.focus();
  };
  drop.onclick = close;
  review.onkeydown = (event) => {
    if (
      event.key !== "Escape" ||
      event.isComposing ||
      event.defaultPrevented ||
      $("#pickerOptions").matches(":popover-open")
    )
      return;
    event.preventDefault();
    if (discard.hidden) back.click();
    else keep.click();
  };
  update();
  back.focus({ preventScroll: true });
}

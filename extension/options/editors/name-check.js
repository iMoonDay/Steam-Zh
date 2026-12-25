import { tableWindow } from "../game-window.js";
import { $, escape as esc, icon, picker, setPickerValue } from "../view.js";
import { checkNameFormat, formatPresets } from "../../shared/name-check.js";

const descriptions = {
  colon: "标题间最多留一个全角冒号，前后不留空格，清理其他未受保护的符号。",
  plain: "保留文字、数字和单个半角空格，清理未受保护的符号。",
  clean: "删除商标与版权标记，合并多余空格，保留其他标点。",
};

function rowHTML(item, index) {
  const { id, original, source, before, manual, locked, reasons } = item;
  return `<tr class="check-row" data-index="${index}" data-app="${id}">
    <td>${locked ? icon("lock-keyhole") : `<input type="checkbox" aria-label="选择 ${id}">`}</td>
    <td><b>${esc(original || "暂无原名")}</b><small>AppID ${id} · ${esc(source)}</small></td>
    <td><span class="check-before">${esc(before)}</span>
      <small>${esc(reasons.join("、"))}${locked ? " · 已锁定，请解锁后重新检查" : ""}</small>
    </td>
    <td>
      <div class="check-edit">
        <input id="proposal${id}" aria-label="${id} 推荐译名" autocomplete="off" placeholder="需手动填写" ${locked ? "readonly" : ""}>
        ${locked ? "" : `<button type="button" class="icon" aria-label="恢复 ${id} 推荐值" data-tip="恢复推荐值">${icon("rotate-ccw")}</button>`}
      </div>
      ${!locked && manual && manual !== before ? `<small class="check-warning">将覆盖已有手动译名「${esc(manual)}」</small>` : ""}
      <small class="check-warning" role="status"></small>
    </td>
  </tr>`;
}

function validate(item) {
  const value = item.name.trim();
  item.error = !value
    ? "需手动填写"
    : item.name.length > 512
      ? "译名不能超过 512 个字符"
      : value === item.before
        ? "与当前译名相同"
        : "";
  item.enabled = !item.locked && !item.error;
}

export function reviewNames(call, notice, reload, autoPush) {
  let preset = "colon",
    protect = true,
    items = [];
  const games = $("#games"),
    controls = $("#games > .game-controls"),
    gamesList = $("#games > .scroll");
  const opener = controls.querySelector('[data-action="checkNames"]');
  const position = [
    controls.scrollTop,
    gamesList.scrollTop,
    gamesList.scrollLeft,
  ];
  const review = document.createElement("div");
  review.id = "nameReview";
  review.innerHTML = `
    <div class="check-tools">
      <div class="check-heading">
        <button type="button" id="checkBack" class="icon" aria-label="返回应用名称" data-tip="返回应用名称（Esc）">${icon("arrow-left")}</button>
        <h1>译名格式检查</h1>
        <button type="button" id="checkStart" aria-label="重新检查" data-tip="重新检查全部生效译名，忽略当前筛选">${icon("refresh-cw")}<span>重新检查</span></button>
        <button type="button" class="primary" disabled>一键修正</button>
      </div>
      <div id="checkControls">
        ${picker('name="preset" aria-label="检查方案" popovertarget="pickerOptions"', formatPresets, preset)}
        <label id="protectNames" data-tip="保留数字范围、合集、版本号和常见专名中的符号，例如 41-45、1+2、1.5、C++、NieR:Automata 和 Half-Life">
          <input type="checkbox" name="protect" checked>保护数字和专名中的符号
        </label>
        <span id="checkStats" role="status"></span>
      </div>
      <div id="discardCheck" class="actions" hidden>
        <span>放弃本次手动编辑？</span>
        <button type="button">继续编辑</button><button type="button">放弃编辑</button>
      </div>
      <div id="checkError" class="bad" role="alert" hidden></div>
    </div>
    <div id="checkList" class="content-scroll" tabindex="0" role="region" aria-label="不符合格式的译名">
      <table hidden>
        <thead><tr>
          <th><input id="checkAll" type="checkbox" aria-label="全选可修正项" data-tip="全选所有可修正项"><label for="checkAll">全选可修正项</label></th>
          <th>应用名称</th><th>当前译名</th><th>推荐译名</th>
        </tr></thead>
        <tbody id="checkRows"></tbody>
      </table>
      <div id="checkEmpty"></div>
    </div>
    <small class="check-note">所选译名将设为「手动指定」，修正前自动备份。${autoPush ? "已开启 GitHub 自动推送，修正可能同步到远端。" : ""}</small>`;
  controls.hidden = gamesList.hidden = true;
  games.append(review);

  const field = $('#checkControls [name="preset"]'),
    protection = $("#protectNames input");
  const submit = $("#nameReview .primary"),
    back = $("#checkBack"),
    start = $("#checkStart");
  const stats = $("#checkStats"),
    discard = $("#discardCheck"),
    error = $("#checkError");
  const list = $("#checkList"),
    body = $("#checkRows"),
    all = $("#checkAll");
  const empty = $("#checkEmpty"),
    table = body.parentElement;
  const viewport = tableWindow(body, {
    render: rowHTML,
    sync: syncRow,
    estimate: () => (matchMedia("(max-width: 740px)").matches ? 128 : 64),
  });

  function close() {
    viewport.dispose();
    review.remove();
    controls.hidden = gamesList.hidden = false;
    controls.scrollTop = position[0];
    gamesList.scrollTop = position[1];
    gamesList.scrollLeft = position[2];
    if (!games.hidden) opener.focus({ preventScroll: true });
  }

  function updateSelection() {
    let eligible = 0,
      count = 0;
    for (const item of items) {
      if (!item.enabled) continue;
      eligible++;
      if (item.selected) count++;
    }
    all.disabled = !eligible;
    all.checked = count > 0 && count === eligible;
    all.indeterminate = count > 0 && !all.checked;
    submit.disabled = !count || !discard.hidden;
    submit.textContent = `一键修正（${count}）`;
  }

  function syncRow(row) {
    const item = items[row.dataset.index];
    const input = row.querySelector(".check-edit input");
    if (input.value !== item.name) input.value = item.name;
    if (item.locked) return;
    const box = row.querySelector('[type="checkbox"]');
    box.checked = item.enabled && item.selected;
    box.disabled = !item.enabled;
    row.querySelector("button").disabled = item.name === item.suggestion;
    const warn =
      !item.error && checkNameFormat(item.name.trim(), preset, protect).changed;
    row.querySelector('[role="status"]').textContent =
      item.error ||
      (warn ? "仍不符合方案，可按输入保存，下次检查仍会列出。" : "");
  }

  all.onchange = () => {
    for (const item of items) if (item.enabled) item.selected = all.checked;
    for (const row of body.rows) syncRow(row);
    updateSelection();
  };
  function edit(input) {
    const row = input.closest(".check-row"),
      item = items[row.dataset.index];
    if (input.type === "checkbox") item.selected = input.checked;
    else {
      item.name = input.value;
      validate(item);
    }
    syncRow(row);
    updateSelection();
  }
  body.oninput = (event) => edit(event.target);
  body.onclick = (event) => {
    const reset = event.target.closest("button");
    if (!reset) return;
    const input = reset.previousElementSibling;
    input.value = items[reset.closest(".check-row").dataset.index].suggestion;
    edit(input);
    input.focus();
  };

  function report(e) {
    error.textContent = e.message;
    error.hidden = false;
  }

  submit.onclick = async () => {
    const selected = items
      .filter((i) => i.enabled && i.selected)
      .map(({ id, revision, name }) => ({ id, revision, name }));
    review.inert = true;
    error.hidden = true;
    try {
      const count = await call("applyNameFormat", {
        preset,
        protect,
        items: selected,
      });
      close();
      notice(`已修正 ${count} 个译名`);
      await reload();
    } catch (e) {
      if (review.isConnected) report(e);
      else notice(e.message, true);
    } finally {
      review.inert = false;
    }
  };

  async function scan() {
    start.disabled = field.disabled = protection.disabled = true;
    submit.disabled = true;
    items = [];
    list.scrollTop = 0;
    viewport.reset(items);
    table.hidden = true;
    stats.textContent = "";
    empty.hidden = false;
    empty.textContent = "正在检查全部生效译名…";
    try {
      const result = await call("previewNameFormat", { preset, protect });
      if (!review.isConnected) return;
      items = result.items;
      for (const item of items) {
        item.name = item.suggestion;
        item.selected = !item.locked;
        validate(item);
      }
      const locked = items.filter((i) => i.locked).length;
      const status = items.length
        ? `不符合 ${items.length} 项 · 已锁定 ${locked} 项`
        : result.count
          ? "全部符合要求"
          : "暂无生效译名";
      stats.textContent = `已检查 ${result.count} 项 · ${status}`;
      empty.hidden = !!items.length;
      empty.textContent = status;
      table.hidden = !items.length;
      viewport.reset(items);
      updateSelection();
    } catch (e) {
      empty.textContent = "检查失败，请重新检查";
      report(e);
    } finally {
      start.disabled = field.disabled = protection.disabled = false;
    }
  }

  function setPreset(value) {
    setPickerValue(
      field,
      field.nextElementSibling.content.querySelector(`[value="${value}"]`),
    );
    field.dataset.tip = descriptions[value];
  }
  const [keep, drop] = discard.querySelectorAll("button");
  function request(change) {
    error.hidden = true;
    if (!items.some((i) => i.name !== i.suggestion)) return change();
    discard.hidden = false;
    start.disabled =
      field.disabled =
      protection.disabled =
      back.disabled =
        true;
    list.inert = true;
    submit.disabled = true;
    function finish() {
      discard.hidden = true;
      start.disabled =
        field.disabled =
        protection.disabled =
        back.disabled =
          false;
      list.inert = false;
      updateSelection();
      start.focus();
    }
    keep.onclick = finish;
    drop.onclick = () => {
      finish();
      change();
    };
    keep.focus();
  }
  start.onclick = () => request(scan);
  back.onclick = () => request(close);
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
  field.onchange = protection.onchange = () => {
    const value = field.value,
      checked = protection.checked;
    if (value === preset && checked === protect) return;
    setPreset(preset);
    protection.checked = protect;
    request(() => {
      preset = value;
      protect = checked;
      setPreset(preset);
      protection.checked = protect;
      $("#protectNames").hidden = preset === "clean";
      scan();
    });
  };
  setPreset(preset);
  back.focus({ preventScroll: true });
  scan();
}

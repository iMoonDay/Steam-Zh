import { $, escape as esc, icon, picker, setPickerValue } from "../view.js";
import { checkNameFormat, formatPresets } from "../../shared/name-check.js";

const descriptions = {
  colon: "标题间最多留一个全角冒号，前后不留空格，清理其他未受保护的符号。",
  plain: "保留文字、数字和单个半角空格，清理未受保护的符号。",
  clean: "删除商标与版权标记，合并多余空格，保留其他标点。",
};
const pageSize = 50;

function rowHTML(item, index) {
  const { id, original, source, before, manual, locked, reasons } = item;
  return `<div class="check-row" data-index="${index}" data-app="${id}">
    ${locked ? icon("lock-keyhole") : `<input type="checkbox" aria-label="选择 ${id}">`}
    <div>
      <div class="check-title"><b>${esc(original || "暂无原名")}</b><small>AppID ${id} · ${esc(source)}</small></div>
      <div class="check-before">当前译名　${esc(before)}</div>
      ${!locked && manual && manual !== before ? `<small class="check-warning">将覆盖已有手动译名「${esc(manual)}」</small>` : ""}
      <div class="check-edit">
        <label for="proposal${id}">推荐译名</label>
        <input id="proposal${id}" aria-label="${id} 推荐译名" autocomplete="off" placeholder="需手动填写" ${locked ? "readonly" : ""}>
        ${locked ? "" : `<button type="button" class="icon" aria-label="恢复 ${id} 推荐值" data-tip="恢复推荐值">${icon("rotate-ccw")}</button>`}
      </div>
      <small>${esc(reasons.join("、"))}${locked ? " · 已锁定，请解锁后重新检查" : ""}</small>
      <small class="check-warning" role="status"></small>
    </div>
  </div>`;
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

export function reviewNames(modal, call, notice, autoPush) {
  let preset = "colon",
    protect = true,
    items = [],
    page = 0;
  modal(
    "译名格式检查",
    `<div id="checkControls" class="actions">
      ${picker('name="preset" aria-label="检查方案" popovertarget="pickerOptions"', formatPresets, preset)}
      <button type="button" id="checkStart">开始检查</button>
    </div>
    <small id="checkHint">${descriptions[preset]}</small>
    <label id="protectNames" data-tip="保留数字范围、合集、版本号和常见专名中的符号，例如 41-45、1+2、1.5、C++、NieR:Automata 和 Half-Life">
      <input type="checkbox" name="protect" checked>保护数字和专名中的符号
      <small>如 41-45、1+2、C++、Half-Life</small>
    </label>
    <div id="discardCheck" class="actions" hidden>
      <span>放弃本次手动编辑？</span>
      <button type="button">继续编辑</button><button type="button">放弃编辑</button>
    </div>
    <div id="checkStats" role="status"></div>
    <div id="checkSelection" class="actions" hidden>
      <label><input id="checkAll" type="checkbox">全选可修正项</label>
      <div class="actions" hidden>
        <button type="button" class="icon" aria-label="上一页" data-tip="上一页">${icon("chevron-left")}</button>
        <span aria-live="polite"></span>
        <button type="button" class="icon" aria-label="下一页" data-tip="下一页">${icon("chevron-right")}</button>
      </div>
    </div>
    <div id="checkList" tabindex="0" role="region" aria-label="不符合格式的译名" hidden></div>
    <small>所选译名将设为「手动指定」，修正前自动备份。${autoPush ? "已开启 GitHub 自动推送，修正可能同步到远端。" : ""}</small>`,
    "一键修正",
    async () => {
      const selected = items
        .filter((i) => i.enabled && i.selected)
        .map(({ id, revision, name }) => ({ id, revision, name }));
      const dialog = form.closest("dialog");
      const saving = (event) => event.preventDefault();
      dialog.addEventListener("cancel", saving);
      form.inert = true;
      try {
        const count = await call("applyNameFormat", {
          preset,
          protect,
          items: selected,
        });
        return `已修正 ${count} 个译名`;
      } finally {
        dialog.removeEventListener("cancel", saving);
        form.inert = false;
      }
    },
  );

  const form = $("#form"),
    field = form.elements.preset,
    protection = form.elements.protect,
    submit = form.querySelector(".primary");
  const controls = $("#checkControls"),
    start = $("#checkStart"),
    discard = $("#discardCheck");
  const stats = $("#checkStats"),
    list = $("#checkList"),
    all = $("#checkAll");
  const selection = $("#checkSelection"),
    pages = selection.lastElementChild;
  const [prev, next] = pages.querySelectorAll("button");
  const prompt = "检查全部生效译名，忽略当前筛选，跳过未汉化和保留原名的应用。";
  stats.textContent = prompt;
  submit.disabled = true;

  function updateSelection() {
    const eligible = items.filter((item) => item.enabled);
    const count = eligible.filter((item) => item.selected).length;
    all.disabled = !eligible.length;
    all.checked = count > 0 && count === eligible.length;
    all.indeterminate = count > 0 && !all.checked;
    submit.disabled = !count || !discard.hidden;
    submit.textContent = `一键修正（${count}）`;
  }

  function syncRow(row) {
    const item = items[row.dataset.index];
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

  function draw() {
    const offset = page * pageSize;
    list.hidden = selection.hidden = !items.length;
    list.innerHTML = items
      .slice(offset, offset + pageSize)
      .map((item, i) => rowHTML(item, offset + i))
      .join("");
    for (const row of list.children) {
      row.querySelector(".check-edit input").value =
        items[row.dataset.index].name;
      syncRow(row);
    }
    list.scrollTop = 0;
    pages.hidden = items.length <= pageSize;
    prev.disabled = page === 0;
    next.disabled = offset + pageSize >= items.length;
    pages.querySelector("span").textContent =
      `${page + 1} / ${Math.ceil(items.length / pageSize)}`;
    updateSelection();
  }

  function turn(delta) {
    page += delta;
    draw();
    list.focus();
  }
  prev.onclick = () => turn(-1);
  next.onclick = () => turn(1);
  all.onchange = () => {
    for (const item of items) if (item.enabled) item.selected = all.checked;
    for (const row of list.children) syncRow(row);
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
  list.oninput = (event) => edit(event.target);
  list.onkeydown = (event) => {
    if (event.key === "Enter" && event.target.matches("input"))
      event.preventDefault();
  };
  list.onclick = (event) => {
    const reset = event.target.closest("button");
    if (!reset) return;
    const input = reset.previousElementSibling;
    input.value = items[reset.closest(".check-row").dataset.index].suggestion;
    edit(input);
    input.focus();
  };

  async function scan() {
    start.disabled = field.disabled = protection.disabled = true;
    start.textContent = "检查中…";
    list.inert = selection.inert = true;
    submit.disabled = true;
    try {
      const result = await call("previewNameFormat", { preset, protect });
      if (!list.isConnected || !form.closest("dialog").open) return;
      items = result.items;
      for (const item of items) {
        item.name = item.suggestion;
        item.selected = !item.locked;
        validate(item);
      }
      page = 0;
      const locked = items.filter((i) => i.locked).length;
      stats.textContent =
        `已检查 ${result.count} 项 · ` +
        (items.length
          ? `不符合 ${items.length} 项 · 已锁定 ${locked} 项`
          : result.count
            ? "全部符合要求"
            : "暂无生效译名");
      draw();
    } catch (error) {
      if (list.isConnected && form.closest("dialog").open)
        notice(error.message, true);
    } finally {
      start.disabled = field.disabled = protection.disabled = false;
      start.textContent = "开始检查";
      list.inert = selection.inert = false;
      updateSelection();
    }
  }

  function setPreset(value) {
    setPickerValue(
      field,
      field.nextElementSibling.content.querySelector(`[value="${value}"]`),
    );
  }
  function request(change) {
    $("#feedback").hidden = true;
    if (!items.some((i) => i.name !== i.suggestion)) return change();
    discard.hidden = false;
    controls.inert = protection.disabled = selection.inert = list.inert = true;
    submit.disabled = true;
    const [keep, drop] = discard.querySelectorAll("button");
    function finish() {
      discard.hidden = true;
      controls.inert =
        protection.disabled =
        selection.inert =
        list.inert =
          false;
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
  field.onchange = protection.onchange = () => {
    const value = field.value;
    const checked = protection.checked;
    if (value === preset && checked === protect) return;
    setPreset(preset);
    protection.checked = protect;
    request(() => {
      preset = value;
      protect = checked;
      protection.checked = protect;
      $("#protectNames").hidden = preset === "clean";
      setPreset(preset);
      $("#checkHint").textContent = descriptions[preset];
      stats.textContent = prompt;
      items = [];
      page = 0;
      draw();
    });
  };
}

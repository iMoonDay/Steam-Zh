import { $, escape as esc, icon } from "../view.js";
import { validatePref } from "../../shared/model.js";
import "../../shared/name-format.js";

export function editTemplate(prefs, modal, call) {
  modal(
    "自定义格式",
    `<label>显示格式<input name="nameTemplate" required maxlength="512" value="${esc(prefs.nameTemplate)}"></label>
    <div class="actions" id="nameTokens"><button type="button">{译名}</button><button type="button">{原名}</button><button type="button">{英文原名}</button></div>
    <label>预览<output id="namePreview"></output></label>`,
    "保存",
    ({ nameTemplate }) =>
      call("set", { key: "nameTemplate", value: nameTemplate }),
  );
  const field = $('input[name="nameTemplate"]');
  const preview = () => {
    $("#namePreview").textContent = globalThis.steamNameFormatter({
      ...prefs,
      nameTemplate: field.value,
    })("传送门 2", "傳送門 2", "Portal 2");
  };
  $("#nameTokens").onclick = (event) => {
    if (!event.target.matches("button")) return;
    field.setRangeText(
      event.target.textContent,
      field.selectionStart,
      field.selectionEnd,
      "end",
    );
    field.focus();
    preview();
  };
  field.oninput = preview;
  preview();
}

function row({ find, replace, regex } = {}) {
  const tool = (key, symbol, label) =>
    `<button type="button" class="icon" data-rule="${key}" aria-label="${label}" data-tip="${label}">${icon(symbol)}</button>`;
  return `<div class="replace-row">
    <input aria-label="查找" required maxlength="512" placeholder="查找" value="${esc(find)}" spellcheck="false">
    <input aria-label="替换为" maxlength="512" placeholder="替换为（留空删除）" value="${esc(replace)}" spellcheck="false">
    <label><input type="checkbox" ${regex ? "checked" : ""}>正则表达式</label>
    <div class="actions">
      ${tool("up", "chevron-left", "上移规则")}${tool("down", "chevron-right", "下移规则")}${tool("remove", "trash-2", "删除规则")}
    </div>
  </div>`;
}

export function editReplacements(prefs, modal, call) {
  const read = () =>
    Array.from(list.children, (el) => {
      const [find, replace, regex] = el.querySelectorAll("input");
      return { find: find.value, replace: replace.value, regex: regex.checked };
    });
  modal(
    "译名替换",
    `<div id="replaceRules">${prefs.replacements.map(row).join("")}</div>`,
    "保存",
    () =>
      call("set", {
        key: "replacements",
        value: validatePref("replacements", read()),
      }),
    `<button type="button" id="addRule">${icon("plus")}添加规则</button>`,
  );
  const list = $("#replaceRules");
  function update() {
    for (const el of list.children) {
      el.querySelector('[data-rule="up"]').disabled =
        !el.previousElementSibling;
      el.querySelector('[data-rule="down"]').disabled = !el.nextElementSibling;
    }
  }
  $("#addRule").onclick = () => {
    list.insertAdjacentHTML("beforeend", row());
    list.lastElementChild.querySelector("input").focus();
    update();
  };
  list.onclick = (event) => {
    const button = event.target.closest("[data-rule]");
    if (!button) return;
    const el = button.closest(".replace-row");
    switch (button.dataset.rule) {
      case "remove":
        el.remove();
        break;
      case "up":
        el.previousElementSibling.before(el);
        break;
      case "down":
        el.nextElementSibling.after(el);
        break;
    }
    update();
  };
  update();
}

import { $, escape as esc, icon } from "../view.js";
import { seriesName } from "../../shared/glossary.js";

export function editGlossary(entries, modal, call) {
  modal(
    "个人术语表",
    `<p>AI 请求仅附带当前原名匹配的原文和首选译法。</p>
    <div id="terms"></div>
    <button type="button" id="addTerm">${icon("plus")}添加术语</button>`,
    "保存",
    async () => {
      const entries = Array.from($("#terms").children, (el) =>
        Object.fromEntries(
          Array.from(el.querySelectorAll("input"), (i) => [
            i.name,
            i.value.trim(),
          ]),
        ),
      );
      await call("saveGlossary", { entries });
      return "术语表已保存";
    },
  );
  function append(term = {}) {
    const el = document.createElement("div");
    el.className = "term";
    el.innerHTML = `<label>原文<input name="original" maxlength="512" required placeholder="Resident Evil" value="${esc(term.original)}"></label>
      <label>首选译法<input name="preferred" maxlength="512" required placeholder="生化危机" value="${esc(term.preferred)}"></label>
      <label>旧译法（可选）<input name="old" maxlength="512" placeholder="恶灵古堡" value="${esc(term.old)}"></label>
      <button type="button" class="icon" aria-label="删除术语" data-tip="删除术语">${icon("trash-2")}</button>`;
    el.querySelector("button").onclick = () => el.remove();
    $("#terms").append(el);
    return el;
  }
  for (const term of entries) append(term);
  if (!entries.length) append();
  $("#addTerm").onclick = () => append().querySelector("input").focus();
}

export function unifySeries({ rows, glossary }, modal, call) {
  if (!glossary.length) throw new Error("请先添加个人术语");
  const items = [];
  for (const row of rows) {
    const name = seriesName(row, glossary);
    if (name)
      items.push({
        id: row.id,
        original: row.original,
        before: row.choice.name,
        name,
      });
  }
  if (!items.length) throw new Error("暂无可统一的系列译名");
  modal(
    "统一系列译名",
    `<p>所选译名将写入手动指定词典，修改前自动备份。</p>
    <div class="series-preview">${items
      .map(
        (
          item,
          i,
        ) => `<label class="record"><input type="checkbox" checked value="${i}">
      <span>${esc(item.original)}（AppID ${item.id}）<br>${esc(item.before)} → <b>${esc(item.name)}</b></span></label>`,
      )
      .join("")}</div>`,
    "应用所选译名",
    async () => {
      const chosen = Array.from(
        document.querySelectorAll(".series-preview input:checked"),
        (el) => items[el.value],
      );
      await call("unifyNames", { items: chosen });
      return "已统一 " + chosen.length + " 款游戏的译名";
    },
  );
}

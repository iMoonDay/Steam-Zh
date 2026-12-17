import { $, escape as esc, icon } from "./view.js";

function editor({ id, original }) {
  return `<div class="translation-row" data-game="${id}">
    <label><span><b>${esc(original || "原名未记录")}</b><small>AppID ${id}</small></span>
    <input aria-label="${id} 译名" maxlength="512" placeholder="输入译名" autocomplete="off"></label>
    <div class="translation-options"></div>
  </div>`;
}

function choices({ candidates, error }) {
  const buttons = candidates
    .map(
      ({ name, label, library }) =>
        `<button type="button" aria-pressed="false" data-library="${esc(library)}">
      ${icon("check")}<span>${esc(name)}</span><small>${esc(label)}</small>
    </button>`,
    )
    .join("");
  return (
    buttons +
    (error
      ? `<small class="bad">${esc(error)}</small>`
      : !buttons
        ? "<small>未找到译名</small>"
        : "")
  );
}

export async function manualFill(rows, modal, call, saved) {
  const games = rows.filter((r) => !["original", "locked"].includes(r.mode));
  if (!games.length) throw new Error("所选游戏均已锁定或已选择游戏原名");
  const skipped = rows.length - games.length;
  const results = new Map();
  modal(
    "手动汉化",
    `<div class="translation-progress"><span role="status"></span>
      <progress aria-label="汉化进度" max="${games.length}" value="0"></progress></div>
    <div id="translations" hidden></div>`,
    "应用译名",
    async () => {
      const items = [];
      for (const { id } of games) {
        const input = inputs.get(id);
        const name = input.value.trim();
        if (name)
          items.push({
            id,
            name,
            library: input.dataset.library,
            entries: results.get(id).entries,
          });
      }
      await call("applyNames", { items });
      saved();
      return `已应用 ${items.length} 个译名`;
    },
  );
  const list = $("#translations");
  const submit = $("#form .primary");
  const bar = $(".translation-progress progress");
  const status = $(".translation-progress span");
  submit.hidden = true;
  submit.disabled = true;
  const inputs = new Map();
  const active = () => list.isConnected && list.closest("dialog").open;
  function updateProgress() {
    const ready = results.size === games.length;
    bar.value = results.size;
    status.textContent =
      `${ready ? "查询完成" : "正在查询"} · ${results.size} / ${games.length}` +
      (skipped ? ` · 跳过 ${skipped} 项` : "");
  }
  function updateSubmit() {
    submit.disabled = ![...inputs.values()].some((input) => input.value.trim());
  }
  function select(row, button) {
    const input = row.querySelector("input");
    row
      .querySelector('[aria-pressed="true"]')
      ?.setAttribute("aria-pressed", "false");
    input.dataset.library = button?.dataset.library || "";
    if (button) {
      button.setAttribute("aria-pressed", "true");
      input.value = results
        .get(row.dataset.game)
        .candidates.find((c) => c.library === input.dataset.library).name;
    }
  }
  list.oninput = (e) => {
    select(e.target.closest(".translation-row"), null);
    updateSubmit();
  };
  list.onclick = (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    select(button.closest(".translation-row"), button);
    updateSubmit();
  };
  updateProgress();
  for (let i = 0; i < games.length && active(); i += 4) {
    await Promise.all(
      games.slice(i, i + 4).map(async ({ id }) => {
        let result;
        try {
          result = await call("previewNames", { id });
        } catch (error) {
          result = { candidates: [], entries: [], error: error.message };
        }
        if (!active()) return;
        results.set(id, result);
        updateProgress();
      }),
    );
  }
  if (!active()) return;
  list.innerHTML = games.map(editor).join("");
  for (const row of list.children) {
    const id = row.dataset.game;
    inputs.set(id, row.querySelector("input"));
    const options = row.querySelector(".translation-options");
    options.innerHTML = choices(results.get(id));
    select(row, options.querySelector('button:not([data-library="manual"])'));
  }
  updateSubmit();
  list.hidden = false;
  submit.hidden = false;
}

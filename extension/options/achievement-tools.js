import { $, escape as esc, button, picker } from "./view.js";

export function achievementTools(
  {
    call,
    modal,
    notice,
    run,
    getState,
    saveExport,
    saveSingle,
    action,
    editLib,
    backup,
  },
  refresh,
) {
  const selected = new Set();
  const bar = $("#achievementBulk");
  function update() {
    const boxes = Array.from(
      document.querySelectorAll("#achievementList [data-field]"),
    );
    const all = $("#allAchievementFields");
    const count = boxes.filter((b) => b.checked).length;
    all.disabled = !boxes.length;
    all.checked = !!count && count === boxes.length;
    all.indeterminate = count > 0 && count < boxes.length;
    bar.hidden = !selected.size;
    bar.innerHTML = selected.size
      ? `<b>已选 ${selected.size} 条</b>
      ${button("achLock", "lock-keyhole", "锁定")}${button("achUnlock", "lock-keyhole-open", "解锁")}
      ${button("achOriginal", "eye-off", "保留原文")}${button("achAuto", "rotate-ccw", "恢复自动选择")}
      ${button("achExportSelected", "download", "导出所选")}${button("achDelete", "trash-2", "删除本地记录")}
      ${button("achCancel", "x", "取消选择")}`
      : "";
  }
  function reset() {
    selected.clear();
    for (const b of document.querySelectorAll("#achievementList [data-field]"))
      b.checked = false;
    update();
  }
  $("#texts").addEventListener("change", (e) => {
    const el = e.target;
    if (el.id !== "allAchievementFields" && !el.dataset.field) return;
    for (const b of el.dataset.field
      ? [el]
      : document.querySelectorAll("#achievementList [data-field]")) {
      b.checked = el.checked;
      if (el.checked) selected.add(b.dataset.field);
      else selected.delete(b.dataset.field);
    }
    update();
  });
  function exportDialog() {
    modal(
      "导出成就",
      `<label>导出范围${picker('name="scope"', { all: "全部生效译文", delta: "本地汉化增量", ...(selected.size ? { selected: "所选成就" } : {}), texts: "个人成就备份（含规则与历史）" })}</label>
    <p>分享词典包含成就原文、分组和译文，包括隐藏成就。不分享锁定、来源配置或历史。空词典也可用来初始化仓库。</p>`,
      "选择保存位置",
      (v) =>
        v.scope === "texts"
          ? saveSingle("texts")
          : saveExport({
              achievements: true,
              delta: v.scope === "delta",
              fields: v.scope === "selected" ? [...selected] : undefined,
            }),
    );
  }
  async function history(id) {
    const { row, local } = await call("achievementDetails", { ids: [id] });
    const items = local?.history ?? [];
    if (!items.length) return notice("暂无修改历史");
    modal(
      "成就修改历史",
      `<p>${esc(row.original)}</p><div class="diff-list">${items.map((old, i) => `<label class="record"><input required type="radio" name="index" value="${i}"><span><small>${new Date(old.time).toLocaleString()} · ${esc(old.source)}</small>${esc(old.keep ? "保留原文" : old.translation || "未汉化")}${old.locked ? "（锁定）" : ""}</span></label>`).join("")}</div>`,
      "恢复所选版本",
      async (v) => {
        await call("achievementBatch", {
          ids: [id],
          action: "undo",
          time: row.time,
          index: Number(v.index),
        });
        return "已恢复成就记录";
      },
    );
  }
  function repository() {
    const repos = getState().libs.filter(
      (l) =>
        l.content === "achievements" &&
        ["github", "gitee"].includes(l.platform),
    );
    const add = () => editLib({ content: "achievements" }, "github");
    if (!repos.length) return add();
    const options = {};
    for (const l of repos) {
      if (l.enabled && !getState().prefs.offline) {
        options["sync:" + l.id] = "同步 · " + l.name;
        if (l.access === "auth_write")
          options["preview:" + l.id] = "预览推送 · " + l.name;
      }
      options["config:" + l.id] = "配置 · " + l.name;
    }
    options.new = "添加成就仓库";
    modal(
      "成就仓库",
      `<label>仓库操作${picker('name="target"', options)}</label>
    <p>同步和推送均先预览差异。可在翻译源中管理镜像、排序、访问模式和 GitHub 自动推送。</p>`,
      "继续",
      async ({ target }) =>
        () => {
          $("dialog").close();
          const [op, id] = target.split(":");
          run(() =>
            op === "new"
              ? add()
              : action(op, id, $('#texts [data-action="achRepo"]')),
          );
        },
    );
  }
  async function batch(op, ids) {
    await call("achievementBatch", { ids, action: op });
    reset();
    await refresh();
    return "已更新成就记录";
  }
  async function handle(key, id) {
    const ids = [...selected];
    switch (key) {
      case "achAdd":
        return modal(
          "添加成就翻译",
          `
        <label>本体 AppID<input name="appId" required pattern="[1-9][0-9]{0,9}" inputmode="numeric"></label>
        <label>成就字段${picker('name="kind"', { "achievement.name": "成就名称", "achievement.description": "成就描述" })}</label>
        <label>原文<textarea name="original" rows="3" required maxlength="12000"></textarea></label>
        <label>译文<textarea name="translation" rows="3" required maxlength="24000"></textarea></label>
        <label class="record"><input type="checkbox" name="hidden">隐藏成就</label>`,
          "添加",
          async (v) => {
            if (!v.translation.trim()) throw Error("请填写译文");
            await call("textEdit", {
              items: [
                { appId: v.appId, kind: v.kind, original: v.original.trim() },
              ],
              translation: v.translation,
              add: true,
              hidden: !!v.hidden,
            });
            return "已添加成就翻译";
          },
        );
      case "achImport":
        return action("import");
      case "achExport":
        return exportDialog();
      case "achBackup":
        return backup();
      case "achRepo":
        return repository();
      case "achHistory":
        return history(id);
      case "achExportSelected":
        return notice(await saveExport({ achievements: true, fields: ids }));
      case "achExportGame":
        return notice(await saveExport({ achievements: true, ids: [id] }));
      case "achCancel":
        return reset();
      case "achDelete":
        return modal(
          "删除本地成就",
          `<p>删除所选 ${ids.length} 条本地记录及其历史？将先备份。词典和远端文件保持不变，刷新成就时可重新拉取。</p>`,
          "删除",
          () => batch("delete", ids),
        );
      case "achClear":
        return modal(
          "清除本地译文",
          "<p>将移除当前字段的手动或 AI 译文，恢复自动选择。现有词典不受影响。</p>",
          "确认清除",
          () => batch("clear", [id]),
        );
      default: {
        const op = {
          achLock: "lock",
          achUnlock: "unlock",
          achOriginal: "original",
          achAuto: "auto",
        }[key];
        if (op) notice(await batch(op, ids));
      }
    }
  }
  return { selected, reset, update, handle };
}

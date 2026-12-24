import { labels } from "../shared/backup-parts.js";
import { $, escape as esc, picker, button } from "./view.js";

export async function request(action, options) {
  const worker = (await navigator.serviceWorker.getRegistration())?.active;
  if (!worker) throw new Error("后台服务不可用，请重新加载扩展");
  const { port1, port2 } = new MessageChannel();
  return new Promise((resolve, reject) => {
    port1.onmessage = ({ data }) => {
      port1.close();
      if (data.error) reject(new Error(data.error));
      else resolve(data.data);
    };
    port1.onmessageerror = () => reject(new Error("无法读取备份结果"));
    worker.postMessage({ type: "fullBackup", action, ...options }, [port2]);
  });
}

function choices(parts) {
  return `<div class="backup-parts">
    <label class="record"><input type="checkbox" id="allParts">全选</label>
    ${parts.map((part) => `<label class="record"><input type="checkbox" name="${part}" data-part>${labels[part]}</label>`).join("")}
  </div>`;
}
function bindParts(update) {
  const root = $("#backupChoices");
  const all = $("#allParts");
  const boxes = Array.from(root.querySelectorAll("[data-part]"));
  const submit = $("#form .primary");
  root.onchange = ({ target }) => {
    const single = root.querySelector("[value=single]:checked");
    if (single && (boxes.includes(target) || target === single)) {
      for (const box of boxes) if (box !== target) box.checked = false;
    }
    if (target === all) for (const box of boxes) box.checked = all.checked;
    const parts = boxes.filter((box) => box.checked).map((box) => box.name);
    all.checked = parts.length === boxes.length;
    all.indeterminate = !!parts.length && !all.checked;
    for (const box of boxes) {
      const mode = root.querySelector('[name="mode-' + box.name + '"]');
      if (mode) mode.disabled = !box.checked;
    }
    const ready = update(parts.includes("credentials"));
    submit.disabled = !parts.length || !ready;
  };
  root.onchange({});
}
function selection(values) {
  return Object.keys(labels).filter((key) => values[key]);
}

export function exportBackup(modal, initialPart) {
  modal(
    "导出备份",
    `<div id="backupChoices">
      <div class="backup-formats"><label class="record"><input type="radio" name="output" value="archive" checked>压缩包</label>
      <label class="record"><input type="radio" name="output" value="single">独立文件</label></div>
      ${choices(Object.keys(labels))}
      <fieldset hidden disabled>
        <legend>凭据保存方式</legend>
        <label class="record"><input type="radio" name="mode" value="encrypted" required>加密</label>
        <label class="record"><input type="radio" name="mode" value="plain" required>明文</label>
        <p class="bad" hidden>任何拿到文件的人都能读取并使用你的凭据。</p>
        <div id="backupPasswords" hidden>
          <label>凭据密码<input type="password" name="password" minlength="8" placeholder="至少 8 个字符" autocomplete="new-password" required></label>
          <label>再次输入密码<input type="password" name="repeat" autocomplete="new-password" required></label>
          <label>密码提示（可选）<input name="passwordHint" maxlength="128" autocomplete="off" placeholder="明文保存，请勿填写密码"></label>
        </div>
      </fieldset>
    </div>`,
    "保存备份",
    async (values) => {
      const { mode, password, repeat, passwordHint } = values;
      const parts = selection(values);
      if (mode === "encrypted" && password !== repeat)
        throw new Error("两次输入的密码不一致");
      if (mode === "encrypted" && passwordHint.includes(password))
        throw new Error("密码提示不能包含完整密码");
      if (values.output === "single") {
        return saveSingle(parts[0], { mode, password, passwordHint });
      }
      if (!window.showSaveFilePicker)
        throw new Error("当前环境不支持选择保存位置");
      let handle;
      try {
        handle = await window.showSaveFilePicker({
          suggestedName:
            "steam-zh-" + new Date().toISOString().slice(0, 10) + ".steamzh",
          types: [
            {
              description: "Steam-Zh 备份",
              accept: { "application/octet-stream": [".steamzh"] },
            },
          ],
        });
      } catch (error) {
        if (error.name === "AbortError") return "已取消导出";
        throw error;
      }
      const backup = await request("export", {
        parts,
        password,
        mode,
        passwordHint,
      });
      const writer = await handle.createWritable();
      await writer.write(backup);
      await writer.close();
      return "已导出备份";
    },
    initialPart==="texts"?button("achRestore","history","恢复备份","",true)+button("achUndo","rotate-ccw","撤销上次导入","",true):"",
  );
  const root = $("#backupChoices");
  if(initialPart)root.querySelector(`[name="${initialPart}"]`).checked=true;
  const group = root.querySelector("fieldset");
  const fields = $("#backupPasswords");
  bindParts((include) => {
    const single = !!root.querySelector("[value=single]:checked");
    $("#allParts").closest("label").hidden = single;
    group.disabled = group.hidden = !include;
    if (group.disabled)
      for (const radio of group.querySelectorAll("[type=radio]"))
        radio.checked = false;
    const mode = group.querySelector(":checked")?.value;
    group.querySelector(".bad").hidden = mode !== "plain";
    fields.hidden = mode !== "encrypted";
    for (const field of fields.querySelectorAll("input")) {
      field.disabled = fields.hidden;
      if (fields.hidden) field.value = "";
    }
    return !include || !!mode;
  });
}

const credentialStatus = {
  none: "",
  plain: "将恢复文件中的明文凭据。",
  decrypted: "已验证密码，将恢复加密凭据。",
  skipped: "未输入密码，将跳过凭据。",
  failed: "密码错误或凭据损坏，将跳过凭据。可取消后重新输入。",
};

export async function saveSingle(part, options = {}) {
  const ext =
    part === "credentials" && options.mode === "encrypted" ? "enc" : "json";
  if (!window.showSaveFilePicker) throw new Error("当前环境不支持选择保存位置");
  let handle;
  try {
    handle = await window.showSaveFilePicker({
      suggestedName: "steam-zh-" + part + "." + ext,
      types: [
        {
          description: labels[part],
          accept: {
            [ext === "json" ? "application/json" : "application/octet-stream"]:
              ["." + ext],
          },
        },
      ],
    });
  } catch (error) {
    if (error.name === "AbortError") return "已取消导出";
    throw error;
  }
  const content = await request("single", { parts: [part], ...options });
  const writer = await handle.createWritable();
  await writer.write(content);
  await writer.close();
  return "已导出" + labels[part];
}

function preview(info, modes) {
  const rows = info.parts
    .map((part) => {
      const d = info.diff[part];
      return `<div class="transfer-row" role="row"><div role="rowheader">${labels[part]}<small>${modes[part] === "merge" ? "合并" : "覆盖"}</small></div>
      <span role="cell">${d.current}</span><span role="cell">${d.incoming}</span><span role="cell">${d.added}</span><span role="cell">${d.conflicts}</span><span role="cell" class="${d.removed ? "bad" : ""}">${d.removed}</span></div>`;
    })
    .join("");
  const max = info.counts.reduce((n, [, v]) => Math.max(n, v), 1);
  const bars = info.counts
    .map(
      ([name, n]) =>
        `<li><span>${esc(name)}</span><meter min="0" max="${max}" value="${n}"></meter><b>${n}</b></li>`,
    )
    .join("");
  return `<div class="transfer-summary" role="table" aria-label="导入差异"><div class="transfer-row" role="row">${["模块", "本机", "导入", "新增", "冲突", "删除"].map((label) => `<span role="columnheader">${label}</span>`).join("")}</div>${rows}</div>
    ${bars ? `<details><summary>词条分布</summary><ul class="transfer-libraries">${bars}</ul></details>` : ""}
    ${info.status === "none" ? "" : `<p class="${["failed", "skipped"].includes(info.status) ? "bad" : ""}">${credentialStatus[info.status]}</p>`}
    ${info.parts.includes("settings") ? `<p>网络模式：${info.offline ? "离线" : "联网"}</p>` : ""}
    <p>冲突时采用文件中的值。导入前会保存本机快照，替换上一次的撤销记录。</p>`;
}

export async function restoreBackup(file, modal, confirmRemoval, restored) {
  const info = await request("list", { file });
  const names = file.map((f) => esc(f.name)).join("、");
  modal(
    "导入数据",
    `<p>${names}</p><div id="backupChoices" class="import-sections">
      <label class="record"><input type="checkbox" id="allParts">全选</label>
      ${info.parts
        .map(
          (part) => `<div class="part-row">
        <label class="record"><input type="checkbox" name="${part}" data-part>${labels[part]}</label>
        ${picker(`aria-label="${labels[part]}导入方式" name="mode-${part}"`, { merge:"合并", replace:"覆盖" }, "merge")}
      </div>`,
        )
        .join("")}
      ${
        info.mode === "encrypted"
          ? `<fieldset hidden disabled>
        ${info.passwordHint ? `<p>密码提示：${esc(info.passwordHint)}</p>` : ""}
        <label>凭据密码（可选）<input type="password" name="password" autocomplete="off" placeholder="留空跳过凭据"></label></fieldset>`
          : ""
      }
    </div><p>合并保留本机独有记录，覆盖会删除所选模块中本机独有的记录。</p>`,
    "预览差异",
    async (values) => {
      const parts = selection(values),
        password = values.password;
      const modes = Object.fromEntries(
        parts.map((p) => [p, values["mode-" + p]]),
      );
      const result = await request("inspect", { file, parts, modes, password });
      return () =>
        confirmRemoval(
          "确认导入数据",
          preview(result, modes),
          "确认导入",
          async () => {
            const message = await request("restore", {
              file,
              parts: result.parts,
              modes,
              password,
              expected: result.diff,
            });
            if (result.parts.includes("games")) restored();
            return message;
          },
        );
    },
  );
  bindParts((include) => {
    const group = $("#backupChoices fieldset");
    if (group) {
      group.hidden = group.disabled = !include;
      if (!include) group.querySelector("input").value = "";
    }
    return true;
  });
}

export async function undoImport(confirmRemoval, restored) {
  const summary = await request("lastImport");
  if (!summary) throw new Error("暂无可撤销的导入");
  const parts = summary.parts.map((k) => labels[k]).join("、");
  confirmRemoval(
    "撤销上次导入",
    `<p>${parts}</p><p>将恢复至 ${new Date(summary.time).toLocaleString()} 导入前的状态，覆盖这些模块此后的改动。</p>`,
    "确认撤销",
    async () => {
      const message = await request("undoImport", { undoTime: summary.time });
      restored();
      return message;
    },
  );
}

import {forAchievements,parseAchievementEntries} from "../achievement-library.js";
import {cleanSections} from "../achievement-migration.js";
import { textPreference, validateText } from "../../shared/texts.js";
import { validSmartKey } from "../../shared/recommendations.js";
import {
  record,
  fullSnapshot,
  replaceSnapshot,
} from "../db.js";
import {
  check,
  validId,
  defaults,
  upgradePrefs,
  sourceEntries,
  libraryList,
  validatePref,
  now,
} from "../../shared/model.js";
import { validateGameLinks } from "../../shared/game-links.js";
import { validateGlossary } from "../../shared/glossary.js";
import { fillBusy } from "../fill.js";
import {
  prepareRestore,
  publishNameSettings,
  notify,
  schedule,
} from "../network.js";
import { packBackup, unpackBackup, encodePart } from "./backup-file.js";
import { planImport } from "./import-plan.js";

import {
  selectedStores,
  selectedData,
  splitData,
  checkParts,
} from "../../shared/backup-parts.js";

const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const invalid = "备份数据不完整或格式错误";
// New content uses an optional section. Keep reading v16 archives.
const databaseVersion = 16;

function inspect(snapshot) {
  check(snapshot?.databaseVersion === databaseVersion, "备份数据库版本不匹配");
  const { sections, created } = snapshot;
  check(
    typeof created === "string" && Number.isFinite(Date.parse(created)),
    invalid,
  );
  if (!sections) return;
  const data = selectedData(sections);
  for (const name of Object.keys(data)) {
    check(object(data[name]), invalid);
    for (const [key, value] of Object.entries(data[name])) {
      check(
        key && !Object.hasOwn(Object.prototype, key) && value != null,
        invalid,
      );
      if (name === "credentials")
        check(object(value) || typeof value === "string", invalid);
      else if (name !== "settings")
        check(
          object(value) || (name === "history" && Array.isArray(value)),
          invalid,
        );
    }
  }
  for (const name of [
    "games",
    "manual",
    "history",
    "changes",
    "registration",
    "organization",
    "rules",
  ])
    check(Object.keys(data[name] ?? {}).every(validId), invalid);
  for (const [id, row] of Object.entries(data.texts ?? {})) validateText(row, id);
  for (const copy of Object.values(data.backups ?? {}))
    for (const [id,row] of Object.entries(copy?.undo?.texts ?? {})) if(row !== null) validateText(row,id);
  for (const [id, lib] of Object.entries(data.libs ?? {})) {
    if (lib.textGroups !== undefined) textPreference("textGroups", lib.textGroups);
    check(
      lib.id === id && id !== "manual" && id !== "smart" && typeof lib.name === "string",
      invalid,
    );
  }
  for (const entry of Object.values(data.manual ?? {}))
    check(typeof entry.name === "string" && entry.name.trim(), invalid);
  for (const rule of Object.values(data.rules ?? {})) {
    check(["original", "source", "locked"].includes(rule.mode), invalid);
    if (rule.library === "smart") check(validSmartKey(rule.smartKey), invalid);
  }
  for (const list of Object.values(data.history ?? {}))
    check(Array.isArray(list), invalid);
  for (const [id, copy] of Object.entries(data.backups ?? {}))
    check(object(copy.undo) && data.backupIndex[id], invalid);
  check(
    Object.keys(data.backups ?? {}).length ===
      Object.keys(data.backupIndex ?? {}).length,
    invalid,
  );
  const { settings = {}, jobs = {} } = data;
  if (sections.libraries)
    check(Array.isArray(sections.libraries.credentialIds), invalid);
  if (sections.credentials)
    check(object(sections.credentials.bindings), invalid);
  if (data.jobs)
    check(
      Object.keys(data.jobs).every(
        (k) => k === "fill" || k.startsWith("blocked:"),
      ),
      invalid,
    );
  for (const entry of Object.values(data.backups ?? {}))
    check(
      Object.keys(entry.undo).every(
        (k) =>
          !["credentials", "importUndo", "backups", "backupIndex"].includes(k),
      ),
      invalid,
    );
  if (settings.libraryOrder !== undefined)
    check(Array.isArray(settings.libraryOrder), invalid);
  if (settings.ownedAppIds !== undefined)
    check(Array.isArray(settings.ownedAppIds), invalid);
  if (settings.gameLinks !== undefined) validateGameLinks(settings.gameLinks);
  if (settings.glossary !== undefined) validateGlossary(settings.glossary);
  const prefs = upgradePrefs(settings.default);
  for (const [key, value] of Object.entries(prefs))
    if (Object.hasOwn(defaults, key)) validatePref(key, value);
  const job = jobs.fill;
  if (job)
    check(
      Array.isArray(job.ids) &&
        job.ids.every(validId) &&
        Number.isInteger(job.offset) &&
        job.offset >= 0 &&
        job.offset <= job.ids.length,
      invalid,
    );
  return {
    created,
    games: Object.keys(data.registration ?? {}).length,
    libraries: Object.keys(data.libs ?? {}).length + 1,
    offline: prefs.offline ?? defaults.offline,
  };
}

async function backupRequest({
  action,
  file,
  password,
  mode,
  passwordHint,
  parts,
  modes,
  expected,
  undoTime,
}) {
  if (action === "export" || action === "single") {
    const data = await fullSnapshot(selectedStores(parts));
    const snapshot = {
      databaseVersion,
      created: now(),
      sections: splitData(data, parts),
    };
    inspect(snapshot);
    if (action === "single") {
      check(parts.length === 1, "请选择一个模块");
      const bytes = await encodePart(
        snapshot,
        parts[0],
        mode,
        password,
        passwordHint,
        true,
      );
      return new TextDecoder().decode(bytes);
    }
    return packBackup(snapshot, mode, password, passwordHint);
  }
  if (action === "lastImport") return record("importUndo", "summary");
  check(
    ["list", "inspect", "restore", "undoImport"].includes(action),
    "无效的备份操作",
  );
  const undo = action === "undoImport";
  let snapshot;
  if (undo) {
    const last = await record("importUndo", "last");
    check(last && last.time === undoTime, "撤销记录已变化，请重新打开");
    parts = Object.keys(last.sections);
    modes = Object.fromEntries(parts.map((k) => [k, "replace"]));
    snapshot = { databaseVersion, created: last.time, sections: last.sections };
  } else {
    if (action !== "list") checkParts(parts);
    snapshot = await unpackBackup(
      file,
      action === "list" ? undefined : parts,
      password,
    );
  }
  cleanSections(snapshot.sections);
  for(const l of Object.values(snapshot.sections?.libraries?.libs??{})){
    if(forAchievements(l)){
      check(["local","github","gitee"].includes(l.platform),invalid);
      l.entries=await parseAchievementEntries(l.entries);
    }
  }
  // Importing a backup must never enable paid background requests.
  if (snapshot.sections?.settings?.settings?.default)
    snapshot.sections.settings.settings.default.autoTranslateAchievements = false;
  const summary = inspect(snapshot);
  if (action === "list") return snapshot;
  const { sections, status } = snapshot;
  const imported = Object.keys(sections);
  const names = selectedStores(imported);
  const build = (current) => planImport(current, sections, modes, now());
  if (action === "inspect") {
    const { diff } = build(await fullSnapshot(names));
    const libs = sections.libraries;
    const counts = libs
      ? [
          ["手动指定", Object.keys(libs.manual).length],
          ...libraryList(libs.libs, libs.settings.libraryOrder).map((lib) => [
            lib.name,
            Object.values(sourceEntries(libs, lib)).filter((e) => e.name||e.translation)
              .length,
          ]),
        ]
      : [];
    return { ...summary, status, parts: imported, diff, counts };
  }
  await replaceSnapshot(
    names,
    (current) => {
      const plan = build(current);
      if (!undo)
        check(
          JSON.stringify(expected) === JSON.stringify(plan.diff),
          "数据已变化，请重新预览",
        );
      return plan;
    },
    () => {
      check(!fillBusy(), "请先暂停汉化任务，等待当前批次结束");
      prepareRestore();
    },
    undo ? "撤销上次导入" : "恢复所选数据",
  );
  notify();
  try {
    if (sections.settings) await publishNameSettings();
    if (sections.settings || sections.libraries) await schedule();
  } catch {
    return "数据已恢复，请重新加载扩展以更新显示和同步计划";
  }
  return undo ? "已撤销上次导入" : "已恢复所选数据";
}

// Structured cloning keeps binary files out of Chrome's JSON message channel.
self.addEventListener("message", (event) => {
  if (
    event.source?.url !== chrome.runtime.getURL("options.html") ||
    event.data?.type !== "fullBackup" ||
    !event.ports.length
  )
    return;
  const [port] = event.ports;
  event.waitUntil(
    backupRequest(event.data)
      .then(
        (data) => port.postMessage({ data }),
        (error) => port.postMessage({ error: error.message }),
      )
      .finally(() => port.close()),
  );
});

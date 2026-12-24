import { cleanGroups, cleanPrefs } from "../shared/texts.js";

const achievement = (id) => /^achievement\.(name|description):/.test(id);
function cleanData(data) {
  if (!data) return;
  delete data.textCache;
  for (const id of Object.keys(data.texts ?? {}))
    if (!achievement(id)) delete data.texts[id];
  cleanPrefs(data.settings?.default);
  for (const lib of Object.values(data.libs ?? {})) cleanGroups(lib);
  for (const [id, copy] of Object.entries(data.backups ?? {})) {
    cleanData(copy.undo);
    if (!copy.undo) continue;
    const index = data.backupIndex?.[id];
    if (
      index &&
      !Object.keys(copy.undo.texts ?? {}).length &&
      Object.keys(copy.undo).every((k) => k === "texts")
    ) {
      delete data.backups[id];
      delete data.backupIndex[id];
    }
  }
}

export function cleanSections(sections) {
  for (const section of Object.values(sections ?? {})) cleanData(section);
}

export function migrateAchievements(db, tx, summary) {
  if (db.objectStoreNames.contains("textCache"))
    db.deleteObjectStore("textCache");
  if (!db.objectStoreNames.contains("achievementSync"))
    db.createObjectStore("achievementSync");
  function scan(name, fn) {
    if (!db.objectStoreNames.contains(name)) return;
    const cursor = tx.objectStore(name).openCursor();
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (!row) return;
      fn(row, row.value);
      row.continue();
    };
  }
  scan("texts", (row) => {
    if (!achievement(row.key)) row.delete();
  });
  scan("settings", (row, data) => {
    if (row.key === "default") {
      cleanPrefs(data);
      data.autoTranslateAchievements = false;
      row.update(data);
    }
  });
  scan("libs", (row, data) => {
    if (data.textGroups) row.update(cleanGroups(data));
  });
  scan("backups", (row, data) => {
    if (!data.undo) return;
    const index = tx.objectStore("backupIndex");
    cleanData(data.undo);
    if (
      Object.values(data.undo).every(
        (store) => !Object.keys(store ?? {}).length,
      )
    ) {
      row.delete();
      index.delete(row.key);
    } else {
      row.update(data);
      index.put(summary(data), row.key);
    }
  });
  scan("importUndo", (row, data) => {
    if (data.sections) {
      cleanSections(data.sections);
      row.update(data);
    }
  });
  scan("operationLogs", (row, data) => {
    if (data.category !== "内容翻译") return;
    if (!achievement(data.object)) row.delete();
    else row.update({ ...data, category: "成就翻译" });
  });
}

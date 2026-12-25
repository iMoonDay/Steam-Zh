import {migrateAchievements} from "./achievement-migration.js";
import {
  defaults,
  equal,
  cacheKey,
  upgradePrefs,
  starter,
  now,
  providers,
  providerLibraries,
  providerIds,
  storeFor,
  resolve as resolveTitle,
} from "../shared/model.js";

import { operationLogs } from "./operation-log.js";
import { commitTitles } from "../shared/recommendations.js";
import { createLogStore, findLogs, readLogTimes } from "./log-store.js";

export const databaseVersion = 19;
export const stores = [
  "texts",
  "achievementSync",
  "games",
  "rules",
  "manual",
  ...providerIds.map(storeFor),
  "jobs",
  "changes",
  "libs",
  "settings",
  "credentials",
  "history",
  "backups",
  "backupIndex",
  "organization",
  "registration",
];
const hotStores = stores.filter((k) => k !== "history" && k !== "backups");
const opened = new Promise((resolve, reject) => {
  const req = indexedDB.open("steam-zh", databaseVersion);
  req.onupgradeneeded = ({ oldVersion }) => {
    if (!req.result.objectStoreNames.contains("importUndo"))
      req.result.createObjectStore("importUndo");
    if (!req.result.objectStoreNames.contains("operationLogs")) createLogStore(req.result);
    if (oldVersion >= 16) {
      migrateAchievements(req.result,req.transaction,summary);
      if (!req.result.objectStoreNames.contains("texts")) req.result.createObjectStore("texts");
      return;
    }
    if (req.result.objectStoreNames.contains("disabledSources"))
      req.result.deleteObjectStore("disabledSources");
    for (const k of stores) {
      if (!req.result.objectStoreNames.contains(k))
        req.result.createObjectStore(k);
    }
    if (oldVersion && oldVersion < 15) {
      const registered = req.transaction.objectStore("registration");
      const addedAt = Date.now();
      for (const store of ["games", "rules", "organization"]) {
        const keys = req.transaction.objectStore(store).getAllKeys();
        keys.onsuccess = () => {
          for (const id of keys.result) registered.put({ addedAt }, id);
        };
      }
    }
    if (oldVersion && oldVersion < 14) {
      const index = req.transaction.objectStore("backupIndex");
      const copies = req.transaction.objectStore("backups").openCursor();
      copies.onsuccess = () => {
        const row = copies.result;
        if (!row) return;
        index.put(summary(row.value), row.key);
        row.continue();
      };
    }
    const libs = req.transaction.objectStore("libs");
    const presets = providerLibraries();
    for (const lib of presets) {
      const introduced = lib.id === "heybox" ? 6 : 7;
      if (oldVersion < introduced) libs.put(lib, lib.id);
    }
    if (oldVersion !== 0) {
      const settings = req.transaction.objectStore("settings");
      const previous = settings.get("default");
      previous.onsuccess = () => {
        if (!previous.result) return;
        const { steam, heybox, ...prefs } = previous.result;
        settings.put(prefs, "default");
      };
      if (oldVersion < 10) prunePresets(req.transaction, presets);
      const rules = req.transaction.objectStore("rules");
      const manual = req.transaction.objectStore("manual");
      const changes = req.transaction.objectStore("changes");
      const cursor = rules.openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        if (row.value.mode === "manual") {
          const { name, updated_at = now() } = row.value;
          manual.put(
            { name, updated_at, source: "manual", locked: false },
            row.key,
          );
          row.update({
            mode: "locked",
            name,
            updated_at,
            origin: "manual",
            label: "手动指定",
          });
          changes.put(
            { name, updated_at, source: "locked", locked: true },
            row.key,
          );
        }
        row.continue();
      };
    }
  };
  req.onerror = () => reject(req.error);
  req.onsuccess = () => resolve(req.result);
});

function prunePresets(tx, presets) {
  const libs = tx.objectStore("libs");
  const settings = tx.objectStore("settings");
  const order = settings.get("libraryOrder");
  const credentials = tx.objectStore("credentials").getAllKeys();
  const records = libs.getAll();
  const remove = (id) => {
    libs.delete(id);
    const list = order.result;
    if (list?.includes(id)) {
      list.splice(list.indexOf(id), 1);
      settings.put(list, "libraryOrder");
    }
  };
  records.onsuccess = () => {
    for (const lib of records.result) {
      const { id, entries } = lib;
      if (lib.revision || presets.some((p) => p.id === id)) continue;
      if (id === "starter") {
        if (
          lib.name === "内置基础库" &&
          lib.platform === "local" &&
          Object.keys(entries).length === Object.keys(starter).length &&
          Object.entries(starter).every(
            ([key, name]) =>
              entries[key]?.name === name && entries[key].source === "starter",
          )
        )
          remove(id);
        continue;
      }
      if (
        !providerIds.includes(id) ||
        lib.enabled !== false ||
        lib.name !== providers[id].name ||
        credentials.result.includes(id) ||
        lib.endpoint ||
        lib.cacheDays ||
        Object.keys(entries ?? {}).length
      )
        continue;
      // Other instances use UUID-prefixed keys in the same platform store.
      const keys = tx.objectStore(storeFor(id)).getAllKeys();
      keys.onsuccess = () => {
        if (!keys.result.some((key) => !String(key).includes(":"))) remove(id);
      };
    }
  };
}

export const state = {};
function readStores(db, names) {
  return new Promise((resolve, reject) => {
    const data = {};
    const tx = db.transaction(names);
    for (const key of names) {
      const store = tx.objectStore(key);
      const keys = store.getAllKeys(),
        values = store.getAll();
      values.onsuccess = () => {
        data[key] = Object.fromEntries(
          keys.result.map((id, i) => [id, values.result[i]]),
        );
      };
    }
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => resolve(data);
  });
}
function runtimeState(data) {
  const next = Object.fromEntries(hotStores.map((k) => [k, data[k]]));
  next.prefs = { ...defaults, ...upgradePrefs(next.settings.default) };
  // Keep per-game edits and backups granular while exposing a normal local dictionary.
  next.libs = { ...next.libs };
  next.libs.manual = {
    id: "manual",
    name: "手动指定",
    platform: "local",
    enabled: true,
    entries: next.manual,
  };
  for (const lib of Object.values(next.libs))
    if (!lib.platform && providerIds.includes(lib.id)) lib.platform = lib.id;
  return next;
}
const ready = opened.then(async (db) => {
  Object.assign(state, runtimeState(await readStores(db, hotStores)));
  return db;
});

export async function fullSnapshot(names = stores) {
  await read();
  return readStores(await ready, names);
}

// Serialize read-modify-write operations. Only expose committed values to readers.
let tail = ready;
// Build against the latest committed state, without generating history for a restore.
export function replaceSnapshot(namesToRead, build, beforeReplace, action) {
  const task = tail.then(async () => {
    const db = await ready;
    const current = await readStores(db, namesToRead);
    const { data, undo } = await build(current);
    const names = Object.keys(data);
    const next = runtimeState({ ...state, ...data });
    const summary = { time: undo.time, parts: Object.keys(undo.sections) };
    const previous = await record("importUndo", "summary");
    const logs = operationLogs(
      {
        ...runtimeState({ ...state, ...current }),
        history: current.history,
        backups: current.backups,
      },
      { ...next, backups: data.backups },
      data,
      { action, replace: true, undo: { before: previous, after: summary } },
    );
    beforeReplace();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(
        [...names, "importUndo", "operationLogs"],
        "readwrite",
        {
          durability: "strict",
        },
      );
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error("完整恢复失败"));
      try {
        tx.objectStore("importUndo").put(undo, "last");
        tx.objectStore("importUndo").put(summary, "summary");
        for (const key of names) {
          const store = tx.objectStore(key);
          store.clear();
          for (const [id, value] of Object.entries(data[key]))
            store.add(value, id);
        }
        saveLogs(tx, logs);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
    Object.assign(state, next);
    notifyLogs(logs);
  });
  tail = task.catch(() => {});
  return task;
}
export async function read() {
  await ready;
  await tail;
  return state;
}
function get(store, key) {
  return new Promise((resolve, reject) => {
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function record(store, key) {
  const db = await ready;
  return get(db.transaction(store).objectStore(store), key);
}

export async function queryLogs(filters) {
  return findLogs(await ready, filters);
}

// Load the index only when the management list is requested.
let logTimes;
export function latestLogTimes() {
  return (logTimes ??= ready.then(readLogTimes));
}

function saveLogs(tx, logs) {
  const store = tx.objectStore("operationLogs");
  for (let i = logs.length - 1; i >= 0; i--) store.add(logs[i]);
}

function notifyLogs(logs) {
  if (!logs.length) return;
  if (logTimes)
    logTimes.then((times) => {
      for (const { appId, time } of logs)
        if (appId && time > (times.get(appId) ?? 0)) times.set(appId, time);
    });
  globalThis.chrome?.runtime
    ?.sendMessage({ type: "logsChanged", games: logs.some((row) => row.appId) })
    .catch(() => {});
}

export function broadcastChanges(ids, removed = false) {
  const message = { type: "changed", ids, removed };
  chrome.tabs.query({}).then((tabs) => {
    for (const tab of tabs)
      if (tab.id != null)
        chrome.tabs.sendMessage(tab.id, message).catch(() => {});
  });
  chrome.runtime.sendMessage(message).catch(() => {});
}

// Keep large caches shared. The resolver only reads them by key.
function pendingState(patch) {
  const data = { ...state };
  for (const k of [
    "games",
    "rules",
    "organization",
    "manual",
    ...providerIds.map(storeFor),
  ]) {
    if (patch[k]) data[k] = Object.assign(Object.create(state[k]), patch[k]);
  }
  if (patch.settings) {
    data.settings = { ...state.settings, ...patch.settings };
    for (const [key, value] of Object.entries(patch.settings))
      if (value === null) delete data.settings[key];
  }
  if (patch.libs) {
    data.libs = { ...state.libs, ...patch.libs };
    for (const [id, value] of Object.entries(patch.libs))
      if (!value) delete data.libs[id];
  }
  return runtimeState(data);
}

// Membership in the management list is the union of these three stores.
function trackRegistration(patch) {
  const sources = ["games", "rules", "organization"];
  const addedAt = Date.now();
  for (const id of new Set(
    sources.flatMap((k) => Object.keys(patch[k] ?? {})),
  )) {
    if (Object.hasOwn(patch.registration ?? {}, id)) continue;
    const before = sources.some((k) => state[k][id]);
    const after = sources.some((k) =>
      Object.hasOwn(patch[k] ?? {}, id) ? patch[k][id] : state[k][id],
    );
    if (before !== after)
      (patch.registration ??= {})[id] = after ? { addedAt } : null;
  }
}

export function write(
  build,
  { backupLabel, action = backupLabel ?? "保存数据", automatic = false, retranslation = false } = {},
) {
  const task = tail.then(async () => {
    const db = await ready;
    const patch = await build(state);
    // Clear the active selection on single deletions and dictionary edits alike.
    for (const [id, entry] of Object.entries(patch.manual ?? {})) {
      if (entry !== null || Object.hasOwn(patch.rules ?? {}, id)) continue;
      const rule = state.rules[id];
      if (rule?.mode !== "source" || rule.library !== "manual") continue;
      patch.rules ??= {};
      patch.rules[id] = null;
    }
    trackRegistration(patch);
    const edited = new Set([
      ...Object.keys(patch.rules ?? {}),
      ...Object.keys(patch.manual ?? {}),
    ]);
    const next = pendingState(patch);
    if (edited.size) {
      patch.changes ??= {};
      for (const id of edited) {
        if (Object.hasOwn(patch.changes, id)) continue;
        const choice = resolveTitle(next, id, next.games[id]?.original).choice;
        if (
          choice?.locked ||
          choice?.library === "manual" ||
          providers[next.libs[choice?.library]?.platform]
        ) {
          const { label, library, ...entry } = choice;
          patch.changes[id] = entry;
        } else patch.changes[id] = null;
      }
    }
    const history = {};
    const affected = new Set([...edited, ...Object.keys(patch.history ?? {})]);
    if (affected.size) {
      const store = db.transaction("history").objectStore("history");
      await Promise.all(
        Array.from(affected, async (id) => {
          history[id] = await get(store, id);
        }),
      );
    }
    if (backupLabel) backup({ ...state, history }, patch, backupLabel);
    if (patch.backups)
      patch.backupIndex = Object.fromEntries(
        Object.entries(patch.backups).map(([key, item]) => [
          key,
          item && summary(item),
        ]),
      );
    for (const id of edited) {
      if (Object.hasOwn(patch.history ?? {}, id)) continue;
      const previous = state.rules[id] ?? null;
      const rule = Object.hasOwn(patch.rules ?? {}, id)
        ? patch.rules[id]
        : previous;
      const manualChanged =
        Object.hasOwn(patch.manual ?? {}, id) &&
        !equal(state.manual[id] ?? null, patch.manual[id]);
      const ruleChanged = !(
        previous?.mode === rule?.mode &&
        previous?.name === rule?.name &&
        previous?.smartKey === rule?.smartKey &&
        previous?.library === rule?.library
      );
      const lib = retranslation && state.libs[rule?.library];
      const index = lib?.platform === "ai" && cacheKey(lib, id);
      const result = index && patch.aiCache?.[index];
      if (!manualChanged && !ruleChanged && !result) continue;
      patch.history ??= {};
      patch.history[id] = [
        {
          key: crypto.randomUUID(),
          time: now(),
          before: previous,
          after: rule,
          ...(result && {
            beforeAI: state.aiCache[index] ?? null,
            afterAI: result,
          }),
          ...(manualChanged
            ? {
                ruleChanged,
                beforeManual: state.manual[id] ?? null,
                afterManual: patch.manual[id],
              }
            : {}),
        },
        ...(history[id] ?? []),
      ].slice(0, 50);
    }
    const keys = Object.keys(patch);
    if (!keys.length) return;
    const related = new Set();
    const logs = operationLogs({ ...state, history }, next, patch, {
      action,
      automatic,
      related,
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction([...keys, "operationLogs"], "readwrite");
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error("保存失败"));
      try {
        for (const key of keys) {
          const store = tx.objectStore(key);
          for (const [id, value] of Object.entries(patch[key])) {
            if (value === null) store.delete(id);
            else store.put(value, id);
          }
        }
        saveLogs(tx, logs);
      } catch (e) {
        tx.abort();
        reject(e);
      }
    });
    commitTitles(state.games, next.games);
    for (const key of keys) {
      if (!hotStores.includes(key)) continue;
      for (const [id, value] of Object.entries(patch[key])) {
        if (value === null) delete state[key][id];
        else state[key][id] = value;
      }
    }
    state.prefs = { ...defaults, ...upgradePrefs(state.settings.default) };
    notifyLogs(logs);
    for (const id of Object.keys(patch.games ?? {}))
      if (state.rules[id]?.library === "smart") related.add(id);
    const refresh = [...related].filter((id) => state.games[id]);
    if (refresh.length) broadcastChanges(refresh);
  });
  tail = task.catch(() => {});
  return task;
}

function summary({ time, label, undo }) {
  const ids = new Set();
  for (const key of [
    "changes",
    "manual",
    "rules",
    "games",
    ...providerIds.map(storeFor),
    "organization",
  ])
    for (const id of Object.keys(undo[key] ?? {}))
      ids.add(id.split(":").at(-1));
  return {
    time,
    label,
    count: ids.size + Object.keys(undo.texts ?? {}).length,
    libs: Object.keys(undo.libs ?? {}).length,
  };
}

// Keep the inverse patch in the same transaction as the user operation.
export function backup(s, patch, label) {
  const undo = {};
  let count = 0;
  for (const store of [
    "texts",
    "rules",
    "manual",
    "history",
    "changes",
    ...providerIds.map(storeFor),
    "games",
    "organization",
    "registration",
    "settings",
    "libs",
  ]) {
    for (const id of Object.keys(patch[store] ?? {})) {
      undo[store] ??= {};
      undo[store][id] = s[store][id] ?? null;
      count++;
    }
  }
  if (!count) return;
  const keys = Object.keys(s.backupIndex).sort((a, b) =>
    s.backupIndex[b].time.localeCompare(s.backupIndex[a].time),
  );
  patch.backups = { [crypto.randomUUID()]: { time: now(), label, undo } };
  for (const key of keys.slice(19)) patch.backups[key] = null;
}

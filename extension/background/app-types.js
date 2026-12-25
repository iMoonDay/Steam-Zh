import { state, write } from "./db.js";
import { appTypes, check, hasRecord, validId } from "../shared/model.js";

// IStoreBrowseService uses EStoreAppType, while the client uses EAppType.
const storeTypes = new Map([
  [0, 1],
  [1, 8],
  [2, "mod"],
  [3, 2048], // Movie
  [4, 32],
  [5, 64],
  [6, 2],
  [7, 2048], // Video
  [8, 16384],
  [9, 2048], // Episode
  [10, 512],
  [11, 8192],
  [12, 65536],
  [13, 4],
]);

export function parentIdOf(id, value) {
  const parent = typeof value === "number" ? String(value) : value;
  return validId(parent) && parent !== id ? parent : undefined;
}

async function fetchMetadata(ids, signal) {
  const url = new URL(
    "https://api.steampowered.com/IStoreBrowseService/GetItems/v1/",
  );
  url.searchParams.set(
    "input_json",
    JSON.stringify({
      ids: ids.map((id) => ({ appid: Number(id) })),
      context: { language: "english", country_code: "US" },
    }),
  );
  const response = await fetch(url.href, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  check(response.ok, "Steam 项目类型查询失败 HTTP " + response.status);
  const items = (await response.json())?.response?.store_items;
  check(Array.isArray(items), "Steam 项目类型响应无效");
  const metadata = new Map();
  for (const item of items) {
    if (item?.success !== 1 || item.item_type !== 0 || item.id !== item.appid)
      continue;
    const name = typeof item.name === "string" ? item.name.trim() : "";
    const id = String(item.appid);
    metadata.set(id, {
      appType: storeTypes.get(item.type),
      parentAppId: parentIdOf(id, item.related_items?.parent_appid),
      englishName: name && name.length <= 512 ? name : undefined,
    });
  }
  return metadata;
}

// Older records and client-only catalogs may know the type but not the base.
// Look up only missing associations in the confirmed batch, never infer by title.
// Reuse successful lookups (including no parent) while the same game record
// is loaded. Never keep its translation here: users can switch sources at any time.
const parentLookups = new WeakMap();
export async function appParents(ids, signal) {
  const parents = new Map();
  const missing = [];
  for (const id of ids) {
    const game = state.games[id];
    const parent = parentIdOf(id, game?.parentAppId) ?? parentLookups.get(game);
    if (parent) parents.set(id, parent);
    else if (parent !== null && !(game?.typeRetryAt > Date.now())) missing.push(id);
  }
  if (!missing.length) return parents;
  const timeout = AbortSignal.timeout(4000);
  for (let i = 0; i < missing.length; i += 50) {
    signal.throwIfAborted();
    const batch = missing.slice(i, i + 50);
    try {
      const data = await fetchMetadata(
        batch,
        AbortSignal.any([signal, timeout]),
      );
      for (const id of batch) {
        const game = state.games[id];
        const parent = parentIdOf(id, game?.parentAppId) ?? data.get(id)?.parentAppId;
        if (game && data.has(id)) parentLookups.set(game, parent ?? null);
        if (parent) parents.set(id, parent);
      }
    } catch {
      signal.throwIfAborted();
      break;
    }
  }
  return parents;
}

// Only page requests for the English placeholder may need a name-only lookup.
const pending = new Map();
let active,
  timer,
  pausedUntil = 0;

function missing(s, id, wantName) {
  const game = s.games[id];
  if (!hasRecord(s, id)) return false;
  const now = Date.now();
  return (
    (!appTypes.has(game?.appType) && !(game?.typeRetryAt > now)) ||
    (wantName && !game?.englishName && !(game?.englishRetryAt > now))
  );
}

export function queueAppTypes(ids, wantName = false) {
  if (state.prefs.offline || Date.now() < pausedUntil) return;
  for (const id of ids)
    if (missing(state, id, wantName))
      pending.set(id, wantName || pending.get(id) === true);
  if (!active && !timer && pending.size) timer = setTimeout(drain, 150);
}

export function cancelAppTypes() {
  clearTimeout(timer);
  timer = undefined;
  pending.clear();
  active?.abort();
  active = undefined;
}

async function drain() {
  timer = undefined;
  active = new AbortController();
  const { signal } = active;
  try {
    while (pending.size && !signal.aborted && !state.prefs.offline) {
      const ids = [];
      for (const [id, wantName] of pending) {
        if (missing(state, id, wantName)) ids.push(id);
        else pending.delete(id);
        if (ids.length === 50) break;
      }
      if (!ids.length) break;
      const metadata = await fetchMetadata(ids, signal);
      const named = [];
      let changed = false;
      await write((s) => {
        if (signal.aborted || s.prefs.offline) return {};
        const games = {};
        for (const id of ids) {
          // A catalog scan or deletion may have completed during the request.
          if (!missing(s, id, pending.get(id))) continue;
          const game = { ...s.games[id] };
          const item = metadata.get(id);
          const retryAt = Date.now() + 86400000;
          if (!appTypes.has(game.appType)) {
            if (item?.appType !== undefined) {
              game.appType = item.appType;
              delete game.typeRetryAt;
              changed = true;
            } else game.typeRetryAt = retryAt;
          }
          if (!game.parentAppId && item?.parentAppId)
            game.parentAppId = item.parentAppId;
          if (!game.englishName) {
            if (item?.englishName) {
              game.englishName = item.englishName;
              delete game.englishRetryAt;
              if (pending.get(id)) named.push(id);
            } else game.englishRetryAt = retryAt;
          }
          games[id] = game;
        }
        return { games };
      }, { action: "更新游戏类型和英文名", automatic: true });
      if (signal.aborted) return;
      for (const id of ids) pending.delete(id);
      if (named.length)
        await chrome.storage.local.set({
          englishNamesChanged: { ids: named, version: crypto.randomUUID() },
        });
      if (changed)
        chrome.runtime.sendMessage({ type: "changed" }).catch(() => {});
    }
  } catch (error) {
    if (signal.aborted) return;
    pausedUntil = Date.now() + 300000;
    console.warn("Steam-Zh 项目类型", error);
  } finally {
    if (!signal.aborted) active = undefined;
  }
}

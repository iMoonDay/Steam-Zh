import { state, write } from "./db.js";
import { lookup, notify } from "./network.js";
import {
  automaticCandidate,
  cacheKey,
  canQuery,
  check,
  hasHan,
  hasRecord,
  now,
  online,
  resolve,
  sourceCandidate,
  storeFor,
  title,
  validId,
} from "../shared/model.js";

function editable(s, id, allowOriginal = false) {
  check(validId(id) && hasRecord(s, id), "游戏记录已更新，请重新选择。");
  check(
    s.rules[id]?.mode !== "locked" &&
      (allowOriginal || s.rules[id]?.mode !== "original"),
    "游戏已锁定或已选择游戏原名",
  );
}

// Resolve against the pending cache without changing the active translation.
function previewRow(s, id, entries, patch, allowOriginal = false) {
  editable(s, id, allowOriginal);
  for (const { library, revision, entry } of entries) {
    const lib = s.libs[library];
    check(
      online(lib) && lib.enabled && lib.revision === revision,
      "译名库已变更，请重新查询。",
    );
    const store = (patch[storeFor(lib.platform)] ??= {});
    store[cacheKey(lib, id)] = entry;
  }
  return resolve(s, id, s.games[id]?.original, undefined, patch);
}

export async function previewNames(id, report, allowOriginal = false) {
  editable(state, id, allowOriginal);
  check(canQuery(state), "暂无可用的在线译名库");
  const entries = [];
  await lookup(id, "refresh", report, entries);
  const { candidates, error, choice } = previewRow(
    state,
    id,
    entries,
    {},
    allowOriginal,
  );
  return { id, entries, candidates, error, smartKey: choice?.smartKey };
}

export function availableNames(id, allowOriginal = false) {
  editable(state, id, allowOriginal);
  const { candidates, error, choice } = resolve(state, id, state.games[id]?.original);
  return { id, entries: [], candidates, error, smartKey: choice?.smartKey };
}

export async function compareName(id, report) {
  const { entries } = await previewNames(id, report);
  let best, error;
  await write((s) => {
    const patch = {};
    const row = previewRow(s, id, entries, patch);
    best = automaticCandidate(row.candidates);
    error = row.error;
    if (best) {
      const explicit = s.prefs.skip && hasHan(row.original);
      patch.rules = {
        [id]: explicit
          ? { mode: "source", library: best.library, updated_at: now() }
          : null,
      };
    } else if (row.choice?.library !== "manual") patch.changes = { [id]: null };
    return patch;
  }, { action: "完整汉化", automatic: true });
  if (!best && error) throw new Error(error);
  return best;
}

export async function applyNames(items, allowOriginal = false) {
  check(Array.isArray(items) && items.length, "请选择或填写译名");
  await write((s) => {
    const patch = { rules: {}, manual: {} };
    for (const { id, entries, library, name, smartKey } of items) {
      editable(s, id, allowOriginal);
      const row = previewRow(s, id, entries, patch, allowOriginal);
      const updated_at = now();
      if (library) {
        check(
          name && sourceCandidate(row.candidates, library, smartKey)?.name === name,
          "译名已变更，请重新查询。",
        );
      } else {
        patch.manual[id] = {
          name: title(name),
          source: "manual",
          locked: false,
          updated_at,
        };
      }
      patch.rules[id] = {
        mode: "source",
        library: library || "manual",
        ...(library === "smart" && { smartKey }),
        updated_at,
      };
    }
    return patch;
  }, { backupLabel: "手动汉化" });
  notify(items.map((item) => item.id));
}

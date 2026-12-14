import { check, defaults, online, providerIds, storeFor } from "./model.js";
import { restoreData, splitData } from "./backup-parts.js";

function keyed(items, key) {
  return new Map((items ?? []).map((item) => [item[key], item]));
}
function mergeList(a, b, key) {
  return [...new Map([...keyed(a, key), ...keyed(b, key)]).values()];
}

function merge(part, local, source) {
  const out = {};
  for (const key of Object.keys(source))
    out[key] = { ...local[key], ...source[key] };
  if (part === "settings") {
    const a = local.settings,
      b = source.settings;
    out.settings.default = { ...defaults, ...b.default };
    if (b.glossary)
      out.settings.glossary = mergeList(a.glossary, b.glossary, "original");
    if (b.gameLinks)
      out.settings.gameLinks = mergeList(a.gameLinks, b.gameLinks, "name");
  }
  if (part === "games" && source.settings.ownedAppIds)
    out.settings.ownedAppIds = [
      ...new Set([
        ...(local.settings.ownedAppIds ?? []),
        ...source.settings.ownedAppIds,
      ]),
    ];
  if (part === "libraries") {
    out.credentialIds = [
      ...new Set([...local.credentialIds, ...source.credentialIds]),
    ];
    out.settings.libraryOrder = [
      ...new Set([
        "manual",
        ...(source.settings.libraryOrder ?? []),
        ...Object.keys(source.libs),
        ...(local.settings.libraryOrder ?? []),
        ...Object.keys(local.libs),
      ]),
    ];
    for (const [id, lib] of Object.entries(source.libs)) {
      const old = local.libs[id];
      if (!old) continue;
      check(old.platform === lib.platform, "译名库类型冲突 · " + lib.name);
      if (lib.platform === "local")
        out.libs[id] = { ...lib, entries: { ...old.entries, ...lib.entries } };
      if (online(lib) && old.endpoint !== lib.endpoint) {
        const store = storeFor(lib.platform);
        const matches = (key) =>
          id === lib.platform ? !key.includes(":") : key.startsWith(id + ":");
        for (const key of Object.keys(local[store]))
          if (matches(key) && !Object.hasOwn(source[store], key))
            delete out[store][key];
      }
    }
  }
  return out;
}

function rows(part, s) {
  const result = new Map();
  const add = (id, value) => result.set(id, value);
  if (part === "games") {
    for (const key of [
      "games",
      "rules",
      "organization",
      "changes",
      "history",
      "registration",
    ])
      for (const [id, value] of Object.entries(s[key])) {
        if (!result.has(id)) add(id, {});
        result.get(id)[key] = value;
      }
  } else if (part === "libraries") {
    add("manual", s.manual);
    for (const [id, lib] of Object.entries(s.libs)) add(id, { lib, cache: {} });
    for (const platform of providerIds)
      for (const [key, value] of Object.entries(s[storeFor(platform)])) {
        const id = key.includes(":") ? key.split(":")[0] : platform;
        if (result.has(id)) result.get(id).cache[key] = value;
      }
  } else if (part === "settings") {
    for (const [key, value] of Object.entries({
      ...defaults,
      ...s.settings.default,
    }))
      add(key, value);
    for (const term of s.settings.glossary ?? [])
      add("term:" + term.original, term);
    for (const group of s.settings.gameLinks ?? [])
      add("link:" + group.name, group);
  } else for (const [id, v] of Object.entries(s[part])) add(id, v);
  return result;
}
function equal(a, b) {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
  );
}
export function planImport(current, sections, modes, time) {
  const parts = Object.keys(sections);
  const before = splitData(current, parts);
  const final = {},
    diff = {};
  for (const part of parts) {
    check(["merge", "replace"].includes(modes[part]), "请选择导入方式");
    const local = before[part],
      source = sections[part];
    const a = rows(part, local),
      b = rows(part, source);
    const replace = modes[part] === "replace";
    let added = 0,
      conflicts = 0;
    for (const [key, item] of b) {
      if (!a.has(key)) added++;
      else if (!equal(a.get(key), item)) conflicts++;
    }
    diff[part] = {
      current: a.size,
      incoming: b.size,
      added,
      conflicts,
      removed: replace ? a.size - b.size + added : 0,
    };
    final[part] = replace ? source : merge(part, local, source);
  }
  const data = restoreData(current, final);
  return { data, undo: { time, sections: before }, diff };
}

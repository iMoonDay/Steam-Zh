import "../vendor/pinyin-pro.js";
import { ordered, resolve, hasHan, sourceEntries } from "./model.js";

const memo = new Map();
export const normalize = (value) =>
  value
    .replace(/[®™]/g, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s·_-]+/g, "");
function variants(value) {
  if (memo.has(value)) return memo.get(value);
  const keys = [normalize(value)];
  if (hasHan(value)) {
    const syllables = globalThis.pinyinPro.pinyin(value, {
      toneType: "none",
      type: "array",
    });
    keys.push(
      normalize(syllables.join("")),
      normalize(syllables.map((p) => p[0]).join("")),
    );
  }
  const result = keys.join("\n");
  if (memo.size >= 20000) memo.clear();
  memo.set(value, result);
  return result;
}
export const searchKeys = (names) =>
  [...new Set(names.filter(Boolean))].map(variants).join("\n");

export function nameMatcher(input) {
  if (!input) return null;
  const quoted = /^(?:".+"|“.+”)$/.test(input);
  const keyword = normalize(input);
  // A query made entirely of ignored characters still has a literal meaning.
  if (quoted || !keyword) {
    const literal = (quoted ? input.slice(1, -1) : input).toLowerCase();
    return (name) => !!name && name.toLowerCase().includes(literal);
  }
  return (name) => !!name && variants(name).includes(keyword);
}

export function libraryIndex(state, ids) {
  const { prefs, organization } = state;
  const keys = {},
    sort = {};
  if (!prefs.library || (!prefs.librarySearch && !prefs.librarySort))
    return { keys, sort };
  const libs = ordered(state.libs, state.settings?.libraryOrder);
  const all = ids ?? new Set(
    [
      state.games,
      state.rules,
      organization,
      ...libs.map((l) => sourceEntries(state, l)),
    ].flatMap(Object.keys),
  );
  for (const id of all) {
    const row = resolve(state, id, state.games[id]?.original, libs);
    if (prefs.librarySort) {
      const sortName = organization[id]?.sortName || row.choice?.name;
      if (sortName) sort[id] = sortName;
    }
    if (prefs.librarySearch) {
      const terms = searchKeys([
        row.original,
        row.choice?.name,
        ...(organization[id]?.aliases ?? []),
        ...row.candidates.flatMap((c) => [c.name, ...(c.aliases ?? [])]),
      ]);
      if (terms) keys[id] = terms;
    }
  }
  return { keys, sort };
}

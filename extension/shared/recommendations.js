import { hasSuffix, suffixes, validSuffix } from "./title-suffixes.js";

export function validSmartKey(key) {
  if (typeof key !== "string") return false;
  const parts = key.split(":");
  return (
    parts.length === 2 &&
    /^[1-9]\d{0,9}$/.test(parts[0]) &&
    Number(parts[0]) <= 4294967295 &&
    validSuffix(parts[1])
  );
}

const normalize = (s) =>
  (s || "")
    .replace(/[®™℠]/g, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
const titles = (game) => [
  normalize(game?.original),
  normalize(game?.englishName),
];

const stopWords = new Set(
  "a an the of to in on for and with from at by".split(" "),
);
const genericWords = new Set(
  "game games edition version online deluxe ultimate remastered collection".split(
    " ",
  ),
);
const roman = new Map(
  ["ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"].map((word, i) => [
    word,
    String(i + 2),
  ]),
);
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
const minimumRelevance = 60;

function keywords(title) {
  const words = new Set();
  const numbers = [];
  const tokens = title.replace(/['’]s\b/g, "").match(/\p{L}+|\d+/gu) ?? [];
  for (const word of tokens) {
    if (/^\d/.test(word)) numbers.push(word);
    else if (roman.has(word)) numbers.push(roman.get(word));
    else if (/\p{Script=Han}/u.test(word)) {
      for (const part of segmenter.segment(word))
        if (part.isWordLike) words.add(part.segment);
    } else if (!stopWords.has(word)) words.add(word);
  }
  return { title, words, numbers: numbers.join(".") };
}

// Look up the same keys in both directions, including exact titles with
// no informative words. Series numbers never count as shared keywords.
function* keys({ title, words, numbers }) {
  yield "=" + title;
  for (const word of words)
    if (!genericWords.has(word)) yield numbers + ":" + word;
}

function relevance(query, title) {
  if (query.title === title) return 100;
  const base = keywords(title);
  if (query.numbers !== base.numbers) return 0;
  const shared = [...query.words].filter((word) => base.words.has(word));
  const count = query.words.size;
  if (shared.every((word) => genericWords.has(word))) return 0;
  if (shared.length === 1) {
    const word = shared[0];
    // A short word like ARK can be a complete title before a subtitle.
    const standalone = title
      .split(/:| [–—-] /)
      .some((part) => part.trim() === word);
    if (word.length < (/\p{Script=Han}/u.test(word) ? 2 : standalone ? 3 : 4))
      return 0;
  }
  // F2 gives the abbreviated title's coverage more weight than extra
  // words in a full title, while still preferring a closer match.
  return Math.round((500 * shared.length) / (4 * count + base.words.size));
}

function* matches(game) {
  const names = titles(game);
  for (const [rank, title] of names.entries()) {
    if (!title || (rank && title === names[0])) continue;
    for (const rule of suffixes(title))
      yield {
        base: keywords(rule.base),
        rank,
        rule,
        length: title.length - rule.base.length,
      };
  }
}

function* baseKeys(game) {
  for (const title of new Set(titles(game)))
    if (title) yield* keys(keywords(title));
}

// Index both directions. Pending IndexedDB writes inherit the committed
// buckets and replace only those touched by the transaction.
const indexes = new WeakMap();
function indexOfGames(games) {
  if (indexes.has(games)) return indexes.get(games);
  const parent = Object.getPrototypeOf(games);
  const previous =
    parent && parent !== Object.prototype && indexOfGames(parent);
  const index = Object.create(previous || null);
  function bucket(key) {
    if (!Object.hasOwn(index, key)) index[key] = new Set(index[key]);
    return index[key];
  }
  function visit(id, game, action) {
    if (!game) return;
    for (const key of baseKeys(game)) bucket("base:" + key)[action](id);
    for (const { base } of matches(game))
      for (const key of keys(base)) bucket("derived:" + key)[action](id);
  }
  for (const [id, game] of Object.entries(games)) {
    if (previous) visit(id, parent[id], "delete");
    visit(id, game, "add");
  }
  indexes.set(games, index);
  return index;
}

export function commitTitles(games, pending) {
  if (!indexes.has(games) || games === pending) return;
  const index = indexes.get(games);
  for (const [key, ids] of Object.entries(indexOfGames(pending))) {
    if (ids.size) index[key] = ids;
    else delete index[key];
  }
}

export function relatedGames(games, ids, result) {
  if (!games) return;
  const index = indexOfGames(games);
  for (const id of ids)
    for (const key of baseKeys(games[id]))
      for (const other of index["derived:" + key] ?? [])
        if (other !== id) result.add(other);
}

export function recommendations(games, id, selected, resolveBase) {
  const ranked = [];
  for (const { base, rank, rule, length } of matches(games?.[id])) {
    const index = indexOfGames(games);
    const candidates = new Set();
    for (const key of keys(base))
      for (const other of index["base:" + key] ?? []) candidates.add(other);
    for (const other of candidates) {
      if (other === id) continue;
      const game = games[other];
      const [original, english] = titles(game);
      const local = relevance(base, original);
      const cached = english ? relevance(base, english) : 0;
      const score = Math.max(local, cached);
      if (score <= minimumRelevance) continue;
      const exact = base.title === original || base.title === english;
      // A related soundtrack or demo is not a shorter spelling of its base.
      if (
        !exact &&
        (rule.strict ||
          [8, 32, 8192, 65536].includes(game.appType) ||
          hasSuffix(original) ||
          hasSuffix(english))
      )
        continue;
      const choice = resolveBase(other, game.original);
      if (!choice?.name) continue;
      const name = choice.name + " " + rule.name;
      if (name.length > 512) continue;
      const smartKey = other + ":" + rule.id;
      ranked.push({
        other,
        score,
        exact,
        length,
        rank,
        fromEnglish: cached > local,
        game: game.appType === 1,
        selected: smartKey === selected,
        candidate: {
          library: "smart",
          source: "smart",
          label: "智能推荐",
          baseOriginal: game.original || game.englishName,
          relevance: score,
          smartKey,
          name,
          locked: false,
          updated_at: choice.updated_at,
        },
      });
    }
  }
  ranked.sort(
    (a, b) =>
      b.selected - a.selected ||
      b.score - a.score ||
      b.exact - a.exact ||
      b.length - a.length ||
      a.rank - b.rank ||
      a.fromEnglish - b.fromEnglish ||
      b.game - a.game ||
      a.other - b.other,
  );
  const unique = new Map();
  const used = new Set();
  for (const { candidate, other, rank } of ranked) {
    // Prefer the best split of overlapping suffixes for the same title.
    const key = other + ":" + rank;
    if (used.has(key)) continue;
    used.add(key);
    if (!unique.has(candidate.name)) unique.set(candidate.name, candidate);
  }
  return [...unique.values()];
}

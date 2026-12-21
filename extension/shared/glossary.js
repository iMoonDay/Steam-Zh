import { check, title } from "./model.js";
const canonical = (s) =>
  s
    .replace(/[®™]/g, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
const key = (s) => canonical(s).replace(/[\s·_-]/g, "");
export function validateGlossary(entries) {
  check(Array.isArray(entries), "术语表格式无效");
  const seen = new Set();
  return entries.map((entry) => {
    const original = title(entry?.original),
      preferred = title(entry?.preferred);
    const old = entry.old ? title(entry.old) : "";
    const id = canonical(original);
    check(id, "术语原文不能为空");
    check(!seen.has(id), `术语原文「${original}」重复`);
    check(old !== preferred, `术语「${original}」的旧译法与首选译法相同`);
    seen.add(id);
    return { original, preferred, old };
  });
}
function findTerm(text, term) {
  const latin = /[a-z0-9]/i;
  let start = -1;
  while ((start = text.indexOf(term, start + 1)) !== -1) {
    const end = start + term.length;
    if (latin.test(term[0]) && latin.test(text[start - 1] ?? "")) continue;
    if (latin.test(term.at(-1)) && latin.test(text[end] ?? "")) continue;
    return start;
  }
  return -1;
}
export function matchTerms(original, glossary = []) {
  if (!glossary.length) return [];
  const text = canonical(original);
  const spans = [];
  for (const entry of glossary) {
    const term = canonical(entry.original);
    const start = findTerm(text, term);
    if (start !== -1) spans.push({ start, end: start + term.length, entry });
  }
  const matches = [];
  for (const span of spans.sort(
    (a, b) => b.end - b.start - (a.end - a.start),
  )) {
    if (!matches.some((s) => s.start < span.end && s.end > span.start))
      matches.push(span);
  }
  return matches.map((s) => s.entry);
}
export function seriesName(row, glossary) {
  if (!row.choice || row.mode !== "auto" || row.manualName) return "";
  const {
    original,
    englishName,
    choice: { name },
  } = row;
  const source = englishName || original;
  const terms = matchTerms(source, glossary);
  const missing = terms.filter((t) => !key(name).includes(key(t.preferred)));
  let suggestion = name;
  for (const t of missing) {
    if (t.old && suggestion.includes(t.old))
      suggestion = suggestion.replaceAll(t.old, () => t.preferred);
    else if (canonical(source) === canonical(t.original))
      suggestion = t.preferred;
    else if (suggestion.includes(t.original))
      suggestion = suggestion.replaceAll(t.original, () => t.preferred);
    else {
      // Only infer a series prefix when the remaining title is a number.
      const rest = canonical(source).slice(canonical(t.original).length).trim();
      if (
        canonical(source).startsWith(canonical(t.original)) &&
        /^(\d+|[ivx]+)$/i.test(rest)
      )
        suggestion = t.preferred + " " + rest.toUpperCase();
    }
  }
  return suggestion !== name && suggestion.length <= 512 ? suggestion : "";
}

export const families = { achievement: "成就" };
export const kinds = {
  "achievement.name": "成就名称",
  "achievement.description": "成就描述",
};
export const hints = {
  achievement: "名称简短有力。条件保留数字、否定、难度、时限和完成方式。",
};
export function cleanGroups(data) {
  if (Array.isArray(data?.textGroups))
    data.textGroups = data.textGroups.filter((k) => k === "achievement");
  return data;
}
export function cleanPrefs(data) {
  if (!data) return;
  cleanGroups(data);
  for (const key of ["friendPresence", "inventory", "market"]) delete data[key];
  if (data.textPrompts && typeof data.textPrompts === "object")
    for (const k of Object.keys(data.textPrompts))
      if (!["general", "achievement"].includes(k)) delete data.textPrompts[k];
}
export const textDefaults = {
  textGroups: Object.keys(families),
  textDisplay: "zh",
  textSkip: true,
  textPrompts: {},
};
function requireValue(ok) {
  if (!ok) throw new Error("成就数据无效");
}
export function textPreference(key, value) {
  if (key === "textGroups")
    requireValue(
      Array.isArray(value) &&
        value.every((k) => Object.hasOwn(families, k)) &&
        new Set(value).size === value.length,
    );
  else if (key === "textDisplay")
    requireValue(["zh", "zhFirst", "originalFirst", "lines"].includes(value));
  else if (key === "textSkip") requireValue(typeof value === "boolean");
  else if (key === "textPrompts") {
    requireValue(value && typeof value === "object" && !Array.isArray(value));
    for (const [k, v] of Object.entries(value))
      requireValue(
        (k === "general" || Object.hasOwn(families, k)) &&
          typeof v === "string" &&
          v.length <= 2000,
      );
  } else throw new Error("无效的翻译偏好");
  return value;
}
export function skipText(text) {
  // Keep mixed-language descriptions and kana. A single Han character is not enough.
  return (
    !/\p{L}/u.test(text) ||
    (/\p{Script=Han}/u.test(text) &&
      !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}]|[a-z]{2,}\s+[a-z]{2,}/iu.test(
        text,
      ) &&
      (text.match(/\p{Script=Han}/gu)?.length ?? 0) >=
        (text.match(/[a-z]/gi)?.length ?? 0))
  );
}
export function validateInput({ kind, appId, scope, original }) {
  requireValue(
    typeof kind === "string" &&
      Object.hasOwn(kinds, kind) &&
      typeof appId === "string" &&
      /^[1-9]\d{0,9}$/.test(appId) &&
      Number(appId) <= 4294967295 &&
      typeof scope === "string" &&
      /^[\w.-]{0,80}$/.test(scope) &&
      typeof original === "string" &&
      original.trim() &&
      original.length <= 12000,
  );
}
export async function identifyText({ kind, appId = "", scope = "", original }) {
  const item = { kind, appId, scope, original };
  validateInput(item);
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(original),
  );
  const key = Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  return { ...item, id: [kind, appId, scope, key].join(":") };
}
export function validateText(row, id) {
  validateInput(row);
  requireValue(
    row.id === id &&
      id.startsWith([row.kind, row.appId, row.scope, ""].join(":")) &&
      /:[a-f0-9]{64}$/.test(id) &&
      typeof row.translation === "string" &&
      row.translation.length <= 24000 &&
      typeof row.source === "string" &&
      row.source.length <= 512 &&
      Number.isFinite(row.time) &&
      typeof row.keep === "boolean" &&
      typeof row.locked === "boolean" &&
      (!row.locked || !!row.translation.trim()),
  );
  for (const key of [
    "apiName",
    "group",
    "groupId",
    "dlcId",
    "official",
    "icon",
    "iconGray",
  ])
    if (row[key] !== undefined)
      requireValue(typeof row[key] === "string" && row[key].length <= 24000);
  if (row.hidden !== undefined) requireValue(typeof row.hidden === "boolean");
  return row;
}
export function formatText(row, mode) {
  const { original, translation } = row;
  if (row.keep || !translation || original === translation) return original;
  if (mode === "lines") return original + "\n" + translation;
  if (mode === "originalFirst") return original + "（" + translation + "）";
  if (mode === "zhFirst") return translation + "（" + original + "）";
  return translation;
}

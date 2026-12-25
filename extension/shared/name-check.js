export const formatPresets = {
  plain: "纯文本无符号",
  colon: "仅包含冒号",
  clean: "仅清理商标与空格",
};

const spaces = (text) => text.trim().replace(/\s+/gu, " ");

// Match symbols in context. A protected colon inside a name doesn't consume
// the single separator allowed between a title and its subtitle.
const numericLink = /(?<=\p{N}\s*)[-‐‑‒–—−－+＋.．/／~～×](?=\s*\p{N})/u;
const latinLink = /(?<=\p{Script=Latin})[-‐‑:'’&](?=\p{Script=Latin})/u;
const languageSuffix = /(?<=(?<!\p{Script=Latin})[Cc])(?:\+\+|#)/u;
const word = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*|\s+/u;
const tokens = new RegExp(
  `(${word.source})|(${numericLink.source}|${latinLink.source}|${languageSuffix.source})|.`,
  "gu",
);

export function checkNameFormat(name, preset, protect = true) {
  if (!Object.hasOwn(formatPresets, preset)) throw new Error("未知的检查方案");
  const reasons = [];
  let value = name.replace(/[™®©℠℗]\uFE0F?/gu, "");
  if (value !== name) reasons.push("商标或版权标记");
  if (spaces(value) !== value) reasons.push("异常空格");

  if (preset !== "clean") {
    // Keep combining marks attached to their letters, without leaving emoji fragments.
    const text = value.replace(/[\uFE0E\uFE0F\u20E3]/gu, "");
    const segments = [""],
      symbols = new Set();
    let halfColon = false,
      spacedColon = false;
    for (const match of text.matchAll(tokens)) {
      const [token, ordinary, special] = match;
      if (ordinary || (protect && special)) {
        segments[segments.length - 1] += token;
      } else if (token === ":" || token === "：") {
        halfColon ||= token === ":";
        spacedColon ||= /\s/u.test(
          text[match.index - 1] + text[match.index + 1],
        );
        segments.push("");
      } else {
        for (const char of token) symbols.add(char);
        segments[segments.length - 1] += " ";
      }
    }
    if (symbols.size || text !== value) {
      reasons.push(
        symbols.size
          ? "不允许的符号 " + [...symbols].slice(0, 6).join(" ")
          : "特殊符号",
      );
    }
    const parts = segments.map(spaces).filter(Boolean);
    if (preset === "colon") {
      if (halfColon) reasons.push("半角冒号");
      if (spacedColon) reasons.push("冒号旁有空格");
      if (segments.length > 2) reasons.push("多个冒号");
      else if (segments.length === 2 && parts.length < 2)
        reasons.push("冒号位置不当");
      value =
        parts.length > 1
          ? parts[0] + "：" + parts.slice(1).join(" ")
          : parts.join("");
    } else {
      if (segments.length > 1) reasons.push("包含冒号");
      value = parts.join(" ");
    }
  }
  const suggestion = spaces(value);
  return { suggestion, reasons, changed: suggestion !== name };
}

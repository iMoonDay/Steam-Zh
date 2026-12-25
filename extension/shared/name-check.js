export const formatPresets = {
  plain: "纯文本无符号",
  colon: "仅包含冒号",
  clean: "仅清理商标与空格",
};

const spaces = (text) => text.trim().replace(/\s+/gu, " ");

export function checkNameFormat(name, preset) {
  if (!Object.hasOwn(formatPresets, preset)) throw new Error("未知的检查方案");
  const reasons = [];
  let value = name.replace(/[™®©℠℗]\uFE0F?/gu, "");
  if (value !== name) reasons.push("商标或版权标记");
  if (spaces(value) !== value) reasons.push("异常空格");

  if (preset !== "clean") {
    // Keep combining marks attached to their letters, without leaving emoji fragments.
    const text = value.replace(/[\uFE0E\uFE0F\u20E3]/gu, "");
    const words =
      text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*|[:：]|\s+/gu) ?? [];
    if (words.join("") !== value) {
      const symbols = value.replace(/[\p{L}\p{N}\p{M}\s:：]/gu, "");
      reasons.push(
        symbols
          ? "不允许的符号 " + [...new Set(symbols)].slice(0, 6).join(" ")
          : "特殊符号",
      );
    }
    const parts = words.join(" ").split(/[:：]/u).map(spaces).filter(Boolean);
    if (preset === "colon") {
      if (value.includes(":")) reasons.push("半角冒号");
      if (/\s[:：]|[:：]\s/u.test(value)) reasons.push("冒号旁有空格");
      if (/[:：].*[:：]/su.test(value)) reasons.push("多个冒号");
      else if (/[:：]/u.test(value) && parts.length < 2)
        reasons.push("冒号位置不当");
      value =
        parts.length > 1
          ? parts[0] + "：" + parts.slice(1).join(" ")
          : parts.join("");
    } else {
      if (/[:：]/u.test(value)) reasons.push("包含冒号");
      value = parts.join(" ");
    }
  }
  const suggestion = spaces(value);
  return { suggestion, reasons, changed: suggestion !== name };
}

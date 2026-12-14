// Shared by the isolated content script and the settings preview.
globalThis.steamNameFormatter = ({ display, nameTemplate, replacements }) => {
  const rules = replacements.map(({ find, replace, regex }) => {
    if (!regex) return (name) => name.replaceAll(find, () => replace);
    const pattern = new RegExp(find, "g");
    return (name) => name.replace(pattern, replace);
  });
  return (name, original, englishName) => {
    const source = original.trim();
    const custom = () =>
      nameTemplate.replace(/\{(译名|原名|英文原名)\}/g, (_, key) => {
        if (key === "英文原名") return englishName || source;
        return key === "译名" ? name : source;
      });
    if (
      display === "custom" &&
      nameTemplate.includes("{英文原名}") &&
      !nameTemplate.includes("{译名}")
    )
      return custom();
    if (!name) return original;
    for (const apply of rules) {
      name = apply(name);
      if (name.length > 4096) return original;
    }
    name = name.trim();
    if (!name) return original;
    if (display === "custom") return custom();
    if (name === source) return name;
    if (display === "zhFirst") return name + "（" + source + "）";
    if (display === "originalFirst") return source + "（" + name + "）";
    return name;
  };
};

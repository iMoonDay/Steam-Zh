const day = 86400000;
export function isRecent(addedAt, time) {
  return addedAt > time - day && addedAt <= time;
}
export function midnight(time, offset) {
  const date = new Date(time);
  date.setDate(date.getDate() + offset);
  return date.setHours(0, 0, 0, 0);
}
export function datePeriods(time, from, to) {
  const today = midnight(time, 0);
  const yesterday = midnight(time, -1);
  const week = midnight(time, -6);
  const month = midnight(time, -29);
  const start = from ? Date.parse(from + "T00:00:00") : -Infinity;
  const end = to ? midnight(Date.parse(to + "T00:00:00"), 1) : Infinity;
  return (timestamp) => {
    const keys = [];
    if (timestamp <= time) {
      if (timestamp >= today) keys.push("today");
      else if (timestamp >= yesterday) keys.push("yesterday");
      if (isRecent(timestamp, time)) keys.push("recent");
      if (timestamp >= week) keys.push("week");
      if (timestamp >= month) keys.push("month");
    }
    if (timestamp >= start && timestamp < end) keys.push("custom");
    return keys;
  };
}
export function nextExpiry(rows, time, added, modified) {
  const calendar = ["today", "yesterday", "week", "month"];
  let next =
    calendar.includes(added) || calendar.includes(modified)
      ? midnight(time, 1)
      : Infinity;
  for (const { addedAt, modifiedAt } of rows) {
    if (isRecent(addedAt, time)) next = Math.min(next, addedAt + day);
    if (modified === "recent" && isRecent(modifiedAt, time))
      next = Math.min(next, modifiedAt + day);
  }
  return next;
}
const collator = new Intl.Collator("zh-CN", {
  numeric: true,
  sensitivity: "base",
});
export function listedName({ mode, original, choice }) {
  return mode === "original" ? original || "原名未记录" : choice?.name;
}
export function sortGames(rows, { key, descending }, statuses) {
  const value = {
    id: (r) => Number(r.id),
    original: (r) => r.original.replace(/[®™]/g, ""),
    addedAt: (r) => r.addedAt,
    modifiedAt: (r) => r.modifiedAt,
    name: listedName,
    source: (r) => (r.mode === "original" ? "游戏原名" : r.choice?.label),
    status: (r) => statuses[r.status] ?? "保留原名",
  }[key];
  return rows.sort((a, b) => {
    const x = value(a),
      y = value(b);
    if (!x !== !y) return x ? -1 : 1;
    const order =
      typeof x === "number" ? x - y : collator.compare(x ?? "", y ?? "");
    return (descending ? -order : order) || Number(a.id) - Number(b.id);
  });
}

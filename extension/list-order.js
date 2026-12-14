const day = 86400000;
export function isRecent(addedAt, time) {
  return addedAt > time - day && addedAt <= time;
}
function midnight(time, offset) {
  const date = new Date(time);
  date.setDate(date.getDate() + offset);
  return date.setHours(0, 0, 0, 0);
}
export function addedPeriods(time, from, to) {
  const today = midnight(time, 0);
  const yesterday = midnight(time, -1);
  const week = midnight(time, -6);
  const month = midnight(time, -29);
  const start = from ? Date.parse(from + "T00:00:00") : -Infinity;
  const end = to ? midnight(Date.parse(to + "T00:00:00"), 1) : Infinity;
  return (addedAt) => {
    const keys = [];
    if (addedAt <= time) {
      if (addedAt >= today) keys.push("today");
      else if (addedAt >= yesterday) keys.push("yesterday");
      if (isRecent(addedAt, time)) keys.push("recent");
      if (addedAt >= week) keys.push("week");
      if (addedAt >= month) keys.push("month");
    }
    if (addedAt >= start && addedAt < end) keys.push("custom");
    return keys;
  };
}
export function nextExpiry(rows, time, period) {
  let next = ["today", "yesterday", "week", "month"].includes(period)
    ? midnight(time, 1)
    : Infinity;
  for (const { addedAt } of rows)
    if (isRecent(addedAt, time)) next = Math.min(next, addedAt + day);
  return next;
}
const collator = new Intl.Collator("zh-CN", {
  numeric: true,
  sensitivity: "base",
});
export function sortGames(rows, { key, descending }, statuses) {
  const value = {
    id: (r) => Number(r.id),
    original: (r) => r.original.replace(/[®™]/g, ""),
    addedAt: (r) => r.addedAt,
    name: (r) => r.choice?.name,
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

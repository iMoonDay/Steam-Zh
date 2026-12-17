import assert from "node:assert/strict";
import test from "node:test";
import { datePeriods, nextExpiry, sortGames } from "../../extension/options/list-order.js";

test("rolling 24 hours and calendar periods cross month boundaries", () => {
  const now = new Date(2026, 2, 2, 12).getTime();
  const periods = datePeriods(now);
  assert.deepEqual(periods(now), [
    "today",
    "recent",
    "week",
    "month",
    "custom",
  ]);
  assert.deepEqual(periods(now - 86400000), [
    "yesterday",
    "week",
    "month",
    "custom",
  ]);
  assert.ok(periods(now - 86400000 + 1).includes("recent"));
  assert.ok(periods(new Date(2026, 1, 24).getTime()).includes("week"));
  assert.ok(!periods(new Date(2026, 1, 24).getTime() - 1).includes("week"));
  assert.ok(periods(new Date(2026, 1, 1).getTime()).includes("month"));
  assert.ok(!periods(new Date(2026, 1, 1).getTime() - 1).includes("month"));
  assert.equal(nextExpiry([], now, "week"), new Date(2026, 2, 3).getTime());
});

test("custom dates include both days, allow one end and reject reversed ranges", () => {
  const start = new Date(2026, 2, 8).getTime(),
    end = new Date(2026, 2, 9).getTime();
  const has = (from, to, t) => datePeriods(end, from, to)(t).includes("custom");
  assert.ok(has("2026-03-08", "2026-03-08", start));
  assert.ok(has("2026-03-08", "2026-03-08", end - 1));
  assert.ok(!has("2026-03-08", "2026-03-08", end));
  assert.ok(has("", "2026-03-08", start - 1));
  assert.ok(has("2026-03-08", "", end));
  assert.ok(!has("2026-03-09", "2026-03-08", start));
});

test("modification time has independent expiry and stable sorting", () => {
  const now = new Date(2026, 2, 2, 12).getTime();
  const modifiedAt = now - 86400000 + 1000;
  const rows = [
    { id: "20", modifiedAt },
    { id: "3", modifiedAt },
    { id: "12", modifiedAt: now },
  ];
  assert.equal(nextExpiry(rows, now, "", "recent"), now + 1000);
  assert.equal(
    nextExpiry(rows, now, "", "today"),
    new Date(2026, 2, 3).getTime(),
  );
  assert.equal(nextExpiry(rows, now, "", ""), Infinity);
  const order = (descending) =>
    sortGames(rows, { key: "modifiedAt", descending }).map((row) => row.id);
  assert.deepEqual(order(true), ["12", "3", "20"]);
  assert.deepEqual(order(false), ["3", "20", "12"]);
});

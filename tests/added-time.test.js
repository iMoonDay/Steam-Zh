import assert from "node:assert/strict";
import test from "node:test";
import { addedPeriods, nextExpiry } from "../extension/list-order.js";

test("rolling 24 hours and calendar periods cross month boundaries", () => {
  const now = new Date(2026, 2, 2, 12).getTime();
  const periods = addedPeriods(now);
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
  const has = (from, to, t) =>
    addedPeriods(end, from, to)(t).includes("custom");
  assert.ok(has("2026-03-08", "2026-03-08", start));
  assert.ok(has("2026-03-08", "2026-03-08", end - 1));
  assert.ok(!has("2026-03-08", "2026-03-08", end));
  assert.ok(has("", "2026-03-08", start - 1));
  assert.ok(has("2026-03-08", "", end));
  assert.ok(!has("2026-03-09", "2026-03-08", start));
});

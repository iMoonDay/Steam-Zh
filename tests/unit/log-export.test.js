import test from "node:test";
import assert from "node:assert/strict";
import { exportRange, writeLogs } from "../../extension/options/logs/log-export.js";

test("Log export uses local days and a rolling 24-hour window across year boundaries", () => {
  const now = +new Date(2026, 0, 2, 12, 34, 56, 789);
  const range = (period) => exportRange(period, "", "", now);
  assert.deepEqual(range("all"), { from: 0, to: now });
  assert.deepEqual(range("today"), { from: +new Date(2026, 0, 2), to: now });
  assert.deepEqual(range("yesterday"), {
    from: +new Date(2026, 0, 1),
    to: +new Date(2026, 0, 2) - 1,
  });
  assert.deepEqual(range("recent"), { from: now - 86400000 + 1, to: now });
  assert.deepEqual(range("week"), { from: +new Date(2025, 11, 27), to: now });
  assert.deepEqual(range("month"), { from: +new Date(2025, 11, 4), to: now });
});

test("Custom log range includes the last minute and handles open bounds", () => {
  const now = +new Date(2026, 11, 17, 18);
  const start = "2026-12-17T09:30";
  const from = +new Date(2026, 11, 17, 9, 30);
  const range = (a, b) => exportRange("custom", a, b, now);
  assert.deepEqual(range(start, start), { from, to: from + 59999 });
  assert.deepEqual(range(start, ""), { from, to: now });
  assert.deepEqual(range("", start), { from: 0, to: from + 59999 });
  assert.throws(() => range("", ""), /至少/);
  assert.throws(() => range("2026-12-17T09:31", start), /不能晚于/);
});

test("Streaming logs joins operations across cursor pages and preserves exact text", async () => {
  const row = {
    operation: "A",
    time: 1,
    action: "更新",
    object: "译名",
    appId: "220",
    fields: [{ field: "名称", before: "不存在", after: '"新名"\n测试' }],
  };
  const filters = { from: 0, to: 100, appId: "220" };
  const first = { rows: [row], cursor: [1, 3] };
  const pages = [
    { rows: [], cursor: [1, 2] },
    { rows: [row, { ...row, operation: "B" }], cursor: null },
  ];
  const chunks = [];
  let closed = false;
  const handle = {
    createWritable: async () => ({
      write: (data) => chunks.push(data),
      close: () => (closed = true),
    }),
  };
  const n = await writeLogs(
    handle,
    async (type, args) => {
      assert.equal(type, "queryLogs");
      assert.equal(args.appId, "220");
      assert.deepEqual(args.cursor, pages.length === 2 ? [1, 3] : [1, 2]);
      return pages.shift();
    },
    { first, filters, time: 100 },
    () => {},
  );
  assert.ok(closed);
  assert.equal(n, 2);
  const result = JSON.parse(chunks.join(""));
  assert.deepEqual(result.filters, filters);
  assert.deepEqual(
    result.logs.map((op) => [op.operation, op.details.length]),
    [
      ["A", 2],
      ["B", 1],
    ],
  );
  assert.deepEqual(result.logs[0].details[1].fields, row.fields);
});

test("A failed page aborts the file transaction", async () => {
  let aborted = false;
  const handle = {
    createWritable: async () => ({
      write: async () => {},
      abort: async () => {
        aborted = true;
      },
    }),
  };
  const first = { rows: [], cursor: [1, 2] };
  await assert.rejects(
    writeLogs(
      handle,
      async () => {
        throw Error("读取失败");
      },
      { filters: {}, first, time: 1 },
      () => {},
    ),
    /读取失败/,
  );
  assert.ok(aborted);
});

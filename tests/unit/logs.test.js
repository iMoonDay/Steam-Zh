import test from "node:test";
import assert from "node:assert/strict";
import { difference } from "../../extension/shared/log-diff.js";
import { operationLogs } from "../../extension/background/operation-log.js";
import { defaults } from "../../extension/shared/model.js";

const state = {
  games: { 220: { original: "半条命2" }, 400: { original: "Portal" } },
  rules: {},
  manual: {},
  organization: {},
  history: {},
  changes: {},
  backupIndex: {},
  libs: {
    one: {
      id: "one",
      name: "本地库",
      platform: "local",
      enabled: true,
      entries: { 220: { name: "半条命 2" } },
    },
  },
  prefs: defaults,
  settings: {},
  credentials: {},
  jobs: {},
  jsonCache: {},
};
const logs = (patch, old = state, options = {}) =>
  operationLogs(old, { ...old, ...patch }, patch, {
    action: "测试",
    ...options,
  });

test("Only changed leaves are logged, including empty values and collection deletions", () => {
  assert.deepEqual(
    difference(
      { a: 0, aliases: ["旧名", "别名"], b: false },
      { b: false, aliases: ["新名"], a: 0 },
    ),
    [
      { field: "别名 › 第 1 项", kind: "修改", before: "旧名", after: "新名" },
      {
        field: "别名 › 第 2 项",
        kind: "删除",
        before: "别名",
        after: "不存在",
      },
    ],
  );
  assert.equal(difference(undefined, [])[0].after, "[]");
  assert.equal(difference(null, undefined)[0].before, "空值");
  assert.deepEqual(logs({ games: structuredClone(state.games) }), []);
});

test("Library changes track per-game entries and resolved choices, including skip and locks", () => {
  const lib = state.libs.one;
  const disabled = logs({ libs: { one: { ...lib, enabled: false } } });
  const result = disabled.filter((r) => r.appId);
  assert.deepEqual(
    result.map((r) => r.appId),
    ["220"],
  );
  assert.ok(
    result[0].fields.some((f) => f.field === "生效译名" && f.kind === "删除"),
  );
  const locked = { ...state, rules: { 220: { mode: "locked", name: "快照" } } };
  const changed = logs(
    { libs: { one: { ...lib, entries: { 220: { name: "新名" } } } } },
    locked,
  );
  assert.deepEqual(
    changed.map((r) => r.object),
    ["本地库 › 词条"],
  );
  const prefs = { ...defaults, skip: true };
  const skipped = operationLogs(
    state,
    { ...state, prefs },
    { settings: { default: prefs } },
    { action: "跳过" },
  );
  assert.ok(
    skipped
      .find((r) => r.appId === "220")
      .fields.some((f) => f.after === "跳过"),
  );
});

test("Library summaries count entries once regardless of the number of changed fields", () => {
  const lib = state.libs.one;
  const old = {
    ...state,
    libs: {
      one: { ...lib, entries: { ...lib.entries, 400: { name: "传送门" } } },
    },
  };
  const entries = {
    220: { name: "新译名", updated_at: 1000 },
    440: { name: "军团要塞", updated_at: 2000 },
  };
  const rows = logs({ libs: { one: { ...lib, entries } } }, old);
  assert.equal(rows[0].preview, "词条：新增 1 条，修改 1 条，删除 1 条");
  assert.ok(rows.slice(1).every((row) => !row.preview));
});

test("Batched ownership, task outcomes and provider caches retain exact AppIDs", () => {
  const patch = {
    settings: { ownedAppIds: ["220", "400"] },
    jobs: {
      fill: {
        ids: ["220", "400"],
        offset: 1,
        failedIds: ["220"],
        log: [{ id: "220", status: "failed", detail: "错误" }],
      },
    },
    jsonCache: { "instance:220": { error: "错误", until: 124 } },
  };
  const rows = logs(patch, state, { automatic: true });
  assert.equal(new Set(rows.map((r) => r.operation)).size, 1);
  assert.ok(rows.every((r) => r.origin === "后台自动操作"));
  assert.equal(rows.find((r) => r.category === "在线服务").appId, "220");
  assert.equal(rows.find((r) => r.object === "查询结果").appId, "220");
  assert.deepEqual(
    rows.filter((r) => r.appId === "400").map((r) => r.object),
    ["拥有游戏", "参与汉化"],
  );
  assert.deepEqual(logs(structuredClone(patch), { ...state, ...patch }), []);
});

test("Snapshot replacement captures omissions and keeps secrets out of changes and error text", () => {
  const prev = {
    ...state,
    credentials: { one: "old-token", two: { key: "api-secret" } },
  };
  const patch = {
    games: { 400: state.games[400] },
    credentials: { one: "new-token" },
    jsonCache: {
      "instance:400": {
        error:
          "old-token api-secret new-token https://example.com/?key=secret-value",
      },
    },
  };
  const rows = logs(patch, prev, { replace: true });
  assert.ok(rows.some((r) => r.appId === "220" && r.fields[0].kind === "删除"));
  assert.ok(rows.some((r) => r.object.includes("凭据更换")));
  assert.ok(rows.some((r) => r.object.includes("凭据清除")));
  assert.doesNotMatch(
    JSON.stringify(rows),
    /old-token|new-token|api-secret|secret-value/,
  );
});

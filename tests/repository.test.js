import test from "node:test";
import assert from "node:assert/strict";
import {
  credential,
  mergeSelected,
  pendingRows,
} from "../extension/repository.js";
import { now } from "../extension/model.js";
const lib = {
  platform: "github",
  repository: "owner/project",
  branch: "main",
  path: "names.json",
  access: "auth_write",
};
test("tokens stay bound to the authorized platform and repository", () => {
  assert.equal(credential(lib, lib, "fake"), "fake");
  assert.equal(
    credential({ ...lib, access: "public_read" }, lib, "fake"),
    null,
  );
  for (const patch of [{ platform: "gitee" }, { repository: "another/repo" }])
    assert.throws(() => credential({ ...lib, ...patch }, lib, "fake"));
});
test("selective merge preserves unrelated data and never exports personal rules", () => {
  const updated_at = now();
  const state = {
    rules: { 3: { mode: "original" } },
    changes: {
      1: {
        name: "一",
        source: "manual",
        locked: true,
        updated_at,
        aliases: ["private"],
      },
      2: { name: "二", updated_at },
      3: { name: "三", updated_at },
    },
  };
  const file = {
    version: 1,
    updated_at,
    entries: { 2: { name: "two", updated_at, locked: false, extra: "keep" } },
  };
  const rows = pendingRows(state, lib, file.entries);
  assert.equal(rows.length, 2);
  const { file: merged, pushed } = mergeSelected(state, lib, file, [rows[0]]);
  assert.deepEqual(merged.entries[2], file.entries[2]);
  assert.equal(merged.entries[1].locked, false);
  assert.equal(merged.entries[1].aliases, undefined);
  assert.equal(pendingRows(state, { ...lib, pushed }, file.entries).length, 1);
  assert.equal(pendingRows(state, lib, file.entries).length, 2);
  state.changes[1].name = "later";
  assert.throws(() => mergeSelected(state, lib, file, [rows[0]]), /重新预览/);
});

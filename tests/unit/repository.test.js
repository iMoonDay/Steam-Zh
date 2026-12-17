import test from "node:test";
import assert from "node:assert/strict";
import {
  credential,
  automaticRows,
  mergeSelected,
  pendingRows,
} from "../../extension/background/repository.js";
import { now } from "../../extension/shared/model.js";
const lib = {
  id: "target",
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
    settings: {},
    games: {},
    prefs: {},
    libs: {},
    rules: {
      1: { mode: "locked", name: "一" },
      2: { mode: "locked", name: "二" },
      3: { mode: "original" },
    },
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

test("reordering libraries invalidates stale previews and automatic pushes", () => {
  const updated_at = now();
  const target = {
    ...lib,
    enabled: true,
    autoPushSince: updated_at,
    entries: {},
  };
  const entry = { name: "旧译名", updated_at };
  const state = {
    settings: { libraryOrder: ["a", "b"] },
    prefs: {},
    games: {},
    rules: {},
    libs: {
      a: { id: "a", enabled: true, entries: { 220: entry } },
      b: { id: "b", enabled: true, entries: { 220: { name: "新译名" } } },
    },
    changes: { 220: entry },
  };
  const file = { version: 1, updated_at, entries: {} };
  const rows = pendingRows(state, target, file.entries);
  assert.equal(rows.length, 1);
  assert.deepEqual(automaticRows(state, target), rows);
  state.settings.libraryOrder.reverse();
  assert.deepEqual(pendingRows(state, target, file.entries), []);
  assert.deepEqual(automaticRows(state, target), []);
  assert.throws(() => mergeSelected(state, target, file, rows), /重新预览/);
});

test("push candidates exclude identical names, the target's own titles and Steam names", () => {
  const updated_at = now();
  const entry = { name: "译名", updated_at };
  const target = { ...lib, enabled: true, entries: { 2: entry } };
  const state = {
    settings: {},
    games: {},
    prefs: {},
    libs: { target },
    rules: {
      1: { mode: "locked", name: entry.name },
      3: { mode: "locked", name: entry.name },
    },
    changes: { 1: entry, 2: entry, 3: { ...entry, source: "steam" } },
  };
  assert.deepEqual(pendingRows(state, target, { 1: entry }), []);
  assert.deepEqual(pendingRows(state, target, {}).map((r) => r.id), ["1"]);
});

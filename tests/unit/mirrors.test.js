import assert from "node:assert/strict";
import test from "node:test";
import {
  readSnapshot,
  mirrorConfigs,
  bindMirrors,
} from "../../extension/background/mirrors.js";
const base = {
  platform: "github",
  repository: "org/data",
  branch: "main",
  path: "names.json",
  sourceId: "main",
};
const fallback = {
  ...base,
  platform: "gitee",
  sourceId: "backup",
  access: "public_read",
};
const lib = { ...base, mirrors: [fallback], entries: {} };
const file = (day, name) => {
  const updated_at = "2026-01-0" + day + "T00:00:00Z";
  return {
    etag: name,
    body: {
      updated_at,
      version: 1,
      entries: { 220: { updated_at, name, locked: false } },
    },
  };
};
const get = (lib, read) =>
  readSnapshot(lib, new AbortController().signal, read);
test("versions stay with their source and old content cannot replace a newer snapshot", async () => {
  const first = await get(lib, () => file(1, "甲"));
  const second = await get({ ...lib, ...first }, (_, i, tag) => {
    if (!i) {
      assert.equal(tag, "甲");
      throw Error("timeout");
    }
    assert.equal(tag, null);
    return file(2, "乙");
  });
  assert.equal(second.activeSource, "backup");
  const third = await get({ ...lib, ...second }, (_, i, tag) => {
    if (!i) {
      assert.equal(tag, null);
      return file(1, "甲");
    }
    assert.equal(tag, "乙");
    return null;
  });
  assert.equal(third.entries[220].name, "乙");
  const current = { ...lib, ...second };
  await assert.rejects(
    get(current, () => file(2, "不同")),
    /时间相同/,
  );
  const restored = await get(current, () => file(3, "丙"));
  assert.equal(restored.activeSource, "main");
  assert.deepEqual(restored.sourceErrors, []);
});
test("invalid files fall through, abort never starts another read", async () => {
  const snapshot = await get(lib, (_, i) =>
    i ? file(2, "乙") : { body: { version: 99 } },
  );
  assert.equal(snapshot.activeSource, "backup");
  const c = new AbortController();
  let n = 0;
  await assert.rejects(
    readSnapshot(lib, c.signal, () => {
      n++;
      c.abort();
      throw Error("offline");
    }),
  );
  assert.equal(n, 1);
});
test("reject duplicate addresses and writes, revoke removed mirror credentials", () => {
  assert.throws(() => mirrorConfigs({ ...base, mirrors: [base] }), /重复/);
  assert.throws(
    () =>
      mirrorConfigs({
        ...base,
        mirrors: [{ ...fallback, access: "auth_write" }],
      }),
    /仅支持读取/,
  );
  const patch = {};
  bindMirrors(base, lib, { backup: "fake" }, patch);
  assert.equal(patch.backup, null);
});
test("legacy snapshot requests a full primary and rejects unverified mirrors", async () => {
  const legacy = { ...lib, synced: "2026-01-01", etag: "old" };
  await assert.rejects(
    get(legacy, (_, i, tag) => {
      if (!i) {
        assert.equal(tag, null);
        throw Error("fail");
      }
      return file(2, "新");
    }),
    /缺少版本/,
  );
});

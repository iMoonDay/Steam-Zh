import test from "node:test";
import assert from "node:assert/strict";
import {
  labels,
  splitData,
  restoreData,
  selectedStores,
} from "../../extension/shared/backup-parts.js";
import { packBackup, unpackBackup } from "../../extension/background/backup/backup-file.js";

const keys = Object.keys(labels);
function sample(id) {
  const data = Object.fromEntries(
    selectedStores(keys).map((k) => [k, { [id]: { name: id } }]),
  );
  data.settings = {
    default: { name: id },
    ownedAppIds: [id],
    libraryOrder: [id],
    lastRun: id,
  };
  data.jobs = {
    fill: { ids: [id], offset: 1 },
    ["blocked:" + id]: { message: id },
  };
  data.libs = {
    demo: {
      id: "demo",
      platform: "json",
      endpoint: "https://example.test",
      entries: {},
      name: id,
    },
  };
  data.credentials = { demo: { key: id } };
  return data;
}
test("all section combinations preserve non-selected sections, including shared stores", async () => {
  const local = sample("111"),
    backup = sample("222");
  const before = splitData(local, keys),
    source = splitData(backup, keys);
  const blob = await packBackup(
    { sections: source, created: "2026-12-15", databaseVersion: 15 },
    "plain",
  );
  for (let bits = 1; bits < 2 ** keys.length; bits++) {
    const parts = keys.filter((_, i) => bits & (1 << i));
    const { sections } = await unpackBackup(blob, parts);
    assert.deepEqual(Object.keys(sections), parts);
    const result = { ...local, ...restoreData(local, sections) };
    const actual = splitData(result, keys);
    for (const key of keys)
      assert.deepEqual(
        actual[key],
        parts.includes(key) ? source[key] : before[key],
        parts.join() + ": " + key,
      );
  }
});
test("standalone credential and library restores check the source binding", () => {
  const local = sample("111"),
    backup = sample("222");
  backup.libs.demo.endpoint = "https://other.example.test";
  for (const key of ["libraries", "credentials"])
    assert.throws(() => restoreData(local, splitData(backup, [key])), /不匹配/);
  const restored = restoreData(
    local,
    splitData(backup, ["libraries", "credentials"]),
  );
  assert.deepEqual(restored.credentials, backup.credentials);
  assert.deepEqual(restored.libs, backup.libs);
});
test("a password is unnecessary for non-credential parts", async () => {
  const sections = splitData(sample("222"), keys);
  const blob = await packBackup(
    { sections, databaseVersion: 15, created: "2026-12-15" },
    "encrypted",
    "password-42",
    "提示",
  );
  const info = await unpackBackup(blob);
  assert.equal(info.passwordHint, "提示");
  const preview = await unpackBackup(
    blob,
    ["settings", "credentials"],
    "wrong",
  );
  assert.equal(preview.status, "failed");
  assert.deepEqual(preview.sections, { settings: sections.settings });
  await assert.rejects(unpackBackup(blob, ["credentials"], ""), /密码/);
});

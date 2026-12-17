import test from "node:test";
import assert from "node:assert/strict";
import { selectedStores, splitData } from "../../extension/shared/backup-parts.js";
import { planImport } from "../../extension/background/backup/import-plan.js";
import {
  encodePart,
  packBackup,
  unpackBackup,
} from "../../extension/background/backup/backup-file.js";

const parts = ["games", "settings", "libraries", "credentials", "backups"];
function fixture(id, name) {
  const db = Object.fromEntries(
    selectedStores(parts).map((store) => [store, {}]),
  );
  db.games = { 220: { original: name }, [id]: { original: name } };
  db.settings = {
    default: { offline: true, skip: false },
    glossary: [{ original: name, preferred: name }],
    libraryOrder: ["manual", "local"],
    ownedAppIds: [id],
  };
  db.manual = { 220: { name }, [id]: { name } };
  db.libs.local = {
    id: "local",
    platform: "local",
    name: "测试",
    enabled: true,
    entries: { [id]: { name } },
  };
  db.libs.remote = {
    id: "remote",
    platform: "github",
    repository: "test/dict",
    name: "订阅",
    entries: {},
  };
  db.credentials = { remote: name };
  db.backups[id] = { undo: { games: { [id]: null } }, time: "2026-12-15" };
  db.backupIndex[id] = { time: "2026-12-15" };
  return db;
}
test("mixed import agrees with the preview, and the local snapshot reverses it", () => {
  const current = fixture("10", "本机"),
    incoming = fixture("20", "导入");
  const sections = splitData(incoming, parts);
  const modes = {
    games: "merge",
    settings: "replace",
    libraries: "merge",
    credentials: "replace",
    backups: "merge",
  };
  const { data, diff, undo } = planImport(current, sections, modes, "now");
  assert.deepEqual(diff.games, {
    current: 2,
    incoming: 2,
    added: 1,
    conflicts: 1,
    removed: 0,
  });
  assert.equal(diff.settings.removed, 1);
  assert.equal(diff.credentials.conflicts, 1);
  assert.equal(data.games[220].original, "导入");
  assert.equal(data.games[10].original, "本机");
  assert.deepEqual(data.settings.ownedAppIds, ["10", "20"]);
  assert.deepEqual(data.settings.glossary, incoming.settings.glossary);
  assert.equal(data.manual[220].name, "导入");
  assert.deepEqual(Object.keys(data.libs.local.entries), ["10", "20"]);
  assert.deepEqual(Object.keys(data.backups), ["10", "20"]);
  const replace = Object.fromEntries(parts.map((part) => [part, "replace"]));
  const restored = planImport(
    { ...current, ...data },
    undo.sections,
    replace,
    "later",
  );
  assert.deepEqual(restored.data, current);
});
test("extracted encrypted credentials and standalone files share a decoder", async () => {
  const sections = splitData(fixture("20", "导入"), parts);
  const snapshot = { databaseVersion: 16, created: "2026-12-15", sections };
  const args = ["encrypted", "sample-123", "提示"];
  const zip = await packBackup(snapshot, ...args);
  const { unzipSync } = await import("fflate");
  const extracted = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  const files = await Promise.all(
    parts.map(
      async (part) =>
        new Blob([await encodePart(snapshot, part, ...args, true)]),
    ),
  );
  const fromZip = await unpackBackup(zip, parts, args[1]);
  assert.deepEqual(
    (await unpackBackup(files, parts, args[1])).sections,
    fromZip.sections,
  );
  const encrypted = new Blob([extracted["credentials.enc"]]);
  assert.equal((await unpackBackup(encrypted)).passwordHint, "提示");
  assert.deepEqual(
    (await unpackBackup(encrypted, ["credentials"], args[1])).sections
      .credentials,
    sections.credentials,
  );
  await assert.rejects(unpackBackup([zip, encrypted]), /重复/);
});

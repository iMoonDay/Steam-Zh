import test from "node:test";
import assert from "node:assert/strict";
import { identifyText } from "../../extension/shared/texts.js";
import { exportFile } from "../../extension/shared/model.js";
import {
  achievementFile,
  parseDictionary,
  achievementRows,
  mergeAchievementChanges,
  exportAchievements,
  planAchievementImport,
  editAchievement,
} from "../../extension/background/achievement-library.js";
import {
  automaticRows,
  pendingRows,
} from "../../extension/background/repository.js";
import { readSnapshot } from "../../extension/background/mirrors.js";
const item = async (id = "620", text = "First") => ({
  ...(await identifyText({
    appId: id,
    kind: "achievement.name",
    original: text,
  })),
  translation: "第一",
  source: "手动指定",
  time: 1000,
  locked: true,
  keep: false,
  history: [{ source: "private" }],
});
const lib = {
  content: "achievements",
  id: "target",
  sourceId: "primary",
  enabled: true,
  name: "成就词典",
  platform: "github",
  access: "auth_write",
  autoPushSince: new Date(500).toISOString(),
  entries: {},
};
const state = (texts, source = lib) => ({
  settings: {},
  libs: { target: source },
  texts,
  prefs: {},
  rules: {},
  games: {},
});
test("achievement exchange excludes personal rules, isolates names and validates source text", async () => {
  const r = await item();
  const file = achievementFile([r]);
  assert.ok(!JSON.stringify(file).includes("private"));
  assert.equal(file.entries[r.id].locked, undefined);
  const entries = await parseDictionary(lib, file);
  const s = state({}, { ...lib, entries });
  assert.deepEqual(exportFile(s).entries, {});
  assert.deepEqual(exportAchievements(s, { delta: true }).entries, {});
  assert.equal(achievementRows(s)[0].source, lib.name);
  assert.equal(
    planAchievementImport(state({ [r.id]: r }), entries).summary.skipped,
    1,
  );
  await assert.rejects(parseDictionary({}, file));
  await assert.rejects(parseDictionary(lib, { ...file, format: undefined }));
  file.entries[r.id].original = "Other";
  await assert.rejects(parseDictionary(lib, file), /标识/);
});
test("achievement mirrors, precedence, history, selective push and opt-in cutoff", async () => {
  const r = await item(),
    old = await item("100", "Another");
  const file = achievementFile([old]);
  const { entries } = await readSnapshot(
    { ...lib, mirrors: [{ sourceId: "second" }] },
    new AbortController().signal,
    async (_s, i) => ({ body: i ? file : {} }),
  );
  const s = state(
    { [r.id]: r, [old.id]: { ...old, source: "Steam 官方" } },
    { ...lib, entries },
  );
  const rows = automaticRows(s, lib);
  assert.equal(rows.length, 1);
  assert.equal(
    automaticRows(s, { ...lib, autoPushSince: new Date(2000).toISOString() })
      .length,
    0,
  );
  assert.throws(() =>
    mergeAchievementChanges(s, lib, file, entries, [...rows, ...rows]),
  );
  const merged = mergeAchievementChanges(s, lib, file, entries, rows);
  assert.deepEqual(merged.file.entries[old.id], file.entries[old.id]);
  assert.equal(merged.file.entries[r.id].translation, "第一");
  assert.equal(merged.file.entries[r.id].history, undefined);
  assert.equal(
    pendingRows(s, { ...lib, pushed: merged.pushed }, entries).length,
    0,
  );
  const changed = editAchievement(s, r, "edit", { translation: "第二" });
  assert.equal(changed.history[0].translation, "第一");
  s.texts[r.id] = changed;
  assert.throws(
    () => mergeAchievementChanges(s, lib, file, entries, rows),
    /重新预览/,
  );
  assert.equal(
    editAchievement(s, changed, "undo", { index: 0 }).translation,
    "第一",
  );
});

test("GitHub large files are fetched by the exact blob SHA", async (t) => {
  const { readPrivate } =
    await import("../../extension/background/repository.js");
  const sha = "a".repeat(40);
  const file = achievementFile([await item()]);
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (++count === 1)
      return Response.json({ type: "file", encoding: "none", sha });
    assert.equal(
      url,
      "https://api.github.com/repos/sample/translations/git/blobs/" + sha,
    );
    assert.equal(opts.redirect, "error");
    return Response.json(file);
  });
  const loaded = await readPrivate(
    {
      ...lib,
      repository: "sample/translations",
      branch: "main",
      path: "achievements.json",
    },
    "fixture",
    new AbortController().signal,
  );
  assert.equal(loaded.sha, sha);
  assert.equal(Object.keys(await parseDictionary(lib, loaded.body)).length, 1);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  identifyText,
  validateText,
  textPreference,
  formatText,
  skipText,
} from "../../extension/shared/texts.js";
import { queryTextBatch } from "../../extension/background/providers.js";

test("content identity separates applications, fields, objects and source revisions", async () => {
  const base = {
    appId: "620",
    kind: "achievement.description",
    original: "Line one\nLine two",
  };
  const record = await identifyText(base);
  assert.deepEqual(await identifyText(base), record);
  for (const patch of [
    { appId: "220" },
    { kind: "achievement.name" },
    { scope: "123" },
    { original: "Line one" },
  ]) {
    assert.notEqual((await identifyText({ ...base, ...patch })).id, record.id);
  }
  const row = {
    ...record,
    translation: "第一行\n第二行",
    locked: true,
    source: "手动指定",
    time: 1,
    keep: false,
  };
  assert.equal(validateText(row, row.id), row);
  assert.throws(() => validateText({ ...row, translation: "" }, row.id));
  assert.throws(() => validateText({ ...row, scope: "1" }, row.id));
  for (const patch of [
    { original: " " },
    { original: "a".repeat(12001) },
    { kind: "constructor" },
    { appId: "x" },
    { scope: "a:b" },
  ])
    await assert.rejects(identifyText({ ...base, ...patch }));
  assert.equal(
    formatText(row, "lines"),
    base.original + "\n" + row.translation,
  );
  assert.equal(formatText({ ...row, keep: true }, "zh"), base.original);
});
test("content settings validate categories, preserve mixed language and reject old groups", () => {
  assert.throws(() => textPreference("textGroups", ["store", "store"]));
  assert.throws(() => textPreference("textGroups", ["not-a-category"]));
  assert.throws(() =>
    textPreference("textPrompts", { general: "x".repeat(2001) }),
  );
  assert.throws(() => textPreference("textDisplay", "invalid"));
  assert.equal(skipText("《半条命 2》has received a new update."), false);
  assert.equal(skipText("已击败 10 名敌人。"), true);
  assert.equal(skipText("敵を倒す"), false);
  assert.throws(() => textPreference("textGroups", ["workshop"]));
});
import {
  batches,
  mergeAchievements,
  pairAchievements,
  parseAchievements,
} from "../../extension/background/achievement-data.js";
import { cleanSections } from "../../extension/background/achievement-migration.js";
test("per-game batch boundaries preserve pairs and ignore translated reference lengths", () => {
  const rows = Array.from({ length: 250 }, (_, i) => ({
    apiName: String(i >> 1),
    original: "word",
  }));
  const groups = batches(
    [...rows, { original: "a".repeat(12000), translation: "好" }],
    { aiBatchSize: 100 },
  );
  assert.deepEqual(
    groups.map((g) => g.length),
    [100, 100, 50],
  );
  assert.deepEqual(
    batches(rows.slice(0, 6), { aiBatchSize: 3 }).map((g) => g.length),
    [2, 2, 2],
  );
  assert.deepEqual(
    batches([{ original: "x".repeat(12000) }, { original: "a" }], {
      aiBatchSize: 30,
    }).map((g) => g.length),
    [1, 1],
  );
  assert.equal(
    batches([{ keep: true }, { locked: true }, { translation: "好" }], {
      aiBatchSize: 3,
    }).length,
    0,
  );
});
test("public Steam schema validates language, preserves DLC identity and user translation", async () => {
  const data = {
    appid: 620,
    language: "english",
    groups: [
      {
        id: 1,
        ispublic: true,
        dlcappid: 25,
        achievements: [
          {
            api_name: "A / B",
            name: "First",
            description: "Play",
            hidden: true,
          },
        ],
      },
    ],
  };
  const queries = [
    { queryKey: ["achievements", 620, "schema_v2"], state: { data } },
  ];
  const html =
    '<script id="valve-ssr-data">' +
    JSON.stringify({
      renderContext: { queryData: JSON.stringify({ queries }) },
    }) +
    "</script>";
  const en = parseAchievements(html, "620", "english");
  assert.throws(() => parseAchievements(html, "620", "schinese"));
  const rows = await pairAchievements("620", en, {
    items: new Map([["A / B", { name: "第一", description: "Play" }]]),
  });
  assert.equal(rows[0].dlcId, "25");
  assert.equal(rows[0].hidden, true);
  assert.equal(rows[1].official, "");
  const original = await identifyText({
    appId: "620",
    kind: "achievement.name",
    original: "First",
  });
  const patch = mergeAchievements(
    [
      {
        ...original,
        source: "手动指定",
        translation: "首个",
        time: 1,
        locked: true,
      },
    ],
    rows,
  );
  assert.equal(patch[original.id], null);
  assert.equal(patch[rows[0].id].translation, "首个");
  assert.equal(patch[rows[0].id].locked, true);
});
test("legacy backups clean unsupported records, settings and inverse patches", () => {
  const sections = {
    texts: { texts: { "item.name:2": {}, "achievement.name:1": {} } },
    settings: {
      settings: {
        default: { market: true, textGroups: ["item", "achievement"] },
      },
    },
    backups: {
      backups: { a: { undo: { texts: { "news.body:2": null } } } },
      backupIndex: { a: {} },
    },
  };
  cleanSections(sections);
  assert.deepEqual(Object.keys(sections.texts.texts), ["achievement.name:1"]);
  assert.deepEqual(sections.settings.settings.default, {
    textGroups: ["achievement"],
  });
  assert.deepEqual(sections.backups.backups, {});
});
test("AI request carries full references and validates reordered field IDs", async (t) => {
  const items = ["a", "b"].map((id) => ({
    appId: "620",
    kind: "achievement.name",
    original: "Balance",
    id,
  }));
  const references = [
    { ...items[0], original: "x".repeat(12000), translation: "译文" },
  ];
  const payload = { game: { appId: "620" }, items, references };
  let duplicate = false;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const body = JSON.parse(opts.body),
      sent = JSON.parse(body.messages[1].content);
    assert.equal(sent.references[0].original.length, 12000);
    assert.equal(sent.references[0].translation, "译文");
    assert.equal(sent.items[0].terms[0].preferred, "平衡");
    assert.match(body.messages[0].content, /统一用语/);
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify([
              { id: "b", translation: "二" },
              { id: duplicate ? "b" : "a", translation: "一" },
            ]),
          },
        },
      ],
    });
  });
  const query = () =>
    queryTextBatch(
      payload,
      { key: "mock", model: "test", endpoint: "https://ai.example.test/v1" },
      new AbortController().signal,
      [{ original: "Balance", preferred: "平衡" }],
      { achievement: "统一用语" },
    );
  assert.deepEqual(await query(), ["一", "二"]);
  duplicate = true;
  await assert.rejects(query(), /标识/);
  references[0].appId = "10";
  await assert.rejects(query(), /其他游戏/);
});

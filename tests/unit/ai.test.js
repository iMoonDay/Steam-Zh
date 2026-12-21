import test from "node:test";
import assert from "node:assert/strict";
import {
  aiConfig,
  cached,
  exportFile,
  libraryEntries,
  resolve,
  defaultAiPrompt,
  defaults,
  lookupLimits,
  upgradePrefs,
  validatePref,
  aiEndpoint,
  providerPermission,
} from "../../extension/shared/model.js";
import {
  aiName,
  queryAiBatch,
  fetchAiModels,
  queryProvider,
} from "../../extension/background/providers.js";
import { aiPresets } from "../../extension/options/editors/ai-editor.js";
import { sourceOptions, invalidateSharedPrompt } from "../../extension/background/sources.js";

const endpoint = "https://example.test/v1/chat/completions";
const saved = { endpoint, model: "model-1", key: "mock-key" };
const answer = (content) => ({ choices: [{ message: { content } }] });

test("AI concurrency is independent of request size and other providers", () => {
  const ai = { platform: "ai", enabled: true };
  const limits = lookupLimits({ prefs: defaults, libs: { ai } });
  assert.equal(limits.size, 30);
  assert.equal(limits.concurrency, 3);
  assert.deepEqual(lookupLimits({ prefs: defaults, libs: [{ ...ai, enabled: false }] }),
    { ai: false, size: 4, concurrency: 1 });
  for (const n of [0, -1, 2.5, 11, "2", null])
    assert.throws(() => validatePref("aiConcurrency", n));
  assert.equal(validatePref("aiConcurrency", 1), 1);
  assert.equal(validatePref("aiConcurrency", 10), 10);
});

test("AI settings validate batch limits and preserve independent prompts", () => {
  assert.equal(defaults.aiBatchSize, 30);
  for (const n of [0, -2, 1.2, 101, "3", null])
    assert.throws(() => validatePref("aiBatchSize", n));
  assert.equal(validatePref("aiBatchSize", 1), 1);
  assert.equal(validatePref("aiBatchSize", 100), 100);
  assert.equal(validatePref("aiPrompt", " "), defaultAiPrompt);
  assert.throws(() => validatePref("aiPrompt", "a".repeat(4001)));
  const lib = { platform: "ai", id: "a" };
  assert.equal(sourceOptions(lib).prompt, "");
  assert.equal(sourceOptions({ ...lib, prompt: "旧提示词" }).prompt, "旧提示词");
  assert.equal(sourceOptions({ ...lib, prompt: "旧提示词", useGlobalPrompt: true }).prompt, "");
  const patch = { settings: { default: { aiPrompt: "新提示词" } } };
  const s = {
    libs: { a: lib, b: { ...lib, id: "b", prompt: "独立" } },
    prefs: defaults,
    credentials: {},
    aiCache: { "a:220": { name: "甲" }, "b:220": { name: "乙" } },
    changes: { 220: { source: "a" } },
  };
  invalidateSharedPrompt(s, patch);
  assert.deepEqual(Object.keys(patch.libs), ["a"]);
  assert.ok(patch.libs.a.revision);
  assert.equal(patch.aiCache, undefined);
  assert.equal(patch.changes, undefined);
});

test("AI batches isolate terms and validate results by AppID, including partial errors", async (t) => {
  const games = ["Resident Evil", "Other", "Third", "Fourth", "Fifth", "Sixth"]
    .map((title, i) => ({ appid: String(i + 1), title }));
  const term = { original: "Resident Evil", preferred: "生化危机" };
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    const { messages } = JSON.parse(opts.body);
    assert.equal(messages[0].content.split(defaultAiPrompt).length, 2);
    const input = JSON.parse(messages[1].content);
    assert.deepEqual(input[0].glossary, [term]);
    assert.deepEqual(input.slice(1), games.slice(1));
    return Response.json(answer(JSON.stringify([
      { appid: 6, name: "" },
      { appid: "3", name: "重复" },
      { appid: "3", name: "重复二" },
      { appid: "4", name: "多\n行" },
      { appid: "5", name: "第五" },
      { appid: "99", name: "未知" },
      { appid: "1", name: "生化危机" },
    ])));
  });
  const result = await queryAiBatch(games, saved, new AbortController().signal, [{ ...term, old: "旧译名" }]);
  assert.equal(result.get("1"), "生化危机");
  assert.match(result.get("2").message, /遗漏/);
  assert.match(result.get("3").message, /重复/);
  assert.match(result.get("4").message, /格式/);
  assert.equal(result.get("5"), "第五");
  assert.equal(result.get("6"), "");
  assert.equal(result.has("99"), false);
});

test("AI endpoint normalization, permission scope and credential binding", () => {
  for (const url of [
    "https://example.test",
    "https://example.test/v1/",
    endpoint,
  ])
    assert.equal(aiEndpoint(url), endpoint);
  for (const url of [
    "http://example.test",
    "https://me:pass@example.test",
    "https://example.test/?key=x",
    "https://*.example.test",
  ])
    assert.throws(() => aiEndpoint(url));
  assert.equal(providerPermission("ai", endpoint), "https://example.test/*");
  assert.equal(aiConfig({ ...saved, key: "" }, saved).key, saved.key);
  assert.throws(
    () =>
      aiConfig({ endpoint: "https://other.test", model: saved.model }, saved),
    /API Key/,
  );
  assert.equal(aiConfig({ clearKey: true }, saved), null);
});
test("AI presets list models under the same API prefix without sending game data", async (t) => {
  const signal = new AbortController().signal;
  let target;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, target + "/models");
    assert.equal(opts.method, "GET");
    assert.equal(opts.body, undefined);
    assert.equal(opts.credentials, "omit");
    assert.equal(opts.redirect, "error");
    if (target === "https://api.anthropic.com/v1")
      assert.equal(opts.headers["x-api-key"], saved.key);
    else assert.equal(opts.headers.Authorization, "Bearer " + saved.key);
    return Response.json({
      data: [
        { id: "z" },
        { id: "a/b" },
        { id: "z" },
        {},
        { id: "" },
        { id: 4 },
      ],
    });
  });
  for (target of Object.values(aiPresets).flatMap(Object.values)) {
    const endpoint = aiEndpoint(target);
    assert.deepEqual(
      await fetchAiModels({ endpoint, key: saved.key }, signal),
      ["a/b", "z"],
    );
  }
});

test("AI model discovery reports invalid and empty responses", async (t) => {
  const signal = new AbortController().signal;
  let response;
  t.mock.method(globalThis, "fetch", async () => response);
  response = Response.json({});
  await assert.rejects(fetchAiModels(saved, signal), /模型列表/);
  response = Response.json({ data: [] });
  await assert.rejects(fetchAiModels(saved, signal), /模型 ID/);
  response = new Response(null, { status: 401 });
  await assert.rejects(fetchAiModels(saved, signal), /401/);
});

test("AI treats identical full titles as misses, including Chinese and mixed titles", async (t) => {
  assert.equal(upgradePrefs({ aiPrompt: "自定义提示词" }).aiPrompt, "自定义提示词");
  const games = [
    { appid: "1", title: "osu!" },
    { appid: "2", title: "osu! - Soundtrack" },
    { appid: "3", title: "Another Game" },
    { appid: "4", title: "空洞骑士" },
    { appid: "5", title: "osu! 原声带" },
  ];
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    const { messages } = JSON.parse(opts.body);
    assert.match(messages[0].content, /最终译名与该项 title 相同.*空字符串/);
    const input = JSON.parse(messages[1].content);
    const rows = Array.isArray(input)
      ? [
          { appid: "5", name: "osu! 原声带" },
          { appid: "4", name: "  空洞骑士  " },
          { appid: "3", name: "osu!" },
          { appid: "2", name: "osu! 原声带" },
          { appid: "1", name: "osu!" },
        ]
      : { appid: input.appid, name: input.title };
    return Response.json(answer(JSON.stringify(rows)));
  });
  const signal = new AbortController().signal;
  const single = await queryProvider("ai", "1", "osu!", saved, signal);
  assert.equal(single.name, "");
  assert.equal((await queryProvider("ai", "4", "空洞骑士", saved, signal)).name, "");
  const batch = await queryAiBatch(games, saved, signal);
  assert.equal(batch.get("1"), "");
  assert.equal(batch.get("2"), "osu! 原声带");
  assert.equal(batch.get("3"), "");
  assert.equal(batch.get("4"), "");
  assert.equal(batch.get("5"), "");
});

test("legacy same-name AI caches remain intact but no longer count as translations", () => {
  const lib = { id: "a", platform: "ai", enabled: true };
  const entry = { source: "a", name: "空洞骑士", until: Date.now() + 60000 };
  const s = {
    prefs: defaults, rules: {}, games: { 1: { original: entry.name } },
    libs: { a: lib }, changes: { 1: entry }, aiCache: { "a:1": entry },
  };
  assert.equal(cached(s, lib, "1").name, "");
  assert.equal(resolve(s, "1", entry.name).status, "missing");
  assert.deepEqual(libraryEntries(s, lib), {});
  assert.deepEqual(exportFile(s, ["1"], true).entries, {});
  assert.equal(s.aiCache["a:1"].name, "空洞骑士");
  const other = { platform: "local", id: "other", entries: { 1: { name: "其他译名" } } };
  assert.equal(resolve(s, "1", entry.name, [lib, other]).choice.name, "其他译名");
});

test("AI rejects wrong IDs, malformed output and unverified non-Chinese labels", () => {
  assert.equal(
    aiName(answer('{"appid":220,"name":"半条命2"}'), "220"),
    "半条命2",
  );
  assert.equal(aiName(answer('{"appid":220,"name":"Half-Life 2"}'), "220"), "");
  assert.equal(aiName(answer('{"appid":220,"name":""}'), "220"), "");
  assert.throws(
    () => aiName(answer('{"appid":400,"name":"传送门"}'), "220"),
    /AppID/,
  );
  assert.throws(() => aiName(answer("说明文字"), "220"), /JSON/);
});
test("AI posts only title and AppID as user input and forbids redirects", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, endpoint);
    assert.equal(opts.headers.Authorization, "Bearer mock-key");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.credentials, "omit");
    const body = JSON.parse(opts.body);
    assert.equal(body.model, saved.model);
    assert.deepEqual(JSON.parse(body.messages[1].content), {
      appid: "220",
      title: "Half-Life 2",
    });
    return Response.json(answer('{"appid":220,"name":"半条命2"}'));
  });
  assert.equal(
    (
      await queryProvider(
        "ai",
        "220",
        "Half-Life 2",
        saved,
        new AbortController().signal,
      )
    ).name,
    "半条命2",
  );
});

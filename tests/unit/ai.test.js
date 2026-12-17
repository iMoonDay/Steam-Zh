import test from "node:test";
import assert from "node:assert/strict";
import {
  aiConfig,
  aiEndpoint,
  providerPermission,
} from "../../extension/shared/model.js";
import {
  aiName,
  fetchAiModels,
  queryProvider,
} from "../../extension/background/providers.js";
import { aiPresets } from "../../extension/options/editors/ai-editor.js";

const endpoint = "https://example.test/v1/chat/completions";
const saved = { endpoint, model: "model-1", key: "mock-key" };
const answer = (content) => ({ choices: [{ message: { content } }] });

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

test("AI rejects wrong IDs, malformed output and non-Chinese labels", () => {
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

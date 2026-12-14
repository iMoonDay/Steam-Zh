import test from "node:test";
import assert from "node:assert/strict";
import {
  aiConfig,
  aiEndpoint,
  providerPermission,
} from "../extension/model.js";
import { aiName, queryProvider } from "../extension/providers.js";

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

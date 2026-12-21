import test from "node:test";
import assert from "node:assert/strict";
import { addStoreHints, storeHint } from "../../extension/background/store-descriptions.js";

test("Chinese store hints focus on names and remove formatting and media", () => {
  const item = {
    name: "Hollow Knight",
    basic_info: { short_description: "在《空洞骑士》中开始冒险。" },
    full_description_bbcode: "[img]https://example.test/logo.png[/img][b]《空洞骑士》[/b]",
  };
  assert.equal(storeHint(item, item.name), "在《空洞骑士》中开始冒险。");
  assert.equal(storeHint({ name: "Title", full_description_bbcode: "English only" }, "Title"), "");
  assert.equal(storeHint({ name: "中文名" }, "Title"), "中文名");
  const detail = "前言".repeat(160) + "[p]欢迎体验《远方的旅人》[/p]" + "尾声".repeat(200);
  const result = storeHint({ full_description_bbcode: detail }, "Title");
  assert.match(result, /《远方的旅人》/);
  assert.ok(result.length <= 96);
  assert.doesNotMatch(result, /\[p\]/);
});

test("batch store queries send only public IDs and ignore missing or mismatched records", async (t) => {
  const games = Array.from({ length: 51 }, (_, i) => ({ appid: String(i + 1), title: "Local" }));
  const inputs = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    inputs.push({ url, options });
    const row = { id: 2, appid: 2, item_type: 0, success: 1, name: "第二款" };
    return Response.json({ response: { store_items: [
      row, { ...row, id: 1 }, { ...row, id: 3, appid: 3, success: 0 },
    ] } });
  });
  await addStoreHints(games, new AbortController().signal);
  assert.equal(inputs.length, 2);
  const { url, options } = inputs[0];
  assert.equal(options.credentials, "omit");
  const params = JSON.parse(new URL(url).searchParams.get("input_json"));
  assert.equal(params.ids.length, 50);
  assert.deepEqual(params.ids[0], { appid: 1 });
  assert.equal(params.context.language, "schinese");
  assert.ok(params.data_request.include_full_description);
  assert.deepEqual(games.filter((item) => item.steam), [
    { appid: "2", title: "Local", steam: "第二款" },
  ]);
});

test("store failures are optional but cancellation stops translation", async (t) => {
  const games = [{ appid: "1", title: "Local" }];
  t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  await addStoreHints(games, new AbortController().signal);
  assert.equal(games[0].steam, undefined);
  await assert.rejects(addStoreHints(games, AbortSignal.abort()), { name: "AbortError" });
});

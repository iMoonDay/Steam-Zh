import assert from "node:assert/strict";
import test from "node:test";
import { heyboxName, jsonName, shareName } from "../../extension/background/heybox.js";
import {
  resolve,
  defaults,
  exportFile,
  heyboxLibrary,
} from "../../extension/shared/model.js";
import { pendingRows } from "../../extension/background/repository.js";

test("only accept Chinese names from the requested game", () => {
  const data = (name, id = 220) => ({
    status: "ok",
    result: { steam_appid: id, name },
  });
  assert.equal(jsonName(data(" 半条命2 "), "220"), "半条命2");
  assert.equal(jsonName(data("Half-Life 2"), "220"), "");
  assert.equal(jsonName(data("竜の騎士"), "220"), "");
  assert.throws(() => jsonName(data("传送门", 400), "220"), /AppID/);
});
test("share page handles reordered metadata, entities, fallback title and error pages", () => {
  assert.equal(
    shareName(
      '<meta content="游戏 &amp; 朋友 - 小黑盒" property="og:title"><title>其他</title>',
    ),
    "游戏 & 朋友",
  );
  assert.equal(shareName("<title>\n 哈迪斯 — 小黑盒 \n</title>"), "哈迪斯");
  assert.equal(shareName("<title>Half-Life 2 - 小黑盒</title>"), "");
  assert.equal(shareName("<title>游戏不存在</title>"), "");
  assert.throws(() => shareName("<html></html>"));
});
test("JSON first, then HTML only when needed", async (t) => {
  const paths = [];
  let body;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const u = new URL(url);
    paths.push(u.pathname);
    assert.equal(opts.credentials, "omit");
    assert.equal(u.searchParams.get("steam_appid"), "220");
    return u.pathname.includes("share")
      ? new Response("<title>后备译名</title>")
      : body();
  });
  const run = () => heyboxName("220", new AbortController().signal);
  body = () =>
    Response.json({ status: "ok", result: { appid: "220", name: "正确名称" } });
  assert.deepEqual(await run(), { name: "正确名称", via: "json" });
  assert.deepEqual(paths, ["/game/get_game_detail/"]);
  for (const invalid of [
    () => new Response("invalid json"),
    () =>
      Response.json({
        status: "ok",
        result: { appid: "10", name: "其他游戏" },
      }),
    () =>
      Response.json({
        status: "ok",
        result: { appid: "220", name: "English" },
      }),
    () => new Response(null, { status: 404 }),
    () => {
      throw new Error("timeout");
    },
  ]) {
    body = invalid;
    assert.deepEqual(await run(), { name: "后备译名", via: "html" });
    assert.deepEqual(paths.slice(-2), [
      "/game/get_game_detail/",
      "/game/get_game_detail_share/",
    ]);
  }
  const start = paths.length;
  body = () => new Response(null, { status: 429 });
  await assert.rejects(run(), /429/);
  assert.equal(paths.length, start + 1);
});
test("cache precedence, source toggle and export retain provenance", () => {
  const s = {
    settings: {},
    games: {},
    prefs: { ...defaults },
    libs: {
      heybox: { ...heyboxLibrary },
      local: {
        id: "test",
        priority: 0,
        enabled: true,
        entries: { 220: { name: "本地" } },
      },
    },
    rules: {},
    cache: { 220: { name: "官方" } },
    heyboxCache: { 220: { name: "社区", source: "heybox", via: "html" } },
  };
  assert.equal(resolve(s, "220").choice.name, "本地");
  s.libs.heybox.priority = 10;
  assert.equal(resolve(s, "220").choice.name, "社区");
  assert.equal(exportFile(s).entries[220].source, "heybox");
  s.changes = s.heyboxCache;
  s.changes[220].updated_at = new Date().toISOString();
  assert.equal(pendingRows(s, {}, {})[0].source, "heybox");
  s.libs.heybox.enabled = false;
  s.libs.local.enabled = false;
  assert.equal(resolve(s, "220").choice, undefined);
});

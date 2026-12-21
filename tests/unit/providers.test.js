import test from "node:test";
import assert from "node:assert/strict";
import {
  parse3dm,
  parseSteamDB,
  queryProvider,
} from "../../extension/background/providers.js";
import {
  providerLibraries,
  ordered,
  resolve,
  defaults,
} from "../../extension/shared/model.js";
test("game pages exclude ambiguous games, error pages and incorrect IDs", () => {
  const link =
    '<a href="https://www.3dmgame.com/games/hades/">哈迪斯（Hades）</a>';
  assert.equal(parse3dm(link, "Hades"), "哈迪斯");
  assert.equal(parse3dm(link, "Hades II"), "");
  assert.throws(() => parse3dm("你的ip搜索太过频繁", "Hades"), /受限/);
  const html = "<title>哈迪斯 (App 1145360) · SteamDB</title>";
  assert.equal(parseSteamDB(html, "1145360"), "哈迪斯");
  assert.equal(parseSteamDB(html, "220"), "");
  assert.throws(() => parseSteamDB("<title>SteamDB</title>", "220"));
});
test("Steam China checks appid, IGDB selects the mainland localization", async (t) => {
  let response = {
    570: { success: true, data: { steam_appid: 570, name: "刀塔" } },
  };
  t.mock.method(globalThis, "fetch", async () => Response.json(response));
  const read = (key) =>
    queryProvider(
      key,
      "570",
      "Dota 2",
      { key: "fake", clientId: "fake" },
      new AbortController().signal,
    );
  assert.equal((await read("steamChina")).name, "刀塔");
  response[570].data.steam_appid = 999;
  await assert.rejects(read("steamChina"), /AppID/);
  response = [
    {
      uid: "570",
      game: {
        game_localizations: [{ name: "刀塔", region: { name: "China" } }],
      },
    },
  ];
  assert.equal((await read("igdb")).name, "刀塔");
});
test("old Han-title skips do not suppress a fresh automatic lookup", () => {
  const lib = providerLibraries().find((l) => l.id === "mymemory");
  lib.enabled = true;
  const entry = { name: "", skipped: "原名含汉字", until: Date.now() + 60000 };
  const state = {
    libs: [lib], prefs: { ...defaults, skip: false }, rules: {},
    mymemoryCache: { 220: entry },
  };
  assert.equal(resolve(state, "220", "Half-Life 2 试玩版").status, "pending");
  state.prefs.skip = true;
  assert.equal(resolve(state, "220", "Half-Life 2 试玩版").status, "skipped");
  state.prefs.skip = false;
  delete entry.skipped;
  assert.equal(resolve(state, "220", "Half-Life 2 试玩版").status, "missing");
});

test("machine translation is opt in, last, with MyMemory threshold", async (t) => {
  const libs = providerLibraries();
  assert.deepEqual(
    libs.map((l) => l.id),
    ["heybox", "mymemory"],
  );
  assert.deepEqual(
    ordered(libs).map((l) => l.id),
    ["heybox"],
  );
  const machine = libs.find((l) => l.id === "mymemory");
  Object.assign(machine, { enabled: true, priority: 1000 });
  assert.equal(ordered(libs).at(-1).id, "mymemory");
  const state = {
    libs,
    prefs: defaults,
    rules: {},
    heyboxCache: { 220: { name: "人工" } },
    mymemoryCache: { 220: { name: "机翻" } },
  };
  assert.equal(resolve(state, "220").choice.name, "人工");
  state.settings = { libraryOrder: ["mymemory", "heybox"] };
  assert.equal(resolve(state, "220").choice.name, "机翻");
  let response = {
    responseStatus: 200,
    responseData: { translatedText: "星露谷物语", match: 0.85 },
  };
  t.mock.method(globalThis, "fetch", async () => Response.json(response));
  const read = (key, original = "Stardew Valley") =>
    queryProvider(
      key,
      "413150",
      original,
      { key: "fake" },
      new AbortController().signal,
    );
  assert.equal((await read("mymemory")).name, "");
  response.responseData.match = 0.99;
  assert.equal((await read("mymemory")).name, "星露谷物语");
  assert.equal((await read("mymemory", "Stardew Valley 试玩版")).name, "星露谷物语");
  assert.equal((await read("mymemory", "")).skipped, "缺少原名");
  response = { translations: [{ text: "星露谷物语" }] };
  assert.equal((await read("deepl", "星露谷物語")).name, "星露谷物语");
  response = { translatedText: "星露谷物语" };
  assert.equal((await read("libre", "Stardew Valley 试玩版")).name, "星露谷物语");
});

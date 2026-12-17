import test from "node:test";
import assert from "node:assert/strict";
import { defaults, organizationData } from "../../extension/shared/model.js";
import {
  libraryIndex,
  nameMatcher,
  searchKeys,
  normalize,
} from "../../extension/shared/search.js";
test("symbol queries and quoted fragments match the original text", () => {
  assert.equal(nameMatcher(""), null);
  for (const symbol of ["-", "_", "·", " ", "®", "™", "--"]) {
    const match = nameMatcher(symbol);
    assert.ok(match("A" + symbol + "B"));
    assert.ok(!match("AB"));
    assert.ok(!match(undefined));
  }
  for (const query of ['"half-life"', "“half-life”"]) {
    const match = nameMatcher(query);
    assert.ok(match("Half-Life 2"));
    assert.ok(!match("Half Life 2"));
    assert.ok(!match("HalfLife 2"));
  }
  assert.ok(nameMatcher("half-life")("Half Life 2"));
  assert.ok(nameMatcher("btm2")("半条命™ 2"));
  assert.ok(!nameMatcher('"btm2"')("半条命™ 2"));
});
test("Chinese, pinyin, initials, Latin and numeric suffixes", () => {
  const keys = searchKeys(["半条命™2", "Portal 2", "传送门"]);
  for (const v of ["半条命2", "Ban Tiao Ming 2", "BTM2", "portal2", "csm"])
    assert.ok(keys.includes(normalize(v)));
});
test("library index includes unseen subscription entries and personal aliases independently", () => {
  const state = {
    prefs: { ...defaults },
    organization: {
      220: organizationData("220", {
        aliases: ["别名", "别名"],
        sortName: " AAA ",
      }),
    },
    rules: {},
    cache: {},
    games: {},
    libs: {
      one: {
        enabled: true,
        entries: { 620: { name: "传送门2", aliases: ["谜题"] } },
      },
    },
  };
  assert.equal(state.organization[220].aliases.length, 1);
  const { keys, sort } = libraryIndex(state);
  assert.ok(keys[620].includes("csm2"));
  assert.ok(keys[620].includes("谜题"));
  assert.ok(keys[220].includes("别名"));
  assert.equal(sort[220], "AAA");
  assert.equal(sort[620], "传送门2");
  const changed = libraryIndex(state, ["220"]);
  assert.deepEqual(changed.keys, { 220: keys[220] });
  assert.deepEqual(changed.sort, { 220: "AAA" });
  assert.deepEqual(libraryIndex(state, ["123"]), { keys: {}, sort: {} });
  state.prefs.librarySearch = false;
  assert.deepEqual(libraryIndex(state), { keys: {}, sort });
  state.prefs.library = false;
  assert.deepEqual(libraryIndex(state), { keys: {}, sort: {} });
});
test("sort follows the active translation unless overridden", () => {
  const state = {
    prefs: { ...defaults, librarySearch: false },
    organization: { 220: { aliases: ["别名"], sortName: "" } },
    games: { 220: { original: "Half-Life 2" } },
    rules: { 220: { mode: "locked", name: "半条命 2" } },
    libs: {},
  };
  assert.deepEqual(libraryIndex(state).sort, { 220: "半条命 2" });
  state.rules[220].name = "半衰期 2";
  assert.deepEqual(libraryIndex(state).sort, { 220: "半衰期 2" });
  state.organization[220].sortName = "AAA";
  assert.deepEqual(libraryIndex(state).sort, { 220: "AAA" });
  state.organization[220].sortName = "";
  assert.deepEqual(libraryIndex(state).sort, { 220: "半衰期 2" });
  state.prefs.librarySort = false;
  assert.deepEqual(libraryIndex(state).sort, {});
  state.prefs.librarySort = true;
  state.rules[220] = { mode: "original" };
  assert.deepEqual(libraryIndex(state).sort, {});
});

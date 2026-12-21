import test from "node:test";
import assert from "node:assert/strict";
import {
  automaticCandidate,
  exportFile,
  parseFile,
  resolve,
} from "../../extension/shared/model.js";
import { libraryIndex } from "../../extension/shared/search.js";
import {
  commitTitles,
  relatedGames,
  validSmartKey,
} from "../../extension/shared/recommendations.js";

const entry = (name) => ({ name, updated_at: "2026-01-01T00:00:00Z" });
function state(original = "Portal 2 Demo") {
  return {
    games: { 1: { original: "Portal™ 2" }, 9: { original } },
    rules: {},
    organization: {},
    changes: {},
    prefs: { library: true, librarySearch: true, librarySort: true },
    libs: {
      a: {
        id: "a",
        name: "甲",
        enabled: true,
        priority: 2,
        entries: { 1: entry("传送门2") },
      },
      b: {
        id: "b",
        name: "乙",
        enabled: true,
        priority: 1,
        entries: { 1: entry("传送门二") },
      },
    },
  };
}
const row = (s) => resolve(s, "9", s.games[9].original);
const smart = (smartKey) => ({ mode: "source", library: "smart", smartKey });

test("known suffixes match whole titles and preserve series numbers", () => {
  for (const [suffix, translated] of [
    [" - DEMO", "试玩版"],
    ["（Ｄｅｍｏ）", "试玩版"],
    ["试玩版", "试玩版"],
    [" Playtest", "测试版"],
    [" (Closed Beta)", "封闭测试版"],
    [" Open Beta", "公开测试版"],
    [" Original Soundtrack", "原声带"],
    [" - OST", "原声带"],
    [": Prologue", "序章"],
    [" Dedicated Server", "专用服务器"],
    [" Level Editor", "关卡编辑器"],
    [" Map Editor", "地图编辑器"],
    [" Editor", "编辑器"],
  ]) {
    const result = row(state("PORTAL®   2" + suffix));
    assert.deepEqual(
      result.candidates.map((c) => c.name),
      ["传送门2 " + translated],
    );
    assert.equal(result.choice, undefined);
    assert.equal(result.status, "pending");
    assert.equal(automaticCandidate(result.candidates), undefined);
  }
  for (const text of [
    "Portal Demo",
    "Portal 21 Demo",
    "Portal 2Demo",
    "Portal 2 Demo Quest",
    "Portal 2: Secret DLC",
  ])
    assert.deepEqual(row(state(text)).candidates, []);
});

test("fixed phrases and stacked suffixes preserve the base and their order", () => {
  for (const [suffix, name] of [
    ["Multiplayer Demo", "多人试玩版"],
    ["VR Demo", "VR版 试玩版"],
    ["Prologue Demo", "序章 试玩版"],
    ["Deluxe Edition Soundtrack", "豪华版 原声带"],
    ["Original Soundtrack Vol. 2", "原声带 第2卷"],
    ["Chapter II Demo", "第2章 试玩版"],
    ["VR Dedicated Server", "VR版 专用服务器"],
    ["Remastered Playtest", "高清复刻版 测试版"],
    ["Public Test Server", "公共测试服"],
    ["Art Book & Soundtrack", "美术设定集与原声带"],
    ["Soundtrack & Artbook", "原声带与美术设定集"],
    ["Director’s Cut", "导演剪辑版"],
    ["Mod SDK", "模组开发工具包"],
    ["4K Texture Pack", "4K材质包"],
    ["Deluxe Edition Upgrade", "豪华版升级包"],
    ["Network Test", "网络测试版"],
    ["The Complete Season", "完整季"],
    ["Co-op", "合作模式"],
    ["Digital Deluxe Edition - Chapter Two (Demo)", "数字豪华版 第2章 试玩版"],
  ]) {
    const s = state("Example Game " + suffix);
    s.games[1] = { original: "Example Game" };
    s.libs.a.entries[1] = entry("示例游戏");
    const { candidates, choice } = row(s);
    assert.equal(choice, undefined);
    assert.equal(candidates.length, 1, suffix);
    const [candidate] = candidates;
    assert.equal(candidate.name, "示例游戏 " + name, suffix);
    assert.equal(candidate.baseOriginal, "Example Game");
    assert.equal(candidate.relevance, 100);
    assert.ok(validSmartKey(candidate.smartKey));
    s.rules[9] = smart(candidate.smartKey);
    assert.deepEqual(row(s).choice, candidate);
  }
});

test("numbered suffixes canonicalize numbering separately from series numbers", () => {
  for (const [suffix, name] of [
    ["Chapter 0", "第0章"],
    ["Episode 02", "第2集"],
    ["Act IV", "第4幕"],
    ["Part Three", "第3部"],
    ["Volume X", "第10卷"],
    ["Vol. 2", "第2卷"],
    ["Season Twenty-One", "第21季"],
    ["Book XXIV", "第24册"],
    ["Year 1 Pass", "第1年通行证"],
    ["OST Vol. II", "原声带 第2卷"],
  ]) {
    const [candidate] = row(state("Portal 2 " + suffix)).candidates;
    assert.equal(candidate.name, "传送门2 " + name);
    assert.ok(validSmartKey(candidate.smartKey));
  }
  for (const n of ["Two", "II", "2", "Ⅱ"])
    assert.equal(
      row(state("Portal 2 Chapter " + n)).candidates[0].smartKey,
      "1:chapter.2",
    );
  for (const suffix of ["Chapter IIV", "Chapter", "Year 1", "Act -1"])
    assert.deepEqual(row(state("Portal 2 " + suffix)).candidates, []);
  for (const key of [
    "1:volume",
    "1:demo.2",
    "1:demo+",
    "1:chapter.-2",
    "1:unknown+demo",
  ])
    assert.equal(validSmartKey(key), false);
});

test("ambiguous single words require a matching base title", () => {
  for (const suffix of ["Server", "Online", "Classic", "Survival"]) {
    const s = state("Portal 2 " + suffix);
    s.games[2] = { original: "Portal 2: Reloaded" };
    s.libs.a.entries[2] = entry("传送门二");
    assert.deepEqual(
      row(s).candidates.map((c) => c.baseOriginal),
      ["Portal™ 2"],
    );
  }
  const s = state("Portal 2 Closed Beta");
  s.rules[9] = smart("1:beta");
  assert.equal(row(s).choice.name, "传送门2 封闭测试版");
});

test("word relevance ranks title variants independently of word order", () => {
  const s = state("Wild Hunt 3 Demo");
  s.games[1] = { original: "The Witcher III: Wild Hunt" };
  s.games[2] = { original: "其他", englishName: "Hunt of the Wild 3" };
  s.games[3] = { original: "Wild Hunt 3" };
  s.games[4] = { original: "Wild Hunt 3 Remastered Edition" };
  s.games[5] = { original: "Wild Hunt 3 OST" };
  s.games[6] = { original: "The Witcher IV: Wild Hunt" };
  s.games[7] = { original: "Hunter Wild 3" };
  s.games[8] = { original: "Wild Hunt 3 Extra" };
  for (const id of Object.keys(s.games)) {
    if (id !== "9") s.libs.a.entries[id] = entry(id === "8" ? "1" : id);
  }
  const scores = () => row(s).candidates.map((c) => [c.smartKey, c.relevance]);
  assert.deepEqual(scores(), [
    ["3:demo", 100],
    ["2:demo", 100],
    ["1:demo", 91],
    ["4:demo", 83],
  ]);
  assert.equal(row(s).choice, undefined);
  assert.equal(row(s).candidates[1].baseOriginal, "其他");
  s.rules[9] = smart("4:demo");
  assert.equal(row(s).choice.relevance, 83);
  assert.deepEqual(scores()[0], ["4:demo", 83]);
});

test("threshold excludes 60 percent and weak matches", () => {
  const short = state("ARK Dedicated Server");
  short.games[1] = { original: "ARK: Survival Evolved" };
  assert.equal(row(short).candidates[0].relevance, 71);
  const s = state("Red Moon Rising Deep Forest Playtest");
  s.games[1] = { original: "Red Moon Rising Blue Ocean" };
  s.games[2] = { original: "Red Moon Rising Night" };
  s.libs.a.entries[2] = entry("夜");
  assert.deepEqual(
    row(s).candidates.map((c) => c.relevance),
    [63],
  );
  for (const [title, base] of [
    ["The Game Demo", "The Game Online"],
    ["Sea Demo", "Sea of Stars"],
    ["Portal 2 Demo", "Portal 2 Playtest"],
    ["Red Moon Demo", "Red Mountain"],
  ]) {
    const weak = state(title);
    weak.games[1] = { original: base };
    assert.deepEqual(row(weak).candidates, []);
  }
});

test("a fuzzy dependency follows title changes in the reverse index", () => {
  const s = state("Hollow Knight Soundtrack");
  s.games[1] = { original: "Hollow Knight: Silksong" };
  s.rules[9] = smart("1:soundtrack");
  s.libs.a.entries[1] = entry("空洞骑士：丝之歌");
  assert.equal(row(s).choice.name, "空洞骑士：丝之歌 原声带");
  const affected = new Set();
  relatedGames(s.games, ["1"], affected);
  assert.ok(affected.has("9"));
  const pending = Object.assign(Object.create(s.games), {
    1: { original: "Different Title" },
  });
  assert.equal(row({ ...s, games: pending }).choice, undefined);
  commitTitles(s.games, pending);
  s.games[1] = pending[1];
  assert.equal(row(s).choice, undefined);
});

test("matches alternate English names and multiple rules in deterministic order", () => {
  const s = state("Portal 2 Level Editor");
  s.games[9].englishName = "Alternate Editor";
  s.games[2] = { original: "Portal 2 Level" };
  s.games[3] = { original: "其他", englishName: "Alternate" };
  s.games[4] = { original: "Portal 2", appType: 1 };
  s.games[5] = { original: "Portal 2", appType: 1 };
  Object.assign(s.libs.a.entries, {
    2: entry("关卡"),
    3: entry("其他"),
    4: entry("门"),
    5: entry("门"),
  });
  const keys = () => row(s).candidates.map((c) => c.smartKey);
  assert.deepEqual(keys(), ["4:level", "1:level", "2:editor", "3:editor"]);
  s.rules[9] = smart("5:level");
  assert.deepEqual(keys(), ["5:level", "1:level", "2:editor", "3:editor"]);
  s.libs.a.entries[5] = entry("门二");
  assert.equal(row(s).choice.name, "门二 关卡编辑器");
  assert.equal(libraryIndex(s).sort[9], row(s).choice.name);
  assert.equal(parseFile(exportFile(s))[9].name, row(s).choice.name);
  assert.deepEqual(exportFile(s, undefined, true).entries, {});
});

test("only the effective base is used and unavailable keys never switch to a sibling", () => {
  const s = state();
  s.games[2] = { original: "Portal 2" };
  s.libs.a.entries[2] = entry("另一款");
  s.rules[9] = smart("1:demo");
  s.rules[1] = { mode: "source", library: "b" };
  assert.equal(row(s).choice.name, "传送门二 试玩版");
  s.libs.b.enabled = false;
  assert.equal(row(s).choice.name, "传送门2 试玩版");
  s.rules[1] = { mode: "locked", name: "锁定" };
  assert.equal(row(s).choice.name, "锁定 试玩版");
  for (const rule of [{ mode: "original" }, smart("2:demo")]) {
    s.rules[1] = rule;
    assert.equal(row(s).choice, undefined);
    assert.equal(row(s).candidates.length, 1);
  }
  s.libs.a.entries[9] = entry("普通来源");
  assert.equal(row(s).choice.library, "a");
  assert.equal(row(s).preferred, "smart");
  delete s.rules[1];
  assert.equal(row(s).choice.library, "smart");
  s.games[9].englishName = "Portal 2 Demo Demo";
  assert.ok(!row(s).candidates.some((c) => c.smartKey === "9:demo"));
});

test("pending titles and deletions do not affect the index before commit", () => {
  const s = state();
  s.rules[9] = smart("1:demo");
  assert.ok(row(s).choice);
  const next = Object.assign(Object.create(s.games), {
    1: null,
    3: { original: "Portal 2" },
  });
  assert.equal(row({ ...s, games: next }).choice, undefined);
  const ids = new Set();
  relatedGames(s.games, ["1"], ids);
  relatedGames(next, ["3"], ids);
  assert.deepEqual([...ids], ["9"]);
  assert.ok(row(s).choice);
  commitTitles(s.games, next);
  delete s.games[1];
  s.games[3] = next[3];
  s.libs.a.entries[3] = entry("另一个");
  assert.equal(row(s).candidates[0].smartKey, "3:demo");
  assert.equal(row(s).choice, undefined);
});

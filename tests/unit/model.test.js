import test from "node:test";
import assert from "node:assert/strict";
import {
  resolve,
  defaults,
  heyboxLibrary,
  parseFile,
  parseSteamBuff,
  exportFile,
  exportLibrary,
  now,
  repositoryURL,
} from "../../extension/shared/model.js";
const item = (name) => ({
  name,
  locked: false,
  updated_at: now(),
  source: "demo",
});
test("Steam Buff v2 imports sort names, Chinese originals and mnemonic aliases", () => {
  const file = {
    type: "steam-buff-names",
    version: 2,
    mode: "steam-sort",
    items: [
      {
        appid: 690640,
        name: "Trine 4",
        native_sort_name: " 三位一体4 ",
        mnemonic: "trine4",
      },
      { appid: 1426210, name: "双人成行", native_sort_name: "" },
      { appid: 404790, name: "Godot Engine", native_sort_name: " " },
      { appid: 3241660, name: "R.E.P.O.", native_sort_name: "REPO" },
    ],
  };
  const entries = parseSteamBuff(file);
  assert.equal(entries[690640].name, "三位一体4");
  assert.equal(entries[690640].locked, false);
  assert.deepEqual(entries[690640].aliases, ["trine4"]);
  assert.equal(entries[1426210].name, "双人成行");
  assert.equal(entries[3241660].name, "REPO");
  assert.equal(entries[404790], undefined);
  assert.throws(() => parseFile(file));
  for (const patch of [
    { version: 1 },
    { mode: "other" },
    { items: [] },
    { items: [...file.items, file.items[2]] },
    { items: [...file.items, { appid: 0, name: "名称" }] },
    {
      items: [...file.items, { appid: 123, name: "名称", native_sort_name: 3 }],
    },
  ])
    assert.throws(() => parseSteamBuff({ ...file, ...patch }));
});
const init = () => ({
  prefs: { ...defaults },
  libs: {
    heybox: { ...heyboxLibrary },
    a: { id: "a", enabled: true, priority: 10, entries: { 220: item("甲") } },
    b: { id: "b", enabled: true, priority: 20, entries: { 220: item("乙") } },
  },
  rules: {},
  changes: {},
  heyboxCache: { 220: { ...item("丙"), source: "heybox" } },
});
test("single library export ignores rules, priority and remote locks", () => {
  const s = init();
  s.rules[220] = { mode: "original" };
  const entry = { ...item("甲"), aliases: ["A"], confidence: 0.8 };
  s.libs.a = {
    id: "a",
    name: "远程库",
    platform: "github",
    enabled: false,
    entries: { 220: { ...entry, locked: true } },
  };
  const file = exportLibrary(s, "a");
  assert.equal(file.libraryName, "远程库");
  assert.deepEqual(parseFile(file), { 220: entry });
  assert.equal(s.libs.a.entries[220].locked, true);
  assert.throws(() => exportLibrary(s, "missing"), /不存在/);
});

test("single source export isolates caches and drops lookup metadata", () => {
  const s = init();
  s.libs.other = { ...s.libs.heybox, id: "other" };
  s.heyboxCache["other:220"] = { ...item("丁"), until: 123 };
  s.heyboxCache["other:400"] = { error: "failed" };
  const file = exportLibrary(s, "other");
  assert.deepEqual(Object.keys(file.entries), ["220"]);
  assert.equal(parseFile(file)[220].name, "丁");
  assert.ok(!("until" in file.entries[220]));
  delete s.heyboxCache["other:220"];
  assert.throws(() => exportLibrary(s, "other"), /没有可导出/);
});

test("per-game source follows title edits and falls back while unavailable", () => {
  const s = init();
  s.rules[220] = { mode: "source", library: "a" };
  assert.equal(resolve(s, "220").choice.library, "a");
  s.libs.a.entries[220].name = "新译名";
  assert.equal(exportFile(s).entries[220].name, "新译名");
  s.libs.a.enabled = false;
  assert.equal(resolve(s, "220").choice.library, "b");
  s.libs.a.enabled = true;
  assert.equal(resolve(s, "220").choice.library, "a");
  delete s.libs.a.entries[220];
  assert.equal(resolve(s, "220").choice.library, "b");
});
test("identical titles retain distinct libraries and the selected source", () => {
  const s = init();
  s.heyboxCache[220].name = "甲";
  s.rules[220] = { mode: "source", library: "heybox" };
  const row = resolve(s, "220");
  assert.deepEqual(
    row.candidates.map((c) => c.library),
    ["b", "a", "heybox"],
  );
  assert.equal(row.choice.name, "甲");
  assert.equal(row.choice.library, "heybox");
  assert.equal(row.preferred, "heybox");
  assert.equal(s.rules[220].library, "heybox");
  s.settings = { libraryOrder: ["heybox", "a", "b"] };
  assert.deepEqual(
    resolve(s, "220").candidates.map((c) => c.library),
    ["heybox", "a", "b"],
  );
  s.libs.heybox.enabled = false;
  assert.deepEqual(
    resolve(s, "220").candidates.map((c) => c.library),
    ["a", "b"],
  );
  s.libs.b.entries[220].name = "甲";
  assert.equal(resolve(s, "220").candidates.length, 2);
});
test("only an explicit selection uses the manual entry", () => {
  const s = init();
  s.libs.manual = { id: "manual", enabled: true, entries: { 220: item("乙") } };
  assert.equal(resolve(s, "220").choice.library, "b");
  s.rules[220] = { mode: "source", library: "missing" };
  assert.equal(resolve(s, "220").choice.library, "b");
  s.libs = { manual: s.libs.manual };
  delete s.rules[220];
  assert.equal(resolve(s, "220").status, "pending");
  assert.equal(exportFile(s).entries[220], undefined);
  s.prefs.skip = true;
  assert.equal(resolve(s, "220", "原名").status, "skipped");
  s.rules[220] = { mode: "source", library: "manual" };
  assert.equal(resolve(s, "220", "原名").choice.library, "manual");
  assert.equal(exportFile(s).entries[220].name, "乙");
});
test("priority, removal, offline and fallback", () => {
  const s = init();
  s.prefs.offline = true;
  assert.equal(resolve(s, "220").choice.name, "乙");
  s.libs.b.enabled = false;
  assert.equal(resolve(s, "220").choice.name, "甲");
  delete s.libs.a.entries[220];
  assert.equal(resolve(s, "220").choice.name, "丙");
  s.libs.heybox.enabled = false;
  assert.equal(resolve(s, "220").status, "pending");
});
test("locked snapshot overrides skip and excludes private fields from export", () => {
  const s = init();
  assert.equal(s.prefs.skip, false);
  assert.equal(resolve(s, "220", "原名").choice.name, "乙");
  s.prefs.skip = true;
  assert.equal(resolve(s, "220", "原名").status, "skipped");
  s.rules[220] = {
    mode: "locked",
    name: "自选",
    updated_at: now(),
    aliases: ["私人"],
  };
  const row = resolve(s, "220", "原名");
  assert.equal(row.choice.name, "自选");
  assert.equal(row.candidates.length, 3);
  const parsed = parseFile(exportFile(s));
  assert.equal(parsed[220].locked, true);
  assert.equal(parsed[220].aliases, undefined);
  s.rules[220] = { mode: "original" };
  assert.equal(resolve(s, "220").status, null);
  assert.deepEqual(exportFile(s).entries, {});
});
test("reject invalid file before committing any entries", () => {
  const file = exportFile(init());
  delete file.locale;
  assert.equal(parseFile(file)[220].name, "乙");
  for (const patch of [
    { version: 3 },
    { locale: "ja" },
    { entries: { ...file.entries, foo: item("x") } },
    { entries: { 220: item(" ") } },
  ]) {
    assert.throws(() => parseFile({ ...file, ...patch }));
  }
});
test("repository URLs only accept fixed hosts and valid paths", () => {
  const base = {
    repository: "a/b",
    branch: "main",
    path: "zh/names.json",
    platform: "github",
  };
  assert.equal(
    repositoryURL(base),
    "https://raw.githubusercontent.com/a/b/main/zh/names.json",
  );
  assert.equal(
    repositoryURL({ ...base, platform: "gitee" }),
    "https://gitee.com/a/b/raw/main/zh/names.json",
  );
  assert.throws(() => repositoryURL({ ...base, path: "../secret" }));
});
import { statistics } from "../../extension/shared/model.js";
test("statistics count unique eligible games and handle empty totals", () => {
  const hit = { id: "1", choice: { label: "库" } };
  const stats = statistics([
    hit,
    hit,
    { id: "2", status: "pending" },
    { id: "3", status: "skipped" },
    { id: "4", mode: "original" },
  ]);
  assert.deepEqual(stats, {
    recognized: 4,
    total: 2,
    translated: 1,
    rate: "50%",
    sources: [["库", 1]],
  });
  assert.equal(statistics([]).rate, "暂无数据");
});

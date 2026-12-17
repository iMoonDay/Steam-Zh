import test from "node:test";
import assert from "node:assert/strict";
import {
  configuredGameLinks,
  gameLinks,
  validateGameLinks,
} from "../../extension/shared/game-links.js";

function links(row) {
  const items = gameLinks(row).flatMap(([, , entries]) => entries);
  return new Map(items.map(([name, url]) => [name, new URL(url)]));
}

test("Related links use the selected game's AppID and encoded titles", () => {
  const original = "Rock & Roll #2 + DLC";
  const name = "摇滚 & 乐？#2";
  const list = links({ id: "570", original, choice: { name } });
  assert.equal(list.size, 25);
  for (const url of list.values()) {
    assert.equal(url.protocol, "https:");
    assert.equal(url.hash, "");
  }
  assert.equal(
    list.get("Steam 商店").href,
    "https://store.steampowered.com/app/570/",
  );
  assert.equal(
    list.get("小黑盒").href,
    "https://api.xiaoheihe.cn/game/get_game_detail_share/?steam_appid=570",
  );
  assert.equal(list.get("PCGamingWiki").searchParams.get("appid"), "570");
  assert.equal(list.get("3DM").searchParams.get("keyword"), original);
  assert.equal(
    list.get("游侠网").href,
    "https://so.ali213.net/s/c?keyword=" + encodeURIComponent(original),
  );
  assert.equal(list.get("中文维基百科").searchParams.get("search"), original);
  assert.equal(list.get("Google").searchParams.get("q"), original);
  assert.equal(
    list.get("Fandom").searchParams.get("q"),
    "site:fandom.com " + original,
  );
});

test("All default searches show the original title before the translation", () => {
  const row = { id: "570", original: "A & B", choice: { name: "甲#乙" } };
  validateGameLinks(configuredGameLinks());
  const entries = gameLinks(row).flatMap(([, , items]) => items);
  const searches = entries.filter(([, , formats]) => formats);
  assert.equal(searches.length, 13);
  for (const [site, url, formats] of searches) {
    assert.deepEqual(
      formats.map(([name]) => name),
      [row.original, row.choice.name],
      site,
    );
    assert.equal(url, formats[0][1]);
    for (const [name, target] of formats) {
      assert.ok(target.endsWith(encodeURIComponent(name)), site);
    }
  }
});

test("Matching titles only collapse identical menu choices", () => {
  const row = { id: "570", original: "Dota 2" };
  const entries = gameLinks(row).flatMap(([, , items]) => items);
  assert.equal(
    entries.some(([, , formats]) => formats),
    false,
  );
  const formats = [
    { name: "{original}", url: "https://example.org/{original}" },
    { name: "{name}", url: "https://example.com/{name}" },
  ];
  const groups = [{ name: "资料", links: [{ name: "搜索", formats }] }];
  assert.equal(gameLinks(row, groups)[0][2][0][2].length, 2);
});

test("Only the old default Heybox link is updated in saved lists", () => {
  const old = { name: "小黑盒", url: "https://www.xiaoheihe.cn/app/{appid}" };
  const custom = { name: "小黑盒", url: "https://example.com/{appid}" };
  const groups = configuredGameLinks([{ name: "资料", links: [custom, old] }]);
  assert.deepEqual(gameLinks({ id: "105600" }, groups)[0][2], [
    ["小黑盒", "https://example.com/105600"],
    [
      "小黑盒",
      "https://api.xiaoheihe.cn/game/get_game_detail_share/?steam_appid=105600",
    ],
  ]);
  assert.deepEqual(configuredGameLinks([]), []);
});

test("Related searches use the available title or Steam AppID", () => {
  const id = "220";
  assert.equal(
    links({ id, original: "Portal" }).get("百度").searchParams.get("wd"),
    "Portal",
  );
  assert.equal(
    links({ id, choice: { name: "传送门" } })
      .get("Google")
      .searchParams.get("q"),
    "传送门",
  );
  assert.equal(
    links({ id }).get("必应").searchParams.get("q"),
    "Steam AppID 220",
  );
});

test("Named formats keep their order and use the first URL by default", () => {
  const formats = [
    { name: "译名", url: "https://example.org/{appid}?q={name}" },
    { name: "原名", url: "https://example.org/?q={original}" },
    {
      name: "{appid} · {original} {name}",
      url: "https://example.com/?q={original}%20{name}",
    },
  ];
  const groups = [{ name: "资料", links: [{ name: "搜索", formats }] }];
  validateGameLinks(groups);
  const row = { id: "12", original: "A&B", choice: { name: "甲#乙" } };
  const [label, url, items] = gameLinks(row, groups)[0][2][0];
  assert.equal(label, "搜索");
  assert.equal(url, items[0][1]);
  assert.equal(new URL(url).pathname, "/12");
  assert.deepEqual(
    items.map(([name, link]) => [name, new URL(link).searchParams.get("q")]),
    [
      ["译名", "甲#乙"],
      ["原名", "A&B"],
      ["12 · A&B 甲#乙", "A&B 甲#乙"],
    ],
  );
});

test("Every format needs a name and a valid address", () => {
  const valid = { name: "原名", url: "https://example.org/?q={original}" };
  const validate = (formats) =>
    validateGameLinks([{ name: "资料", links: [{ name: "搜索", formats }] }]);
  for (const bad of [null, {}, [], [valid]]) {
    assert.throws(() => validate(bad), /链接格式无效/);
  }
  assert.throws(() => validate([valid, { ...valid, name: " " }]), /格式名称/);
  assert.throws(
    () => validate([valid, { ...valid, name: "{unknown}" }]),
    /格式名称.*未知占位符/,
  );
  assert.throws(
    () => validate([valid, { name: "译名", url: "file:///tmp" }]),
    /译名.*HTTP/,
  );
  assert.throws(
    () => validate([valid, { name: "译名", url: "https://example.org/{bad}" }]),
    /译名.*未知占位符/,
  );
});

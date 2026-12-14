import test from "node:test";
import assert from "node:assert/strict";
import { configuredGameLinks, gameLinks } from "../extension/game-links.js";

function links(row) {
  const items = gameLinks(row).flatMap(([, , entries]) => entries);
  return new Map(items.map(([name, url]) => [name, new URL(url)]));
}

test("Related links use the selected game's AppID and encoded titles", () => {
  const original = "Rock & Roll #2 + DLC";
  const name = "摇滚 & 乐？#2";
  const list = links({ id: "570", original, choice: { name } });
  assert.equal(list.size, 24);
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
  assert.equal(list.get("3DM").searchParams.get("keyword"), name);
  assert.equal(list.get("中文维基百科").searchParams.get("search"), name);
  assert.equal(list.get("Google").searchParams.get("q"), original);
  assert.equal(
    list.get("Fandom").searchParams.get("q"),
    "site:fandom.com " + original,
  );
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

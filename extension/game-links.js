import { check } from "./model.js";

const heyboxUrl =
  "https://api.xiaoheihe.cn/game/get_game_detail_share/?steam_appid={appid}";

export const defaultGameLinks = [
  {
    name: "Steam",
    links: [
      {
        name: "Steam 商店",
        url: "https://store.steampowered.com/app/{appid}/",
      },
      { name: "社区中心", url: "https://steamcommunity.com/app/{appid}/" },
      {
        name: "社区指南",
        url: "https://steamcommunity.com/app/{appid}/guides/",
      },
      {
        name: "讨论区",
        url: "https://steamcommunity.com/app/{appid}/discussions/",
      },
      {
        name: "创意工坊",
        url: "https://steamcommunity.com/workshop/browse/?appid={appid}",
      },
      {
        name: "全球成就",
        url: "https://steamcommunity.com/stats/{appid}/achievements/",
      },
      {
        name: "玩家评测",
        url: "https://steamcommunity.com/app/{appid}/reviews/",
      },
      {
        name: "更新公告",
        url: "https://store.steampowered.com/news/app/{appid}",
      },
      { name: "SteamDB", url: "https://steamdb.info/app/{appid}/" },
      { name: "Steam Charts", url: "https://steamcharts.com/app/{appid}" },
    ],
  },
  {
    name: "游戏资料",
    links: [
      { name: "小黑盒", url: heyboxUrl },
      { name: "3DM", url: "https://so.3dmgame.com/?keyword={name}" },
      { name: "游民星空", url: "https://so.gamersky.com/?s={name}" },
      {
        name: "哔哩哔哩",
        url: "https://search.bilibili.com/all?keyword={name}",
      },
    ],
  },
  {
    name: "Wiki 与百科",
    links: [
      {
        name: "PCGamingWiki",
        url: "https://www.pcgamingwiki.com/api/appid.php?appid={appid}",
      },
      {
        name: "百度百科",
        url: "https://baike.baidu.com/search/word?word={name}",
      },
      {
        name: "中文维基百科",
        url: "https://zh.wikipedia.org/wiki/Special:Search?search={name}",
      },
      {
        name: "英文维基百科",
        url: "https://en.wikipedia.org/wiki/Special:Search?search={original}",
      },
      {
        name: "wiki.gg",
        url: "https://www.bing.com/search?q=site%3Awiki.gg%20{original}",
      },
      {
        name: "Fandom",
        url: "https://www.bing.com/search?q=site%3Afandom.com%20{original}",
      },
    ],
  },
  {
    name: "搜索引擎",
    links: [
      { name: "百度", url: "https://www.baidu.com/s?wd={name}" },
      { name: "必应", url: "https://www.bing.com/search?q={name}" },
      { name: "Google", url: "https://www.google.com/search?q={original}" },
      { name: "DuckDuckGo", url: "https://duckduckgo.com/?q={original}" },
    ],
  },
];

const symbols = new Map([
  ["Steam", "gamepad-2"],
  ["游戏资料", "library-big"],
  ["Wiki 与百科", "book-open"],
  ["搜索引擎", "search"],
]);

export function configuredGameLinks(groups) {
  if (!groups) return defaultGameLinks;
  return groups.map((group) => ({
    ...group,
    links: group.links.map((link) =>
      link.name === "小黑盒" &&
      link.url === "https://www.xiaoheihe.cn/app/{appid}"
        ? { ...link, url: heyboxUrl }
        : link,
    ),
  }));
}

export function validateGameLinks(groups) {
  check(Array.isArray(groups), "相关链接格式无效");
  const hasName = (item) => typeof item?.name === "string" && item.name.trim();
  for (const group of groups) {
    check(hasName(group) && Array.isArray(group.links), "相关链接分组无效");
    for (const link of group.links) {
      check(
        hasName(link) && typeof link.url === "string",
        "请填写链接名称和地址",
      );
      const url = URL.parse(link.url);
      check(
        url &&
          ["https:", "http:"].includes(url.protocol) &&
          !url.username &&
          !url.password &&
          !/[{}]/.test(url.host),
        `“${link.name}”需要有效的 HTTP 或 HTTPS 地址`,
      );
      check(
        !/[{}]/.test(link.url.replaceAll(/\{(appid|name|original)\}/g, "")),
        `“${link.name}”含有未知占位符`,
      );
    }
  }
}

export function gameLinks({ id, original, choice }, groups = defaultGameLinks) {
  const name = original || choice?.name || `Steam AppID ${id}`;
  const values = {
    appid: id,
    original: encodeURIComponent(name),
    name: encodeURIComponent(choice?.name || name),
  };
  return groups
    .filter((group) => group.links.length)
    .map((group) => [
      group.name,
      symbols.get(group.name) || "globe",
      group.links.map((link) => [
        link.name,
        link.url.replace(/\{(appid|name|original)\}/g, (_, key) => values[key]),
      ]),
    ]);
}

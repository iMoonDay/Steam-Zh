import { check } from "./model.js";

const heyboxUrl =
  "https://api.xiaoheihe.cn/game/get_game_detail_share/?steam_appid={appid}";

const placeholder = /\{(appid|name|original)\}/g;

export function titleFormats(url) {
  if (url.includes("{original}") === url.includes("{name}")) return;
  return [
    { name: "{original}", url: url.replaceAll("{name}", "{original}") },
    { name: "{name}", url: url.replaceAll("{original}", "{name}") },
  ];
}

function searchLink(name, url) {
  return { name, formats: titleFormats(url) };
}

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
      searchLink("3DM", "https://so.3dmgame.com/?keyword={name}"),
      searchLink("游民星空", "https://so.gamersky.com/?s={name}"),
      searchLink("游侠网", "https://so.ali213.net/s/c?keyword={name}"),
      searchLink("哔哩哔哩", "https://search.bilibili.com/all?keyword={name}"),
    ],
  },
  {
    name: "Wiki 与百科",
    links: [
      {
        name: "PCGamingWiki",
        url: "https://www.pcgamingwiki.com/api/appid.php?appid={appid}",
      },
      searchLink("百度百科", "https://baike.baidu.com/search/word?word={name}"),
      searchLink(
        "中文维基百科",
        "https://zh.wikipedia.org/wiki/Special:Search?search={name}",
      ),
      searchLink(
        "英文维基百科",
        "https://en.wikipedia.org/wiki/Special:Search?search={original}",
      ),
      searchLink(
        "wiki.gg",
        "https://www.bing.com/search?q=site%3Awiki.gg%20{original}",
      ),
      searchLink(
        "Fandom",
        "https://www.bing.com/search?q=site%3Afandom.com%20{original}",
      ),
    ],
  },
  {
    name: "搜索引擎",
    links: [
      searchLink("百度", "https://www.baidu.com/s?wd={name}"),
      searchLink("必应", "https://www.bing.com/search?q={name}"),
      searchLink("Google", "https://www.google.com/search?q={original}"),
      searchLink("DuckDuckGo", "https://duckduckgo.com/?q={original}"),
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

function validatePlaceholders(template, label) {
  check(
    !/[{}]/.test(template.replaceAll(placeholder, "")),
    `“${label}”含有未知占位符`,
  );
}

function validateAddress(address, label) {
  const url = typeof address === "string" && URL.parse(address);
  check(
    url &&
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !/[{}]/.test(url.host),
    `“${label}”需要有效的 HTTP 或 HTTPS 地址`,
  );
  validatePlaceholders(address, label);
}

export function validateGameLinks(groups) {
  check(Array.isArray(groups), "相关链接格式无效");
  const hasName = (item) => typeof item?.name === "string" && item.name.trim();
  for (const group of groups) {
    check(hasName(group) && Array.isArray(group.links), "相关链接分组无效");
    for (const link of group.links) {
      check(hasName(link), "请填写链接名称");
      if (link.formats === undefined) {
        validateAddress(link.url, link.name);
        continue;
      }
      check(
        link.url === undefined &&
          Array.isArray(link.formats) &&
          link.formats.length >= 2,
        `“${link.name}”的链接格式无效`,
      );
      for (const format of link.formats) {
        check(hasName(format), `请填写“${link.name}”的格式名称`);
        validatePlaceholders(
          format.name,
          `${link.name} › 格式名称「${format.name}」`,
        );
        validateAddress(format.url, `${link.name} › ${format.name}`);
      }
    }
  }
}

export function gameLinks({ id, original, choice }, groups = defaultGameLinks) {
  const name = original || choice?.name || `Steam AppID ${id}`;
  const values = { appid: id, original: name, name: choice?.name || name };
  const encoded = {
    appid: id,
    original: encodeURIComponent(values.original),
    name: encodeURIComponent(values.name),
  };
  const resolve = (template, fields) =>
    template.replace(placeholder, (_, key) => fields[key]);
  return groups
    .filter((group) => group.links.length)
    .map((group) => [
      group.name,
      symbols.get(group.name) || "globe",
      group.links.map((link) => {
        if (!link.formats) return [link.name, resolve(link.url, encoded)];
        const formats = link.formats.map(({ name, url }) => [
          resolve(name, values),
          resolve(url, encoded),
        ]);
        const [label, url] = formats[0];
        if (formats.every(([text, target]) => text === label && target === url))
          return [link.name, url];
        return [link.name, url, formats];
      }),
    ]);
}

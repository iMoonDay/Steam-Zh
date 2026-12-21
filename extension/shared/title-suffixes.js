// IDs are persisted with the base AppID. Keep the original IDs when
// refining the wording of an existing match (e.g. open/closed beta).
const phrases = [
  // Demos and testing
  [
    "demo",
    "试玩版",
    "demo|playable demo|demo version|trial version|trial|free demo|game demo|steam demo|体验版",
  ],
  ["techDemo", "技术演示版", "technical demo|tech demo"],
  ["multiDemo", "多人试玩版", "multiplayer demo"],
  ["singleDemo", "单人试玩版", "singleplayer demo|single player demo"],
  ["freeTrial", "免费试玩版", "free trial"],
  ["alpha", "Alpha 测试版", "alpha|alpha test"],
  ["preAlpha", "早期测试版", "pre-alpha|pre alpha"],
  ["beta", "测试版", "playtest|play test|beta|public beta|beta test"],
  ["beta", "公开测试版", "open beta"],
  ["beta", "封闭测试版", "closed beta"],
  ["publicTest", "公开测试版", "public test|public test build|ptb"],
  ["publicServer", "公共测试服", "public test server|pts"],
  ["testServer", "测试服", "test server"],
  ["testClient", "测试客户端", "test client"],
  ["techTest", "技术测试版", "technical test|tech test"],
  ["stressTest", "压力测试版", "stress test"],
  ["networkTest", "网络测试版", "network test"],
  ["experimental", "实验版", "experimental|experimental branch"],
  ["preview", "预览版", "preview|preview build"],
  ["earlyAccess", "抢先体验版", "early access"],
  ["benchmark", "性能测试工具", "benchmark|benchmark tool"],

  // Music and extras
  [
    "soundtrack",
    "原声带",
    "soundtrack|sound track|ost|original soundtrack|original sound track|original game soundtrack|original game sound track|official soundtrack|official sound track|原声音轨|原声音乐",
  ],
  ["digitalMusic", "数字原声带", "digital soundtrack"],
  ["score", "原声音乐", "original score|original music"],
  ["completeMusic", "完整原声带", "complete soundtrack"],
  ["extendedMusic", "扩展原声带", "extended soundtrack"],
  ["art", "美术设定集", "artbook|art book"],
  ["digitalArt", "数字美术设定集", "digital artbook|digital art book"],
  ["officialArt", "官方美术设定集", "official artbook|official art book"],
  [
    "artMusic",
    "美术设定集与原声带",
    "artbook & soundtrack|art book & soundtrack",
  ],
  [
    "musicArt",
    "原声带与美术设定集",
    "soundtrack & artbook|soundtrack & art book",
  ],
  ["extras", "数字特典", "digital extras"],
  ["goodies", "数字赠品", "digital goodies"],
  ["bonus", "额外内容", "bonus content"],
  ["deluxeContent", "数字豪华版内容", "digital deluxe content"],
  ["wallpaper", "壁纸包", "wallpaper pack"],
  ["comic", "数字漫画", "comic book|digital comic"],
  ["making", "制作花絮", "making of"],
  ["behind", "幕后花絮", "behind the scenes"],

  // Servers, editors and utilities
  ["server", "专用服务器", "dedicated server"],
  ["genericServer", "服务器", "server"],
  ["serverTool", "专用服务器工具", "dedicated server tool"],
  ["linuxServer", "Linux 专用服务器", "dedicated server linux"],
  ["windowsServer", "Windows 专用服务器", "dedicated server windows"],
  ["serverManager", "服务器管理器", "server manager"],
  ["serverTools", "服务器工具", "server tools"],
  ["sdk", "软件开发工具包", "sdk|software development kit"],
  ["modSdk", "模组开发工具包", "mod sdk"],
  ["modTools", "模组制作工具", "mod tools|modding tools"],
  ["modKit", "模组开发套件", "mod kit|modding kit"],
  ["devKit", "开发套件", "development kit|dev kit"],
  ["creationKit", "创作套件", "creation kit"],
  ["workshop", "创意工坊工具", "workshop tools"],
  ["uploader", "创意工坊上传工具", "workshop uploader"],
  ["authoring", "创作工具", "authoring tools"],
  ["level", "关卡编辑器", "level editor"],
  ["map", "地图编辑器", "map editor"],
  ["editor", "编辑器", "editor"],
  ["character", "角色编辑器", "character editor"],
  ["creator", "角色创建器", "character creator"],
  ["world", "世界编辑器", "world editor"],
  ["scenario", "场景编辑器", "scenario editor"],
  ["mission", "任务编辑器", "mission editor"],
  ["launcher", "启动器", "launcher"],
  ["config", "配置工具", "configuration tool|config tool"],
  ["modManager", "模组管理器", "mod manager"],
  ["replay", "回放查看器", "replay viewer"],

  // Editions
  ["standard", "标准版", "standard edition"],
  ["deluxe", "豪华版", "deluxe edition"],
  ["digitalDeluxe", "数字豪华版", "digital deluxe edition"],
  ["ultimate", "终极版", "ultimate edition"],
  ["definitive", "决定版", "definitive edition"],
  ["complete", "完整版", "complete edition"],
  ["collector", "典藏版", "collector's edition|collectors edition"],
  ["special", "特别版", "special edition"],
  ["premium", "高级版", "premium edition"],
  ["gold", "黄金版", "gold edition"],
  ["platinum", "白金版", "platinum edition"],
  ["enhanced", "增强版", "enhanced edition"],
  ["extended", "扩展版", "extended edition"],
  ["anniversary", "周年纪念版", "anniversary edition"],
  ["goty", "年度版", "game of the year edition|goty edition"],
  ["director", "导演剪辑版", "director's cut|directors cut"],
  ["remaster", "高清复刻版", "remastered|remaster"],
  ["remake", "重制版", "remake"],
  ["hd", "高清版", "hd edition"],
  ["classic", "经典版", "classic edition|classic"],
  ["legacy", "传承版", "legacy edition"],
  ["vr", "VR版", "vr|vr edition"],
  ["steam", "Steam版", "steam edition"],
  ["free", "免费版", "free edition"],
  ["lite", "轻量版", "lite edition"],
  ["original", "原版", "original edition"],

  // DLC and upgrades
  ["dlc", "可下载内容", "dlc"],
  ["expansion", "扩展包", "expansion|expansion pack"],
  ["expansionPass", "扩展通行证", "expansion pass"],
  ["seasonPass", "季票", "season pass"],
  ["starter", "新手礼包", "starter pack"],
  ["supporter", "支持者礼包", "supporter pack"],
  ["founder", "创始人礼包", "founder's pack|founders pack"],
  ["upgrade", "升级包", "upgrade pack"],
  ["deluxeUpgrade", "豪华版升级包", "deluxe upgrade|deluxe edition upgrade"],
  ["ultimateUpgrade", "终极版升级包", "ultimate edition upgrade"],
  ["preorder", "预购奖励", "pre-order bonus|preorder bonus"],
  ["bonusPack", "奖励包", "bonus pack"],
  ["content", "内容包", "content pack"],
  ["cosmetic", "外观包", "cosmetic pack"],
  ["skin", "皮肤包", "skin pack"],
  ["costume", "服装包", "costume pack"],
  ["weapon", "武器包", "weapon pack"],
  ["characterPack", "角色包", "character pack"],
  ["mapPack", "地图包", "map pack"],
  ["music", "音乐包", "music pack"],
  ["voice", "语音包", "voice pack"],
  ["texture", "高清材质包", "high resolution texture pack|hd texture pack"],
  ["texture4k", "4K材质包", "4k texture pack"],
  ["language", "语言包", "language pack"],

  // Stories and modes
  ["prologue", "序章", "prologue"],
  ["epilogue", "终章", "epilogue"],
  ["prelude", "前奏", "prelude"],
  ["prequel", "前传", "prequel"],
  ["sideStory", "外传", "side story"],
  ["afterStory", "后日谈", "after story"],
  ["completeSeason", "完整季", "the complete season"],
  ["multiplayer", "多人模式", "multiplayer"],
  ["singleplayer", "单人模式", "single player|singleplayer"],
  ["coop", "合作模式", "co-op|coop|cooperative mode"],
  ["online", "在线模式", "online mode|online"],
  ["offline", "离线模式", "offline mode"],
  ["campaign", "战役模式", "campaign"],
  ["survival", "生存模式", "survival mode|survival"],
  ["arena", "竞技场模式", "arena mode"],
  ["client", "多人游戏客户端", "multiplayer client"],
  ["standalone", "独立版", "standalone"],
  ["companion", "配套应用", "companion|companion app"],
  ["tutorial", "教程", "tutorial"],
  ["training", "训练模式", "training"],
  ["guide", "官方指南", "official guide"],
  ["strategy", "攻略指南", "strategy guide"],
  ["disc", "试玩合集", "demo disc"],
];

const numbered = new Map([
  ["chapter", "章"],
  ["episode", "集"],
  ["part", "部"],
  ["act", "幕"],
  ["season", "季"],
  ["volume", "卷"],
  ["book", "册"],
  ["year", "年通行证"],
]);
const englishNumbers = new Map(
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen"
    .split(" ")
    .map((word, number) => [word, number]),
);
for (const [i, word] of "twenty thirty forty fifty sixty seventy eighty ninety"
  .split(" ")
  .entries()) {
  const tens = (i + 2) * 10;
  englishNumbers.set(word, tens);
  for (const [unit, value] of englishNumbers) {
    if (value >= 10) break;
    if (value) englishNumbers.set(word + " " + unit, tens + value);
  }
}

const romanValues = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
function numberOf(text) {
  if (/^\d+$/.test(text)) return text.replace(/^0+(?=\d)/, "");
  const value = englishNumbers.get(text.replace("-", " "));
  if (value !== undefined) return String(value);
  if (
    !text ||
    !/^m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(text)
  )
    return;
  let result = 0;
  for (let i = 0; i < text.length; i++) {
    const n = romanValues[text[i]];
    result += n < romanValues[text[i + 1]] ? -n : n;
  }
  return String(result);
}

const fixed = new Map();
const fixedIds = new Set();
for (const [id, name, aliases] of phrases) {
  fixedIds.add(id);
  for (const word of [...aliases.split("|"), name.toLowerCase()])
    if (!fixed.has(word)) fixed.set(word, { id, name });
}

export function validSuffix(id) {
  return id.split("+").every((part) => {
    if (fixedIds.has(part)) return true;
    const match = /^([a-z]+)\.(0|[1-9]\d*)$/.exec(part);
    return !!match && numbered.has(match[1]);
  });
}

function numberedRule(word) {
  const [, unit, text, pass] =
    /^(chapter|episode|part|act|season|volume|vol\.?|book|year) (.+?)( pass)?$/.exec(
      word,
    ) ?? [];
  if (!unit || (unit === "year") !== !!pass) return;
  const n = numberOf(text);
  if (n === undefined) return;
  const key = unit.startsWith("vol") ? "volume" : unit;
  return { id: key + "." + n, name: "第" + n + numbered.get(key) };
}

const ambiguous = new Set(["server", "online", "classic", "survival"]);

// Try the longest phrase first. Also keep shorter splits when the longer
// one would consume part of an actual title, e.g. "Example Game Demo".
function* splits(title) {
  const end = title.replace(/ *[)\]】]$/, "");
  for (const match of end.matchAll(/[ :_·–—(\[【-]|(?=\p{Script=Han})/gu)) {
    const start = match.index + match[0].length;
    const word = end.slice(start).replaceAll("’", "'");
    const rule = fixed.get(word) ?? numberedRule(word);
    if (!rule) continue;
    const base = end.slice(0, match.index).replace(/[ :_·–—(\[【-]+$/, "");
    if (base) yield { base, rule, strict: ambiguous.has(word) };
  }
}

export function hasSuffix(title) {
  return !splits(title).next().done;
}

// Compose from the right, without using another smart translation as input.
export function* suffixes(title) {
  let rest = title;
  let tail = "";
  let ids = "";
  let strict = false;
  while (rest) {
    const parts = [...splits(rest)];
    if (!parts.length) break;
    for (const { base, rule, strict: exact } of parts) {
      yield {
        base,
        name: rule.name + tail,
        id: rule.id + ids,
        strict: strict || exact,
      };
    }
    const first = parts[0];
    rest = first.base;
    tail = " " + first.rule.name + tail;
    ids = "+" + first.rule.id + ids;
    strict ||= first.strict;
  }
}

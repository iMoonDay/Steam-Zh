export const defaults = {
  library: true,
  includeTools: false,
  librarySearch: true,
  librarySort: true,
  wishlist: true,
  store: true,
  community: true,
  skip: false,
  nameTemplate: "{译名} / {原名}",
  replacements: [],
  offline: false,
  display: "zh",
  schedule: "startup",
};

export const starter = {
  220: "半条命2",
  400: "传送门",
  440: "军团要塞2",
  550: "求生之路2",
  620: "传送门2",
  105600: "泰拉瑞亚",
  292030: "巫师3：狂猎",
  413150: "星露谷物语",
  1245620: "艾尔登法环",
  1086940: "博德之门3",
};

export const appTypes = new Map([
  [1, "游戏"],
  [32, "DLC"],
  [8, "试玩版"],
  [8192, "原生音轨"],
  [2, "软件"],
  [4, "工具"],
  [2048, "视频"],
  [16384, "剧集"],
  [65536, "测试版"],
  [64, "指南"],
  [512, "硬件"],
  ["mod", "模组"],
]);
export const validId = (id) =>
  typeof id === "string" &&
  /^[1-9]\d{0,9}$/.test(id) &&
  Number(id) <= 4294967295;
export const hasHan = (text) => /[\u4e00-\u9fff]/.test(text);
export const now = () => new Date().toISOString();
export function equal(a, b) {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
  );
}
export const heyboxLibrary = {
  id: "heybox",
  platform: "heybox",
  name: "小黑盒",
  priority: -1,
  order: 0,
  enabled: true,
  entries: {},
};
export const remoteLibrary = (l) =>
  l?.platform === "github" || l?.platform === "gitee";

export const providers = {
  heybox: { name: "小黑盒", concurrency: 4 },
  threeDM: { name: "3DM", origin: "https://so.3dmgame.com", byName: true },
  steamChina: { name: "蒸汽平台", origin: "https://store.steamchina.com" },
  steamDB: { name: "SteamDB", origin: "https://steamdb.info" },
  igdb: {
    name: "IGDB",
    origin: "https://api.igdb.com",
    secret: "Twitch OAuth Access Token",
  },
  mymemory: {
    name: "MyMemory",
    origin: "https://api.mymemory.translated.net",
    optionalSecret: "API Key（可选）",
    machine: true,
  },
  deepl: {
    name: "DeepL API Free",
    origin: "https://api-free.deepl.com",
    secret: "API Key",
    machine: true,
  },
  libre: {
    name: "LibreTranslate",
    origin: "https://libretranslate.com",
    secret: "API Key",
    machine: true,
  },
  ai: { name: "AI 译名", secret: "API Key", machine: true },
  json: { name: "自定义 JSON 接口", optionalSecret: "Bearer Token（可选）" },
};
export const providerIds = Object.keys(providers);
export function httpsURL(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("请填写有效的 HTTPS 接口地址");
  }
  check(
    url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.hash &&
      !/[{}*]/.test(url.hostname),
    "请使用不含账号、通配符和片段的 HTTPS 地址",
  );
  return url;
}
export function providerPermission(id, endpoint) {
  if (id === "ai")
    return "https://" + new URL(aiEndpoint(endpoint)).hostname + "/*";
  if (id === "json" || (providers[id]?.origin && endpoint))
    return "https://" + httpsURL(endpoint).hostname + "/*";
  const origin = providers[id]?.origin;
  return origin ? origin + "/*" : null;
}
export const online = (lib) => !!lib && Object.hasOwn(providers, lib.platform);
export const storeFor = (id) => id + "Cache";
// Keep existing AppID keys for the original sources in each platform store.
export const cacheKey = (lib, id) =>
  lib.id === lib.platform ? id : lib.id + ":" + id;
export function sourceEntries(s, lib) {
  if (!online(lib)) return lib.entries;
  const entries = s[storeFor(lib.platform)];
  const prefix = cacheKey(lib, "");
  return Object.fromEntries(
    Object.entries(entries ?? {})
      .filter(([key]) => (prefix ? key.startsWith(prefix) : !key.includes(":")))
      .map(([key, value]) => [key.slice(prefix.length), value]),
  );
}
export const cached = (s, lib, id) =>
  s[storeFor(lib.platform)]?.[cacheKey(lib, id)];
export function aiEndpoint(value) {
  let url;
  try {
    url = new URL(value?.trim());
  } catch {
    throw new Error("请填写有效的 HTTPS 接口地址");
  }
  check(
    url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      !url.hostname.includes("*"),
    "接口地址须为 HTTPS，且不能包含账号、查询参数或片段",
  );
  const path = url.pathname.replace(/\/+$/, "") || "/v1";
  url.pathname = path.endsWith("/chat/completions")
    ? path
    : path + "/chat/completions";
  return url.href;
}
export const defaultAiPrompt =
  "你是 Steam 游戏译名编辑。优先采用官方或玩家通用的简体中文游戏名，保留续作序号、版本、DLC 和副标题。无法确定时请将译名留空。";
export function aiPrompt(value) {
  const prompt = value?.trim() || defaultAiPrompt;
  check(prompt.length <= 4000, "提示词最多 4000 字");
  return prompt;
}
export function aiAccess(input, previous) {
  const endpoint = aiEndpoint(input.endpoint);
  const key =
    input.key?.trim() || (previous?.endpoint === endpoint && previous.key);
  check(
    typeof key === "string" && /^[!-~]+$/.test(key),
    "请为当前接口填写 API Key",
  );
  return { endpoint, key };
}
export function aiConfig(input, previous) {
  if (input.clearKey) {
    check(!input.enabled, "清除密钥时需停用 AI 译名");
    return null;
  }
  const model = input.model?.trim();
  check(model && model.length <= 200, "请填写模型名称");
  return {
    ...aiAccess(input, previous),
    model,
    prompt: aiPrompt(input.prompt ?? previous?.prompt),
  };
}
export function providerLibraries() {
  return [
    { ...heyboxLibrary },
    {
      id: "mymemory",
      platform: "mymemory",
      name: providers.mymemory.name,
      enabled: false,
      priority: -6,
      order: 5,
      entries: {},
    },
  ];
}
export const canQuery = (s) =>
  !s.prefs.offline && Object.values(s.libs).some((l) => online(l) && l.enabled);

export const hasRecord = (s, id) =>
  Boolean(s.games[id] || s.rules[id] || s.organization[id]);

export function organizationData(id, value) {
  check(
    validId(id) &&
      Array.isArray(value?.aliases) &&
      typeof value.sortName === "string",
    "别名或排序名无效",
  );
  const aliases = [...new Set(value.aliases.map(title))];
  const sortName = value.sortName.trim();
  check(
    sortName.length <= 512 && aliases.length <= 50,
    "排序名最多 512 字，别名最多 50 个",
  );
  return aliases.length || sortName ? { aliases, sortName } : null;
}

export function upgradePrefs(input = {}) {
  const { clean, ...prefs } = input;
  if (clean !== undefined) {
    check(typeof clean === "boolean", "无效的旧版隐藏符号设置");
    prefs.replacements ??= clean
      ? [{ regex: true, find: "[®™]", replace: "" }]
      : [];
  }
  return prefs;
}

export function validatePref(key, value) {
  if (key === "nameTemplate") {
    check(
      typeof value === "string" &&
        value.length <= 512 &&
        /\{(译名|原名|英文原名)\}/.test(value),
      "格式须包含 {译名}、{原名} 或 {英文原名}，最多 512 个字符",
    );
    return value;
  }
  if (key === "replacements") {
    check(Array.isArray(value), "无效的译名替换规则");
    return value.map((rule, index) => {
      const label = "第 " + (index + 1) + " 条规则";
      check(
        typeof rule?.regex === "boolean" &&
          typeof rule.find === "string" &&
          rule.find.length > 0 &&
          rule.find.length <= 512 &&
          typeof rule.replace === "string" &&
          rule.replace.length <= 512,
        label + "无效，请检查查找和替换内容",
      );
      const { regex, find, replace } = rule;
      if (regex) {
        try {
          new RegExp(find, "g");
        } catch (error) {
          throw new Error(label + "的正则表达式无效 · " + error.message);
        }
      }
      return { regex, find, replace };
    });
  }
  const allowed = {
    display: ["zh", "zhFirst", "originalFirst", "custom"],
    schedule: ["startup", "manual", "daily", "weekly"],
  };
  check(
    Object.hasOwn(defaults, key) &&
      (allowed[key]
        ? allowed[key].includes(value)
        : typeof value === "boolean"),
    "无效设置",
  );
  return value;
}

export function statistics(rows) {
  const sources = new Map();
  let total = 0,
    translated = 0;
  const unique = new Map(rows.map((row) => [row.id, row]));
  for (const row of unique.values()) {
    if (row.status === "skipped" || row.mode === "original") continue;
    total++;
    if (!row.choice) continue;
    translated++;
    const label = row.choice.label;
    sources.set(label, (sources.get(label) || 0) + 1);
  }
  return {
    recognized: unique.size,
    total,
    translated,
    rate: total
      ? Math.round((translated * 1000) / total) / 10 + "%"
      : "暂无数据",
    sources: [...sources].sort((a, b) => b[1] - a[1]),
  };
}

export function check(condition, reason) {
  if (!condition) throw new Error(reason);
}

export function title(value) {
  check(
    typeof value === "string" && value.trim() && value.length <= 512,
    "名称无效或过长",
  );
  return value.trim();
}

export function parseSteamBuff(file) {
  check(
    file?.type === "steam-buff-names" &&
      file.version === 2 &&
      file.mode === "steam-sort" &&
      Array.isArray(file.items),
    "仅支持 Steam Buff 的 Steam 排序名称 v2 JSON",
  );
  const entries = {};
  const seen = new Set();
  const updated_at = now();
  for (const [index, item] of file.items.entries()) {
    const id = String(item?.appid);
    check(
      Number.isInteger(item?.appid) && validId(id) && !seen.has(id),
      `Steam Buff 第 ${index + 1} 条 AppID 无效或重复`,
    );
    seen.add(id);
    const { name, native_sort_name = "", mnemonic = "" } = item;
    check(
      [name, native_sort_name, mnemonic].every((v) => typeof v === "string"),
      "Steam Buff 名称或助记词格式无效 · " + id,
    );
    const translated = native_sort_name.trim() || (hasHan(name) ? name : "");
    if (!translated) continue;
    entries[id] = {
      name: title(translated),
      source: "steam-buff",
      updated_at,
      locked: false,
      ...(mnemonic.trim() ? { aliases: [title(mnemonic)] } : {}),
    };
  }
  check(Object.keys(entries).length, "Steam Buff 文件中没有可导入的译名");
  return entries;
}

export function parseFile(file) {
  check(file?.version === 1, "仅支持 v1 译名文件");
  check(
    file.locale === undefined || file.locale === "zh-Hans",
    "仅支持简体中文",
  );
  const date = (t) => typeof t === "string" && Number.isFinite(Date.parse(t));
  check(
    date(file.updated_at) &&
      file.entries &&
      typeof file.entries === "object" &&
      !Array.isArray(file.entries),
    "文件缺少有效的 updated_at 或 entries",
  );
  const entries = {};
  for (const [id, e] of Object.entries(file.entries)) {
    check(
      validId(id) &&
        date(e?.updated_at) &&
        typeof e.locked === "boolean" &&
        (e.aliases === undefined ||
          (Array.isArray(e.aliases) &&
            e.aliases.every((x) => typeof x === "string"))) &&
        (e.confidence === undefined ||
          (typeof e.confidence === "number" &&
            e.confidence >= 0 &&
            e.confidence <= 1)),
      "无效的译名记录 " + id,
    );
    entries[id] = {
      name: title(e.name),
      updated_at: e.updated_at,
      locked: e.locked,
      source: typeof e.source === "string" ? e.source : "import",
      confidence: e.confidence,
      aliases: e.aliases,
    };
  }
  return entries;
}

export function repositoryURL(lib) {
  check(["github", "gitee"].includes(lib.platform), "未知平台");
  const parts = lib.repository.split("/");
  check(
    parts.length === 2 && parts.every((x) => /^[a-zA-Z0-9_.-]+$/.test(x)),
    "仓库格式应为 owner/repo",
  );
  const path = [...parts, ...lib.branch.split("/"), ...lib.path.split("/")];
  check(
    lib.branch &&
      lib.path &&
      path.every(
        (x) => x && x !== "." && x !== ".." && !/[\\?#\x00-\x1f]/.test(x),
      ),
    "请检查分支和文件路径",
  );
  if (lib.platform === "gitee") path.splice(2, 0, "raw");
  const host =
    lib.platform === "github" ? "raw.githubusercontent.com" : "gitee.com";
  return "https://" + host + "/" + path.map(encodeURIComponent).join("/");
}

export function libraryList(libs, ids = []) {
  const rank = new Map(ids.map((id, i) => [id, i]));
  return Object.values(libs).sort((a, b) => {
    if (a.id === "manual" || b.id === "manual")
      return Number(b.id === "manual") - Number(a.id === "manual");
    if (rank.has(a.id) || rank.has(b.id))
      return (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity);
    // Preserve the effective order of pre-drag installations until first sorted.
    return (
      Number(!!providers[a.platform]?.machine) -
        Number(!!providers[b.platform]?.machine) ||
      b.priority - a.priority ||
      a.order - b.order
    );
  });
}
export function ordered(libs, ids) {
  return libraryList(libs, ids).filter((l) => l.enabled);
}

// Manual entries are resolved locally and never participate in source lookups.
export const isLookupSource = (lib) => lib.id !== "manual";
export const automaticCandidate = (candidates) =>
  candidates.find((c) => c.library !== "manual");

export function resolve(
  state,
  id,
  original = "",
  libraries = ordered(state.libs, state.settings?.libraryOrder),
  pending,
  time = Date.now(),
) {
  const { prefs, rules } = state;
  const rule = rules[id];
  const preferred = rule?.mode === "source" ? rule.library : undefined;
  const mode = rule?.mode || "auto";
  const candidates = [];
  let manualName,
    checked = false,
    error = "";
  for (const l of libraries) {
    const entry = online(l)
      ? (pending?.[storeFor(l.platform)]?.[cacheKey(l, id)] ??
        cached(state, l, id))
      : l.entries[id];
    if (l.id === "manual") manualName = entry?.name;
    if (online(l)) {
      checked ||= entry?.until > time;
      if (entry?.error)
        error += (error ? " / " : "") + l.name + " · " + entry.error;
    }
    if (!entry?.name) continue;
    candidates.push({ ...entry, locked: false, label: l.name, library: l.id });
  }
  const selected = preferred && candidates.find((c) => c.library === preferred);
  let status, choice;
  if (mode === "locked") {
    choice = {
      name: rule.name,
      label: rule.label || "锁定快照",
      library: rule.origin,
      locked: true,
      updated_at: rule.updated_at,
      source: "locked",
    };
    status = "locked";
  } else if (mode === "original") status = null;
  else if (selected) {
    choice = selected;
    status = "translated";
  } else if (prefs.skip && hasHan(original)) status = "skipped";
  else {
    choice = automaticCandidate(candidates);
    if (choice) status = "translated";
    else if (error) status = "error";
    else status = checked ? "missing" : "pending";
  }
  return {
    id,
    original,
    mode,
    preferred,
    status,
    choice,
    candidates,
    manualName,
    error,
  };
}

function exportEntry(
  { name, source, updated_at, aliases, confidence },
  locked,
) {
  return { name, source, updated_at, locked, aliases, confidence };
}

export function libraryEntries(state, lib, preserveLocks = false) {
  const entries = {};
  for (const [key, entry] of Object.entries(sourceEntries(state, lib)))
    if (entry.name)
      entries[key] = exportEntry(entry, preserveLocks && !!entry.locked);
  return entries;
}

export function exportLibrary(state, id) {
  const lib = Object.hasOwn(state.libs, id) && state.libs[id];
  check(lib, "译名库不存在");
  const entries = libraryEntries(state, lib);
  check(Object.keys(entries).length, "该译名库没有可导出的译名");
  return {
    version: 1,
    locale: "zh-Hans",
    updated_at: now(),
    libraryName: lib.name,
    entries,
  };
}

export function exportFile(state, ids, delta = false) {
  const entries = {},
    libs = ordered(state.libs, state.settings?.libraryOrder);
  const keys =
    ids ||
    (delta
      ? Object.keys(state.changes)
      : new Set(
          [state.rules, ...libs.map((l) => sourceEntries(state, l))].flatMap(
            Object.keys,
          ),
        ));
  for (const id of keys) {
    if (state.rules[id]?.mode === "original") continue;
    const v = delta ? state.changes[id] : resolve(state, id, "", libs).choice;
    if (v?.name && !(delta && v.source === "steam"))
      entries[id] = exportEntry(v, !!v.locked);
  }
  return { version: 1, locale: "zh-Hans", updated_at: now(), entries };
}

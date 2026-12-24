import {
  check,
  defaults,
  libraryList,
  online,
  providerIds,
  storeFor,
  cacheKey,
  validId,
} from "./model.js";

const count = (value) => Object.keys(value ?? {}).length;
const gameStores = [
  "games",
  "rules",
  "registration",
  "organization",
  "changes",
  "history",
];

export function overview(file) {
  if(file.format==="steam-zh-achievements")return {成就字段:count(file.entries),游戏:new Set(Object.values(file.entries).map(r=>r.appId)).size};
  if (file.format === "steam-zh-settings") {
    const prefs = { ...defaults, ...file.prefs };
    return {
      网络模式: prefs.offline ? "离线" : "联网",
      名称显示: {
        zh: "仅译名",
        zhFirst: "译名（原名）",
        originalFirst: "原名（译名）",
        custom: "自定义",
      }[prefs.display],
      库同步: {
        manual: "仅手动",
        startup: "启动时",
        daily: "每日",
        weekly: "每周",
      }[prefs.schedule],
      个人术语: file.glossary?.length ?? 0,
      替换规则: prefs.replacements?.length ?? 0,
      链接分组: file.gameLinks?.length ?? 0,
      ...(file.rules && {
        游戏规则: count(file.rules),
        订阅: file.subscriptions?.length ?? 0,
      }),
    };
  }
  if (file.format === "steam-zh-libraries") {
    const libs = file.libraries;
    return {
      翻译源: libs.length,
      已启用: libs.filter((l) => l.enabled).length,
      词条合计: libs.reduce((n, l) => n + count(l.entries), 0),
      手动翻译: count(libs.find((l) => l.id === "manual")?.entries),
    };
  }
  if (file.format === "steam-zh-games") {
    const records = Object.values(file.records);
    return {
      游戏记录: records.length,
      已锁定: records.filter((r) => r.rules?.mode === "locked").length,
      指定来源: records.filter((r) => r.rules?.mode === "source").length,
      保留原名: records.filter((r) => r.rules?.mode === "original").length,
    };
  }
  return {
    译名: count(file.entries),
    已锁定: Object.values(file.entries).filter((e) => e.locked).length,
  };
}

export function transferFile(part, fields) {
  const format = "steam-zh-" + part;
  return {
    format,
    version: 1,
    概览: overview({ format, ...fields }),
    ...fields,
  };
}

// The ZIP needs the complete cache, including misses and expiry dates.
// Keep successful names in the same entries map used by ordinary imports.
function librariesFile(section, created) {
  const { libs, manual, credentialIds, ...extra } = section;
  const remaining = { ...extra };
  for (const key of providerIds.map(storeFor))
    remaining[key] = { ...extra[key] };
  const libraries = [
    {
      id: "manual",
      name: "手动指定",
      platform: "local",
      enabled: true,
      entries: manual,
    },
  ];
  for (const {
    autoPushSince,
    autoPushSha,
    autoPushError,
    ...lib
  } of libraryList(libs, section.settings.libraryOrder)) {
    if (!online(lib)) {
      libraries.push(lib);
      continue;
    }
    const cache = remaining[storeFor(lib.platform)];
    const prefix = cacheKey(lib, "");
    const entries = {};
    for (const [key, entry] of Object.entries(cache)) {
      if (!entry.name || (prefix ? !key.startsWith(prefix) : key.includes(":")))
        continue;
      const id = key.slice(prefix.length);
      if (!validId(id)) continue;
      entries[id] = entry;
      delete cache[key];
    }
    libraries.push({
      ...lib,
      requiresKey: credentialIds.includes(lib.id),
      entries,
    });
  }
  return transferFile("libraries", {
    locale: "zh-Hans",
    updated_at: created,
    libraries,
    archive: { ...remaining, credentialIds },
  });
}

export function sectionFile(part, section, created, databaseVersion) {
  const meta = { updated_at: created, databaseVersion };
  if (part === "libraries")
    return { ...librariesFile(section, created), databaseVersion };
  if (part === "texts") return {format:"steam-zh-texts",version:1,...meta,概览:{游戏成就: count(section.texts)},texts:section.texts};
  if (part === "backups" || part === "credentials")
    return {
      format: "steam-zh-" + part,
      version: 1,
      ...meta,
      概览:
        part === "backups"
          ? { 自动备份: count(section.backups) }
          : { 凭据: count(section.credentials) },
      ...section,
    };
  if (part === "settings") {
    const { default: prefs, ...fields } = section.settings;
    return transferFile(part, {
      ...meta,
      prefs: prefs ?? {},
      ...fields,
      scope: "preferences",
      ...(prefs === undefined ? { implicitDefaults: true } : {}),
    });
  }
  if (part === "games") {
    const records = {};
    for (const key of gameStores)
      for (const [id, value] of Object.entries(section[key])) {
        check(validId(id), "游戏记录 AppID 无效");
        (records[id] ??= {})[key] = value;
      }
    return transferFile(part, {
      updated_at: created,
      databaseVersion,
      records,
      jobs: section.jobs,
      ownedAppIds: section.settings.ownedAppIds,
    });
  }
  return section;
}

export function readSection(part, file) {
  check(
    file?.format === "steam-zh-" + part && file.version === 1,
    "文件类型或版本无效",
  );
  if (part === "texts") return {texts:file.texts};
  if (part === "backups")
    return { backups: file.backups, backupIndex: file.backupIndex };
  if (part === "credentials")
    return { credentials: file.credentials, bindings: file.bindings };
  if (part === "settings") {
    const {
      databaseVersion,
      format,
      version,
      概览,
      updated_at,
      prefs,
      scope,
      implicitDefaults,
      ...settings
    } = file;
    if (!implicitDefaults) settings.default = prefs;
    return { settings };
  }
  if (part === "games") {
    check(
      file.records &&
        typeof file.records === "object" &&
        !Array.isArray(file.records),
      "游戏记录无效",
    );
    const data = Object.fromEntries(gameStores.map((key) => [key, {}]));
    for (const [id, record] of Object.entries(file.records)) {
      check(
        validId(id) && record && Object.keys(record).length,
        "游戏记录无效",
      );
      for (const [key, value] of Object.entries(record)) {
        check(gameStores.includes(key), "游戏记录字段无效");
        data[key][id] = value;
      }
    }
    return {
      ...data,
      jobs: file.jobs,
      settings:
        file.ownedAppIds === undefined ? {} : { ownedAppIds: file.ownedAppIds },
    };
  }
  const [manual, ...items] = file.libraries;
  check(manual.id === "manual", "手动词典缺失");
  const data = { ...file.archive, manual: manual.entries, libs: {} };
  for (const { autoPushSince, autoPushSha, autoPushError, ...item } of items) {
    check(
      !Object.hasOwn(data.libs, item.id) && item.id !== "__proto__",
      "重复或无效的库标识",
    );
    if (!online(item)) {
      data.libs[item.id] = item;
      continue;
    }
    const { requiresKey, entries, ...lib } = item;
    for (const [id, entry] of Object.entries(entries)) {
      check(validId(id), "在线译名 AppID 无效");
      data[storeFor(lib.platform)][cacheKey(lib, id)] = entry;
    }
    data.libs[lib.id] = { ...lib, entries: {} };
  }
  return data;
}

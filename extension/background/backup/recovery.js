import {forAchievements,parseAchievementEntries} from "../achievement-library.js";
import {cleanGroups} from "../../shared/texts.js";
import {
  check,
  equal,
  now,
  title,
  validId,
  repositoryURL,
  validatePref,
  upgradePrefs,
  organizationData,
  defaults,
  remoteLibrary,
  libraryList,
  providers,
  storeFor,
  online,
  cacheKey,
  parseFile,
  libraryEntries,
} from "../../shared/model.js";
import { state, write, record } from "../db.js";
import { validSmartKey } from "../../shared/recommendations.js";
import { transferFile } from "../../shared/transfer.js";
import { validateGlossary } from "../../shared/glossary.js";
import { configuredGameLinks, validateGameLinks } from "../../shared/game-links.js";
import {
  notify,
  cancel,
  schedule,
  checkIdle,
  publishNameSettings,
} from "../network.js";
import { mirrorConfigs } from "../mirrors.js";
import { sourceOptions, manualPatch, invalidateSharedPrompt } from "../sources.js";

function subscription(l) {
  const {
    platform,
    repository,
    branch,
    path,
    priority,
    enabled,
    access = "public_read",
  } = l;
  repositoryURL(l);
  check(
    Number.isSafeInteger(priority) &&
      typeof enabled === "boolean" &&
      ["public_read", "auth_read", "auth_write"].includes(access),
    "订阅配置无效",
  );
  return {
    platform,
    repository,
    branch,
    path,
    priority,
    enabled,
    access,
    ...(forAchievements(l)&&{content:"achievements"}),
    mirrors: mirrorConfigs(l),
    name: title(l.name),
  };
}
function restoredSubscription(l, id, order) {
  return {
    ...l,
    mirrors: l.mirrors.map((m) => ({ ...m, sourceId: crypto.randomUUID() })),
    id,
    revision: crypto.randomUUID(),
    sourceId: crypto.randomUUID(),
    order,
    entries: {},
    enabled:
      l.access === "public_read" &&
      l.mirrors.every((m) => m.access === "public_read") &&
      l.enabled,
  };
}
function ruleData(v) {
  if (v?.library === "smart") check(validSmartKey(v.smartKey), "智能推荐无效");
  if (v?.mode === "source") {
    check(
      typeof v.library === "string" && v.library.length > 0,
      "翻译来源无效",
    );
    return {
      mode: "source",
      library: v.library,
      ...(v.library === "smart" && { smartKey: v.smartKey }),
    };
  }
  if (v?.mode === "original") return { mode: "original" };
  check(v && ["manual", "locked"].includes(v.mode), "个人规则无效");
  const rule = { mode: "locked", name: title(v.name) };
  if (v.library === "smart") rule.smartKey = v.smartKey;
  for (const key of ["library", "origin", "label"])
    if (v[key] != null) rule[key] = title(v[key]);
  return rule;
}
function libraryRef(lib) {
  return remoteLibrary(lib)
    ? JSON.stringify([lib.platform, lib.repository, lib.branch, lib.path])
    : lib.id;
}
function onlineConfig(lib) {
  const auth = lib.platform === "ai" ? state.credentials[lib.id] : null;
  return {
    id: lib.id,
    name: lib.name,
    platform: lib.platform,
    enabled: lib.enabled,
    ...sourceOptions({ ...lib, ...auth }),
    requiresKey: !!state.credentials[lib.id],
  };
}

export function exportLibraries() {
  return transferFile("libraries", {
    locale: "zh-Hans",
    updated_at: now(),
    libraries: libraryList(state.libs, state.settings.libraryOrder).map(
      (lib) => {
        const { id, name, platform, enabled, synced, fileUpdated } = lib;
        const entries = libraryEntries(state, lib, remoteLibrary(lib));
        if (remoteLibrary(lib))
          return { id, ...subscription(lib), synced, fileUpdated, entries };
        if (online(lib)) return { ...onlineConfig(lib), entries };
        return { id, name, platform, enabled, entries,...(forAchievements(lib)&&{content:"achievements"}) };
      },
    ),
  });
}

export function exportSettings() {
  return transferFile("settings", {
    gameLinks: configuredGameLinks(state.settings.gameLinks),
    libraryOrder: libraryList(state.libs, state.settings.libraryOrder).map(
      libraryRef,
    ),
    organization: state.organization,
    glossary: state.settings.glossary ?? [],
    sources: Object.values(state.libs).filter(online).map(onlineConfig),
    prefs: Object.fromEntries(
      Object.keys(defaults).map((k) => [k, state.prefs[k]]),
    ),
    subscriptions: Object.values(state.libs)
      .filter(remoteLibrary)
      .map(subscription),
    rules: Object.fromEntries(
      Object.entries(state.rules).map(([id, r]) => {
        const rule = ruleData(r);
        for (const key of ["library", "origin"])
          if (rule[key] && state.libs[rule[key]])
            rule[key] = libraryRef(state.libs[rule[key]]);
        return [id, rule];
      }),
    ),
  });
}
function setRule(patch, id, value) {
  check(validId(id), "AppID 无效");
  const rule = value ? { ...ruleData(value), updated_at: now() } : null;
  patch.rules[id] = rule;
  if (value?.mode === "manual") {
    (patch.manual ??= {})[id] = {
      name: rule.name,
      source: "manual",
      locked: false,
      updated_at: rule.updated_at,
    };
  }
}
async function updated(settings) {
  if (settings) {
    cancel(true);
    await publishNameSettings();
  }
  notify();
  if (settings) await schedule();
}
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function importOnline(s, patch, item, order) {
  const { id, platform, enabled } = item;
  const old = s.libs[id];
  check(!old || old.platform === platform, "来源类型冲突");
  const config = sourceOptions(cleanGroups({...item}));
  const name = title(item.name);
  if (s.credentials[id]) return;
  const changed =
    !old || JSON.stringify(sourceOptions(old)) !== JSON.stringify(config);
  const active =
    enabled &&
    !providers[platform].secret &&
    !item.requiresKey &&
    (platform === "heybox" || (!changed && old.enabled));
  if (!changed && old.name === name && old.enabled === active) return old;
  const lib = {
    id,
    platform,
    name,
    enabled: active,
    revision: crypto.randomUUID(),
    priority: old?.priority ?? 100,
    order: old?.order ?? order,
    entries: {},
    ...config,
  };
  patch.libs[id] = lib;
  return lib;
}
export async function importLibraries(file) {
  check(
    file?.format === "steam-zh-libraries" &&
      file.version === 1 &&
      file.locale === "zh-Hans" &&
      Array.isArray(file.libraries) &&
      file.libraries[0]?.id === "manual",
    "整库文件格式无效",
  );
  let preserved = 0;
  await write(async (s) => {
    const patch = { libs: {}, settings: {} };
    const ids = new Set();
    for (const item of file.libraries) {
      const { id, platform, enabled } = item ?? {};
      const local = platform === "local";
      check(
        typeof id === "string" &&
          !ids.has(id) &&
          (uuid.test(id) ||
            (online(item) && id === platform) ||
            (local && (id === "manual" || id === "starter" || Object.hasOwn(providers, id)))) &&
          typeof enabled === "boolean" &&
          (local || online(item) || remoteLibrary(item)),
        "翻译源标识重复或配置无效",
      );
      ids.add(id);
      const name = title(item.name);
      const values =
        online(item) && file.archive
          ? Object.fromEntries(
              Object.entries(item.entries).map(([key, entry]) => [
                key,
                {
                  ...entry,
                  locked: false,
                  updated_at: entry.updated_at ?? file.updated_at,
                },
              ]),
            )
          : item.entries;
      if(forAchievements(item))check(id!=="manual"&&!online(item),"成就词典类型无效");
      const entries = forAchievements(item)?await parseAchievementEntries(values):parseFile({ ...file, entries: values });
      const old = s.libs[id];
      check(!old || old.platform === platform&&forAchievements(old)===forAchievements(item), `翻译源「${name}」与现有翻译源的类型冲突`);
      const order = old?.order ?? Date.now() + ids.size;
      if (local) {
        if(!forAchievements(item))for (const entry of Object.values(entries)) entry.locked = false;
        if (id === "manual") {
          check(enabled && name === old.name, "手动指定词典配置无效");
          Object.assign(patch, manualPatch(s, entries, false));
        } else {
          patch.libs[id] = {
            id,
            platform,
            name,
            enabled,
            order,
            priority: old?.priority ?? 100,
            ...(forAchievements(item)&&{content:"achievements"}),
            entries: { ...old?.entries, ...entries },
          };
        }
      } else if (online(item)) {
        const lib = importOnline(s, patch, item, order);
        if (!lib) {
          preserved++;
          continue;
        }
        const cache = (patch[storeFor(platform)] ??= {});
        for (const [appid, entry] of Object.entries(entries)) {
          const until =
            Date.parse(entry.updated_at) + (lib.cacheDays ?? 7) * 86400000;
          cache[cacheKey(lib, appid)] = {
            ...entry,
            locked: false,
            source: id,
            until,
          };
        }
      } else {
        const config = subscription(item);
        const { synced, fileUpdated } = item;
        for (const t of [synced, fileUpdated])
          check(
            t == null ||
              (typeof t === "string" && Number.isFinite(Date.parse(t))),
            "快照时间无效",
          );
        if (
          s.credentials[id] ||
          old?.mirrors?.some((m) => s.credentials[m.sourceId])
        ) {
          preserved++;
          continue;
        }
        checkIdle(id);
        patch.libs[id] = {
          ...restoredSubscription(config, id, order),
          entries,
          synced,
          fileUpdated,
        };
      }
    }
    for (const lib of libraryList(s.libs, s.settings.libraryOrder))
      ids.add(lib.id);
    patch.settings.libraryOrder = [...ids];
    return patch;
  }, { backupLabel: "导入整个翻译源" });
  await updated(true);
  return { count: file.libraries.length, preserved };
}

export async function importSettings(file) {
  if (file?.scope === "preferences") {
    check(
      file.prefs &&
        typeof file.prefs === "object" &&
        !Array.isArray(file.prefs),
      "设置文件缺少有效的偏好",
    );
    file = {
      format: file.format,
      version: file.version,
      prefs: { ...defaults, ...file.prefs },
      glossary: file.glossary ?? [],
      gameLinks: file.gameLinks ?? configuredGameLinks(),
      rules: {},
      subscriptions: [],
    };
  }
  check(
    file?.format === "steam-zh-settings" &&
      file.version === 1 &&
      Array.isArray(file.subscriptions) &&
      [file.prefs, file.rules].every(
        (v) => v && typeof v === "object" && !Array.isArray(v),
      ),
    "设置文件格式无效",
  );
  let added = 0;
  await write((s) => {
    const prefs = { ...s.prefs };
    for (const [k, v] of Object.entries(upgradePrefs(file.prefs))) {
      if (k === "steam" || k === "heybox") continue;
      prefs[k] = k==="autoTranslateAchievements" ? false : validatePref(k, v);
    }
    const patch = {
      settings: { default: prefs },
      rules: {},
      changes: {},
      libs: {},
      organization: {},
    };
    if (file.glossary !== undefined)
      patch.settings.glossary = validateGlossary(file.glossary);
    for (const [id, priority] of Object.entries(file.onlinePriorities ?? {})) {
      check(
        Object.hasOwn(providers, id) && Number.isSafeInteger(priority),
        "来源优先级无效",
      );
      if (s.libs[id] && s.libs[id].priority !== priority)
        patch.libs[id] = { ...s.libs[id], priority };
    }
    if (file.heyboxLibrary && s.libs.heybox) {
      const { priority, enabled } = file.heyboxLibrary;
      check(
        Number.isSafeInteger(priority) && typeof enabled === "boolean",
        "小黑盒配置无效",
      );
      if (
        s.libs.heybox.priority !== priority ||
        s.libs.heybox.enabled !== enabled
      )
        patch.libs.heybox = { ...s.libs.heybox, priority, enabled };
    }
    if (file.sources !== undefined) {
      check(Array.isArray(file.sources), "来源列表无效");
      const seen = new Set();
      for (const item of file.sources) {
        const { id, platform, enabled } = item;
        check(
          online(item) &&
            typeof id === "string" &&
            (id === platform || uuid.test(id)) &&
            !seen.has(id) &&
            typeof enabled === "boolean",
          "来源配置无效",
        );
        seen.add(id);
        if (!s.libs[id]) added++;
        importOnline(s, patch, item, Date.now() + added);
      }
    }
    invalidateSharedPrompt(s, patch);
    if (file.organization !== undefined) {
      check(
        file.organization &&
          typeof file.organization === "object" &&
          !Array.isArray(file.organization),
        "个人检索配置无效",
      );
      for (const [id, value] of Object.entries(file.organization))
        patch.organization[id] = organizationData(id, value);
    }
    const address = (l) =>
      JSON.stringify([l.platform, l.repository, l.branch, l.path]);
    const known = new Set(Object.values(s.libs).map(address));
    for (const item of file.subscriptions) {
      const l = subscription(item);
      if (known.has(address(l))) continue;
      known.add(address(l));
      const id = crypto.randomUUID();
      patch.libs[id] = restoredSubscription(l, id, Date.now() + added);
      added++;
    }
    const sources = new Map(
      Object.values({ ...s.libs, ...patch.libs }).map((l) => [
        libraryRef(l),
        l.id,
      ]),
    );
    sources.set("smart", "smart");
    for (const [id, value] of Object.entries(file.rules)) {
      const rule = ruleData(value);
      if (rule.mode === "source" && !sources.has(rule.library)) continue;
      for (const key of ["library", "origin"])
        if (rule[key]) rule[key] = sources.get(rule[key]);
      setRule(patch, id, value.mode === "manual" ? value : rule);
    }
    if (file.gameLinks !== undefined) {
      validateGameLinks(file.gameLinks);
      patch.settings.gameLinks = file.gameLinks;
    }
    if (file.libraryOrder !== undefined) {
      check(
        Array.isArray(file.libraryOrder) &&
          file.libraryOrder.every((id) => typeof id === "string"),
        "翻译源顺序无效",
      );
      const list = libraryList(
        { ...s.libs, ...patch.libs },
        s.settings.libraryOrder,
      );
      const rank = new Map(file.libraryOrder.map((ref, i) => [ref, i]));
      rank.set("manual", -1);
      patch.settings.libraryOrder = list
        .sort(
          (a, b) =>
            (rank.get(libraryRef(a)) ?? Infinity) -
            (rank.get(libraryRef(b)) ?? Infinity),
        )
        .map((l) => l.id);
    }
    return patch;
  }, { backupLabel: "导入设置" });
  await updated(true);
  return added;
}

export async function undoRule(id, key) {
  await write(async (s) => {
    const item = (await record("history", id))?.find((h) => h.key === key);
    check(item, "记录不存在");
    const patch = { rules: {}, changes: {} };
    const keepLock =
      s.rules[id]?.mode === "locked" &&
      Object.hasOwn(item, "beforeManual") &&
      item.after?.mode !== "locked";
    if (item.ruleChanged !== false && !keepLock)
      setRule(patch, id, item.before);
    if (Object.hasOwn(item, "beforeManual"))
      patch.manual = { [id]: item.beforeManual };
    if (item.afterAI) {
      const lib = s.libs[item.after.library];
      check(lib?.platform === "ai", "原 AI 来源已移除");
      const index = cacheKey(lib, id);
      check(equal(s.aiCache[index], item.afterAI), "AI 缓存已变化，无法直接撤销");
      patch.aiCache = { [index]: item.beforeAI };
      if (s.rules[id]?.mode === "locked") delete patch.rules[id];
    }
    return patch;
  }, { action: "撤销译名修改" });
  notify([id]);
}

export function listBackups() {
  return Object.entries(state.backupIndex)
    .map(([id, item]) => ({ id, ...item }))
    .sort((a, b) => b.time.localeCompare(a.time));
}

export async function restore(id) {
  let settings = false;
  await write(async (s) => {
    const saved = await record("backups", id);
    check(saved?.undo, "备份不存在");
    const patch = saved.undo;
    for (const [key, rule] of Object.entries(patch.rules ?? {})) {
      if (rule?.mode !== "manual") continue;
      setRule(patch, key, rule);
      if (patch.changes) delete patch.changes[key];
    }
    delete patch.cache;
    delete patch.disabledSources;
    if (patch.settings?.default) {
      patch.settings.default.autoTranslateAchievements=false;
      delete patch.settings.default.steam;
      delete patch.settings.default.heybox;
    }
    settings = !!patch.settings;
    for (const key of Object.keys(patch.libs ?? {})) {
      checkIdle(key);
      if (patch.libs[key]) {
        delete patch.libs[key].autoPushSince;
        delete patch.libs[key].autoPushSha;
        delete patch.libs[key].autoPushError;
      }
      check(
        !s.credentials[key] &&
          !s.libs[key]?.mirrors?.some((m) => s.credentials[m.sourceId]),
        "该订阅已授权，请先移除授权",
      );
    }
    // A game may have been discovered by Steam after a manual addition.
    for (const key of Object.keys(patch.games ?? {}))
      if (s.games[key]?.original) {
        delete patch.games[key];
        if (patch.registration) delete patch.registration[key];
      }
    for (const key of Object.keys(patch.changes ?? {})) {
      if (
        !Object.hasOwn(patch.rules ?? {}, key) &&
        (s.rules[key] ||
          s.manual[key] ||
          Object.hasOwn(patch.manual ?? {}, key))
      )
        delete patch.changes[key];
    }
    return patch;
  }, { backupLabel: "恢复前快照", action: "恢复自动备份" });
  await updated(settings);
}

import {forAchievements,achievementFormat,parseDictionary,parseAchievementEntries} from "./achievement-library.js";
import { state, write, backup } from "./db.js";
import { configuredGameLinks } from "../shared/game-links.js";
import { checkNameFormat, formatPresets } from "../shared/name-check.js";
import {
  title,
  check,
  now,
  parseFile,
  parseSteamBuff,
  resolve,
  sourceCandidate,
  ordered,
  libraryList,
  libraryEntries,
  repositoryURL,
  validId,
  hasRecord,
  isLookupSource,
  providerIds,
  providers,
  online,
  canQuery,
  storeFor,
  remoteLibrary,
  sourceEntries,
  cacheKey,
  cached,
  aiPrompt,
} from "../shared/model.js";
import {
  lookup,
  notify,
  scheduleAutoPush,
  sync,
  syncing,
  checkIdle,
  cancel,
  sourceStatus,
  resetSource,
} from "./network.js";
import { credential, isPendingChange } from "./repository.js";
import { bindMirrors, mirrorConfigs } from "./mirrors.js";
import {
  sourceOptions,
  sourceAuth,
  localEntries,
  manualPatch,
  clearSource,
} from "./sources.js";

export async function reorderLibraries(ids) {
  await write((s) => {
    check(
      Array.isArray(ids) &&
        ids[0] === "manual" &&
        ids.length === Object.keys(s.libs).length &&
        new Set(ids).size === ids.length &&
        ids.every((id) => typeof id === "string" && Object.hasOwn(s.libs, id)),
      "翻译源列表已更新，请重新排序。",
    );
    return { settings: { libraryOrder: ids } };
  }, { action: "调整翻译源优先级" });
  notify();
}

function queryResult(lib, id) {
  if (!lib.enabled) return "已停用";
  if (!online(lib)) {
    if (lib.error) return "同步失败（" + lib.error + "）";
    if (lib.platform !== "local" && !lib.synced) return "尚未同步";
    return "未收录";
  }
  const entry = cached(state, lib, id);
  if (entry?.error) return "查询失败（" + entry.error + "）";
  if (entry?.skipped) return "已跳过（" + entry.skipped + "）";
  if (entry)
    return entry.until <= Date.now() ? "未找到译名（缓存已过期）" : "未找到译名";
  const reason = sourceStatus(lib.id);
  if (reason) return "来源暂停（" + reason + "）";
  if (providers[lib.platform].secret && !state.credentials[lib.id])
    return "待配置";
  return "未查询";
}

function libraryCounts(lib, entries) {
  if (!online(lib)) return { count: Object.keys(entries).length };
  const records = Object.values(sourceEntries(state, lib));
  return { count: records.filter((e) => e.name).length, cacheCount: records.length };
}

function managementIds() {
  const all = new Set([
    ...Object.keys(state.games),
    ...Object.keys(state.rules),
    ...Object.keys(state.organization),
  ]);
  if (!state.prefs.includeTools) {
    for (const id of all) if (state.games[id]?.appType === 4) all.delete(id);
  }
  return all;
}

// Include the inactive manual entry too, since applying a suggestion replaces it.
function formatRevision(row) {
  return JSON.stringify([
    row.original, row.choice.name, row.choice.library, row.choice.label, row.choice.smartKey,
    row.choice.updated_at, state.rules[row.id], state.manual[row.id],
  ]);
}

export function previewNameFormat(preset, protect = true) {
  check(Object.hasOwn(formatPresets, preset), "未知的检查方案");
  check(typeof protect === "boolean", "无效的符号保护选项");
  const libs = ordered(state.libs, state.settings.libraryOrder);
  const items = [];
  let count = 0;
  for (const id of managementIds()) {
    const row = resolve(state, id, state.games[id]?.original, libs);
    if (!row.choice) continue;
    count++;
    const { changed, suggestion, reasons } = checkNameFormat(row.choice.name, preset, protect);
    if (!changed) continue;
    items.push({
      id, original: row.original, source: row.choice.label, before: row.choice.name,
      manual: row.manualName, locked: row.mode === "locked",
      revision: formatRevision(row), suggestion, reasons,
    });
  }
  return { count, items };
}

export async function applyNameFormat(preset, items, protect = true) {
  check(Object.hasOwn(formatPresets, preset), "未知的检查方案");
  check(typeof protect === "boolean", "无效的符号保护选项");
  check(Array.isArray(items) && items.length, "请选择要修正的译名");
  await write((s) => {
    const ids = managementIds();
    const libs = ordered(s.libs, s.settings.libraryOrder);
    const patch = { manual: {}, rules: {} };
    const updated_at = now();
    for (const { id, revision, name } of items) {
      const conflict = "应用或译名已变化，请重新检查";
      check(validId(id) && ids.delete(id), conflict);
      const row = resolve(s, id, s.games[id]?.original, libs);
      check(
        row.choice && row.mode !== "locked" && formatRevision(row) === revision &&
          checkNameFormat(row.choice.name, preset, protect).changed,
        conflict,
      );
      const value = title(name);
      check(value !== row.choice.name, "修正后的译名不能与当前译名相同");
      patch.manual[id] = { name: value, source: "manual", locked: false, updated_at };
      patch.rules[id] = { mode: "source", library: "manual", updated_at };
    }
    return patch;
  }, { backupLabel: "批量修正译名格式" });
  notify(items.map(({ id }) => id));
  return items.length;
}

export function snapshot() {
  const list = libraryList(state.libs, state.settings.libraryOrder);
  const sources = list.filter(isLookupSource);
  const libs = list.filter((l) => l.enabled && !forAchievements(l));
  const targets = libs.filter(
    (lib) => lib.access === "auth_write" && state.credentials[lib.id],
  );
  const all = managementIds();
  const owned =
    state.settings.ownedAppIds && new Set(state.settings.ownedAppIds);
  const rows = Array.from(all, (id) => {
    const row = resolve(state, id, state.games[id]?.original, libs);
    if (row.status === "error" || row.status === "missing")
      row.queryDetails = sources
        .map((lib) => `${lib.name}：${queryResult(lib, id)}`)
        .join("\n");
    return {
      ...row,
      pushable: targets.some((lib) =>
        isPendingChange(id, state.changes[id], lib, lib.entries, () => row.choice),
      ),
      addedAt: state.registration[id]?.addedAt,
      englishName: state.games[id]?.englishName,
      appType: state.games[id]?.appType,
      owned: owned?.has(id),
      groups: state.games[id]?.groups,
      organization: state.organization[id],
    };
  });
  return {
    prefs: state.prefs,
    glossary: state.settings.glossary ?? [],
    gameLinks: configuredGameLinks(state.settings.gameLinks),
    rows,
    libs: list.map(({ entries, pushed, ...l }) => ({
      ...l,
      configured: online(l) && !!state.credentials[l.id],
      ...(l.platform === "ai"
        ? {
            endpoint: l.endpoint ?? state.credentials[l.id]?.endpoint,
            model: l.model ?? state.credentials[l.id]?.model,
            prompt: aiPrompt(l.prompt ?? state.credentials[l.id]?.prompt, state.prefs.aiPrompt),
            useGlobalPrompt: !(l.prompt ?? state.credentials[l.id]?.prompt),
          }
        : {}),
      blocked: sourceStatus(l.id),
      ...libraryCounts(l, entries),
      syncing: syncing(l),
    })),
  };
}

function removeCredentials(lib) {
  const keys = [lib.id, ...(lib.mirrors ?? []).map((m) => m.sourceId)];
  return Object.fromEntries(keys.map((key) => [key, null]));
}

export async function saveLibrary(input, remove = false) {
  const id = input.id || crypto.randomUUID();
  if (id === "manual") {
    check(!remove, "内置词库不可删除，只能清空");
    check(
      input.platform === "local" &&
        input.enabled === true &&
        (!input.name || input.name === "手动指定"),
      "内置词库固定启用，名称和类型不可修改",
    );
    await write(
      (s) => manualPatch(s, localEntries(input.names, s.manual), true),
      {
        backupLabel: Object.keys(input.names ?? {}).length
          ? "编辑手动指定词典"
          : "清空手动指定词典",
      },
    );
    notify();
    return { id };
  }
  const achievementEntries=forAchievements(input)&&input.platform==="local"&&input.names!==undefined?await parseAchievementEntries(input.names):undefined;
  let refresh = false;
  let isOnline;
  await write(({ libs, prefs, credentials, settings }) => {
    checkIdle(id);
    const old = Object.hasOwn(libs, id) ? libs[id] : null;
    check(!input.id || old, "翻译源不存在");
    const platform = input.platform ?? old?.platform;
    check(
      !old ||
        old.platform === platform ||
        (remoteLibrary(old) && remoteLibrary({ platform })),
      "已保存的来源不支持更改类型",
    );
    isOnline = online({ platform });
    if (remove) {
      check(old, "来源不存在");
      const patch = {
        libs: { [id]: null },
        settings: {
          libraryOrder: libraryList(libs, settings.libraryOrder)
            .map((l) => l.id)
            .filter((key) => key !== id),
        },
        credentials: removeCredentials(old),
      };
      if (isOnline) clearSource(state, patch, old);
      return patch;
    }
    const { name, repository, branch, path, enabled } = input;
    check(typeof enabled === "boolean", "启用状态无效");
    const lib = {
      ...old,
      id,
      platform,
      name: title(name ?? old?.name ?? providers[platform]?.name),
      priority: old?.priority ?? 100,
      enabled,
      revision: crypto.randomUUID(),
      order: old?.order ?? Date.now(),
    };
    if(!old&&forAchievements(input)){
      check(!isOnline,"成就词典需要本地或仓库来源");
      lib.content="achievements";
    }
    check(!old||input.content===undefined||forAchievements(old)===forAchievements(input),"不能更改已有词典的内容类型");
    const patch = { libs: { [id]: lib } };
    if (!old)
      patch.settings = {
        libraryOrder: [
          ...libraryList(libs, settings.libraryOrder).map((l) => l.id),
          id,
        ],
      };
    if (isOnline) {
      const previous = credentials[id];
      const base = {
        ...old,
        ...(platform === "ai" && previous
          ? {
              endpoint: previous.endpoint,
              model: previous.model,
              prompt: old?.prompt ?? previous.prompt,
            }
          : {}),
      };
      const config = sourceOptions({ ...base, ...input, platform });
      const auth = sourceAuth({ ...input, ...config, platform }, old, previous);
      patch.credentials = { [id]: auth };
      Object.assign(lib, config, { entries: {} });
    } else if (platform === "local") {
      if(forAchievements(lib))lib.entries=achievementEntries??old?.entries??{};
      else lib.entries =
        input.names === undefined && old
          ? old.entries
          : localEntries(input.names, old?.entries);
    } else {
      check(remoteLibrary(lib), "未知来源类型");
      const access = input.access ?? "public_read";
      const token = credential(input, old, credentials[id]);
      patch.credentials = { [id]: token };
      Object.assign(lib, { platform, repository, branch, path, access });
      lib.mirrors = bindMirrors(input, old, credentials, patch.credentials);
      const mirrorChanged =
        JSON.stringify(lib.mirrors) !== JSON.stringify(old?.mirrors ?? []);
      if (mirrorChanged) {
        const ids = new Set([
          lib.sourceId,
          ...lib.mirrors.map((m) => m.sourceId),
        ]);
        lib.versions = Object.fromEntries(
          Object.entries(old?.versions ?? {}).filter(([k]) => ids.has(k)),
        );
        lib.sourceErrors = [];
      }
      const url = repositoryURL(lib);
      const changed =
        !old ||
        url !== repositoryURL(old) ||
        old.branch !== branch ||
        old.path !== path ||
        !!token !== !!credentials[id];
      const automatic = input.autoPush === true;
      check(
        !automatic || (platform === "github" && access === "auth_write"),
        "自动推送需要 GitHub 授权读写",
      );
      if (automatic && enabled) {
        const keep = !changed && old?.autoPushSince && !old.autoPushError;
        lib.autoPushSince = keep ? old.autoPushSince : now();
        lib.autoPushSha = keep ? old.autoPushSha : null;
      } else {
        delete lib.autoPushSince;
        delete lib.autoPushSha;
      }
      delete lib.autoPushError;
      if (changed)
        Object.assign(lib, {
          sourceId: crypto.randomUUID(),
          versions: {},
          activeSource: null,
          fileUpdated: null,
          sourceErrors: [],
          // Keep the last local snapshot until the new configuration syncs.
          entries: old?.entries ?? {},
          pushed: {},
          sha: null,
          synced: null,
          error: null,
          etag: null,
        });
      refresh =
        (changed ||
          (lib.autoPushSince && !lib.autoPushSha) ||
          mirrorChanged ||
          !old.enabled ||
          (token !== credentials[id] && !!token)) &&
        enabled &&
        !prefs.offline &&
        (prefs.schedule !== "manual" || !!lib.autoPushSince);
    }
    return patch;
  }, { action: remove ? "删除翻译源" : input.id ? "修改翻译源" : "添加翻译源" });
  if (isOnline) {
    cancel(false);
    await resetSource(id);
  }
  if (!isOnline) await scheduleAutoPush();
  notify();
  if (refresh) {
    try {
      await sync(id, true);
    } catch (e) {
      return { id, error: e.message };
    }
  }
  return { id };
}

function insertLibrary(s, lib, after) {
  const id = crypto.randomUUID();
  const order = libraryList(s.libs, s.settings.libraryOrder).map((l) => l.id);
  order.splice(after ? order.indexOf(after) + 1 : order.length, 0, id);
  return {
    libs: {
      [id]: {
        id,
        revision: crypto.randomUUID(),
        priority: 100,
        order: Date.now(),
        ...lib,
      },
    },
    settings: { libraryOrder: order },
  };
}

function newDictionary(s, name, entries) {
  return insertLibrary(s, {
    name: title(name),
    platform: "local",
    enabled: true,
    entries,
  });
}

function copyLibrary(s, lib) {
  const { platform, repository, branch, path, access } = lib;
  const copy = {
    name: lib.name.slice(0, 508) + "（副本）",
    platform,
    enabled: false,
    ...(forAchievements(lib)&&{content:"achievements"}),
    entries: {},
  };
  if (platform === "local") copy.entries = libraryEntries(s, lib);
  else if (online(lib)) {
    // Older AI sources keep their endpoint, model and prompt alongside the key.
    const auth = platform === "ai" ? s.credentials[lib.id] : null;
    Object.assign(copy, sourceOptions({ ...lib, ...auth, enabled: false }));
  } else {
    Object.assign(copy, {
      repository,
      branch,
      path,
      access,
      sourceId: crypto.randomUUID(),
      mirrors: mirrorConfigs(lib).map((m) => ({
        ...m,
        sourceId: crypto.randomUUID(),
      })),
    });
  }
  return insertLibrary(s, copy, lib.id);
}

function getLibrary(s, id, allowLocal = false) {
  const lib = typeof id === "string" && Object.hasOwn(s.libs, id) && s.libs[id];
  check(lib, "翻译源不存在");
  check(
    allowLocal || online(lib) || remoteLibrary(lib),
    "仅在线来源和远程仓库有缓存",
  );
  return lib;
}

export function libraryCache(id) {
  return sourceEntries(state, getLibrary(state, id));
}

export async function manageLibrary(action, id, revision) {
  const labels = {
    copyLibrary: "复制翻译源",
    clearCache: "清空翻译源缓存",
    generateLocal: "生成本地词典",
    convertLocal: "转为本地词典",
  };
  check(Object.hasOwn(labels, action), "未知翻译源操作");
  await write(
    (s) => {
      const lib = getLibrary(s, id, action === "copyLibrary");
      check(lib.revision === revision, "来源已变更，请重新操作");
      if (action === "copyLibrary") return copyLibrary(s, lib);
      const { name, enabled, order, priority } = lib;
      let entries;
      if (action !== "clearCache") {
        entries = libraryEntries(s, lib);
        check(Object.keys(entries).length, "缓存中没有可用译名");
        if (action === "generateLocal")
          return insertLibrary(
            s,
            {
              ...(forAchievements(lib)&&{content:"achievements"}),
              name: name.slice(0, 506) + "（本地词典）",
              platform: "local",
              enabled: false,
              entries,
            },
            id,
          );
      }
      checkIdle(id);
      check(!syncing(lib), "正在同步翻译源，请稍后重试。");
      // A new revision invalidates pending previews and stale lookup results.
      const next = { ...lib, revision: crypto.randomUUID() };
      const patch = { libs: { [id]: next } };
      if (online(lib)) clearSource(s, patch, lib);
      if (action === "convertLocal") {
        patch.libs[id] = {
          id,
          name,
          enabled,
          order,
          priority,
          platform: "local",
          entries,
          ...(forAchievements(lib)&&{content:"achievements"}),
          revision: next.revision,
        };
        patch.credentials = removeCredentials(lib);
        patch.jobs = { ["blocked:" + id]: null };
        patch.settings = {
          libraryOrder: libraryList(s.libs, s.settings.libraryOrder).map(
            (l) => l.id,
          ),
        };
      } else if (remoteLibrary(lib)) {
        // The next pull must fetch the file even if the remote ETag is unchanged.
        Object.assign(next, {
          entries: {},
          versions: {},
          activeSource: null,
          synced: null,
          fileUpdated: null,
          etag: null,
          sha: null,
          error: null,
          sourceErrors: [],
        });
      }
      return patch;
    },
    { action: labels[action] },
  );
  if (action === "convertLocal") await scheduleAutoPush();
  notify();
}

export async function importLibrary(file, name, id) {
  if(file?.format===achievementFormat){
    const entries=await parseDictionary({content:"achievements"},file);
    const count=Object.keys(entries).length;
    check(count,"词典没有成就译文");
    await write(s=>{
      if(id===undefined)return insertLibrary(s,{name:title(file.libraryName||name),platform:"local",content:"achievements",entries,enabled:true});
      const lib=s.libs[id];
      check(forAchievements(lib)&&lib.platform==="local","只能合并到成就本地词典");
      return {libs:{[id]:{...lib,entries:{...lib.entries,...entries},revision:crypto.randomUUID()}}};
    },{backupLabel:"导入成就翻译源"});
    notify();return {count};
  }
  check(!forAchievements(state.libs[id]),"请选择成就词典文件");
  const steamBuff = file?.type === "steam-buff-names";
  const entries = steamBuff ? parseSteamBuff(file) : parseFile(file);
  const count = Object.keys(entries).length;
  check(count, "文件中没有可导入的译名");
  for (const entry of Object.values(entries)) entry.locked = false;
  await write((s) => {
    if (id === undefined)
      return newDictionary(s, file.libraryName ?? name, entries);
    const lib = s.libs[id];
    check(lib?.platform === "local", "只能导入到已有的本地词典");
    if (id === "manual") return manualPatch(s, entries, false);
    return {
      libs: { [id]: { ...lib, entries: { ...lib.entries, ...entries } } },
    };
  }, { backupLabel: `导入翻译源「${name}」` });
  notify();
  return { count, skipped: steamBuff ? file.items.length - count : 0 };
}

export async function importFile(file, name) {
  const steamBuff = file?.type === "steam-buff-names";
  const records = steamBuff ? parseSteamBuff(file) : parseFile(file);
  let conflicts = 0;
  await write((s) => {
    const entries = {},
      rules = {},
      changes = {};
    for (const [key, e] of Object.entries(records)) {
      if (!e.locked) {
        entries[key] = e;
        continue;
      }
      if (s.rules[key] || s.manual[key]) {
        conflicts++;
        continue;
      }
      rules[key] = { mode: "locked", name: e.name, updated_at: e.updated_at };
      changes[key] = { ...e, source: "locked" };
    }
    const dictionary = Object.keys(entries).length
      ? newDictionary(s, name, entries)
      : {};
    return { ...dictionary, rules, changes };
  }, { backupLabel: `导入译名「${name}」` });
  notify();
  const total = Object.keys(records).length;
  if (steamBuff)
    return { count: total, skipped: file.items.length - total, conflicts };
  return { count: total - conflicts, conflicts };
}

export async function selectSource(id, library, smartKey) {
  check(validId(id) && typeof library === "string", "翻译来源无效");
  await write((s) => {
    check(hasRecord(s, id), "游戏记录已更新，请刷新页面后重试。");
    check(s.rules[id]?.mode !== "locked", "请先解锁译名");
    if (library === "original")
      return { rules: { [id]: { mode: "original", updated_at: now() } } };
    const row = resolve(s, id, s.games[id]?.original);
    const choice = sourceCandidate(row.candidates, library, smartKey);
    check(choice, "该来源的译名已不可用，请重新选择。");
    return {
      rules: {
        [id]: {
          mode: "source",
          library,
          updated_at: now(),
          ...(library === "smart" && { smartKey }),
        },
      },
    };
  }, { action: library === "original" ? "保留原文" : "切换翻译来源" });
  notify([id]);
}

export async function deleteGames(ids) {
  check(Array.isArray(ids) && ids.length && ids.every(validId), "无效的 AppID");
  const targets = new Set(ids);
  await write((s) => {
    for (const id of targets)
      check(hasRecord(s, id), "游戏记录已更新，请刷新页面后重试。");
    const remove = Object.fromEntries([...targets].map((id) => [id, null]));
    const patch = {
      games: remove,
      rules: remove,
      organization: remove,
      changes: remove,
      history: remove,
    };
    for (const store of providerIds.map(storeFor)) {
      for (const key of Object.keys(s[store])) {
        if (targets.has(key.split(":").at(-1)))
          (patch[store] ??= {})[key] = null;
      }
    }
    return patch;
  }, { backupLabel: "删除本地游戏记录" });
  notify([...targets], true);
}

export function backupLookups(s, ids, label, includeRules = false) {
  const keys = Object.fromEntries(ids.map((id) => [id, null]));
  const plan = { changes: keys };
  if (includeRules) plan.rules = keys;
  for (const lib of ordered(s.libs, s.settings.libraryOrder).filter(online)) {
    const entries = (plan[storeFor(lib.platform)] ??= {});
    for (const id of ids) entries[cacheKey(lib, id)] = null;
  }
  backup(s, plan, label);
  return plan.backups ? { backups: plan.backups } : {};
}
export async function batch(ids, action, name, bulk = false) {
  check(Array.isArray(ids) && ids.length && ids.every(validId), "无效的 AppID");
  const result = { ok: 0, skipped: 0, failed: 0 };
  if (action === "refresh" || action === "fill") {
    check(canQuery(state), "请关闭离线模式并启用至少一个在线翻译源。");
    if (bulk)
      await write((s) => {
        const keys = Object.fromEntries(
          ids
            .filter(
              (id) =>
                action === "refresh" ||
                ["pending", "error", "missing"].includes(
                  resolve(s, id, s.games[id]?.original).status,
                ),
            )
            .map((id) => [id, null]),
        );
        return backupLookups(
          s,
          Object.keys(keys),
          action === "refresh" ? "批量刷新" : "批量汉化",
        );
      }, { action: action === "refresh" ? "批量刷新" : "批量汉化" });
    await Promise.all(
      ids.map(async (id) => {
        if (
          action === "fill" &&
          !["pending", "error", "missing"].includes(
            resolve(state, id, state.games[id]?.original).status,
          )
        ) {
          result.skipped++;
          return;
        }
        try {
          if (await lookup(id, action)) result.ok++;
          else result.skipped++;
        } catch (e) {
          result.failed++;
          result.error = e.message;
        }
      }),
    );
  } else {
    check(
      [
        "manual",
        "clearManualName",
        "lock",
        "auto",
        "original",
        "unlock",
      ].includes(action),
      "未知操作",
    );
    await write(
      (s) => {
        const rules = {},
          manual = {},
          games = {};
        for (const id of ids) {
          const row = resolve(s, id, s.games[id]?.original);
          if (
            (action === "lock" && !row.choice) ||
            (action === "clearManualName" && !row.manualName) ||
            (row.mode === "locked" &&
              !["unlock", "manual", "clearManualName"].includes(action)) ||
            (action === "auto" && row.mode === "auto") ||
            (action === "original" && row.mode === "original") ||
            (action === "unlock" && row.mode !== "locked")
          ) {
            result.skipped++;
            continue;
          }
          const updated_at = now();
          const previous = s.rules[id];
          if (action === "manual") {
            manual[id] = {
              name: title(name),
              source: "manual",
              locked: false,
              updated_at,
            };
            if (row.mode !== "locked")
              rules[id] = { mode: "source", library: "manual", updated_at };
          } else if (action === "clearManualName") {
            manual[id] = null;
          } else if (action === "lock") {
            rules[id] = {
              mode: "locked",
              name: row.choice.name,
              updated_at,
              origin: row.choice.library,
              label: row.choice.label,
              library: previous?.library,
              ...(previous?.smartKey && { smartKey: previous.smartKey }),
            };
          } else if (
            action === "unlock" &&
            previous.library &&
            (previous.library !== "manual" || row.manualName)
          ) {
            rules[id] = {
              mode: "source",
              library: previous.library,
              ...(previous.smartKey && { smartKey: previous.smartKey }),
              updated_at,
            };
          } else {
            rules[id] =
              action === "original" ? { mode: "original", updated_at } : null;
          }
          if (!s.games[id]) games[id] = { original: "" };
          result.ok++;
        }
        return { rules, manual, games };
      },
      {
        backupLabel: bulk ? "批量修改规则" : undefined,
        action:
          (bulk ? "批量" : "") +
          {
            manual: "修改手动翻译",
            clearManualName: "清除手动翻译",
            lock: "锁定译文",
            unlock: "解锁译文",
            auto: "恢复自动选择",
            original: "保留原文",
          }[action],
      },
    );
  }
  notify(ids);
  return result;
}

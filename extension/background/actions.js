import { state, write, backup } from "./db.js";
import { configuredGameLinks } from "../shared/game-links.js";
import {
  title,
  check,
  now,
  parseFile,
  parseSteamBuff,
  resolve,
  ordered,
  libraryList,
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
import { bindMirrors } from "./mirrors.js";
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
      "译名库列表已更新，请重新排序。",
    );
    return { settings: { libraryOrder: ids } };
  }, { action: "调整译名库优先级" });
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
    return entry.until <= Date.now() ? "无结果（缓存已过期）" : "无结果";
  const reason = sourceStatus(lib.id);
  if (reason) return "来源暂停（" + reason + "）";
  if (providers[lib.platform].secret && !state.credentials[lib.id])
    return "待配置";
  return "未查询";
}

export function snapshot() {
  const list = libraryList(state.libs, state.settings.libraryOrder);
  const sources = list.filter(isLookupSource);
  const libs = list.filter((l) => l.enabled);
  const targets = libs.filter(
    (lib) => lib.access === "auth_write" && state.credentials[lib.id],
  );
  const all = new Set([
    ...Object.keys(state.games),
    ...Object.keys(state.rules),
    ...Object.keys(state.organization),
  ]);
  if (!state.prefs.includeTools) {
    for (const id of all) if (state.games[id]?.appType === 4) all.delete(id);
  }
  const owned =
    state.settings.ownedAppIds && new Set(state.settings.ownedAppIds);
  const rows = Array.from(all, (id) => {
    const row = resolve(state, id, state.games[id]?.original, libs);
    if (row.status === "error" || row.status === "missing")
      row.queryDetails = sources
        .map((lib) => `${lib.name} · ${queryResult(lib, id)}`)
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
            prompt: aiPrompt(l.prompt ?? state.credentials[l.id]?.prompt),
          }
        : {}),
      blocked: sourceStatus(l.id),
      count: online(l)
        ? Object.values(sourceEntries(state, l)).filter((e) => e.name).length
        : Object.keys(entries).length,
      syncing: syncing(l),
    })),
  };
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
          ? "编辑手动指定词库"
          : "清空手动指定词库",
      },
    );
    notify();
    return { id };
  }
  let refresh = false;
  let isOnline;
  await write(({ libs, prefs, credentials, settings }) => {
    checkIdle(id);
    const old = Object.hasOwn(libs, id) ? libs[id] : null;
    check(!input.id || old, "译名库不存在");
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
      const keys = [id, ...(old.mirrors ?? []).map((m) => m.sourceId)];
      const patch = {
        libs: { [id]: null },
        settings: {
          libraryOrder: libraryList(libs, settings.libraryOrder)
            .map((l) => l.id)
            .filter((key) => key !== id),
        },
        credentials: Object.fromEntries(keys.map((k) => [k, null])),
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
              prompt: previous.prompt,
            }
          : {}),
      };
      const config = sourceOptions({ ...base, ...input, platform });
      const auth = sourceAuth({ ...input, ...config, platform }, old, previous);
      patch.credentials = { [id]: auth };
      Object.assign(lib, config, { entries: {} });
      if (
        old &&
        (JSON.stringify(sourceOptions(base)) !== JSON.stringify(config) ||
          previous?.key !== auth?.key ||
          previous?.clientId !== auth?.clientId)
      )
        clearSource(state, patch, old);
    } else if (platform === "local") {
      lib.entries =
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
          entries: {},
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
  }, { action: remove ? "删除译名库" : input.id ? "修改译名库" : "添加译名库" });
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

function newDictionary(s, name, entries) {
  const id = crypto.randomUUID();
  return {
    libs: {
      [id]: {
        id,
        name: title(name),
        platform: "local",
        enabled: true,
        priority: 100,
        order: Date.now(),
        entries,
      },
    },
    settings: {
      libraryOrder: [
        ...libraryList(s.libs, s.settings.libraryOrder).map((l) => l.id),
        id,
      ],
    },
  };
}

export async function importLibrary(file, name, id) {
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
  }, { backupLabel: "导入译名库 · " + name });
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
  }, { backupLabel: "导入译名 · " + name });
  notify();
  const total = Object.keys(records).length;
  if (steamBuff)
    return { count: total, skipped: file.items.length - total, conflicts };
  return { count: total - conflicts, conflicts };
}

export async function selectSource(id, library) {
  check(validId(id) && typeof library === "string", "译名来源无效");
  await write((s) => {
    check(hasRecord(s, id), "游戏记录已更新，请刷新页面后重试。");
    check(s.rules[id]?.mode !== "locked", "请先解锁译名");
    if (library === "original")
      return { rules: { [id]: { mode: "original", updated_at: now() } } };
    const row = resolve(s, id, s.games[id]?.original);
    const choice = row.candidates.find((c) => c.library === library);
    check(choice, "该来源的译名已不可用，请重新选择。");
    return {
      rules: { [id]: { mode: "source", library, updated_at: now() } },
    };
  }, { action: library === "original" ? "使用游戏原名" : "切换译名来源" });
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
    check(canQuery(state), "请关闭离线模式并启用至少一个在线译名库。");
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
            };
          } else if (
            action === "unlock" &&
            previous.library &&
            (previous.library !== "manual" || row.manualName)
          ) {
            rules[id] = {
              mode: "source",
              library: previous.library,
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
            manual: "修改手动译名",
            clearManualName: "清除手动译名",
            lock: "锁定译名",
            unlock: "解锁译名",
            auto: "恢复自动汉化",
            original: "使用游戏原名",
          }[action],
      },
    );
  }
  notify(ids);
  return result;
}

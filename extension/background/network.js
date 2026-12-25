import {forAchievements,parseDictionary,mergeAchievementChanges} from "./achievement-library.js";
import { broadcastChanges, read, state, write } from "./db.js";
import { queueAppTypes, cancelAppTypes, appParents } from "./app-types.js";
import { fetchAiModels, queryAiBatch, queryProvider, queryTextBatch, queryRetranslation } from "./providers.js";
import { addStoreHints } from "./store-descriptions.js";
import { readSnapshot } from "./mirrors.js";
import {
  credential,
  readPrivate,
  pendingRows,
  automaticRows,
  mergeSelected,
  putFile,
} from "./repository.js";
import {
  aiAccess,
  check,
  remoteLibrary,
  ordered,
  online,
  providers,
  providerPermission,
  providerIds,
  storeFor,
  cached,
  cacheKey,
  hasRecord,
  isLookupSource,
  repositoryURL,
  parseFile,
  now,
  resolve,
} from "../shared/model.js";

let channel = new AbortController();
let onlineChannel = new AbortController();
const running = new Map();
function limitConcurrency(limit) {
  const queue = [];
  let active = 0;
  function drain() {
    while (queue.length && active < limit()) {
      active++;
      queue.shift()();
    }
  }
  return async (work) => {
    await new Promise((resolve) => {
      queue.push(resolve);
      drain();
    });
    try {
      return await work();
    } finally {
      active--;
      drain();
    }
  };
}
const queues = Object.fromEntries(
  providerIds.map((key) => [
    key,
    limitConcurrency(() => key === "ai" ? state.prefs.aiConcurrency : providers[key].concurrency ?? 1),
  ]),
);
export function sourcePause(key) {
  const status = state.jobs["blocked:" + key];
  if (status?.until > Date.now()) return status;
}
export function sourceStatus(key) {
  return sourcePause(key)?.message ?? "";
}
export function resetSource(key) {
  return write(() => ({ jobs: { ["blocked:" + key]: null } }), { action: "解除来源暂停" });
}
export async function listAiModels({ id, endpoint, key }) {
  check(!state.prefs.offline, "离线模式下无法获取模型");
  if (id) check(state.libs[id]?.platform === "ai", "AI 来源不存在");
  const access = aiAccess({ endpoint, key }, id && state.credentials[id]);
  const { signal } = onlineChannel;
  await checkAccess({ platform: "ai", endpoint: access.endpoint });
  return fetchAiModels(access, signal);
}

export function translateContent(lib, payload, jobSignal, allowed) {
  const signal=AbortSignal.any([onlineChannel.signal,jobSignal]);
  return queues.ai(async () => {
    signal.throwIfAborted();
    check(
      !state.prefs.offline &&
        lib.enabled &&
        state.libs[lib.id] === lib &&
        lib.platform === "ai",
      "AI 翻译源不可用",
    );
    check(!sourcePause(lib.id), "AI 翻译源已暂停");
    await checkAccess(lib);
    check(allowed(), '成就任务已暂停');
    return queryTextBatch(
      payload,
      state.credentials[lib.id],
      signal,
      state.settings.glossary,
      state.prefs.textPrompts,
    );
  });
}

export function retranslateBatch(lib, prompt, prepare, taskSignal) {
  const signal = AbortSignal.any([onlineChannel.signal, taskSignal]);
  return queues.ai(async () => {
    signal.throwIfAborted();
    check(!state.prefs.offline, "离线模式下无法重译");
    check(!sourcePause(lib.id), "AI 翻译源已暂停");
    try {
      await checkAccess(lib);
      signal.throwIfAborted();
      check(state.libs[lib.id] === lib && lib.enabled && lib.platform === "ai", "AI 来源已变更");
      const items = prepare();
      const parents = await appParents(items.map((item) => item.appid), signal);
      signal.throwIfAborted();
      check(state.libs[lib.id] === lib && !sourcePause(lib.id), "AI 来源已变更或暂停");
      // Read current effective names after the metadata request and recheck the
      // selected rows before sending any titles to the configured AI service.
      const batch = prepare(parents);
      const rows = await queryRetranslation(batch, state.credentials[lib.id], signal, prompt);
      const references = new Map(batch.map((item) => [item.appid, item.baseTranslation]));
      return rows.map((row) => ({ ...row, baseTranslation: references.get(row.id) }));
    } catch (error) {
      if (error.stop || error.pause)
        await pauseSource(lib, signal, error, Date.now() + 300000);
      throw error;
    }
  });
}

function providerAccess(lib) {
  const auth = state.credentials[lib.id];
  if (lib.platform !== "ai" || !auth) return auth;
  return { ...auth, prompt: (lib.prompt ?? auth.prompt) || state.prefs.aiPrompt };
}

export async function testProvider(key) {
  const lib = state.libs[key];
  const { signal } = onlineChannel;
  check(online(lib) && lib.enabled && !state.prefs.offline, "当前无法测试");
  await checkAccess(lib);
  const query = () => {
    check(state.libs[key] === lib, "翻译源已变更");
    return queryProvider(
      lib.platform,
      "570",
      "Dota 2",
      providerAccess(lib),
      signal,
      lib,
      state.settings.glossary,
    );
  };
  const data = await (lib.platform === "ai" ? queues.ai(query) : query());
  await resetSource(key);
  return data.name;
}

export function cancel(all) {
  onlineChannel.abort();
  flushAi();
  onlineChannel = new AbortController();
  if (all) {
    cancelAppTypes();
    channel.abort();
    channel = new AbortController();
  }
}

// Steam desktop windows aren't always listed by chrome.tabs.query.
export function publishNameSettings() {
  const { display, nameTemplate, replacements, skip } = state.prefs;
  return chrome.storage.local.set({
    nameSettings: { display, nameTemplate, replacements, skip },
  });
}

export function notify(ids, removed = false) {
  if (ids && !removed) ids = ids.filter((id) => hasRecord(state, id));
  if(!ids)chrome.storage.local.set({textRevision:crypto.randomUUID()});
  broadcastChanges(ids, removed);
}

function share(key, work) {
  if (running.has(key)) return running.get(key);
  const p = work().finally(() => running.delete(key));
  running.set(key, p);
  return p;
}

async function request(url, signal, etag) {
  check(!state.prefs.offline, "当前处于离线模式");
  const result = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    headers: etag ? { "If-None-Match": etag } : {},
  });
  if (result.status === 304 && etag) return null;
  check(result.ok, "HTTP " + result.status);
  const body = await result.json();
  return { body, etag: result.headers.get("etag") };
}

export async function testSource(lib, parentId) {
  check(!state.prefs.offline, "当前处于离线模式");
  const old = parentId
    ? state.libs[parentId]?.mirrors?.find((m) => m.sourceId === lib.sourceId)
    : state.libs[lib.id];
  const token = credential(
    lib,
    old,
    state.credentials[parentId ? old?.sourceId : lib.id],
  );
  const result = token
    ? await readPrivate(lib, token, channel.signal)
    : await request(repositoryURL(lib), channel.signal);
  return Object.keys(await parseDictionary(lib,result.body)).length;
}

async function fetchLibrary(lib, signal) {
  return readSnapshot(lib, signal, (source, index, etag) => {
    check(state.libs[lib.id] === lib, "配置已变化");
    return source.access && source.access !== "public_read"
      ? readPrivate(
          source,
          state.credentials[index ? source.sourceId : lib.id],
          signal,
        )
      : request(repositoryURL(source), signal, etag);
  });
}

const previews = new Map();
export async function previewPull(id) {
  const lib = state.libs[id],
    signal = channel.signal;
  check(
    lib?.enabled && remoteLibrary(lib) && !state.prefs.offline,
    "当前不可同步",
  );
  checkIdle(id);
  const snapshot = await fetchLibrary(lib, signal);
  check(!signal.aborted && state.libs[id] === lib, "配置已变更，请重新预览。");
  const rows = [];
  for (const key of new Set([
    ...Object.keys(lib.entries),
    ...Object.keys(snapshot.entries),
  ])) {
    if(forAchievements(lib)){
      const prior=lib.entries[key],incoming=snapshot.entries[key],row=incoming??prior;
      if(prior?.translation===incoming?.translation)continue;
      const local=state.texts[key];
      const conflict=local?.keep?"保留原文":local?.locked||local?.source==="手动指定"||local?.preferred||local?.official?local.translation:null;
      rows.push({id:key,appId:row.appId,original:row.original,hidden:row.hidden,field:row.kind,before:prior?.translation,after:incoming?.translation,kind:!prior?"新增":!incoming?"删除":"修改",conflict:conflict!==incoming?.translation?conflict:null});
      continue;
    }
    const before = lib.entries[key]?.name,
      after = snapshot.entries[key]?.name;
    if (before === after) continue;
    const rule = state.rules[key];
    const local =
      rule?.mode === "original"
        ? "保留原文"
        : (rule?.name ?? state.manual[key]?.name);
    rows.push({
      id: key,
      before,
      after,
      kind: !before ? "新增" : !after ? "删除" : "修改",
      conflict: local && local !== after ? local : null,
    });
  }
  const key = crypto.randomUUID();
  previews.set(id, { lib, snapshot, key, signal });
  return {
    key,
    rows,
    activeSource: snapshot.activeSource,
    sourceErrors: snapshot.sourceErrors,
  };
}
export async function applyPull(id, key) {
  const preview = previews.get(id);
  await write((s) => {
    checkIdle(id);
    check(
      preview &&
        preview.key === key &&
        preview.lib === s.libs[id] &&
        !preview.signal.aborted &&
        !s.prefs.offline &&
        !syncing(preview.lib),
      "预览已失效，请重新同步",
    );
    return {
      libs: {
        [id]: {
          ...preview.lib,
          ...preview.snapshot,
          ...initialPushVersion(preview.lib, preview.snapshot),
          synced: now(),
          error: null,
        },
      },
    };
  }, { action: "应用同步预览" });
  previews.delete(id);
  notify();
  return Object.keys(preview.snapshot.entries).length;
}
export function sync(id, automatic = false) {
  const lib = state.libs[id];
  check(lib?.enabled && remoteLibrary(lib), "翻译源不可同步");
  check(!pushing.has(id), "正在推送译名，请在推送完成后同步。");
  check(!state.prefs.offline, "当前处于离线模式");
  const signal = channel.signal;
  return share("sync:" + id + ":" + lib.revision, async () => {
    let result, error;
    try {
      result = await fetchLibrary(lib, signal);
    } catch (e) {
      error = e.message;
    }
    await write(({ libs, prefs }) => {
      check(
        !signal.aborted &&
          !prefs.offline &&
          libs[id]?.revision === lib.revision,
        "配置已变更，同步已取消",
      );
      const next = error
        ? { ...lib, error }
        : {
            ...lib,
            error: null,
            synced: now(),
            ...result,
            ...initialPushVersion(lib, result),
          };
      return { libs: { [id]: next } };
    }, { action: automatic ? "自动同步翻译源" : "同步翻译源", automatic });
    if (error) throw new Error(error);
    notify();
    return Object.keys(result.entries).length;
  });
}

// Scheduled pulls must not silently approve remote edits for a pending push.
function initialPushVersion(lib, result) {
  if (
    lib.autoPushSince &&
    !lib.autoPushSha &&
    result.activeSource === lib.sourceId &&
    result.sha
  )
    return { autoPushSha: result.sha };
  return {};
}

const pushAlarm = "github-auto-push";
export async function scheduleAutoPush() {
  const enabled =
    !state.prefs.offline &&
    Object.values(state.libs).some((l) => l.enabled && l.autoPushSince);
  if (!enabled) return chrome.alarms.clear(pushAlarm);
  if (!(await chrome.alarms.get(pushAlarm)))
    await chrome.alarms.create(pushAlarm, { periodInMinutes: 5 });
}

export async function runAutoPush() {
  await read();
  for (const id of Object.keys(state.libs)) {
    let lib = state.libs[id];
    if (
      !lib?.enabled ||
      lib.platform !== "github" ||
      lib.access !== "auth_write" ||
      !lib.autoPushSince ||
      lib.autoPushError ||
      state.prefs.offline ||
      pushing.has(id) ||
      syncing(lib)
    )
      continue;
    try {
      if (!lib.autoPushSha) {
        await sync(id, true);
        lib = state.libs[id];
        if (!lib?.autoPushSha) continue;
      }
      if (!automaticRows(state, lib).length) continue;
      await push({ id, sha: lib.autoPushSha, revision: lib.revision }, true);
    } catch (error) {
      await write((s) => {
        if (!lib || s.prefs.offline || s.libs[id] !== lib) return {};
        return { libs: { [id]: { ...lib, autoPushError: error.message } } };
      }, { action: "自动推送失败", automatic: true });
      notify();
    }
  }
}

export async function schedule(startup = false) {
  const { prefs, libs, settings } = await read();
  await scheduleAutoPush();
  const period = { daily: 1440, weekly: 10080 }[prefs.schedule];
  if (!period || prefs.offline) await chrome.alarms.clear("sync");
  if (prefs.offline) return;
  queueAppTypes(Object.keys(state.games));
  const due = period && Date.now() >= (settings.lastRun ?? 0) + period * 60000;
  if (period) {
    const last = due || !settings.lastRun ? Date.now() : settings.lastRun;
    if (last !== settings.lastRun)
      await write(() => ({ settings: { lastRun: last } }), { action: "更新同步时间", automatic: true });
    await chrome.alarms.create("sync", { when: last + period * 60000 });
  }
  if ((startup && prefs.schedule === "startup") || due) {
    if (state.prefs.offline) return;
    const jobs = Object.values(libs)
      .filter((l) => l.enabled && remoteLibrary(l))
      .map((l) => sync(l.id, true));
    for (const r of await Promise.allSettled(jobs))
      if (r.status === "rejected") console.warn(r.reason);
  }
}

export function syncing(lib) {
  return running.has("sync:" + lib.id + ":" + lib.revision);
}

const pushing = new Set();
export function prepareRestore() {
  check(!pushing.size, "请等待译名推送完成后再恢复");
  cancel(true);
  previews.clear();
}
function writable(id) {
  const lib = state.libs[id];
  check(lib?.enabled && lib.access === "auth_write", "该翻译源未启用授权读写");
  check(!state.prefs.offline, "当前处于离线模式");
  check(!syncing(lib), "正在同步翻译源，请稍后重试。");
  return lib;
}

export function checkIdle(id) {
  check(!pushing.has(id), "正在推送译名，请稍后重试。");
}

export async function preview(id) {
  checkIdle(id);
  const lib = writable(id);
  const { body, sha } = await readPrivate(
    lib,
    state.credentials[id],
    channel.signal,
  );
  const remote=await parseDictionary(lib,body);
  check(writable(id).revision === lib.revision, "仓库配置已变更，请重新预览。");
  return {
    sha,
    revision: lib.revision,
    rows: pendingRows(state, lib, remote),
  };
}

export async function push({ id, sha, revision, selected }, automatic = false) {
  checkIdle(id);
  const lib = writable(id);
  check(revision === lib.revision, "仓库配置已变更，请重新预览。");
  pushing.add(id);
  const signal = channel.signal,
    token = state.credentials[id];
  try {
    const latest = await readPrivate(lib, token, signal);
    check(latest.sha === sha, "远端文件已变化，请重新预览");
    const remote=await parseDictionary(lib,latest.body);
    await read();
    check(
      !signal.aborted && writable(id).revision === revision,
      "推送已取消，请重新预览",
    );
    if (automatic) {
      check(
        lib.autoPushSince && lib.autoPushSha === sha,
        "自动推送已关闭或配置已变化",
      );
      selected = automaticRows(state, lib);
      if (!selected.length) return 0;
    }
    const { file, pushed } = forAchievements(lib)
      ? mergeAchievementChanges(state,lib,latest.body,remote,selected)
      : mergeSelected(state, lib, latest.body, selected);
    const nextSha = await putFile(
      lib,
      token,
      signal,
      file,
      sha,
      selected.length,
    );
    await write((s) => {
      check(
        !signal.aborted && s.libs[id]?.revision === revision,
        "远端可能已更新，请同步后核对",
      );
      return {
        libs: {
          [id]: {
            ...lib,
            pushed,
            sha: nextSha,
            ...(lib.autoPushSince
              ? { autoPushSha: nextSha, autoPushError: null }
              : {}),
            activeSource: lib.sourceId,
            versions: {
              ...lib.versions,
              [lib.sourceId]: { sha: nextSha, etag: null },
            },
            fileUpdated: file.updated_at,
            sourceErrors: [],
            entries: forAchievements(lib)?file.entries:parseFile(file),
            synced: now(),
            error: null,
          },
        },
      };
    }, { action: automatic ? "自动推送译名" : "推送译名", automatic });
    notify();
    return selected.length;
  } finally {
    pushing.delete(id);
  }
}

async function checkAccess(lib) {
  const origin = providerPermission(
    lib.platform,
    lib.endpoint ?? state.credentials[lib.id]?.endpoint,
  );
  if (origin && !(await chrome.permissions.contains({ origins: [origin] })))
    throw Object.assign(new Error("请重新授予该来源的域名访问权限。"), {
      pause: true,
    });
}
// Collect only titles that reached this AI source after higher-priority lookups.
// Flush partial batches when all lookups are ready, including those already
// queued for AI. A slow non-AI provider must not hold up a batch indefinitely.
const pendingAi = new Map();
let activeLookups = 0;
let waitingAi = 0;

function flushAi() {
  for (const group of pendingAi.values()) dispatchAi(group);
}

function enqueueAi(lib, signal, appid, title, mode) {
  if (!title) return { skipped: "缺少原名", name: "" };
  let group = pendingAi.get(lib);
  if (!group) {
    group = { lib, signal, items: [] };
    pendingAi.set(lib, group);
    group.timer = setTimeout(() => dispatchAi(group), 1500);
  }
  return new Promise((resolve, reject) => {
    group.items.push({ appid, title, mode, resolve, reject });
    waitingAi++;
    if (group.items.length >= state.prefs.aiBatchSize) dispatchAi(group);
    if (waitingAi === activeLookups) queueMicrotask(flushReadyAi);
  }).finally(() => {
    waitingAi--;
  });
}

function flushReadyAi() {
  if (pendingAi.size && waitingAi === activeLookups) flushAi();
}

async function pauseSource(lib, signal, error, until) {
  await write((s) => {
    signal.throwIfAborted();
    check(s.libs[lib.id] === lib, "翻译源已变更");
    return {
      jobs: { ["blocked:" + lib.id]: { until, message: error.message } },
    };
  }, { action: "暂停查询来源", automatic: true });
}

function dispatchAi({ lib, signal, items, timer }) {
  clearTimeout(timer);
  pendingAi.delete(lib);
  void queues.ai(async () => {
    try {
      signal.throwIfAborted();
      check(state.libs[lib.id] === lib, "翻译源已变更");
      const reason = sourceStatus(lib.id);
      if (reason) {
        for (const item of items) item.resolve({ blocked: true, error: reason });
        return;
      }
      await checkAccess(lib);
      check(state.libs[lib.id] === lib, "翻译源已变更");
      const games = new Map();
      const explicit = new Set();
      for (const { appid, title, mode, resolve: done } of items) {
        if (
          autoDisabled(mode) ||
          !hasRecord(state, appid) ||
          state.games[appid]?.original !== title
        ) {
          done(null);
          continue;
        }
        if (mode !== "refresh") {
          const row = resolve(state, appid, title);
          if (!eligible(row) || (mode === "fill" && row.choice)) {
            done(null);
            continue;
          }
        }
        if (mode !== "auto") explicit.add(appid);
        games.set(appid, { appid, title });
      }
      if (!games.size) return;
      let batch = [...games.values()];
      await addStoreHints(batch, signal);
      // The setting can change while Steam returns hints for a mixed batch.
      if (!state.prefs.autoTranslateApps) {
        items = items.filter((item) => {
          if (item.mode !== "auto") return true;
          item.resolve(null);
          return false;
        });
        batch = batch.filter(({ appid }) => explicit.has(appid));
        if (!batch.length) return;
      }
      check(state.libs[lib.id] === lib, "翻译源已变更");
      const paused = sourceStatus(lib.id);
      if (paused) {
        for (const item of items) item.resolve({ blocked: true, error: paused });
        return;
      }
      const results = await queryAiBatch(
        batch, providerAccess(lib), signal, state.settings.glossary,
      );
      for (const item of items) {
        const name = results.get(item.appid);
        if (name instanceof Error) item.reject(name);
        else item.resolve({ name });
      }
    } catch (error) {
      // Pause once before the next queued batch can start.
      if (error.stop || error.pause) {
        try {
          await pauseSource(lib, signal, error, Date.now() + 300000);
        } catch (reason) {
          error = reason;
        }
      }
      for (const item of items) item.reject(error);
    }
  });
}

async function fetchCandidate(id, lib, signal, preview, automatic, mode) {
  const key = lib.id,
    store = storeFor(lib.platform),
    index = cacheKey(lib, id),
    original = state.games[id]?.original;
  let entry;
  try {
    let data;
    if (lib.platform === "ai") {
      data = await enqueueAi(lib, signal, id, original, mode);
      if (!data || data.blocked) return data;
    } else {
      await checkAccess(lib);
      if (autoDisabled(mode)) return null;
      data = await queryProvider(
        lib.platform, id, original, state.credentials[key], signal, lib,
      );
    }
    entry = {
      ...data,
      source: key,
      updated_at: now(),
      until: Date.now() + (lib.cacheDays ?? 7) * 86400000,
    };
  } catch (error) {
    signal.throwIfAborted();
    const until = Date.now() + (error.stop || error.pause ? 300000 : 60000);
    if (lib.platform !== "ai" && (error.stop || error.pause))
      await pauseSource(lib, signal, error, until);
    entry = { ...cached(state, lib, id), error: error.message, until };
  }
  if (preview) return entry;
  await write((s) => {
    check(
      !signal.aborted &&
        !s.prefs.offline &&
        s.libs[key] === lib &&
        hasRecord(s, id),
      "查询已取消",
    );
    const patch = { [store]: { [index]: entry } };
    if (
      !entry.error &&
      s.rules[id]?.mode === "source" &&
      s.rules[id].library === key
    ) {
      patch.changes = { [id]: entry.name ? entry : null };
    } else if (!entry.error && !s.rules[id]) {
      const best = ordered(s.libs, s.settings.libraryOrder)
        .filter(online)
        .map((l) => (l.id === key ? entry : cached(s, l, id)))
        .find((e) => e?.name);
      patch.changes = { [id]: best ?? null };
    }
    return patch;
  }, { action: automatic ? "后台查询译名" : "查询译名", automatic });
  return entry;
}

function eligible(row) {
  return (
    row.choice?.library !== "manual" &&
    (row.mode === "auto" ||
      (row.mode === "source" && row.choice?.library !== row.preferred)) &&
    row.status !== "skipped"
  );
}
function autoDisabled(mode) {
  return mode === "auto" && !state.prefs.autoTranslateApps;
}

export function needsLookup(row, libs) {
  if (!state.prefs.autoTranslateApps || state.prefs.offline || !eligible(row))
    return false;
  for (const l of libs) {
    if (!isLookupSource(l)) continue;
    if (!online(l)) {
      if (l.entries[row.id]?.name) return false;
      continue;
    }
    const entry = cached(state, l, row.id);
    if (!sourceStatus(l.id) && !(entry?.until > Date.now())) return true;
    if (entry?.name) return false;
  }
  return false;
}

export async function lookup(id, mode = "auto", report, preview) {
  activeLookups++;
  try {
    return await lookupSources(id, mode, report, preview);
  } finally {
    activeLookups--;
    flushReadyAi();
  }
}

async function lookupSources(id, mode, report, preview) {
  const signal = onlineChannel.signal;
  const errors = [];
  let found = false,
    attempted = false,
    blocked = false;
  for (const lib of ordered(state.libs, state.settings.libraryOrder)) {
    if (!isLookupSource(lib)) continue;
    signal.throwIfAborted();
    if (state.prefs.offline || autoDisabled(mode)) break;
    if (!online(lib)) {
      const name = lib.entries[id]?.name;
      report?.(lib, name ? "local" : "empty", name ?? "本地词典");
      if (mode !== "refresh" && name) break;
      continue;
    }
    const key = lib.id;
    let entry = cached(state, lib, id);
    const blockedReason = sourceStatus(key);
    let fromCache = true;
    if (blockedReason) errors.push(lib.name + "：" + blockedReason);
    else if (mode !== "auto" || !(entry?.until > Date.now())) {
      fromCache = false;
      report?.(lib, "unqueried", "查询已取消");
      const request = preview
        ? "preview:"
        : mode === "refresh"
          ? "refresh:"
          : "name:";
      // A manual fill must not join an automatic lookup about to be dropped.
      const prefix = mode === "fill" && !state.prefs.autoTranslateApps ? "fill:" : request;
      entry = await share(prefix + key + ":" + id, () => {
        const fetch = () =>
          fetchCandidate(id, lib, signal, preview, mode === "auto" || !!report, mode);
        if (lib.platform === "ai") return fetch();
        return queues[lib.platform](async () => {
          signal.throwIfAborted();
          if (!hasRecord(state, id)) return null;
          if (sourceStatus(key))
            return { error: sourceStatus(key), blocked: true };
          if (mode !== "refresh") {
            const row = resolve(state, id, state.games[id]?.original);
            if (!eligible(row) || (mode === "fill" && row.choice)) return null;
          }
          return fetch();
        });
      });
      if (!entry) break;
      if (preview && !entry.blocked)
        preview.push({ library: key, revision: lib.revision, entry });
    }
    if (blockedReason || entry?.blocked) blocked = true;
    else if (!fromCache) attempted = true;
    if (report) {
      if (entry?.name && (fromCache || entry.error))
        report(
          lib,
          "cached",
          blockedReason || entry.error
            ? `${entry.name}（${blockedReason || entry.error}）`
            : entry.name,
        );
      else if (blockedReason || entry?.blocked)
        report(
          lib,
          "unqueried",
          "来源已暂停，" + (blockedReason || entry.error),
        );
      else if (entry?.error) report(lib, "failed", entry.error);
      else if (entry?.skipped) report(lib, "unqueried", entry.skipped);
      else report(lib, entry?.name ? "ok" : "empty", entry?.name);
    }
    if (entry?.error) errors.push(lib.name + "：" + entry.error);
    if (entry?.name) {
      found = true;
      if (mode !== "refresh") break;
    }
  }
  if (blocked && !attempted && !found && report)
    throw Object.assign(new Error(errors.join(" / ")), { deferred: true });
  if (errors.length && !found && !preview) throw new Error(errors.join(" / "));
  return found;
}

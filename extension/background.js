import {installation,jobAction,reconcile} from "./background/achievement-jobs.js";
import {textAction,manageAchievements} from "./background/texts.js";
import { read, state, write, record, queryLogs, latestLogTimes } from "./background/db.js";
import "./background/backup/full-backup.js";
import "./shared/wishlist.js";
import { queueAppTypes, parentIdOf } from "./background/app-types.js";
import { previewRetranslation, applyRetranslation, retranslationPort } from "./background/retranslate.js";
import { validateGameLinks } from "./shared/game-links.js";
import { seriesName, validateGlossary } from "./shared/glossary.js";
import { libraryIndex } from "./shared/search.js";
import { fillAction, progress } from "./background/fill.js";
import { invalidateSharedPrompt } from "./background/sources.js";
import { availableNames, previewNames, applyNames } from "./background/translation.js";
import {
  validatePref,
  maxAiBatchSize,
  organizationData,
  providerPermission,
  check,
  validId,
  appTypes,
  title,
  ordered,
  resolve,
  exportFile,
  exportLibrary,
} from "./shared/model.js";
import {
  cancel,
  lookup,
  needsLookup,
  notify,
  publishNameSettings,
  preview,
  previewPull,
  applyPull,
  push,
  runAutoPush,
  schedule,
  sync,
  testSource,
  listAiModels,
  testProvider,
} from "./background/network.js";
import {
  batch,
  deleteGames,
  selectSource,
  saveLibrary,
  libraryCache,
  manageLibrary,
  importFile,
  importLibrary,
  snapshot,
  reorderLibraries,
} from "./background/actions.js";
import {
  exportSettings,
  importSettings,
  exportLibraries,
  importLibraries,
  undoRule,
  restore,
  listBackups,
} from "./background/backup/recovery.js";

async function query({ items, page }, sender) {
  check(["store", "wishlist", "library", "community"].includes(page), "页面类型无效");
  if (!state.prefs[page] || !state.prefs.translateApps) return {};
  if (page === "wishlist") {
    items = items.filter(({ original }) => !globalThis.steamWishlistPrice(original));
    if (!items.length) return {};
  }
  const games = {};
  for (const { id, original } of items) {
    check(validId(id), "AppID 无效");
    if (state.games[id]?.original !== original)
      games[id] = { original: title(original), page };
  }
  if (Object.keys(games).length)
    await write((s) => {
      // Preserve metadata from the client and Steam Store.
      for (const id of Object.keys(games))
        games[id] = { ...s.games[id], ...games[id] };
      return { games };
    }, { action: "从 Steam 读取游戏", automatic: true });
  queueAppTypes(
    items.map(({ id }) => id),
    state.prefs.display === "custom" &&
      state.prefs.nameTemplate.includes("{英文原名}"),
  );
  // Keep local results for every card, but only query the top-level app online.
  const onDemand = page === "store" && state.prefs.storeOnDemand;
  const detailId = onDemand && sender.frameId === 0
    ? sender.url?.match(/^https:\/\/store\.steampowered\.com\/app\/(\d+)(?:[/?#]|$)/)?.[1]
    : undefined;
  const libs = ordered(state.libs, state.settings.libraryOrder),
    rows = {};
  for (const { id, original } of items) {
    const row = resolve(state, id, original, libs);
    rows[id] = {
      name: row.choice?.name,
      englishName: state.games[id]?.englishName,
      skipped: row.status === "skipped",
      label: row.choice?.label,
      mode: row.mode,
      manualName: row.manualName,
      hasSmart: row.candidates.some((c) => c.library === "smart"),
    };
    if ((!onDemand || id === detailId) && needsLookup(row, libs))
      lookup(id).then(
        () => notify([id]),
        (e) => {
          console.warn("Steam-Zh", e.message);
          notify([id]);
        },
      );
  }
  return rows;
}

async function configure(key, value) {
  value = validatePref(key, value);
  await write((s) => {
    const patch = { settings: { default: { ...s.prefs, [key]: value } } };
    if (key === "aiPrompt") invalidateSharedPrompt(s, patch);
    return patch;
  }, { action: "修改偏好设置" });
  if (key === "offline") cancel(true);
  if(["autoTranslateAchievements","textGroups","offline","library"].includes(key))await reconcile();
  const names = ["display", "nameTemplate", "replacements", "skip"].includes(
    key,
  );
  if (names) await publishNameSettings();
  if (names || key === "includeTools") {
    chrome.runtime.sendMessage({ type: "changed" }).catch(() => {});
    return;
  }
  notify();
  if (key === "offline" || key === "schedule") await schedule();
}

async function handle(m, sender) {
  await read();
  switch (m.type) {
    case "prefs": {
      const { aiPrompt, retranslatePrompt, textPrompts, aiConcurrency, ...displayPrefs } = state.prefs;
      return displayPrefs;
    }
    case "catalog":
    case "libraryIndex": {
      check(
        sender.url?.startsWith("https://steamloopback.host/"),
        "仅游戏库可用",
      );
      if (m.type === "libraryIndex") {
        const { library, librarySearch, librarySort } = state.prefs;
        return {
          ...libraryIndex(state, m.ids),
          enabled: library && state.prefs.translateApps,
          discoverWindows: library && (state.prefs.translateApps || state.prefs.textGroups.includes("achievement")),
          searchEnabled: library && state.prefs.translateApps && librarySearch,
          sortEnabled: library && state.prefs.translateApps && librarySort,
        };
      }
      if (!state.prefs.library || !state.prefs.translateApps) return;
      check(Array.isArray(m.items), "无效的游戏列表");
      const renamed = [];
      const patch = {};
      await write((s) => {
        if (!s.prefs.library || !s.prefs.translateApps) return {};
        const games = {};
        const ownedAppIds = [];
        for (const { id, original, appType, groups, parentAppId } of m.items) {
          check(validId(id), "无效的 AppID");
          check(appTypes.has(appType), "无效的应用类型");
          ownedAppIds.push(id);
          const name = title(original);
          const previous = s.games[id];
          const parent = parentIdOf(id, parentAppId) ?? previous?.parentAppId;
          if (previous?.original !== name) renamed.push(id);
          let memberships = previous?.groups;
          if (groups !== undefined) {
            check(Array.isArray(groups), "无效的分组列表");
            memberships = groups.map((group) => ({
              id: title(group.id),
              name: title(group.name),
            }));
          }
          if (
            previous?.original !== name ||
            previous.appType !== appType ||
            previous.parentAppId !== parent ||
            JSON.stringify(previous.groups) !== JSON.stringify(memberships)
          )
            games[id] = {
              englishName: previous?.englishName,
              englishRetryAt: previous?.englishRetryAt,
              ...(parent && { parentAppId: parent }),
              original: name,
              page: "library",
              appType,
              groups: memberships,
            };
        }
        if (!ownedAppIds.length) return {};
        // Steam's allApps covers all local libraries, including shared games.
        const owned = s.settings.ownedAppIds;
        if (
          owned?.length !== ownedAppIds.length ||
          ownedAppIds.some((id, i) => id !== owned[i])
        )
          patch.settings = { ownedAppIds };
        if (Object.keys(games).length) patch.games = games;
        return patch;
      }, { action: "更新 Steam 游戏库", automatic: true });
      if (patch.settings || patch.games)
        chrome.runtime
          .sendMessage({ type: "changed", catalog: true })
          .catch(() => {});
      return renamed;
    }
    case "query":
      return query(m, sender);
    case "edit":
      return batch([m.id], m.action, m.name);
    case "options":
      return chrome.runtime.openOptionsPage();
  }
  const management = sender.url === chrome.runtime.getURL("options.html");
  if(m.type==="installedGames"){
    check(sender.url?.startsWith("https://steamloopback.host/"),"仅游戏库可用");
    return installation(m.ids);
  }
  if (["textRead","textEdit","textList","achievementStart","achievementPlan","achievementStatus","achievementControl"].includes(m.type)) {
    const url = new URL(sender.url);
    const page = url.hostname === "steamcommunity.com" ? "community" :url.hostname==="steamloopback.host"?"library":"store";
    check(management || ["https://steamcommunity.com","https://store.steampowered.com","https://steamloopback.host"].includes(url.origin),"仅 Steam 页面可用");
    if(m.type.startsWith("achievement"))return jobAction(m,management);
    return textAction(m,management,page);
  }
  const steamTranslation =
    !management &&
    ["previewNames", "availableNames", "applyNames"].includes(m.type);
  if (steamTranslation)
    check(
      /^https:\/\/(steamloopback\.host|store\.steampowered\.com|steamcommunity\.com)\//.test(
        sender.url ?? "",
      ),
      "仅 Steam 游戏页面可切换译名",
    );
  else check(management, "仅管理中心可执行此操作");
  switch (m.type) {
    case "exportAchievements":
    case "importAchievements":
    case "achievementDetails":
    case "achievementBatch":return manageAchievements(m);
    case "queryLogs":
      return queryLogs(m);
    case "snapshot": {
      const times = await latestLogTimes();
      const data = snapshot();
      await Promise.all(data.libs.map(async (lib) => {
        if (lib.platform === "ai" && lib.configured && lib.enabled && !lib.blocked && !data.prefs.offline)
          lib.canRetranslate = await chrome.permissions.contains({
            origins: [providerPermission("ai", lib.endpoint)],
          });
      }));
      for (const row of data.rows)
        row.modifiedAt = times.get(row.id) ?? row.addedAt;
      queueAppTypes(data.rows.map(({ id }) => id));
      return { ...data, job: progress() };
    }
    case "saveGlossary": {
      const glossary = validateGlossary(m.entries);
      await write(() => ({ settings: { glossary } }), { backupLabel: "修改个人术语表" });
      chrome.runtime.sendMessage({ type: "changed" }).catch(() => {});
      return;
    }
    case "previewRetranslation":
      return previewRetranslation(m);
    case "applyRetranslation":
      return applyRetranslation(m);
    case "unifyNames": {
      const { items } = m;
      check(Array.isArray(items) && items.length, "请选择译名");
      await write(() => {
        const { rows, glossary } = snapshot();
        const byId = new Map(rows.map((row) => [row.id, row]));
        const patch = { manual: {}, rules: {} };
        for (const { id, original, before, name } of items) {
          const row = byId.get(id);
          check(
            row &&
              row.original === original &&
              row.choice?.name === before &&
              name &&
              seriesName(row, glossary) === name,
            "译名或术语已变化，请重新预览",
          );
          patch.manual[id] = {
            name: title(name),
            updated_at: new Date().toISOString(),
            locked: false,
            source: "manual",
          };
          patch.rules[id] = {
            mode: "source",
            library: "manual",
            updated_at: patch.manual[id].updated_at,
          };
        }
        return patch;
      }, { backupLabel: "统一系列译名" });
      notify(items.map((item) => item.id));
      return;
    }
    case "saveGameLinks":
      validateGameLinks(m.groups);
      await write(() => ({ settings: { gameLinks: m.groups } }), { action: "修改游戏链接" });
      chrome.runtime.sendMessage({ type: "changed" }).catch(() => {});
      return;
    case "deleteGames":
      return deleteGames(m.ids);
    case "selectSource":
      return selectSource(m.id, m.library, m.smartKey);
    case "reorder":
      return reorderLibraries(m.ids);
    case "fillAll":
      return fillAction(m.action, m.ids);
    case "previewNameBatch":
      check(Array.isArray(m.ids) && m.ids.length <= maxAiBatchSize && m.ids.every(validId), "无效的预览批次");
      return Promise.all(m.ids.map(async (id) => {
        try {
          return await previewNames(id);
        } catch (error) {
          return { id, candidates: [], entries: [], error: error.message };
        }
      }));
    case "previewNames":
      return previewNames(m.id, undefined, steamTranslation);
    case "availableNames":
      return availableNames(m.id, steamTranslation);
    case "applyNames":
      return applyNames(m.items, steamTranslation);
    case "testProvider":
      return testProvider(m.id);
    case "listAiModels":
      return listAiModels(m);
    case "organize":
      await write(() => ({
        organization: { [m.id]: organizationData(m.id, m.value) },
      }), { action: "修改别名和排序名" });
      notify([m.id]);
      return;
    case "set":
      return configure(m.key, m.value);
    case "batch":
      return batch(m.ids, m.action, m.name, true);
    case "history":
      check(validId(m.id), "AppID 无效");
      return (await record("history", m.id)) ?? [];
    case "undo":
      return undoRule(m.id, m.key);
    case "backups":
      return listBackups();
    case "restore":
      return restore(m.id);
    case "exportSettings":
      return exportSettings();
    case "importSettings":
      return importSettings(m.file);
    case "exportLibraries":
      return exportLibraries();
    case "importLibraries":
      return importLibraries(m.file);
    case "previewPull":
      return previewPull(m.id);
    case "applyPull":
      return applyPull(m.id, m.key);
    case "import":
      return importFile(m.file, m.name);
    case "importLibrary":
      return importLibrary(m.file, m.name, m.id);
    case "exportLibrary":
      return exportLibrary(state, m.id);
    case "libraryCache":
      return libraryCache(m.id);
    case "copyLibrary":
    case "clearCache":
    case "generateLocal":
    case "convertLocal":
      return manageLibrary(m.type, m.id, m.revision);
    case "export":
      return exportFile(state, m.ids, m.delta);
    case "save": {
      const old = state.libs[m.lib.id];
      const origin =
        m.lib.enabled &&
        providerPermission(
          m.lib.platform ?? old?.platform,
          m.lib.endpoint ??
            old?.endpoint ??
            state.credentials[m.lib.id]?.endpoint,
        );
      if (origin)
        check(
          await chrome.permissions.contains({
            origins: [origin],
          }),
          "未授予该翻译源访问权限",
        );
      return saveLibrary(m.lib);
    }
    case "localNames": {
      const lib = state.libs[m.id];
      check(lib?.platform === "local", "本地词典不存在");
      if(lib.content==="achievements")return lib.entries;
      return Object.fromEntries(
        Object.entries(lib.entries).map(([id, e]) => [id, e.name]),
      );
    }
    case "remove":
      return saveLibrary(m.lib, true);
    case "test":
      return testSource(m.lib, m.parentId);
    case "sync":
      return sync(m.id);
    case "preview":
      return preview(m.id);
    case "push":
      return push(m);
    default:
      throw new Error("无效请求");
  }
}

chrome.runtime.onConnect.addListener(retranslationPort);
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  handle(m, sender).then(
    (data) => reply({ data }),
    (err) => reply({ error: err.message }),
  );
  return true;
});
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
async function startup(){
  await chrome.alarms.create("achievements",{periodInMinutes:1});
  await schedule(true);
  await reconcile();
}
chrome.runtime.onStartup.addListener(startup);
chrome.runtime.onInstalled.addListener(startup);
chrome.alarms.onAlarm.addListener((alarm) => {
  if(alarm.name==="achievements")void reconcile();
  if (alarm.name === "sync") schedule();
  if (alarm.name === "github-auto-push")
    runAutoPush().catch((error) => console.error("Steam-Zh", error.message));
});

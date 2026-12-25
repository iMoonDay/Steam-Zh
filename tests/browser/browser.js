import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { starter, now } from "../../extension/shared/model.js";
import { testContextMenu, testStoreMenu } from "./context-menu.js";
import { testRemote } from "./remote.js";
import { testRecovery } from "./recovery.js";
import { testMirrors } from "./mirrors.js";
import { testHeybox } from "./heybox.js";
import { testFill } from "./fill.js";
import { testAI } from "./ai.js";
import { testExport } from "./export.js";
import { testOrder } from "./order.js";
import { testLibrarySearch } from "./search.js";
import { testManual } from "./manual.js";
import { testNameSettings } from "./name-settings.js";
import { testDefaultCovers, testLibraryListIcons, testTitles } from "./titles.js";
import { testCommunity, testClientWindows } from "./surfaces.js";
import { readFile } from "node:fs/promises";

const path = resolve("extension");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
context.setDefaultTimeout(5500);
const errors = [];
context.on("page", (page) =>
  page.on("pageerror", (e) => errors.push(e.message)),
);
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const ui = await context.newPage();
  const base = worker.url().split("/background.js")[0];
  await ui.goto(base + "/options.html");
  await ui.addScriptTag({ url: base + "/content/selectors.js" });
  assert.equal(await ui.evaluate(() => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const title = frame.contentDocument.body.appendChild(frame.contentDocument.createElement("span"));
    frame.remove();
    return steamTitles.visible(title, new MutationObserver(() => {}));
  }), false);
  const api = async (type, args = {}) => {
    const result = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
      type,
      ...args,
    });
    if (result.error) throw Error(result.error);
    return result.data;
  };
  await ui.locator("#empty h2").waitFor();
  await ui.locator("#offline").check();
  await ui.waitForFunction(() => document.querySelector("#offline").checked);
  await api("set", { key: "offline", value: true });
  const presets = (await api("snapshot")).libs;
  assert.deepEqual(
    presets.map((l) => l.id),
    ["manual", "heybox", "mymemory"],
  );
  const local = await api("save", {
    lib: { name: "测试词典", platform: "local", enabled: true, names: starter },
  });
  await api("reorder", {
    ids: ["manual", local.id, ...presets.slice(1).map((l) => l.id)],
  });
  await testManual(ui, api, local.id);
  const page = await context.newPage();
  await page.addInitScript(() => {
    const selector = ".UKRxXJKPRQ4- span, #appHubAppName, a[href*='/app/']";
    function sample() {
      const title = document.querySelector(selector);
      if (
        title?.getClientRects().length &&
        getComputedStyle(title).visibility === "visible"
      )
        window.firstVisibleTitle = title.textContent;
      else requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  async function expectFirstTitle(name, view = page) {
    await view.waitForFunction(() => window.firstVisibleTitle !== undefined);
    assert.equal(await view.evaluate(() => window.firstVisibleTitle), name);
  }
  const games = Object.entries(starter);
  const original = [
    "Half-Life 2",
    "Portal",
    "Team Fortress 2",
    "Left 4 Dead 2",
    "Portal 2",
    "Terraria",
    "The Witcher 3",
    "Stardew Valley",
    "Baldur’s Gate 3",
    "Elden Ring",
  ];
  const fixture = games
    .map(
      ([id], i) =>
        `<div class="UKRxXJKPRQ4-"><div><img src="https://steamloopback.host/assets/${id}/abcdef.jpg?c=3"></div><span lang="en">${original[i]}</span></div>`,
    )
    .join("");
  await context.route("https://steamloopback.host/**", (r) =>
    r.request().resourceType() === "image"
      ? r.abort()
      : r.fulfill({
          contentType: "text/html; charset=utf-8",
          body: r.request().url().endsWith("/index.html")
            ? "<body></body>"
            : fixture,
        }),
  );
  await page.goto("https://steamloopback.host/library");
  const expectName = (p, name) =>
    p.waitForFunction(
      (v) => document.querySelector("span")?.textContent === v,
      name,
    );
  await expectName(page, starter[220]);
  await expectFirstTitle(starter[220]);
  assert.deepEqual(
    await page.locator("span").allTextContents(),
    Object.values(starter),
  );
  await page.keyboard.down("AltRight");
  await expectName(page, "Half-Life 2");
  await page.keyboard.up("AltRight");
  await expectName(page, starter[220]);
  const reused = await page.evaluate(async () => {
    document.querySelector("img").src = "/apps/400/a.jpg";
    const title = document.querySelector("span");
    title.textContent = "Portal";
    await Promise.resolve();
    return [title.textContent, getComputedStyle(title).visibility];
  });
  assert.deepEqual(reused, [starter[400], "visible"]);
  await expectName(page, "传送门");
  await api("set", { key: "library", value: false });
  await expectName(page, "Portal");
  await api("set", { key: "library", value: true });
  await expectName(page, "传送门");
  console.log("Library, ten titles, shortcut, node reuse and restore OK");
  await testTitles(context, api);
  await testCommunity(context, api);
  await testClientWindows(context,api);
  const launcher = await context.newPage();
  await launcher.goto("https://steamloopback.host/index.html");
  async function openDesktop(html = fixture) {
    const opened = launcher.waitForEvent("popup");
    await launcher.evaluate((html) => {
      const desktop = window.open("about:blank");
      desktop.document.body.innerHTML = html;
      function sample() {
        const title = desktop.document.querySelector("span");
        if (desktop.getComputedStyle(title).visibility === "visible")
          desktop.firstVisibleTitle = title.textContent;
        else desktop.requestAnimationFrame(sample);
      }
      desktop.requestAnimationFrame(sample);
      window.g_PopupManager = {
        GetPopups: () =>
          [{ m_strName: "SP Desktop_uid0", m_popup: desktop }].values(),
      };
    }, html);
    return opened;
  }
  const desktop = await openDesktop();
  await expectName(desktop, starter[220]);
  await expectFirstTitle(starter[220], desktop);
  await testNameSettings(ui, worker, desktop);
  await desktop.keyboard.down("AltRight");
  await expectName(desktop, "Half-Life 2");
  await desktop.keyboard.up("AltRight");
  await expectName(desktop, starter[220]);
  await testContextMenu(desktop, worker, api);
  await desktop.close();
  const reopened = await openDesktop();
  await expectName(reopened, "重绘后保存");
  await expectFirstTitle("重绘后保存", reopened);
  await api("save", {
    lib: { id: "manual", platform: "local", enabled: true, names: {} },
  });
  await expectName(reopened, starter[220]);
  await testDefaultCovers(reopened);
  await testLibraryListIcons(reopened);
  await api("set", { key: "library", value: false });
  await expectName(reopened, "Half-Life 2");
  await api("set", { key: "library", value: true });
  await expectName(reopened, starter[220]);
  await reopened.close();
  const titleLogs = () => api("queryLogs", { appId: "220" });
  const beforeBeta = await titleLogs();
  await launcher.evaluate(() => {
    window.appStore = {
      m_mapApps: new Map([
        [220, { display_name: "Half-Life 2", active_beta: "public-beta" }],
      ]),
    };
  });
  const beta = await openDesktop(
    fixture.replace("Half-Life 2", "Half-Life 2 [public-beta]"),
  );
  await expectName(beta, starter[220] + " [public-beta]");
  await beta.keyboard.down("AltRight");
  await expectName(beta, "Half-Life 2 [public-beta]");
  await beta.keyboard.up("AltRight");
  await expectName(beta, starter[220] + " [public-beta]");
  await launcher.evaluate(() => {
    appStore.m_mapApps.get(220).active_beta = "legacy-1.2";
  });
  const betaTitle = beta.locator(".UKRxXJKPRQ4- span").first();
  await betaTitle.evaluate((el) => (el.textContent = "Half-Life 2 [legacy-1.2]"));
  await expectName(beta, starter[220] + " [legacy-1.2]");
  assert.deepEqual(await titleLogs(), beforeBeta);
  await api("set", { key: "library", value: false });
  await expectName(beta, "Half-Life 2 [legacy-1.2]");
  await beta.close();
  // The previous menu scenario edited AppID 220. Wait for the debounced
  // index rebuild before installing the search fixture that counts merges.
  await launcher.evaluate((expected) => {
    window.libraryIndexReady = false;
    function onIndex(event) {
      const { ids, sort, sortEnabled } = JSON.parse(event.detail);
      if (!ids && sortEnabled && sort[220] === expected) {
        document.removeEventListener("steam-zh:sort", onIndex);
        window.libraryIndexReady = true;
      }
    }
    document.addEventListener("steam-zh:sort", onIndex);
  }, starter[220]);
  await api("set", { key: "library", value: true });
  await launcher.waitForFunction(() => window.libraryIndexReady);
  console.log("Steam beta labels survive translation without renaming the game");
  await testLibrarySearch(launcher, ui, api);
  await launcher.close();
  await ui.bringToFront();
  await ui.reload();
  await testExport(ui, api);
  console.log("Steam desktop popup discovery, shortcut, reopen and restore OK");
  await ui.reload();
  await ui.locator("tbody tr").nth(9).waitFor();
  await ui.locator('button[data-id="220"][data-action=edit]').click();
  await ui.locator("input[name=name]").fill("自定义名称");
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  assert.equal(
    (await api("export", { delta: true })).entries[220].name,
    "自定义名称",
  );
  await ui.screenshot({ path: "output/playwright/desktop.png" });
  await ui.setViewportSize({ width: 390, height: 844 });
  await ui.screenshot({ path: "output/playwright/mobile.png" });
  await ui.setViewportSize({ width: 1200, height: 820 });
  await ui.locator("[data-tab=libs]").click();
  await ui.locator("[data-action=add]").click();
  await ui.locator("input[name=repository]").fill("example/repo");
  assert.equal(await ui.locator("button[data-action=test]").isDisabled(), true);
  await ui.locator("dialog .cancel").click();
  const file = {
    version: 1,
    updated_at: now(),
    entries: {
      220: { locked: true, name: "冲突", updated_at: now() },
      400: { locked: false, name: "传送门一", updated_at: now() },
    },
  };
  const imported = await api("import", { name: "测试库", file });
  assert.equal(imported.conflicts, 1);
  await testOrder(ui, worker, api);
  await expectName(page, "传送门一");
  await api("set", { key: "display", value: "zhFirst" });
  await expectName(page, "传送门一（Portal）");
  await api("batch", { action: "original", ids: ["400"] });
  await expectName(page, "Portal");
  const excluded = await page.evaluate(async () => {
    const title = document.querySelector("span");
    title.textContent = "Portal";
    await Promise.resolve();
    return [title.textContent, getComputedStyle(title).visibility];
  });
  assert.deepEqual(excluded, ["Portal", "visible"]);
  await api("batch", { action: "auto", ids: ["400"] });
  await expectName(page, "传送门一（Portal）");
  console.log("Manual edit, export, conflicts, bilingual and exclusion OK");
  await context.route("https://store.steampowered.com/**", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: r.request().url().includes("wishlist")
        ? '<a href="/app/220/">Half-Life 2</a>'
        : '<div id="appHubAppName">Half-Life 2</div>',
    }),
  );
  await page.goto("https://store.steampowered.com/app/220/");
  await page.getByText("自定义名称（Half-Life 2）").waitFor();
  await expectFirstTitle("自定义名称（Half-Life 2）");
  await page.goto("https://store.steampowered.com/wishlist/");
  await page.getByText("自定义名称（Half-Life 2）").waitFor();
  await expectFirstTitle("自定义名称（Half-Life 2）");
  await api("set", { key: "wishlist", value: false });
  await page.getByText("Half-Life 2", { exact: true }).waitFor();
  console.log("Store and wishlist OK");

  await api("batch", { action: "original", ids: ["400"] });
  await api("batch", { action: "unlock", ids: ["400", "220"] });
  assert.equal(
    (await api("snapshot")).rows.find((r) => r.id === "400").mode,
    "original",
  );
  await api("batch", { action: "auto", ids: ["400"] });
  await worker.evaluate(() => {
    globalThis.calls = [];
    globalThis.mode = "good";
    globalThis.fetch = async (url, opts) => {
      if (new URL(url).hostname === "api.steampowered.com")
        return Response.json({ response: { store_items: [] } });
      calls.push(url);
      if (mode === "wait")
        return new Promise((_, reject) =>
          opts.signal.addEventListener("abort", () =>
            reject(new Error("aborted")),
          ),
        );
      if (mode === "bad") return Response.json({ version: 99 });
      if (url.includes("api.xiaoheihe.cn")) {
        const id = new URL(url).searchParams.get("steam_appid");
        if (mode === "missing" && url.includes("share"))
          return new Response("<title>Half-Life 2 - 小黑盒</title>");
        return Response.json({
          status: "ok",
          result: {
            steam_appid: id,
            name: mode === "missing" ? "Half-Life 2" : "在线名称",
          },
        });
      }
      const updated_at = new Date().toISOString();
      return Response.json({
        version: 1,
        updated_at,
        entries:
          mode === "empty"
            ? {}
            : {
                400: {
                  name: url.includes("gitee") ? "码云" : "远程",
                  locked: true,
                  updated_at,
                },
              },
      });
    };
  });
  const remote = {
    platform: "github",
    name: "基础",
    enabled: true,
    priority: 110,
    repository: "example/data",
    branch: "main",
    path: "names.json",
  };
  await assert.rejects(api("test", { lib: remote }));
  await api("set", { key: "schedule", value: "manual" });
  await api("set", { key: "offline", value: false });
  const github = await api("save", { lib: remote });
  const gitee = await api("save", {
    lib: { ...remote, name: "补充", platform: "gitee", priority: 120 },
  });
  assert.equal(await worker.evaluate(() => calls.length), 0);
  await api("sync", github);
  await api("sync", gitee);
  const order = (await api("snapshot")).libs.map((l) => l.id);
  await api("reorder", {
    ids: [
      "manual",
      gitee.id,
      github.id,
      ...order.filter(
        (id) => id !== "manual" && id !== github.id && id !== gitee.id,
      ),
    ],
  });
  const current = async () =>
    (await api("snapshot")).rows.find((r) => r.id === "400").choice.name;
  assert.equal(await current(), "码云");
  await worker.evaluate(() => (globalThis.mode = "bad"));
  await assert.rejects(api("sync", gitee));
  assert.equal(await current(), "码云");
  await worker.evaluate(() => (globalThis.mode = "empty"));
  await api("sync", gitee);
  assert.equal(await current(), "远程");
  await api("save", { lib: { ...remote, ...github, enabled: false } });
  assert.equal(await current(), "传送门一");
  await worker.evaluate(() => (globalThis.mode = "good"));
  await api("query", {
    items: [{ id: "999", original: "Test" }],
    page: "library",
  });
  await ui.waitForFunction(async () =>
    (await chrome.runtime.sendMessage({ type: "snapshot" })).data.rows.some(
      (r) => r.id === "999" && r.choice?.name === "在线名称",
    ),
  );
  await worker.evaluate(() => (globalThis.mode = "missing"));
  const storePage = await context.newPage();
  try {
    await testStoreMenu(storePage, worker, ui);
  } finally {
    await storePage.close();
  }
  await api("deleteGames", { ids: ["99901"] });
  await worker.evaluate(() => (globalThis.mode = "wait"));
  const pending = api("sync", gitee).then(
    () => false,
    () => true,
  );
  await ui.waitForFunction(async () =>
    (await chrome.runtime.sendMessage({ type: "snapshot" })).data.libs.some(
      (l) => l.syncing,
    ),
  );
  await api("set", { key: "offline", value: true });
  assert.equal(await pending, true);
  assert.equal(await current(), "传送门一");
  console.log(
    "Repositories, snapshots, invalid update, Heybox lookup, offline cancellation OK",
  );
  await ui.bringToFront();
  await testRemote(ui, worker, api);
  await testRecovery(ui, worker, api);
  await testMirrors(ui, worker, api);
  await testHeybox(ui, worker, api, context);
  await testFill(ui, worker, api);
  await testAI(ui, worker, api);
  // Exercise the upgrade on a separate origin with the previous store layout.
  const migration = await context.newPage();
  await context.route("https://migration.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({ contentType: "text/html", body: "<body></body>" });
    assert.ok(
      [
        "/background/db.js",
        "/background/achievement-migration.js",
        "/shared/model.js",
        "/shared/texts.js",
        "/shared/recommendations.js",
        "/shared/title-suffixes.js",
        "/shared/log-diff.js",
        "/background/operation-log.js",
        "/background/log-store.js",
      ].includes(path),
    );
    await route.fulfill({
      contentType: "text/javascript",
      body: await readFile("extension" + path),
    });
  });
  await migration.goto("https://migration.test/");
  const upgraded = await migration.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("steam-zh", 1);
      req.onupgradeneeded = () => {
        for (const key of [
          "games",
          "rules",
          "cache",
          "changes",
          "libs",
          "settings",
        ])
          req.result.createObjectStore(key);
        req.transaction
          .objectStore("settings")
          .put(
            { steam: true, heybox: false, offline: true, skip: true },
            "default",
          );
        req.transaction
          .objectStore("rules")
          .put({ mode: "manual", name: "保留译名" }, "220");
        req.transaction
          .objectStore("libs")
          .put({ name: "已有订阅" }, "previous");
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
    });
    const { read } = await import("/background/db.js");
    const state = await read();
    return [
      state.rules[220].name,
      state.rules[220].mode,
      state.libs.manual.entries[220].name,
      Object.keys(state.libs).filter((id) =>
        ["previous", "heybox"].includes(id),
      ),
      Object.keys(state.credentials),
      state.libs.heybox.enabled,
      state.prefs.offline,
      state.prefs.skip,
      state.prefs.includeTools,
      Object.hasOwn(state.prefs, "steam") ||
        Object.hasOwn(state.prefs, "heybox"),
    ];
  });
  assert.deepEqual(upgraded, [
    "保留译名",
    "locked",
    "保留译名",
    ["heybox", "previous"],
    [],
    true,
    true,
    true,
    false,
    false,
  ]);
  console.log("IndexedDB v1 upgrade preserves rules and subscriptions");
  const v6 = await context.newPage();
  await context.route("https://upgrade.test/**", async (route) => {
    const name = new URL(route.request().url()).pathname;
    if (name === "/")
      return route.fulfill({ contentType: "text/html", body: "<body></body>" });
    assert.ok(
      [
        "/background/db.js",
        "/background/achievement-migration.js",
        "/shared/model.js",
        "/shared/texts.js",
        "/shared/recommendations.js",
        "/shared/title-suffixes.js",
        "/shared/log-diff.js",
        "/background/operation-log.js",
        "/background/log-store.js",
      ].includes(name),
    );
    await route.fulfill({
      contentType: "text/javascript",
      body: await readFile("extension" + name),
    });
  });
  await v6.goto("https://upgrade.test/");
  const migrated = await v6.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("steam-zh", 6);
      req.onupgradeneeded = () => {
        req.result
          .createObjectStore("libs")
          .put(
            { id: "heybox", enabled: false, priority: 37, entries: {} },
            "heybox",
          );
        req.result
          .createObjectStore("heyboxCache")
          .put({ name: "保留缓存" }, "220");
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
    });
    const { read } = await import("/background/db.js");
    const s = await read();
    return [
      s.libs.heybox.priority,
      Object.keys(s.libs).length,
      Object.values(s.libs).filter((l) => l.enabled).length,
      s.heyboxCache[220].name,
    ];
  });
  assert.deepEqual(migrated, [37, 3, 1, "保留缓存"]);
  console.log("IndexedDB v6 preserves Heybox settings and cache");
  const previousVersion = await v6.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("steam-zh-previous", 7);
      req.onupgradeneeded = () => {
        const libs = req.result.createObjectStore("libs");
        for (const id of [
          "heybox",
          "threeDM",
          "steamChina",
          "steamDB",
          "igdb",
          "mymemory",
          "deepl",
          "libre",
        ])
          libs.put(
            { id, enabled: id === "mymemory", priority: 42, entries: {} },
            id,
          );
      };
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (_name, version) => open("steam-zh-previous", version);
    try {
      const { read } = await import("/background/db.js?upgrade=7");
      const state = await read();
      return [
        state.libs.mymemory.priority,
        state.libs.mymemory.enabled,
        Object.hasOwn(state.libs, "ai"),
        Object.keys(state.aiCache),
      ];
    } finally {
      indexedDB.open = open;
    }
  });
  assert.deepEqual(previousVersion, [42, true, false, []]);
  console.log("IndexedDB v7 preserves MyMemory without adding AI");
  assert.deepEqual(errors, []);
} finally {
  await context.close();
}

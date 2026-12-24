import { chromium } from "playwright";
import { resolve } from "node:path";
import { testDelete } from "./delete-games.js";
import { testTooltip } from "./tooltip.js";
import { testGameSelection } from "./game-selection.js";
import { testGameMenu } from "./game-menu.js";
import { testLibraryMenu } from "./library-menu.js";
import { testLinkEditor } from "./link-editor.js";
import { testTranslation } from "./translation.js";
import assert from "node:assert/strict";
import { pick } from "./picker.js";
import { testSpecialFilters } from "./special-filters.js";
import { testCatalogFilters } from "./catalog-filters.js";

const path = resolve("extension");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
context.setDefaultTimeout(6000);
const errors = [];
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const ui = await context.newPage();
  ui.on("pageerror", (e) => errors.push(e.message));
  await ui.goto(new URL("/options.html", worker.url()).href);
  const api = async (type, args = {}) => {
    const result = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
      type,
      ...args,
    });
    if (result.error) throw Error(result.error);
    return result.data;
  };
  await worker.evaluate(() => {
    chrome.permissions.contains = async () => true;
    globalThis.fetch = async (url, opts) => {
      const u = new URL(url);
      if (u.hostname === "api.steampowered.com")
        return Response.json({ response: { store_items: [] } });
      if (u.hostname === "api.mymemory.translated.net") {
        globalThis.memoryKeys ??= [];
        memoryKeys.push(u.searchParams.get("key"));
        return Response.json({
          responseStatus: 200,
          responseData: { translatedText: "刀塔", match: 1 },
        });
      }
      const key = u.hostname.split(".")[0];
      if (u.pathname === "/game/572") return Response.json({ result: [] });
      if (u.pathname === "/game/571")
        return key === "one"
          ? new Response(null, { status: 500 })
          : Response.json({ result: [] });
      if (
        opts.headers.Authorization !== "Bearer fake-" + key ||
        u.pathname !== "/game/570"
      )
        throw Error("Wrong source or credentials");
      return Response.json({
        result: [{ title: key === "one" ? "第一来源" : "第二来源" }],
      });
    };
  });
  await ui.evaluate(() => {
    chrome.permissions.request = async () => true;
  });
  await api("set", { key: "offline", value: true });
  await ui.locator("[data-tab=libs]").click();
  const field = (name) => ui.locator('dialog [name="' + name + '"]');
  const save = async () => {
    await ui.locator("dialog .primary").click();
    await ui
      .locator("dialog")
      .waitFor({ state: "hidden" })
      .catch(async (err) => {
        throw Error(
          (await ui.locator("#feedback").textContent()) || err.message,
        );
      });
  };
  const libs = async () => (await api("snapshot")).libs;
  assert.deepEqual(
    (await libs()).map((l) => [l.id, l.enabled]),
    [
      ["manual", true],
      ["heybox", true],
      ["mymemory", false],
    ],
  );
  await ui.getByRole("button", { name: "添加来源" }).click();
  await pick(field("platform"), "local");
  await field("name").fill("本地词典");
  await field("names").fill(JSON.stringify({ 220: "本地译名" }));
  await save();
  const local = (await libs()).find(
    (l) => l.platform === "local" && l.id !== "manual",
  );
  await ui.locator(`[data-action=config][data-id="${local.id}"]`).click();
  const entries = JSON.parse(await field("names").inputValue());
  entries[220] = "本地编辑";
  await field("names").fill(JSON.stringify(entries));
  await field("name").fill("本地修改");
  await save();
  assert.equal((await api("export")).entries[220].name, "本地编辑");
  await ui.locator("[data-action=config][data-id=heybox]").click();
  await field("name").fill("自选小黑盒");
  await pick(field("lookupMode"), "html");
  await field("enabled").uncheck();
  await save();
  assert.equal(
    (await libs()).find((l) => l.id === "heybox").lookupMode,
    "html",
  );
  const memory = ui.locator("[data-action=config][data-id=mymemory]");
  const probe = () => api("testProvider", { id: "mymemory" });
  await api("set", { key: "offline", value: false });
  await memory.click();
  assert.equal(await field("key").getAttribute("type"), "password");
  await field("enabled").check();
  await save();
  assert.equal(await probe(), "刀塔");
  await memory.click();
  await field("key").fill("fake+memory&key");
  await save();
  await memory.click();
  assert.equal(await field("key").inputValue(), "");
  await save();
  assert.equal(await probe(), "刀塔");
  for (const type of ["snapshot", "exportSettings"])
    assert.doesNotMatch(JSON.stringify(await api(type)), /fake\+memory/);
  await memory.click();
  await field("clearKey").check();
  await save();
  await api("save", { lib: { id: "mymemory", enabled: true } });
  await probe();
  assert.deepEqual(await worker.evaluate(() => memoryKeys), [
    null,
    "fake+memory&key",
    null,
  ]);
  await api("save", { lib: { id: "mymemory", enabled: false } });
  await api("set", { key: "offline", value: true });
  for (const key of ["one", "two"]) {
    await ui.getByRole("button", { name: "添加来源" }).click();
    if (key === "one") {
      for (const type of [
        "local",
        "ai",
        "steamChina",
        "heybox",
        "igdb",
        "mymemory",
        "deepl",
        "threeDM",
        "steamDB",
        "libre",
        "gitee",
      ])
        await pick(field("platform"), type);
    }
    await pick(field("platform"), "json");
    await field("name").fill(key);
    await field("endpoint").fill(
      "https://" + key + ".example.test/game/{appid}",
    );
    await field("field").fill("result.0.title");
    await field("key").fill("fake-" + key);
    await ui.setViewportSize(
      key === "one"
        ? { width: 1200, height: 850 }
        : { width: 390, height: 844 },
    );
    await ui.screenshot({ path: "output/playwright/source-" + key + ".png" });
    await save();
  }
  const [one, two] = (await libs()).filter((l) => l.platform === "json");
  const duplicate = await api("save", {
    lib: {
      platform: "local",
      name: "重复来源",
      enabled: true,
      names: { 570: "第二来源" },
    },
  });
  await api("query", {
    items: [{ id: "570", original: "Dota 2" }],
    page: "library",
  });
  await api("set", { key: "offline", value: false });
  assert.equal(await api("testProvider", { id: two.id }), "第二来源");
  assert.equal((await api("batch", { action: "refresh", ids: ["570"] })).ok, 1);
  await api("set", { key: "offline", value: true });
  await api("query", {
    items: [
      { id: "571", original: "Tooltip test" },
      { id: "572", original: "Empty result" },
      { id: "573", original: "Pending" },
      { id: "574", original: "Keep original" },
    ],
    page: "library",
  });
  await api("selectSource", { id: "574", library: "original" });
  await api("set", { key: "offline", value: false });
  await api("batch", { action: "refresh", ids: ["571", "572"] });
  await api("set", { key: "offline", value: true });
  await ui.reload();
  await ui.locator('#rows tr:has([data-row="571"]) .tag.error').hover();
  const details = await ui.getByRole("tooltip").textContent();
  const orderedLibs = await libs();
  const lines = details.split("\n");
  const sources = orderedLibs.filter((l) => l.id !== "manual");
  assert.equal(lines.length, sources.length);
  sources.forEach((lib, i) => assert.ok(lines[i].startsWith(`${lib.name}：`)));
  assert.match(details, /one：查询失败.*500/);
  assert.match(details, /two：未找到译名/);
  assert.match(details, /本地修改：未收录/);
  assert.match(details, /自选小黑盒：已停用/);
  assert.doesNotMatch(details, /fake-/);
  await ui.locator('#rows tr:has([data-row="572"]) .tag.missing').hover();
  const emptyTip = ui.getByRole("tooltip").filter({ hasText: "one：未找到译名" });
  assert.match(await emptyTip.textContent(), /two：未找到译名/);
  assert.match(await emptyTip.textContent(), /本地修改：未收录/);
  const visibleIds = () =>
    ui
      .locator("#rows [data-row]")
      .evaluateAll((rows) => rows.map((r) => r.dataset.row));
  await pick(ui.locator("#source"), "auto");
  assert.deepEqual(await visibleIds(), ["570", "571", "572", "573"]);
  await pick(ui.locator("#status"), "untranslated");
  assert.deepEqual(await visibleIds(), ["571", "572", "573"]);
  assert.equal(await ui.locator("#status small").innerText(), "3");
  await pick(ui.locator("#status"), "missing");
  assert.deepEqual(await visibleIds(), ["572"]);
  await pick(ui.locator("#status"), "");
  await pick(ui.locator("#source"), "");
  await api("edit", { id: "571", action: "manual", name: "手动翻译" });
  await api("edit", { id: "571", action: "lock" });
  const locked = ui.locator('#rows tr:has([data-row="571"]) .tag.locked');
  await locked.hover();
  assert.equal(await locked.getAttribute("data-tip"), null);
  assert.equal(await ui.getByRole("tooltip").isVisible(), false);
  await api("deleteGames", { ids: ["571", "572", "573", "574"] });
  const row = async () =>
    (await api("snapshot")).rows.find((r) => r.id === "570");
  assert.deepEqual(
    (await row()).candidates.map((c) => c.name),
    ["第一来源", "第二来源", "第二来源"],
  );
  await ui.reload();
  const picker = ui.locator('[data-source-game="570"]');
  const cell = ui.locator('#rows tr:has([data-row="570"]) td:nth-child(3)');
  const panel = ui.locator("#sourceOptions");
  const options = panel.getByRole("option");
  const autoMark = picker.locator(".auto-source");
  await autoMark.waitFor();
  assert.equal(await picker.getAttribute("data-tip"), "one（自动选择）");
  assert.doesNotMatch(await picker.innerText(), /自动选择/);
  await testTooltip(ui, picker);
  await picker.click();
  await panel.waitFor();
  assert.equal(await options.count(), 5);
  assert.equal(await options.nth(1).locator("b").innerText(), "保留原名");
  assert.equal(await panel.locator("[data-source-toggle]").count(), 0);
  await panel.locator(`[data-library="${duplicate.id}"]`).click();
  await picker.filter({ hasText: "重复来源" }).waitFor();
  assert.equal(await autoMark.count(), 0);
  assert.equal((await row()).choice.library, duplicate.id);
  await picker.click();
  await panel.locator(`[data-library="${two.id}"] small`).click();
  await cell.filter({ hasText: "第二来源" }).waitFor();
  assert.equal((await row()).choice.library, two.id);
  assert.equal((await api("export")).entries[570].name, "第二来源");
  await ui.reload();
  for (const width of [390, 1200]) {
    await ui.setViewportSize({ width, height: 844 });
    await picker.click();
    await panel.waitFor();
    assert.equal(
      await panel
        .locator('[aria-selected="true"]')
        .getAttribute("data-library"),
      two.id,
    );
    assert.ok(
      await options.evaluateAll((items) =>
        items.every(
          (item) =>
            item.offsetHeight >= 64 &&
            item.scrollWidth <= item.clientWidth &&
            item.querySelector("small").getBoundingClientRect().top >=
              item.querySelector("b").getBoundingClientRect().bottom,
        ),
      ),
    );
    assert.ok(
      await panel.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.left >= 0 &&
          r.top >= 0 &&
          r.right <= innerWidth &&
          r.bottom <= innerHeight
        );
      }),
    );
    await ui.screenshot({ path: "output/playwright/picker-" + width + ".png" });
    await ui.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
  }
  await picker.click();
  await ui.keyboard.press("Home");
  await ui.keyboard.press("Enter");
  await cell.filter({ hasText: "第一来源" }).waitFor();
  assert.equal((await row()).mode, "auto");
  assert.ok(await autoMark.isVisible());
  await ui.locator('[data-id="570"][data-action=edit]').click();
  assert.equal(await ui.locator("dialog .candidate").count(), 0);
  await ui.locator("dialog .cancel").click();
  await testGameMenu(ui, api, two);
  await testLinkEditor(ui, api);
  await testTranslation(ui, api, worker, one, two);
  await api("remove", { lib: duplicate });
  await assert.rejects(
    api("selectSource", { id: "570", library: "missing" }),
    /不可用/,
  );
  await assert.rejects(
    api("save", { lib: { ...one, endpoint: two.endpoint } }),
    /凭据/,
  );
  const file = await api("exportSettings");
  assert.doesNotMatch(JSON.stringify(file), /fake-/);
  await api("remove", { lib: one });
  assert.equal((await row()).choice.name, "第二来源");
  await api("remove", { lib: { id: "heybox" } });
  assert.ok(
    !(await api("exportSettings")).sources.some((l) => l.id === "heybox"),
  );
  await api("importSettings", { file });
  const restored = (await libs()).find((l) => l.id === one.id);
  assert.equal(restored.enabled, false);
  assert.equal(restored.configured, false);
  assert.equal(restored.count, 0);
  assert.equal((await row()).choice.name, "第二来源");
  await testDelete(ui, api, worker);
  await testGameSelection(ui, api);
  assert.deepEqual(errors, []);
  const migration = await context.newPage();
  await migration.goto(new URL("/options.html", worker.url()).href);
  const migrated = await migration.evaluate(async () => {
    const { starter, providers } = await import("./shared/model.js");
    const dbName = "presets-upgrade-test";
    await new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 9);
      req.onupgradeneeded = () => {
        const db = req.result;
        const libs = db.createObjectStore("libs");
        db.createObjectStore("disabledSources").put(["heybox"], "220");
        db.createObjectStore("rules").put({ mode: "original" }, "400");
        const order = [
          "starter",
          "igdb",
          "mymemory",
          "ai",
          "heybox",
          "steamDB",
          "steamChina",
          "deepl",
          "custom",
        ];
        db.createObjectStore("settings").put(order, "libraryOrder");
        db.createObjectStore("credentials").put({ key: "test" }, "igdb");
        db.createObjectStore("steamDBCache").put({ name: "缓存" }, "220");
        db.createObjectStore("deeplCache").put(
          { name: "独立记录" },
          "custom:220",
        );
        libs.put(
          {
            id: "starter",
            name: "内置基础库",
            platform: "local",
            enabled: true,
            entries: Object.fromEntries(
              Object.entries(starter).map(([id, name]) => [
                id,
                { name, source: "starter" },
              ]),
            ),
          },
          "starter",
        );
        for (const id of order.slice(1)) {
          const platform = id === "custom" ? "deepl" : id;
          libs.put(
            {
              id,
              platform,
              name: providers[platform].name,
              enabled: id === "heybox",
              entries: {},
              revision: id === "steamChina" ? "edited" : undefined,
            },
            id,
          );
        }
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
    });
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (_, version) => open(dbName, version);
    try {
      const { read } = await import("./background/db.js?upgrade-presets");
      const s = await read();
      return [
        Object.keys(s.libs),
        s.settings.libraryOrder,
        s.deeplCache["custom:220"].name,
        s.rules[400].mode,
        Object.hasOwn(s, "disabledSources"),
      ];
    } finally {
      indexedDB.open = open;
    }
  });
  const retained = [
    "igdb",
    "mymemory",
    "heybox",
    "steamDB",
    "steamChina",
    "custom",
  ];
  assert.deepEqual(migrated, [
    [...retained].sort().concat("manual"),
    retained,
    "独立记录",
    "original",
    false,
  ]);
  console.log(
    "IndexedDB v9 prunes untouched presets, preserving user data and order",
  );
  console.log(
    "Source forms, presets, per-instance credentials, cache, deletion and settings OK",
  );
  await migration.close();
  await ui.bringToFront();
  await testSpecialFilters(ui, api);
  await testCatalogFilters(ui, api);
  await testLibraryMenu(ui, worker, api);
  assert.deepEqual(errors, []);
} finally {
  await context.close();
}

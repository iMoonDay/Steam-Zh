import { chromium } from "playwright";
import { pick } from "./picker.js";
import { testAddedTime, testAdvancedSearch } from "./added-time.js";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const path = resolve("extension");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
ctx.setDefaultTimeout(6000);
try {
  const sw =
    ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  const ui = await ctx.newPage();
  const errors = [];
  ui.on("pageerror", (e) => errors.push(e.message));
  await ui.goto(new URL("/options.html", sw.url()).href);
  const api = async (type, args = {}) => {
    const result = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
      type,
      ...args,
    });
    if (result.error) throw Error(result.error);
    return result.data;
  };
  const row = async (id) =>
    (await api("snapshot")).rows.find((r) => r.id === id);
  const ids = () =>
    ui
      .locator("#rows [data-row]")
      .evaluateAll((nodes) => nodes.map((n) => n.dataset.row));
  const click = (selector) => ui.locator(selector).click();
  const save = async () => {
    await click("dialog .primary");
    await ui.locator("dialog").waitFor({ state: "hidden" });
  };
  await api("set", { key: "offline", value: true });
  const add = (id, original) =>
    api("query", { page: "library", items: [{ id, original }] });
  await add("32", "Resident Evil 2");
  const time = (await row("32")).addedAt;
  await add("3", "Portal 2");
  await add("15", "Resident Evil 3");
  await add("32", "Resident Evil™ 2");
  assert.equal((await row("32")).addedAt, time);
  await api("save", {
    lib: {
      platform: "local",
      name: "测试词典",
      enabled: true,
      names: { 32: "恶灵古堡 2", 15: "恶灵古堡 3", 3: "Portal" },
    },
  });
  await api("edit", { id: "15", action: "lock" });
  await ui.reload();
  await ui.locator('[data-row="32"]').waitFor();
  const latest = (await api("queryLogs", { appId: "15", limit: 1 })).rows[0];
  assert.equal((await row("15")).modifiedAt, latest.time);
  const sort = async (key) => {
    const field = ui.locator("#sortField");
    if (await field.getAttribute("value") === key) await click("#sortDirection");
    else await pick(field, key);
  };
  assert.equal(await ui.locator("#rows time").count(), 0);
  await testAddedTime(ui, time);
  await testAdvancedSearch(ui, ids);
  await click("[data-group=recent]");
  assert.deepEqual(await ids(), ["3", "15", "32"]);
  await sort("id");
  assert.deepEqual(await ids(), ["32", "15", "3"]);
  await sort("addedAt");
  assert.deepEqual(await ids(), ["15", "3", "32"]);
  await sort("addedAt");
  assert.deepEqual(await ids(), ["32", "3", "15"]);
  await sort("modifiedAt");
  assert.deepEqual(await ids(), ["15", "3", "32"]);
  await sort("modifiedAt");
  assert.deepEqual(await ids(), ["3", "32", "15"]);
  assert.equal(
    await ui.locator('tr[data-game="15"] time.modified').getAttribute("datetime"),
    new Date(latest.time).toISOString(),
  );
  await click("[data-sort=original]");
  assert.equal(await ui.locator("#sortField span").innerText(), "原名");
  await click("#sortField");
  await ui.locator('#pickerItems [value="original"][aria-selected="true"]').waitFor();
  await ui.keyboard.press("Escape");
  assert.deepEqual(await ids(), ["3", "32", "15"]);
  for (const width of [1200, 390]) {
    await ui.setViewportSize({ width, height: 844 });
    for (const key of ["source", "status", "name", "addedAt", "modifiedAt"])
      await sort(key);
    assert.ok(
      await ui
        .locator(".scroll")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    await ui.screenshot({ path: "output/playwright/recent-" + width + ".png" });
  }
  assert.deepEqual(
    await ui
      .locator("nav [data-tab]")
      .evaluateAll((nodes) => nodes.map((n) => n.dataset.tab)),
    ["games", "texts", "libs", "logs", "prefs"],
  );
  await click("[data-tab=prefs]");
  await click("#settings [data-action=glossary]");
  for (const [name, value] of Object.entries({
    original: "Resident Evil",
    preferred: "生化危机",
    old: "恶灵古堡",
  }))
    await ui.locator("#terms [name=" + name + "]").fill(value);
  await save();
  assert.equal((await api("exportSettings")).glossary[0].preferred, "生化危机");
  for (const width of [390, 1200]) {
    await ui.setViewportSize({ width, height: 844 });
    await click("#settings [data-action=unify]");
    await ui.locator(".series-preview input").waitFor();
    assert.ok(
      await ui.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.match(
      await ui.locator(".series-preview").innerText(),
      /恶灵古堡 2 → 生化危机 2/,
    );
    await ui.screenshot({
      path: "output/playwright/glossary-" + width + ".png",
    });
    if (width === 390) await click("dialog .cancel");
  }
  assert.equal(await ui.locator(".series-preview input").count(), 1);
  await save();
  assert.equal((await row("32")).choice.name, "生化危机 2");
  assert.equal((await row("15")).choice.name, "恶灵古堡 3");
  const backup = (await api("backups")).find((b) => b.label === "统一系列译名");
  await api("restore", { id: backup.id });
  assert.equal((await row("32")).choice.name, "恶灵古堡 2");
  assert.equal((await row("32")).addedAt, time);
  await api("deleteGames", { ids: ["32"] });
  await api("restore", { id: (await api("backups"))[0].id });
  assert.equal((await row("32")).addedAt, time);
  assert.deepEqual(errors, []);
  console.log(
    "Recent records, header sorting, glossary, selective normalization and restore OK",
  );
} finally {
  await ctx.close();
}

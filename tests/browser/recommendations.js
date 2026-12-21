import assert from "node:assert/strict";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { clickControl } from "./context-menu.js";

const path = resolve("extension");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
context.setDefaultTimeout(5000);
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  await worker.evaluate(() => {
    globalThis.fetch = async (url) =>
      new URL(url).hostname === "api.steampowered.com"
        ? Response.json({ response: { store_items: [] } })
        : Response.json({ result: [] });
  });
  const ui = await context.newPage();
  ui.on("pageerror", console.error);
  await ui.goto(new URL("/options.html", worker.url()).href);
  const api = async (type, args = {}) => {
    const result = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
      type,
      ...args,
    });
    if (result.error) throw Error(result.error);
    return result.data;
  };
  const id = "99003";
  const row = async () => (await api("snapshot")).rows.find((r) => r.id === id);
  const edit = (action) => api("edit", { id, action });
  const add = (id, original) =>
    api("query", { page: "library", items: [{ id, original }] });
  const translate = (id, name) => api("edit", { id, action: "manual", name });
  await api("set", { key: "offline", value: true });
  await add(id, "Portal 2 Demo");
  assert.equal((await row()).candidates.length, 0);
  await add("99001", "Portal 2");
  await translate("99001", "传送门2");
  await ui.reload();
  const picker = ui.locator('[data-source-game="99003"]');
  const panel = ui.locator("#sourceOptions");
  const main = panel.locator(":scope > [data-smart-key]");
  const sub = panel.locator(".smart-options");
  await picker.click();
  assert.equal(await main.count(), 1);
  assert.equal(
    await main.locator(".smart-score").innerText(),
    "匹配度 100%",
  );
  assert.equal(
    await main.locator(".smart-origin").innerText(),
    "来源原名：Portal 2",
  );
  assert.equal(await panel.locator(".smart-arrow").count(), 0);
  await ui.keyboard.press("Escape");
  await add("99002", "Portal® 2: Reloaded");
  await translate("99002", "传送门二");
  await ui.reload();
  await picker.click();
  await main.locator("b").hover();
  assert.ok(await sub.isHidden());
  await main.locator(".smart-arrow").hover();
  await sub.waitFor();
  await main.locator(".smart-arrow").click();
  assert.equal((await row()).choice, undefined);
  const alt = sub.locator("button");
  await alt.hover();
  assert.match(await alt.innerText(), /传送门二 试玩版/);
  assert.equal(await alt.locator(".smart-score").innerText(), "匹配度 83%");
  assert.equal(
    await alt.locator(".smart-origin").innerText(),
    "来源原名：Portal® 2: Reloaded",
  );
  const box = await sub.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= ui.viewportSize().width);
  await ui.screenshot({ path: "output/playwright/smart-menu.png" });
  await alt.click();
  await picker.filter({ hasText: "智能推荐" }).waitFor();
  assert.equal((await row()).choice.smartKey, "99002:demo");
  await ui.reload();
  await picker.click();
  assert.equal(await main.getAttribute("aria-selected"), "true");
  assert.match(await main.innerText(), /传送门二 试玩版/);
  assert.equal(
    await main.locator(".smart-score").innerText(),
    "匹配度 83%",
  );
  assert.equal(
    await main.locator(".smart-origin").innerText(),
    "来源原名：Portal® 2: Reloaded",
  );
  await main.press("ArrowRight");
  await alt.waitFor();
  await ui.keyboard.press("ArrowLeft");
  assert.ok(await sub.isHidden());
  await ui.keyboard.press("Escape");
  const open = () =>
    ui
      .locator('tr:has([data-row="99003"]) td:nth-child(2)')
      .click({ button: "right" });
  await open();
  await ui.locator('[data-command="sources"]').hover();
  await ui.locator("#gameSubmenu .smart-arrow").hover();
  assert.equal(
    await ui.locator("#gameSubmenu .smart-options .smart-score").innerText(),
    "匹配度 100%",
  );
  await ui.locator("#gameSubmenu .smart-options button").click();
  await ui.getByText("传送门2 试玩版", { exact: true }).first().waitFor();
  assert.equal((await row()).choice.smartKey, "99001:demo");
  const history = await api("history", { id });
  await api("undo", { id, key: history[0].key });
  assert.equal((await row()).choice.smartKey, "99002:demo");
  await edit("lock");
  await translate("99002", "新译名");
  assert.equal((await row()).choice.name, "传送门二 试玩版");
  await edit("unlock");
  assert.equal((await row()).choice.name, "新译名 试玩版");
  const file = await api("exportSettings");
  await edit("auto");
  assert.equal((await row()).choice, undefined);
  await api("importSettings", { file });
  assert.equal((await row()).choice.smartKey, "99002:demo");
  assert.equal((await api("export", { delta: true })).entries[id], undefined);
  console.log("Smart source menus, history, lock and settings OK");
  await edit("auto");
  await api("set", { key: "offline", value: false });
  for (const action of ["start", "compare"]) {
    await api("fillAll", { action, ids: [id] });
    await ui.waitForFunction(async () => {
      const { job } = (await chrome.runtime.sendMessage({ type: "snapshot" }))
        .data;
      return job?.done === 1 && !job.draining;
    });
    assert.equal((await row()).choice, undefined);
    await api("fillAll", { action: "dismiss" });
  }
  await ui.reload();
  await open();
  await ui.locator('[data-command="fill"] .fill-arrow').hover();
  await ui.locator('[data-command="manualFill"]').click();
  const dialog = ui.locator("#translations");
  await dialog.waitFor();
  assert.equal(await dialog.locator("input").inputValue(), "");
  await dialog.locator(".smart-arrow").hover();
  assert.equal(
    await dialog.locator(".smart-options .smart-score").innerText(),
    "匹配度 83%",
  );
  assert.equal(
    await dialog.locator(".smart-options .smart-origin").innerText(),
    "来源原名：Portal® 2: Reloaded",
  );
  await dialog.locator(".smart-options button").click();
  assert.equal(await dialog.locator("input").inputValue(), "新译名 试玩版");
  await ui.locator("dialog .primary").click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await row()).choice.smartKey, "99002:demo");

  await api("set", { key: "offline", value: true });
  const store = await context.newPage();
  const session = await context.newCDPSession(store);
  await store.route("https://store.steampowered.com/**", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: '<div id="appHubAppName">Portal 2 Demo</div>',
    }),
  );
  await store.goto("https://store.steampowered.com/app/99003/");
  await store.getByText("新译名 试玩版").click({ button: "right" });
  await clickControl(session, store, "#fill");
  await clickControl(session, store, "#names .smart-arrow");
  await clickControl(session, store, "#names .smart-options button");
  await store.getByText("传送门2 试玩版").waitFor();
  await translate("99001", "传送门贰");
  await store.getByText("传送门贰 试玩版").waitFor();
  const logs = await api("queryLogs", { appId: id });
  assert.ok(
    logs.rows.some((r) =>
      r.fields.some(
        (f) => f.before === "传送门2 试玩版" && f.after === "传送门贰 试玩版",
      ),
    ),
  );
  await api("deleteGames", { ids: ["99001"] });
  await store.getByText("Portal 2 Demo").waitFor();
  assert.equal((await row()).choice, undefined);
  await add("99001", "Portal 2: New Journey");
  assert.equal((await row()).choice, undefined);
  await translate("99001", "传送门贰");
  await store.getByText("传送门贰 试玩版").waitFor();
  console.log("Smart manual fill, Steam menu and live dependency refresh OK");
  await store.close();
  const chapter = "99004";
  await add(chapter, "Portal 2 Chapter II Demo");
  const compound = () => api("availableNames", { id: chapter });
  const key = "99002:chapter.2+demo";
  const preview = (await compound()).candidates.find((c) => c.smartKey === key);
  assert.equal(preview.name, "新译名 第2章 试玩版");
  await api("selectSource", { id: chapter, library: "smart", smartKey: key });
  await add(chapter, "Portal 2 Chapter Two Demo");
  assert.equal((await compound()).smartKey, key);
  await translate("99002", "新名字");
  assert.equal((await compound()).candidates[0].name, "新名字 第2章 试玩版");
  await ui.evaluate(async () => {
    const { request } = await import("./options/backup-dialog.js");
    const parts = ["games", "libraries"];
    const bytes = await request("export", { parts, mode: "plain" });
    const file = new File([bytes], "smart.steamzh");
    await chrome.runtime.sendMessage({
      type: "edit",
      id: "99003",
      action: "auto",
    });
    await chrome.runtime.sendMessage({
      type: "edit",
      id: "99004",
      action: "auto",
    });
    const options = {
      file,
      parts,
      modes: { games: "replace", libraries: "replace" },
    };
    const { diff } = await request("inspect", options);
    await request("restore", { ...options, expected: diff });
  });
  assert.equal((await compound()).smartKey, key);
  assert.equal((await row()).choice.smartKey, "99001:demo");
  // Reload from IndexedDB through a fresh module instance, without the worker's index.
  await ui.reload();
  const restored = await ui.evaluate(async () => {
    const { read } = await import("./background/db.js");
    const { resolve } = await import("./shared/model.js");
    return resolve(await read(), "99003").choice;
  });
  assert.equal(restored.smartKey, "99001:demo");
  assert.equal(restored.name, "传送门贰 试玩版");
  console.log("Smart source backup restore and fresh database read OK");
} finally {
  await context.close();
}

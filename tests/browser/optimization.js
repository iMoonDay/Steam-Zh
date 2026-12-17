import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const path = resolve("extension");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
context.setDefaultTimeout(8000);
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const ui = await context.newPage();
  const errors = [];
  ui.on("pageerror", (error) => errors.push(error.message));
  await ui.goto(new URL("/options.html", worker.url()).href);
  const api = async (type, args = {}) => {
    const result = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
      type,
      ...args,
    });
    if (result.error) throw Error(result.error);
    return result.data;
  };
  const add = async (start, length) =>
    api("query", {
      page: "library",
      items: Array.from({ length }, (_, i) => ({
        id: String(start + i),
        original: "Game " + (start + i),
      })),
    });
  await worker.evaluate(() => {
    globalThis.requests = [];
    globalThis.fetch = async (url) => {
      if (new URL(url).hostname === "api.steampowered.com")
        return Response.json({ response: { store_items: [] } });
      const id = new URL(url).searchParams.get("steam_appid");
      requests.push(id);
      if (!globalThis.available) return new Response(null, { status: 429 });
      return Response.json({
        status: "ok",
        result: { steam_appid: id, name: "译名" },
      });
    };
  });
  await api("set", { key: "offline", value: true });
  await add(900000, 20);
  await api("set", { key: "offline", value: false });
  await api("fillAll", { action: "start" });
  await ui.waitForFunction(async () => {
    const { data } = await chrome.runtime.sendMessage({ type: "snapshot" });
    return data.job?.paused && !data.job.draining;
  });
  await ui.reload();
  await ui.locator("#job small").filter({ hasText: "429" }).waitFor();
  assert.ok(await ui.locator("[data-action=resume]").isDisabled());
  const { job, rows } = await api("snapshot");
  const failed = await worker.evaluate(() => requests);
  assert.equal(failed.length, 4);
  assert.equal(job.done, 4);
  assert.equal(job.failed, 4);
  const { rows: failedLogs } = await api("queryLogs", {
    appId: failed[0],
    origin: "后台自动操作",
  });
  assert.ok(
    failedLogs.some(
      (r) =>
        r.category === "在线服务" &&
        r.fields.some((f) => f.after.includes("429")),
    ),
  );
  assert.ok(
    failedLogs.some(
      (r) =>
        r.object === "查询结果" && r.fields.some((f) => f.after === "失败"),
    ),
  );
  assert.equal(rows.filter((r) => r.status === "pending").length, 16);
  await worker.evaluate(() => {
    globalThis.available = true;
  });
  await api("testProvider", { id: "heybox" });
  await ui.reload();
  await ui.locator("[data-action=resume]").click();
  await ui.locator("[data-action=retry]").waitFor();
  const completed = (await api("snapshot")).job;
  assert.equal(completed.ok, 16);
  assert.equal(completed.done, 20);
  await worker.evaluate(() => {
    globalThis.requests = [];
  });
  await ui.locator("[data-action=retry]").click();
  await ui.waitForFunction(async () => {
    const { data } = await chrome.runtime.sendMessage({ type: "snapshot" });
    return data.job?.ok === 4 && data.job.total === 4;
  });
  assert.deepEqual(
    (await worker.evaluate(() => requests)).sort(),
    failed.sort(),
  );
  await api("fillAll", { action: "dismiss" });
  console.log("Paused queue, remaining items and retry scope OK");

  await api("set", { key: "offline", value: true });
  await add(900020, 980);
  for (const width of [1200, 390]) {
    await ui.setViewportSize({ width, height: 850 });
    await ui.reload();
    await ui.locator('table[aria-rowcount="1001"]').waitFor();
    assert.ok((await ui.locator("#rows tr").count()) < 100);
    await ui.locator("#keyword").focus();
    await ui.keyboard.press("ArrowDown");
    await ui.keyboard.press("Shift+End");
    await ui.locator('[data-row="900999"]:focus:checked').waitFor();
    await ui.locator("#bulk").filter({ hasText: "1000" }).waitFor();
    await ui.keyboard.press("Shift+Home");
    await ui.locator('[data-row="900000"]:focus:checked').waitFor();
    assert.equal(await ui.locator("#rows :checked").count(), 1);
    await ui.keyboard.press("Escape");
    await ui.locator("#all").check();
    await ui.locator("#bulk").filter({ hasText: "1000" }).waitFor();
    await ui
      .locator(".scroll")
      .evaluate((el) => (el.scrollTop = el.scrollHeight / 2));
    await ui
      .locator("#rows tr[aria-rowindex^='48'] input:checked")
      .first()
      .waitFor();
    await ui.locator("#keyword").fill("900999");
    await ui.locator('[data-row="900999"]:not(:checked)').waitFor();
  }
  assert.deepEqual(errors, []);
  console.log("Virtual list, keyboard range, select all and filtering OK");
  const migration = await ui.evaluate(async () => {
    const open = indexedDB.open.bind(indexedDB);
    const name = "migration-v13";
    await new Promise((resolve, reject) => {
      const req = open(name, 13);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("backups").put(
          {
            label: "old",
            time: "2026-01-01",
            undo: { games: { 220: null }, rules: { 220: null } },
          },
          "copy",
        );
        req.result.createObjectStore("history").put([{ key: "edit" }], "220");
        req.result
          .createObjectStore("games")
          .put({ original: "Portal" }, "400");
        req.result.createObjectStore("rules").put({ mode: "original" }, "220");
        req.result
          .createObjectStore("organization")
          .put({ aliases: ["test"] }, "620");
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
    });
    indexedDB.open = (_, version) => open(name, version);
    try {
      const start = Date.now();
      const { read, record, write } = await import("./background/db.js?migration-v13");
      const state = await read();
      const added = state.registration["400"].addedAt;
      await write(() => ({ games: { 400: { original: "Portal 2" } } }));
      return [
        added >= start &&
          ["400", "220", "620"].every(
            (id) => state.registration[id].addedAt === added,
          ),
        (await record("registration", "400")).addedAt === added,
        state.backupIndex.copy.count,
        "history" in state,
        "backups" in state,
        (await record("history", "220"))[0].key,
        (await record("backups", "copy")).label,
      ];
    } finally {
      indexedDB.open = open;
    }
  });
  assert.deepEqual(migration, [true, true, 1, false, false, "edit", "old"]);
  console.log("v13 backup index and on-demand history OK");
} finally {
  await context.close();
}

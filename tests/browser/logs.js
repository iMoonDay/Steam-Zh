import { chromium } from "playwright";
import { pick } from "./picker.js";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const path = resolve("extension");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
context.setDefaultTimeout(10000);
const ui = await context.newPage();
const errors = [];
ui.on("pageerror", (error) => errors.push(error.message));
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  await ui.goto(new URL("/options.html", worker.url()).href);
  const api = async (type, args = {}) => {
    const result = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
      type,
      ...args,
    });
    if (result.error) throw Error(result.error);
    return result.data;
  };
  const logs = (filters) => api("queryLogs", filters);
  const id = "220",
    appId = id;
  await api("set", { key: "offline", value: true });
  const before = await logs();
  assert.ok(before.rows.length);
  await api("set", { key: "offline", value: true });
  assert.deepEqual(await logs(), before);
  await api("query", {
    page: "store",
    items: [
      { id, original: "Half-Life 2" },
      { id: "400", original: "Portal" },
    ],
  });
  const library = (name, entry) =>
    api("save", {
      lib: { platform: "local", name, enabled: true, names: { 220: entry } },
    });
  const a = await library("第一词典", "半条命2"),
    b = await library("第二词典", "半条命 2");
  await api("reorder", { ids: ["manual", b.id, a.id, "heybox", "mymemory"] });
  const indirect = (await logs({ appId })).rows[0];
  assert.equal(indirect.action, "调整译名库优先级");
  assert.ok(
    indirect.fields.some(
      (f) => f.before === "半条命2" && f.after === "半条命 2",
    ),
  );
  assert.ok(
    indirect.fields.some(
      (f) => f.before === "第一词典" && f.after === "第二词典",
    ),
  );
  assert.equal(
    (await logs({ appId: "400", keyword: "调整译名库优先级" })).rows.length,
    0,
  );
  await api("selectSource", { id, library: b.id });
  assert.equal(
    (await logs({ summary: true, limit: 1 })).rows[0].preview,
    "指定来源为「第二词典」",
  );
  await api("edit", { id, action: "manual", name: "半衰期 <示例>" });
  await api("edit", { id, action: "lock" });
  await api("edit", { id, action: "unlock" });
  const history = await api("history", { id });
  await api("undo", { id, key: history[0].key });
  const edited = (await logs({ appId })).rows;
  for (const action of ["修改手动译名", "锁定译名", "解锁译名", "撤销译名修改"])
    assert.ok(edited.some((r) => r.action === action));
  const filter = {
    appId,
    origin: "后台自动操作",
    category: "游戏",
    kind: "新增",
    keyword: "half-life",
  };
  const found = (await logs(filter)).rows;
  assert.ok(found.length);
  assert.ok(
    found.every(
      (r) => r.appId === id && r.fields.every((f) => f.kind === "新增"),
    ),
  );
  assert.equal(
    (await logs({ ...filter, to: found[0].time - 1 })).rows.length,
    0,
  );
  await ui.reload();
  await ui.locator('[data-tab="logs"]').click();
  const page = ui.locator("#logs");
  const exportDialog = ui.locator(".log-export-dialog");
  const period = exportDialog.locator('[name="period"]');
  const saveLogs = exportDialog.locator('[type="submit"]');
  await ui.evaluate(() => {
    window.logFiles = [];
    window.showSaveFilePicker = async ({ suggestedName }) => {
      if (!navigator.userActivation.isActive) throw Error("缺少用户操作");
      if (window.cancelExport) throw new DOMException("取消", "AbortError");
      const parts = [];
      return {
        createWritable: async () => ({
          write: async (s) => parts.push(s),
          close: async () =>
            logFiles.push({ suggestedName, ...JSON.parse(parts.join("")) }),
          abort: async () => {
            parts.length = 0;
          },
        }),
      };
    };
  });
  await page.locator(".log-rows article").first().waitFor();
  const card = (root, name) =>
    root.locator(".log-summary").filter({ hasText: name }).first();
  assert.equal(await page.locator(".log-change").count(), 0);
  assert.equal(await page.locator(".picker").count(), 3);
  assert.equal(await page.locator("select").count(), 0);
  const source = card(page, "切换译名来源");
  await source.click();
  await page.locator(".log-target").filter({ hasText: "生效结果" }).waitFor();
  await page
    .locator(".log-after")
    .getByText("第二词典", { exact: true })
    .waitFor();
  await source.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await ui.screenshot({ path: "output/playwright/log-source.png" });
  await page.locator(".log-extra").first().click();
  await page.locator(".log-id").getByText(b.id, { exact: true }).waitFor();
  await source.click();
  await page.locator(".log-day").first().waitFor();
  const manual = card(page, "修改手动译名");
  assert.match(
    await manual.locator(".log-preview").innerText(),
    /半衰期 <示例>/,
  );
  assert.match(await manual.locator("time").innerText(), /^\d\d:\d\d:\d\d$/);
  await manual.click();
  const historyGroup = page
    .locator(".log-target")
    .filter({ hasText: "修改历史" });
  await historyGroup.waitFor();
  assert.equal(await historyGroup.getAttribute("aria-expanded"), "false");
  await historyGroup.click();
  const extra = page
    .locator(".log-object")
    .filter({ hasText: "修改历史" })
    .locator(".log-extra");
  await extra.click();
  await page.getByText("最新记录", { exact: true }).waitFor();
  await extra.press("Enter");
  await page
    .getByText("最新记录", { exact: true })
    .waitFor({ state: "hidden" });
  await page.locator("[name=keyword]").fill("最新记录");
  await manual.waitFor({ state: "attached" });
  await page.locator(".expanded").waitFor({ state: "hidden" });
  await manual.click();
  await page.getByText("最新记录", { exact: true }).waitFor();
  await page.locator(".log-reset").click();
  await page.locator("[name=keyword]").fill("第一词典");
  await pick(page.locator("[name=category]"), "译名");
  await pick(page.locator("[name=kind]"), "修改");
  await pick(page.locator("[name=origin]"), "手动操作");
  await card(page, "调整译名库优先级").click();
  await page
    .locator(".log-before")
    .getByText("第一词典", { exact: true })
    .waitFor();
  assert.equal(await page.locator(".log-summary").count(), 1);
  await card(page, "调整译名库优先级").press("Enter");
  await page.locator(".log-change").first().waitFor({ state: "hidden" });
  await page.locator(".log-reset").click();
  assert.deepEqual(await page.locator(".picker span").allTextContents(), [
    "全部分类",
    "全部变动类型",
    "全部触发方式",
  ]);
  await page.locator("[name=from]").fill("2026-02-01");
  await page.locator("[name=to]").fill("2026-01-01");
  await page.getByText("开始日期不能晚于结束日期").waitFor();
  await page.locator(".log-export").click();
  assert.equal(await period.getAttribute("value"), "custom");
  assert.equal(
    await exportDialog.locator("[name=start]").inputValue(),
    "2026-02-01T00:00",
  );
  assert.equal(
    await exportDialog.locator("[name=end]").inputValue(),
    "2026-01-01T23:59",
  );
  await pick(period, "today");
  await exportDialog.locator(".cancel").click();
  await exportDialog.waitFor({ state: "detached" });
  assert.equal(await page.locator("[name=from]").inputValue(), "2026-02-01");
  assert.equal(await page.locator("[name=to]").inputValue(), "2026-01-01");
  await page.locator(".log-reset").click();
  await card(page, "修改手动译名").click();
  await page.getByText("半衰期 <示例>", { exact: true }).first().waitFor();
  await api("organize", {
    id: "400",
    value: { aliases: ["传送门"], sortName: "Portal" },
  });
  await page.getByText("有新日志，点击刷新").click();
  await card(page, "修改别名和排序名").waitFor();
  await ui.screenshot({ path: "output/playwright/operation-logs.png" });
  await page.locator(".log-export").click();
  await period.click();
  await ui.locator("#pickerOptions [value=custom]").waitFor();
  await ui.screenshot({ path: "output/playwright/log-export.png" });
  await ui.locator("#pickerOptions [value=custom]").click();
  await exportDialog.getByText(/至少选择/).waitFor();
  await exportDialog.locator("[name=start]").fill("2000-01-02T00:00");
  await exportDialog.locator("[name=end]").fill("2000-01-01T23:59");
  await exportDialog.getByText(/不能晚于/).waitFor();
  assert.ok(await saveLogs.isDisabled());
  await exportDialog.locator("[name=start]").fill("2000-01-01T00:00");
  await exportDialog.getByText(/没有匹配/).waitFor();
  assert.ok(await saveLogs.isDisabled());
  await pick(period, "week");
  await ui.evaluate(() => (window.cancelExport = true));
  await saveLogs.click();
  await exportDialog.getByText("已取消导出").waitFor();
  await ui.evaluate(() => (window.cancelExport = false));
  await saveLogs.click();
  await exportDialog.waitFor({ state: "detached" });
  const exported = await ui.evaluate(() => logFiles[0]);
  assert.equal(exported.format, "steam-zh-logs");
  assert.equal(
    exported.logs.length,
    await page.locator(".log-summary").count(),
  );
  assert.ok(JSON.stringify(exported.logs).includes("半衰期 <示例>"));
  await card(page, "修改别名和排序名").click();
  await page.getByText("传送门", { exact: true }).waitFor();
  await card(page, "撤销译名修改").click();
  assert.equal(await page.locator(".expanded").count(), 2);
  await card(page, "撤销译名修改").click();
  await ui.screenshot({ path: "output/playwright/log-open.png" });
  await ui.locator('[data-tab="games"]').click();
  for (const game of [220, 400])
    await ui.locator(`#rows [data-row="${game}"]`).check();
  await ui
    .locator('#rows tr:has([data-row="220"]) td:nth-child(2)')
    .click({ button: "right" });
  await ui.locator('[data-command="logs"]').click();
  const popup = ui.locator("#gameLogs");
  await card(popup, "修改手动译名").waitFor();
  assert.equal(await popup.locator(".log-object").count(), 0);
  assert.ok(!(await popup.innerText()).includes("Portal"));
  await pick(popup.locator("[name=category]"), "译名");
  await popup.locator("[name=keyword]").fill("调整译名库优先级");
  await popup.getByText("共 1 条日志").waitFor();
  await card(popup, "调整译名库优先级").click();
  await popup.getByText("第一词典", { exact: true }).waitFor();
  await ui.screenshot({ path: "output/playwright/game-logs.png" });
  await popup.locator(".log-export").click();
  await pick(period, "custom");
  await exportDialog.locator("[name=start]").fill("2000-01-01T00:00");
  await saveLogs.click();
  await exportDialog.waitFor({ state: "detached" });
  const gameFile = await ui.evaluate(() => logFiles[1]);
  assert.match(gameFile.suggestedName, /logs-220-/);
  assert.equal(gameFile.logs.length, 1);
  assert.equal(gameFile.logs[0].action, "调整译名库优先级");
  assert.ok(
    gameFile.logs[0].details.every(
      (d) => d.appId === "220" && d.category === "译名",
    ),
  );
  assert.equal(await popup.locator(".expanded").count(), 1);
  await ui.keyboard.press("Escape");
  await popup.waitFor({ state: "hidden" });
  assert.equal(await ui.locator("#rows input:checked").count(), 2);
  await api("deleteGames", { ids: [id] });
  assert.ok(
    (await logs({ appId, kind: "删除" })).rows.some(
      (r) => r.action === "删除本地游戏记录",
    ),
  );
  assert.ok((await logs({ appId, keyword: "Half-Life 2" })).rows.length);

  const ids = Array.from({ length: 2000 }, (_, i) => String(900000 + i));
  await api("query", {
    page: "library",
    items: ids.map((id) => ({ id, original: "Game " + id })),
  });
  await api("batch", { ids, action: "original" });
  const sample = (await logs({ appId: ids.at(-1) })).rows;
  const bulk = sample.find((r) => r.action === "批量使用游戏原名");
  assert.ok(bulk);
  const latest = await logs({ summary: true, limit: 1 });
  assert.equal(latest.rows[0].operation, bulk.operation);
  assert.equal(latest.rows[0].fields, undefined);
  const previous = await logs({
    summary: true,
    limit: 1,
    cursor: latest.cursor,
  });
  assert.equal(previous.rows[0].action, "从 Steam 读取游戏");
  assert.ok(
    (await logs({ appId: ids[0] })).rows.some(
      (r) => r.operation === bulk.operation,
    ),
  );
  const first = await logs({ limit: 10 }),
    second = await logs({ limit: 10, cursor: first.cursor });
  assert.equal(
    new Set([...first.rows, ...second.rows].map((r) => r.seq)).size,
    20,
  );
  await ui.locator('[data-tab="logs"]').click();
  const batchCard = card(page, "批量使用游戏原名");
  await batchCard.waitFor();
  assert.equal(
    await page
      .locator(".log-summary")
      .filter({ hasText: "批量使用游戏原名" })
      .count(),
    1,
  );
  await batchCard.click();
  await page.locator(".log-object").first().waitFor();
  const initialHeight = await page
    .locator(".log-list")
    .evaluate((el) => el.scrollHeight);
  await page
    .locator(".log-list")
    .evaluate(
      (el) => (el.scrollTop = el.scrollHeight - el.clientHeight - 13 * 62),
    );
  await ui.waitForFunction(
    (h) => document.querySelector("#logs .log-list").scrollHeight > h + 3000,
    initialHeight,
  );
  assert.ok((await page.locator(".log-object").count()) < 40);
  await batchCard.waitFor();
  assert.ok(
    await batchCard.evaluate(
      (el) =>
        el.getBoundingClientRect().top >=
        el.closest(".log-list").getBoundingClientRect().top - 1,
    ),
  );
  assert.equal(await batchCard.getAttribute("aria-expanded"), "true");
  await batchCard.click();
  assert.equal(await page.locator(".log-object").count(), 0);
  await ui.setViewportSize({ width: 410, height: 720 });
  await ui.waitForFunction(() => document.body.scrollWidth <= innerWidth);
  assert.ok(
    await page
      .locator(".picker")
      .evaluateAll((items) => items.every((el) => el.clientWidth > 80)),
  );
  await ui.screenshot({ path: "output/playwright/operation-logs-narrow.png" });
  await batchCard.click();
  await page.locator(".log-change").first().waitFor();
  assert.ok(
    await page
      .locator(".log-list")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await ui.screenshot({ path: "output/playwright/log-narrow-open.png" });
  await batchCard.click();
  await page.locator(".log-export").click();
  await pick(period, "custom");
  const [yesterday, today] = await ui.evaluate(() =>
    [1, 0].map((offset) => {
      const date = new Date();
      date.setDate(date.getDate() - offset);
      return date.toLocaleDateString("sv-SE");
    }),
  );
  await exportDialog.locator("[name=start]").fill(yesterday + "T00:00");
  await exportDialog.locator("[name=end]").fill(today + "T23:59");
  await exportDialog.getByText(/本地时间/).waitFor();
  assert.ok(
    await exportDialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await ui.screenshot({ path: "output/playwright/log-export-custom.png" });
  await saveLogs.click();
  await exportDialog.waitFor({ state: "detached", timeout: 30000 });
  const games = await ui.evaluate(
    () =>
      new Set(
        logFiles[2].logs
          .find((r) => r.action === "批量使用游戏原名")
          .details.map((d) => d.appId)
          .filter(Boolean),
      ).size,
  );
  assert.equal(games, 2000);

  const days = await ui.evaluate(async () => {
    const { logView } = await import("./options/logs/log-view.js");
    const root = document.body.appendChild(document.createElement("div"));
    root.id = "gameLogs";
    const older = new Date();
    older.setDate(older.getDate() - 1);
    const rows = [Date.now(), Date.now(), +older].map((time, i) => ({
      time,
      operation: String(i),
      count: 1,
      action: "测试",
      origin: "手动操作",
    }));
    const view = logView(root, async (_, { cursor }) =>
      cursor
        ? { rows: rows.slice(1), cursor: null }
        : { rows: rows.slice(0, 1), cursor: [1, 1] },
    );
    view.refresh();
    await new Promise(requestAnimationFrame);
    const labels = Array.from(
      root.querySelectorAll(".log-day"),
      (el) => el.textContent,
    );
    view.dispose();
    root.remove();
    return labels;
  });
  assert.equal(days.length, 2);
  assert.match(days[0], /^今天.*2 条$/);
  assert.match(days[1], /^昨天.*1 条$/);

  const migration = await ui.evaluate(async () => {
    const open = indexedDB.open.bind(indexedDB);
    const dbName = "logs-v16";
    const { stores } = await import("./background/db.js");
    await new Promise((resolve, reject) => {
      const req = open(dbName, 16);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of stores) db.createObjectStore(name);
        db.createObjectStore("importUndo").put({ time: "old" }, "summary");
        req.transaction.objectStore("games").put({ original: "Old" }, "220");
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
    });
    indexedDB.open = (_, version) => open(dbName, version);
    const add = IDBObjectStore.prototype.add;
    try {
      const { read, record, queryLogs, write, fullSnapshot } =
        await import("./background/db.js?logs-test");
      const state = await read();
      await write(() => ({
        credentials: { one: "fixture-token", two: { key: "fixture-key" } },
      }));
      await write(() => ({ credentials: { one: "other-token", two: null } }));
      const raw = await new Promise((resolve) => {
        const req = open(dbName);
        req.onsuccess = () => {
          const store = req.result
            .transaction("operationLogs")
            .objectStore("operationLogs");
          const all = store.getAll();
          all.onsuccess = () => resolve(JSON.stringify(all.result));
          req.result.close();
        };
      });
      const prior = await queryLogs({});
      IDBObjectStore.prototype.add = function (...args) {
        if (this.name === "operationLogs") throw Error("simulated log failure");
        return add.apply(this, args);
      };
      let failure;
      try {
        await write(() => ({ games: { 220: { original: "New" } } }));
      } catch (error) {
        failure = error.message;
      }
      return [
        state.games[220].original,
        (await record("games", "220")).original,
        (await record("importUndo", "summary")).time,
        failure,
        JSON.stringify(prior) === JSON.stringify(await queryLogs({})),
        "operationLogs" in state,
        "operationLogs" in (await fullSnapshot()),
        /fixture-|other-token/.test(raw + JSON.stringify(prior)),
        prior.rows.length,
      ];
    } finally {
      indexedDB.open = open;
      IDBObjectStore.prototype.add = add;
    }
  });
  assert.deepEqual(migration, [
    "Old",
    "Old",
    "old",
    "simulated log failure",
    true,
    false,
    false,
    false,
    4,
  ]);
  assert.deepEqual(errors, []);
  console.log(
    "Operation logs, filters, popup, 2,000 games, migration, privacy and rollback OK",
  );
} catch (error) {
  console.error(errors, await ui.locator(".log-status").allTextContents());
  throw error;
} finally {
  await context.close();
}

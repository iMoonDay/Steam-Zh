import { pick } from "./picker.js";
import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const path = resolve("extension");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
ctx.setDefaultTimeout(5000);
const errors = [];
ctx.on("page", (p) =>
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  }),
);
try {
  const worker =
    ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  const ui = await ctx.newPage();
  await ui.goto(new URL("options.html", worker.url()).href);
  const api = async (type, data = {}) => {
    const r = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
      type,
      ...data,
    });
    if (r.error) throw Error(r.error);
    return r.data;
  };
  await api("set", { key: "offline", value: true });
  await ui.locator("#empty h2").waitFor();
  const wait = async (id, expected = "done", mode = "sync") => {
    const until = Date.now() + 10000;
    let current;
    do {
      current = (await api("achievementStatus")).jobs.find((j) => j.id === id);
      if (current?.status === expected && current.mode === mode) return;
      await new Promise((done) => setTimeout(done, 50));
    } while (Date.now() < until);
    assert.fail(
      "Expected " +
        id +
        " " +
        expected +
        " " +
        mode +
        ", got " +
        JSON.stringify(current),
    );
  };
  await worker.evaluate(() => {
    chrome.permissions.contains = async () => true;
    globalThis.ai = [];
    globalThis.requests = [];
    globalThis.fetch = async (url, opts) => {
      const u = new URL(url);
      if (u.hostname === "steamcommunity.com") {
        const appid = Number(u.pathname.split("/").pop()),
          language = u.searchParams.get("l");
        requests.push(appid);
        if (globalThis.hold)
          return new Promise((_, reject) =>
            opts.signal.addEventListener("abort", () =>
              reject(opts.signal.reason),
            ),
          );
        const a = (i, hidden = false) => ({
          api_name: "GAME" + appid + "_" + i,
          hidden,
          name: i === 0 && language === "schinese" ? "官方译名" : "Title " + i,
          description: "Condition " + i,
        });
        const groups = [
          { id: 0, ispublic: true, achievements: [a(0), a(1)] },
          { id: 1, dlcappid: 55, ispublic: true, achievements: [a(2, true)] },
        ];
        if (appid === 900) {
          const achievements = Array.from({ length: 145 }, (_, i) => {
            const item = a(i);
            if (i < 20 && language === "schinese") {
              item.name = "成就 " + i;
              item.description = "条件 " + i;
            }
            return item;
          });
          groups[0].achievements = achievements.slice(0, 100);
          groups[1].achievements = achievements.slice(100);
        }
        const queries = [
          {
            queryKey: ["achievements", appid, "schema_v2"],
            state: { data: { appid, language, groups } },
          },
        ];
        return new Response(
          '<script id="valve-ssr-data">' +
            JSON.stringify({
              renderContext: { queryData: JSON.stringify({ queries }) },
            }) +
            "</script>",
        );
      }
      if (u.pathname.endsWith("chat/completions")) {
        const input = JSON.parse(JSON.parse(opts.body).messages[1].content);
        if (!input.game) return Response.json({});
        ai.push(input);
        const rows = input.items
          .map(({ id, original }) => ({ id, translation: "译 " + original }))
          .reverse();
        if (globalThis.fail && input.references.length >= 3) {
          rows.pop();
          globalThis.fail = false;
        }
        return Response.json({
          choices: [{ message: { content: JSON.stringify(rows) } }],
        });
      }
      return Response.json({});
    };
  });
  const service = await api("save", {
    lib: {
      platform: "ai",
      enabled: true,
      textGroups: ["achievement"],
      name: "测试 AI",
      endpoint: "https://ai.example.test/v1",
      model: "example",
      key: "mock",
    },
  });
  await api("set", { key: "aiBatchSize", value: 2 });
  await api("set", { key: "translateApps", value: false });
  await api("set", { key: "offline", value: false });
  const page = await ctx.newPage();
  await ctx.route("https://steamcommunity.com/**", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<div class="achieveTxt"><h3>Title 0</h3><h5>Condition 0</h5></div>
    <div hidden class="achieveTxt"><h3>Title 2</h3></div>
    <div><img src="data:,/images/apps/620/test.jpg"/><div><div><h1>Title 1</h1></div><span>Condition 1</span></div></div>
    <div class="workshopItemTitle">Title 0</div>`,
    }),
  );
  await page.goto("https://steamcommunity.com/achievements/620");
  await page.waitForTimeout(300);
  assert.equal((await api("textList")).rows.length, 0);
  const client = await ctx.newPage();
  await ctx.route("https://steamloopback.host/**", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `
    <div class="wbX1SNFc-dk-">Title 0</div>
    <div class="FG2fskqwjdY-"><b>Title 1</b><span>Condition 1</span></div>
    <div class="FG2fskqwjdY- jAdOiQfiTMg-"><b>Hidden</b></div><script>
    window.appStore={allApps:[{app_type:1,appid:620,local_per_client_data:{installed:true}},{app_type:1,appid:10,installed:true,local_per_client_data:{installed:false}},{app_type:32,appid:55,local_per_client_data:{installed:true}}]};
    document.querySelectorAll(".FG2fskqwjdY- *").forEach(el=>el.__reactFiber$test={return:{memoizedProps:{appid:620,achievement:{api_name:"GAME620_1",name:"Title 1",description:"Condition 1"}}}});
    document.querySelector("div").__reactFiber$test={memoizedProps:{appid:620,achievement:{strID:"GAME620_0",strName:"Title 0"}}};
    </script>`,
    }),
  );
  await client.goto("https://steamloopback.host/index.html");
  await wait("620");
  assert.deepEqual(await worker.evaluate(() => requests), [620, 620]);
  assert.equal(await worker.evaluate(() => ai.length), 0);
  await page.locator("h3").filter({ hasText: "官方译名" }).waitFor();
  await client.getByText("官方译名").waitFor();
  assert.equal(await page.locator(".workshopItemTitle").innerText(), "Title 0");
  assert.equal(await page.locator("[hidden] h3").textContent(), "Title 2");
  await page.keyboard.down("AltRight");
  await page.locator("h3").filter({ hasText: "Title 0" }).waitFor();
  await page.keyboard.up("AltRight");
  await page.locator("h3").filter({ hasText: "官方译名" }).waitFor();
  await ui.bringToFront();
  const nav = ui.locator("#translationNav");
  await nav.locator("summary").press("Enter");
  assert.equal(await nav.evaluate((el) => el.open), false);
  await nav.locator("summary").press("Space");
  const category = ui.locator("[data-tab=texts]");
  await category.press("Enter");
  assert.equal(await category.getAttribute("aria-current"), "page");
  assert.equal(await ui.locator("[data-content-type]").count(), 0);
  const game = ui.locator('#achievementList > details[data-key="620"]');
  await game.locator("summary").first().click();
  await game.locator("details").nth(1).waitFor({ state: "attached" });
  assert.equal(await game.locator("details").count(), 2);
  assert.deepEqual(
    await ui.locator("#achievementMetrics .metrics b").allTextContents(),
    ["6", "1", "5", "16.7%"],
  );
  await ui.locator("#achievementMetrics summary").press("Enter");
  await ui.locator("#achievementMetrics .source").waitFor();
  await ui.locator('#achievementTabs [data-scope="dlc"]').press("Enter");
  await ui.waitForFunction(
    () =>
      document.querySelectorAll("#achievementList .achievement-field")
        .length === 2,
  );
  assert.equal(await game.locator("details").count(), 1);
  assert.ok(!(await game.textContent()).includes("Title 2"));
  await ui.locator('#achievementTabs [data-scope="all"]').click();
  await game.locator("details").nth(1).waitFor();
  assert.equal(
    await ui.locator("#achievementMetrics details").evaluate((el) => el.open),
    true,
  );
  await ui.locator("#achievementMetrics summary").click();
  await pick(ui.locator("#achievementFilter"), "translated");
  await ui.waitForFunction(
    () =>
      document.querySelectorAll("#achievementList .achievement-field")
        .length === 1,
  );
  assert.equal(
    await game.locator('[data-action="translate"]').isDisabled(),
    false,
  );
  await pick(ui.locator("#achievementFilter"), "");
  await game.locator("details").nth(1).waitFor();
  await ui.locator("#achievementDirection").press("Enter");
  assert.match(await ui.locator("#achievementDirection").innerText(), /降序/);
  await ui.locator("#achievementDirection").click();
  await ui.locator("#textQuery").fill("No such title");
  await ui.locator('[data-action="resetAchievements"]').click();
  await game.locator("details").nth(1).waitFor();
  assert.equal(await ui.locator("#textQuery").inputValue(), "");
  assert.ok(!(await game.textContent()).includes("Title 2"));
  assert.ok(
    await game
      .locator("details")
      .last()
      .evaluate((el) => el.open),
  );
  await game.locator('[data-action="reveal"]').first().click();
  assert.match(await game.textContent(), /Title 2/);
  await game.locator("details summary").first().press("Enter");
  await game.locator("details summary").first().press("Enter");
  await game
    .locator(".achievement-field")
    .filter({ hasText: "Condition 0" })
    .locator("[data-action=edit]")
    .click();
  await ui.locator("[name=translation]").fill("手动条件");
  await ui.locator("[name=locked]").check();
  await ui.locator("dialog .primary").click();
  await page.getByText("手动条件").waitFor();
  await ui.locator('[data-action="pullId"]').click();
  await ui.locator("dialog [name=id]").fill("10");
  await ui.locator("dialog .primary").click();
  await wait("10");
  await ui.locator("[data-tab=prefs]").click();
  const auto = ui.locator('[data-pref="autoTranslateAchievements"]');
  assert.equal(await auto.isChecked(), false);
  await auto.click();
  await ui.locator("dialog .cancel").click();
  assert.equal(await auto.isChecked(), false);
  await worker.evaluate(() => (globalThis.fail = true));
  await auto.click();
  await ui.locator("dialog .primary").click();
  await wait("620", "failed", "ai");
  assert.deepEqual(
    await worker.evaluate(() => ai.map((v) => v.references.length)),
    [2, 4],
  );
  await api("achievementControl", { action: "retry" });
  await wait("620", "done", "ai");
  assert.deepEqual(
    await worker.evaluate(() => ai.map((v) => v.references.length)),
    [2, 4, 4],
  );
  assert.ok(
    await worker.evaluate(() =>
      ai.every(
        (p) =>
          p.game.appId === "620" &&
          p.references.some((r) => r.translation === "手动条件"),
      ),
    ),
  );
  await page.getByText("译 Title 1").waitFor();
  await client.getByText("译 Title 1").waitFor();
  await client.getByText("译 Condition 1").waitFor();
  await client.getByText("Hidden").waitFor();
  await auto.click();
  await ui.locator('[data-tab="games"]').click();
  await category.click();
  await ui.locator("[data-action=translateAll]").click();
  await pick(ui.locator("dialog [name=source]"), service.id);
  await ui.locator("dialog .primary").click();
  await wait("10", "done", "ai");
  assert.deepEqual(
    await worker.evaluate(() => ai.slice(3).map((v) => v.references.length)),
    [1, 2, 4],
  );
  assert.ok(
    await worker.evaluate(() =>
      ai
        .slice(3)
        .every(
          (p) =>
            p.game.appId === "10" &&
            p.references.every((r) => r.achievement.startsWith("GAME10_")),
        ),
    ),
  );
  await ui.setViewportSize({ width: 390, height: 410 });
  await ui.locator("[data-tab=games]").click();
  await category.click();
  await ui.locator("#texts").waitFor();
  assert.equal(
    await ui.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  );
  await ui.screenshot({ path: "output/playwright/achievements-mobile.png" });
  await client.evaluate(() => {
    appStore.allApps[0].local_per_client_data.installed = false;
    document.dispatchEvent(new Event("steam-zh:read-installation"));
  });
  await ui.waitForFunction(
    async () =>
      !(await chrome.runtime.sendMessage({ type: "achievementStatus" })).data
        .installed.length,
  );
  assert.equal((await api("textList")).rows.length, 12);
  await worker.evaluate(() => (globalThis.hold = true));
  await api("achievementStart", { ids: ["10"], mode: "sync" });
  await wait("10", "running");
  await api("achievementControl", { action: "pause" });
  await wait("10", "paused");
  await worker.evaluate(() => (globalThis.hold = false));
  await api("achievementControl", { action: "resume" });
  await wait("10");
  assert.equal((await api("textList")).rows.length, 12);
  // Exercise actual scheduler, storage and wire payloads at the 100-field limit.
  await api("set", { key: "aiBatchSize", value: 100 });
  await api("achievementStart", { mode: "sync", ids: ["900"] });
  await wait("900");
  const task = { mode: "ai", source: service.id, ids: ["900"] };
  await Promise.all([
    api("achievementStart", task),
    api("achievementStart", task),
  ]);
  await wait("900", "done", "ai");
  assert.deepEqual(
    await worker.evaluate(() =>
      ai
        .filter((p) => p.game.appId === "900")
        .map((p) => [p.items.length, p.references.length]),
    ),
    [
      [100, 40],
      [100, 140],
      [50, 240],
    ],
  );
  const translated = (await api("textList")).rows.filter(
    (r) => r.appId === "900" && r.translation,
  );
  assert.equal(translated.length, 290);
  const beforeJob = (await api("backups")).find(
    (b) => b.label === "AI 汉化游戏成就 · 900",
  );
  assert.equal(beforeJob.count, 250);
  await api("restore", { id: beforeJob.id });
  assert.equal(
    (await api("textList")).rows.filter(
      (r) => r.appId === "900" && r.translation,
    ).length,
    40,
  );
  assert.equal(translated.filter((r) => r.dlcId === "55").length, 90);
  const result = await ui.evaluate(async () => {
    const open = indexedDB.open.bind(indexedDB);
    const { stores } = await import("./background/db.js");
    const { createLogStore } = await import("./background/log-store.js");
    const { identifyText } = await import("./shared/texts.js");
    const entry = {
      ...(await identifyText({
        appId: "620",
        kind: "achievement.name",
        original: "Great",
      })),
      time: 2,
      source: "手动指定",
      translation: "好",
      keep: false,
      locked: true,
    };
    const name = "upgrade-18";
    await new Promise((yes, no) => {
      const req = open(name, 18);
      req.onupgradeneeded = () => {
        for (const key of [...stores, "textCache", "importUndo"])
          if (key !== "achievementSync") req.result.createObjectStore(key);
        createLogStore(req.result);
        const put = (key, id, value) =>
          req.transaction.objectStore(key).put(value, id);
        put("games", "620", { original: "Portal 2" });
        put("texts", entry.id, entry);
        put("texts", "item.name:1", { kind: "item.name" });
        put("textCache", "custom.text:1", { kind: "custom.text" });
        put("settings", "default", {
          textGroups: ["achievement", "news"],
          inventory: true,
          market: true,
          friendPresence: true,
          textPrompts: { achievement: "保留", custom: "删除" },
        });
        put("libs", "mock", {
          id: "mock",
          textGroups: ["achievement", "community"],
        });
        put("backups", "old", {
          label: "old",
          time: "2026",
          undo: { texts: { "item.name:1": null } },
        });
        put("backupIndex", "old", { label: "old" });
        put("importUndo", "last", {
          sections: {
            texts: { texts: { "item.name:1": {}, [entry.id]: entry } },
          },
        });
      };
      req.onsuccess = () => {
        req.result.close();
        yes();
      };
      req.onerror = () => no(req.error);
    });
    indexedDB.open = (_, version) => open(name, version);
    try {
      const { read, record } = await import("./background/db.js?upgrade18");
      const s = await read();
      const db = await new Promise((resolve) => {
        const req = open(name);
        req.onsuccess = () => resolve(req.result);
      });
      const saved = await record("importUndo", "last");
      return [
        db.version,
        db.objectStoreNames.contains("textCache"),
        s.games[620].original,
        Object.keys(s.texts).length,
        s.texts[entry.id].translation,
        s.prefs.autoTranslateAchievements,
        s.prefs.textGroups,
        s.prefs.textPrompts,
        s.libs.mock.textGroups,
        Object.keys(s.backupIndex).length,
        Object.keys(saved.sections.texts.texts).length,
      ];
    } finally {
      indexedDB.open = open;
    }
  });
  assert.deepEqual(result, [
    19,
    false,
    "Portal 2",
    1,
    "好",
    false,
    ["achievement"],
    { achievement: "保留" },
    ["achievement"],
    0,
    1,
  ]);
  assert.deepEqual(errors, []);
  console.log(
    "Installed-only sync, DLC, hidden fields, grouping, retry, isolated AI context and client display OK",
  );
} finally {
  await ctx.close();
}

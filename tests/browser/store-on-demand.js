import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright";

const path = resolve("extension");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
context.setDefaultTimeout(7000);
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const ui = await context.newPage();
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
    globalThis.lookups = [];
    globalThis.fetch = async (url) => {
      const u = new URL(url);
      if (u.hostname === "api.steampowered.com")
        return Response.json({ response: { store_items: [] } });
      const id = u.searchParams.get("steam_appid");
      lookups.push(id);
      return Response.json({
        status: "ok",
        result: { steam_appid: id, name: "译名" + id },
      });
    };
  });
  const requests = () => worker.evaluate(() => lookups.slice().sort());
  const store = await context.newPage();
  const origin = "https://store.steampowered.com";
  const card = (id) =>
    `<a class="search_result_row" href="/app/${id}/"><span class="title">Game ${id}</span></a>`;
  let body = card(81001);
  await store.route(origin + "/**", (r) =>
    r.fulfill({ contentType: "text/html; charset=utf-8", body }),
  );
  const visible = (text) =>
    store.getByText(text, { exact: true }).first().waitFor();
  const recorded = (id) =>
    ui.waitForFunction(async (id) => {
      const { data } = await chrome.runtime.sendMessage({ type: "snapshot" });
      return data.rows.some((row) => row.id === id);
    }, String(id));

  assert.equal((await api("prefs")).storeOnDemand, false);
  assert.equal((await api("prefs")).autoTranslateApps, true);
  await store.goto(origin + "/search/");
  await visible("译名81001");
  await store.goto("about:blank");
  await api("save", {
    lib: {
      name: "本地",
      platform: "local",
      enabled: true,
      names: { 81002: "本地译名" },
    },
  });
  await ui.setViewportSize({ width: 390, height: 480 });
  await ui.locator("[data-tab=prefs]").click();
  const toggle = ui.getByRole("switch", { name: /商店按需汉化/ });
  await toggle.focus();
  assert.equal(await toggle.isChecked(), false);
  assert.ok(
    await toggle.evaluate((el) => {
      const line = el.closest("label");
      return (
        line.scrollWidth <= line.clientWidth &&
        line.getBoundingClientRect().right <= innerWidth
      );
    }),
  );
  await ui.keyboard.press("Space");
  await ui.waitForFunction(
    async () =>
      (await chrome.runtime.sendMessage({ type: "prefs" })).data.storeOnDemand,
  );
  assert.ok((await api("queryLogs", { keyword: "商店按需汉化" })).rows.length);
  await ui.reload();
  await ui.locator("[data-tab=prefs]").click();
  assert.ok(await toggle.isChecked());
  const file = await api("exportSettings");
  assert.equal(file.prefs.storeOnDemand, true);
  await api("set", { key: "storeOnDemand", value: false });
  await api("importSettings", { file });
  assert.equal((await api("prefs")).storeOnDemand, true);

  // Age the initial online result beyond its seven-day TTL.
  await worker.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 8 * 86400000;
    lookups.length = 0;
  });
  body = [81001, 81002, 81003].map(card).join("");
  await store.goto(origin);
  await visible("译名81001");
  await visible("本地译名");
  await recorded(81003);
  await store.evaluate(
    (html) => document.body.insertAdjacentHTML("beforeend", html),
    card(81004),
  );
  await recorded(81004);
  body = card(81005);
  await store.goto(origin + "/search/?next=/app/81005/");
  await recorded(81005);
  assert.deepEqual(await requests(), []);

  body =
    '<div id="appHubAppName">Game 81003</div>' +
    card(81006) +
    '<a class="game_area_dlc_row" href="/app/81007/"><span class="game_area_dlc_name">Extra</span></a>';
  await store.goto(origin + "/app/81003/Game/?x=1");
  await visible("译名81003");
  await recorded(81006);
  await recorded(81007);
  assert.deepEqual(await requests(), ["81003"]);

  body = '<a href="/app/81008/">Game 81008</a>';
  await store.goto(origin + "/wishlist/");
  await visible("译名81008");
  for (const [page, id] of [
    ["library", "81009"],
    ["community", "81010"],
  ])
    await api("query", { page, items: [{ id, original: "Game " + id }] });
  await ui.waitForFunction(async () => {
    const { data } = await chrome.runtime.sendMessage({ type: "snapshot" });
    return ["81009", "81010"].every((id) =>
      data.rows.some((r) => r.id === id && r.status === "translated"),
    );
  });
  const automatic = ui.locator("[data-pref=autoTranslateApps]");
  await automatic.focus();
  await ui.keyboard.press("Space");
  await ui.waitForFunction(
    async () =>
      !(await chrome.runtime.sendMessage({ type: "prefs" })).data
        .autoTranslateApps,
  );
  assert.ok(
    (await api("queryLogs", { keyword: "自动汉化应用名称" })).rows.length,
  );
  await ui.reload();
  await ui.locator("[data-tab=prefs]").click();
  assert.equal(await automatic.isChecked(), false);
  assert.ok(await toggle.isChecked());
  const disabled = await api("exportSettings");
  assert.equal(disabled.prefs.autoTranslateApps, false);
  await api("set", { key: "autoTranslateApps", value: true });
  await api("importSettings", { file: disabled });
  assert.equal((await api("prefs")).autoTranslateApps, false);

  body = '<div id="appHubAppName">Game 82001</div>' + card(81001) + card(81002);
  await store.goto(origin + "/app/82001/");
  await recorded(82001);
  await visible("译名81001");
  await visible("本地译名");
  for (const [page, id] of [
    ["library", "82002"],
    ["community", "82003"],
    ["wishlist", "82004"],
  ])
    await api("query", { page, items: [{ id, original: "Game " + id }] });
  // Explicit preview and fill still run while automatic lookups are disabled.
  await api("previewNames", { id: "81006" });
  await api("fillAll", { action: "start", ids: ["81007"] });
  await ui.waitForFunction(
    async () =>
      (await chrome.runtime.sendMessage({ type: "snapshot" })).data.job?.ok ===
      1,
  );
  assert.deepEqual(await requests(), [
    "81003",
    "81006",
    "81007",
    "81008",
    "81009",
    "81010",
  ]);

  body = card(81011);
  await store.goto(origin + "/charts/");
  await recorded(81011);
  await toggle.uncheck();
  await ui.waitForFunction(
    async () =>
      !(await chrome.runtime.sendMessage({ type: "prefs" })).data.storeOnDemand,
  );
  assert.ok(!(await requests()).includes("81011"));
  await automatic.check();
  await visible("译名81011");

  await store.goto("about:blank");
  await api("set", { key: "storeOnDemand", value: true });
  const heybox = (await api("snapshot")).libs.find((l) => l.id === "heybox");
  await api("save", { lib: { ...heybox, enabled: false } });
  await worker.evaluate(() => {
    chrome.permissions.contains = async ({ origins }) =>
      origins[0] === "https://ai.example.test/*";
    const fallback = fetch;
    globalThis.aiInputs = [];
    globalThis.fetch = async (url, options) => {
      if (url !== "https://ai.example.test/v1/chat/completions")
        return fallback(url, options);
      const input = JSON.parse(JSON.parse(options.body).messages[1].content);
      const rows = [input]
        .flat()
        .map(({ appid }) => ({ appid, name: "译名" + appid }));
      aiInputs.push(rows.map((row) => row.appid));
      const content = JSON.stringify(Array.isArray(input) ? rows : rows[0]);
      return Response.json({ choices: [{ message: { content } }] });
    };
  });
  await api("save", {
    lib: {
      platform: "ai",
      enabled: true,
      endpoint: "https://ai.example.test/v1",
      model: "example",
      key: "mock",
    },
  });
  body = card(81012) + card(81013);
  await store.goto(origin + "/bundle/81012/");
  await recorded(81013);
  body = '<div id="appHubAppName">Game 81012</div>' + card(81013) + card(81014);
  await store.goto(origin + "/app/81012");
  await visible("译名81012");
  await recorded(81014);
  assert.deepEqual(await worker.evaluate(() => aiInputs), [["81012"]]);
  // Disable while an automatic AI lookup is waiting on Steam metadata.
  await worker.evaluate(() => {
    const next = fetch;
    globalThis.waitForHints = new Promise((ready) => {
      globalThis.fetch = async (url, options) => {
        const input = new URL(url).searchParams.get("input_json");
        if (input && JSON.parse(input).data_request?.include_full_description) {
          globalThis.fetch = next;
          await new Promise((release) => {
            globalThis.releaseHints = release;
            ready();
          });
        }
        return next(url, options);
      };
    });
  });
  body = '<div id="appHubAppName">Game 82005</div>';
  await store.goto(origin + "/app/82005/");
  await worker.evaluate(() =>
    Promise.race([
      waitForHints,
      new Promise((_, reject) =>
        setTimeout(() => reject(Error("No hint request")), 5000),
      ),
    ]),
  );
  await api("set", { key: "autoTranslateApps", value: false });
  await api("batch", { action: "fill", ids: ["82005"] });
  await worker.evaluate(() => releaseHints());
  await visible("译名82005");
  assert.deepEqual(await worker.evaluate(() => aiInputs), [
    ["81012"],
    ["82005"],
  ]);
  console.log(
    "Store on-demand lookups, cached names, manual queries and settings OK",
  );
} finally {
  await context.close();
}

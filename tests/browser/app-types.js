import assert from "node:assert/strict";
import { chromium } from "playwright";
import { resolve } from "node:path";

const path = resolve("extension");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
context.setDefaultTimeout(6000);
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
  const offline = (value) => api("set", { key: "offline", value });
  const query = (page, ids) =>
    api("query", {
      page,
      items: ids.map((id) => ({ id: String(id), original: page + id })),
    });
  await offline(true);
  await worker.evaluate(() => {
    globalThis.batches = [];
    globalThis.fetch = async (url, options) => {
      const u = new URL(url);
      if (u.hostname !== "api.steampowered.com") return Response.json({});
      const ids = JSON.parse(u.searchParams.get("input_json")).ids.map(
        (item) => item.appid,
      );
      batches.push({ ids, credentials: options.credentials });
      if (ids.includes(101) || ids.includes(201))
        await new Promise((resolve) => {
          globalThis.release = resolve;
          options.signal.addEventListener("abort", () => {
            globalThis.canceled = true;
            resolve();
          });
        });
      const types = [0, 1, 4, 6, 7, 11, 13, 999];
      return Response.json({
        response: {
          store_items: ids.reverse().map((id) => ({
            id,
            appid: id === 109 ? 110 : id,
            item_type: 0,
            success: id === 110 ? 15 : 1,
            type: types[id - 101] ?? 0,
          })),
        },
      });
    };
  });
  await api("set", { key: "includeTools", value: true });
  await query("store", [101, 102, 103]);
  await query("wishlist", [103, 104, 105, 106, 107, 108, 109, 110]);
  await query(
    "library",
    Array.from({ length: 43 }, (_, i) => 111 + i),
  );
  await ui.reload();
  await ui.getByText("AppID 101", { exact: true }).waitFor();
  assert.deepEqual(await worker.evaluate(() => batches), []);
  await offline(false);
  const waitForBatch = async (count) => {
    for (let i = 0; i < 100; i++) {
      if (await worker.evaluate((n) => batches.length >= n, count)) return;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    assert.fail("Missing batch " + count);
  };
  await waitForBatch(1);
  await api("snapshot");
  await api("deleteGames", { ids: ["112"] });
  const client = await context.newPage();
  await client.route("https://steamloopback.host/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<body></body>" }),
  );
  await client.addInitScript(() => {
    window.appStore = {
      allApps: [{ appid: 111, app_type: 8, display_name: "Client Demo" }],
    };
  });
  await client.goto("https://steamloopback.host/index.html");
  await ui.getByText("AppID 111 · 试玩版", { exact: true }).waitFor();
  await worker.evaluate(() => release());
  await ui.getByText("AppID 103 · DLC", { exact: true }).waitFor();
  await waitForBatch(2);
  await ui.waitForFunction(
    async () =>
      (await chrome.runtime.sendMessage({ type: "snapshot" })).data.rows.find(
        (row) => row.id === "153",
      )?.appType === 1,
  );
  const rows = (await api("snapshot")).rows;
  const row = (id) => rows.find((r) => r.id === String(id));
  assert.deepEqual(
    Array.from({ length: 11 }, (_, i) => row(101 + i).appType),
    [1, 8, 32, 2, 2048, 8192, 4, undefined, undefined, undefined, 8],
  );
  assert.equal(row(112), undefined);
  assert.equal(row(111).owned, true);
  assert.equal(row(101).owned, false);
  await ui.reload();
  await ui.getByText("AppID 101 · 游戏", { exact: true }).waitFor();
  await query("wishlist", [101, 108, 201]);
  await waitForBatch(3);
  const batches = await worker.evaluate(() => batches);
  assert.deepEqual(
    batches.map((batch) => batch.ids.length),
    [50, 3, 1],
  );
  assert.equal(new Set(batches.flatMap((batch) => batch.ids)).size, 54);
  assert.ok(batches.every((batch) => batch.credentials === "omit"));
  await offline(true);
  assert.equal(await worker.evaluate(() => canceled), true);
  assert.equal(
    (await api("snapshot")).rows.find((r) => r.id === "201").appType,
    undefined,
  );
  console.log(
    "Steam types, batching, catalog precedence, cache, deletion and offline cancellation OK",
  );
} finally {
  await context.close();
}

import assert from "node:assert/strict";

export async function testHeybox(ui, worker, api, context) {
  async function until(check, message) {
    const deadline = Date.now() + 5000;
    do {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    assert.fail(message);
  }
  await api("set", { key: "offline", value: true });
  await worker.evaluate(() => {
    globalThis.heyCalls = [];
    globalThis.fetch = async (url, opts) => {
      const u = new URL(url);
      const id = u.searchParams.get("steam_appid");
      heyCalls.push([id, u.pathname]);
      if (u.hostname !== "api.xiaoheihe.cn") throw Error("Unexpected host");
      if (u.pathname.includes("share"))
        return new Response("<title>后备中文名 - 小黑盒</title>");
      if (id === "700004")
        return new Promise((_, reject) =>
          opts.signal.addEventListener("abort", () =>
            reject(opts.signal.reason),
          ),
        );
      return Response.json({
        status: "ok",
        result: {
          steam_appid: id,
          name: id === "700002" ? "English" : "小黑盒译名",
        },
      });
    };
  });
  await ui.setViewportSize({ width: 1200, height: 850 });
  await ui.reload();
  await ui.locator("[data-tab=prefs]").click();
  const tools = ui.locator("[data-pref=includeTools]");
  assert.equal(await tools.isChecked(), false);
  assert.equal(await ui.locator("[data-pref=skip]").isChecked(), false);
  assert.equal(
    await ui.locator("[data-pref=steam],[data-pref=heybox]").count(),
    0,
  );
  await ui.locator("[data-tab=libs]").click();
  const toggle = ui.locator("[data-lib=heybox]");
  const library = async () =>
    (await api("snapshot")).libs.find((l) => l.id === "heybox");
  assert.equal(await toggle.isChecked(), true);
  await ui.locator("[data-action=config][data-id=heybox]").click();
  assert.equal(await ui.locator("dialog input[name=priority]").count(), 0);
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  await ui.screenshot({ path: "output/playwright/heybox.png" });
  await ui.setViewportSize({ width: 390, height: 844 });
  await ui.screenshot({ path: "output/playwright/heybox-mobile.png" });
  await ui.setViewportSize({ width: 1200, height: 850 });
  await api("set", { key: "offline", value: false });
  const query = (id) =>
    api("query", { page: "library", items: [{ id, original: "Example" }] });
  const wait = (id, name) =>
    until(
      async () =>
        (await api("snapshot")).rows.some(
          (row) => row.id === id && row.choice?.name === name,
        ),
      "missing result " + id,
    );
  await query("700001");
  await wait("700001", "小黑盒译名");
  await query("700002");
  await wait("700002", "后备中文名");
  await api("edit", { id: "700003", action: "manual", name: "锁定" });
  await query("700003");
  await wait("700003", "锁定");
  await query("700001");
  const log = await worker.evaluate(() => heyCalls);
  assert.deepEqual(
    log.filter(([id]) => id === "700001").map((c) => c[1]),
    ["/game/get_game_detail/"],
  );
  assert.equal(log.filter(([id]) => id === "700003").length, 0);
  assert.deepEqual(
    log.filter(([id]) => id === "700002").map((r) => r[1]),
    ["/game/get_game_detail/", "/game/get_game_detail_share/"],
  );
  assert.equal(
    (await api("export", { delta: true })).entries[700002].source,
    "heybox",
  );
  const client = await context.newPage();
  await client.addInitScript(() => {
    window.appStore = {
      allApps: [
        { appid: 720001, app_type: 1, display_name: "Unrendered game" },
        { appid: 720002, app_type: 4, display_name: "Tool" },
        { appid: 720003, app_type: 1073741824, display_name: "Shortcut" },
      ],
    };
  });
  await client.goto("https://steamloopback.host/index.html");
  await until(
    async () => (await api("snapshot")).rows.some((r) => r.id === "720001"),
    "catalog not loaded",
  );
  const catalog = (await api("snapshot")).rows.filter((r) =>
    r.id.startsWith("720"),
  );
  assert.deepEqual(
    catalog.map((r) => r.id),
    ["720001"],
  );
  assert.equal(catalog[0].status, "pending");
  assert.equal(
    await worker.evaluate(() => heyCalls.some(([id]) => id === "720001")),
    false,
  );
  await client.close();
  const before = (await api("snapshot")).rows.length;
  await query("720002");
  await until(
    async () =>
      (await api("export", { delta: true })).entries["720002"]?.name ===
      "小黑盒译名",
    "hidden tool was not cached",
  );
  assert.equal((await api("snapshot")).rows.length, before);
  await api("set", { key: "offline", value: true });
  await ui.locator("[data-tab=prefs]").click();
  await tools.check();
  await until(
    async () => (await api("prefs")).includeTools,
    "tool setting was not saved",
  );
  await ui.screenshot({ path: "output/playwright/tools-setting.png" });
  await ui.locator("[data-tab=games]").click();
  const toolRow = ui.locator("tr").filter({ hasText: "720002 · 工具" });
  await toolRow.waitFor();
  assert.match(await toolRow.innerText(), /小黑盒译名/);
  const total = ui.locator("#stats .metrics b").first();
  assert.equal(await total.textContent(), String(before + 1));
  await toolRow.locator("[data-row]").check();
  await ui.locator("[data-tab=prefs]").click();
  await tools.uncheck();
  await until(
    async () => !(await api("prefs")).includeTools,
    "tool setting was not disabled",
  );
  await ui.locator("[data-tab=games]").click();
  await toolRow.waitFor({ state: "detached" });
  assert.equal(await total.textContent(), String(before));
  assert.equal(await ui.locator("#bulk").isVisible(), false);
  assert.equal((await query("720002"))["720002"].name, "小黑盒译名");
  assert.equal(
    await worker.evaluate(
      () => heyCalls.filter(([id]) => id === "720002").length,
    ),
    1,
  );
  await ui.locator("[data-tab=libs]").click();
  await api("set", { key: "offline", value: false });
  console.log(
    "Tool visibility, statistics, selected rows and offline cache OK",
  );
  // Hold the first four requests open and release one slot at a time.
  await worker.evaluate(() => {
    const respond = globalThis.fetch;
    globalThis.started = [];
    globalThis.pendingHeybox = [];
    globalThis.fetch = async (url, opts) => {
      if (new URL(url).searchParams.get("steam_appid")?.startsWith("710")) {
        started.push(performance.now());
        await new Promise((done) => pendingHeybox.push(done));
      }
      return respond(url, opts);
    };
  });
  const ids = Array.from({ length: 6 }, (_, i) => String(710000 + i));
  await api("query", {
    page: "library",
    items: ids.map((id) => ({ id, original: "Test" })),
  });
  await until(
    () => worker.evaluate(() => started.length >= 4),
    "four parallel requests did not start",
  );
  const starts = await worker.evaluate(() => started);
  assert.equal(starts.length, 4);
  assert.ok(starts[3] - starts[0] < 750, "requests still spaced by 250ms");
  for (const count of [5, 6]) {
    await worker.evaluate(() => pendingHeybox.shift()());
    await until(
      () => worker.evaluate((n) => started.length >= n, count),
      "queued request did not start",
    );
    assert.equal(await worker.evaluate(() => pendingHeybox.length), 4);
  }
  await worker.evaluate(() =>
    pendingHeybox.splice(0).forEach((done) => done()),
  );
  await wait(ids[5], "小黑盒译名");
  console.log(
    "Heybox concurrency and queue handoff OK",
    starts.map((t) => Math.round(t - starts[0])),
  );
  await query("700004");
  await until(
    () => worker.evaluate(() => heyCalls.some(([id]) => id === "700004")),
    "request not started",
  );
  await api("set", { key: "offline", value: true });
  assert.equal(
    await worker.evaluate(
      () => heyCalls.filter(([id]) => id === "700004").length,
    ),
    1,
  );
  await toggle.uncheck();
  await until(async () => !(await library()).enabled, "library not disabled");
  assert.equal((await query("700001"))["700001"].name, undefined);
  await toggle.check();
  await until(async () => (await library()).enabled, "library not enabled");
  assert.equal((await query("700001"))["700001"].name, "小黑盒译名");
  await ui.reload();
  console.log(
    "Heybox library priority, catalog, cache, fallback and offline stop OK",
  );
}

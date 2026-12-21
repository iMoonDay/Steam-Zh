import assert from "node:assert/strict";

export async function testLibraryMenu(ui, worker, api) {
  await ui.bringToFront();
  await api("set", { key: "offline", value: true });
  await api("set", { key: "schedule", value: "manual" });
  const libs = async () => (await api("snapshot")).libs;
  const source = async (id) => (await libs()).find((l) => l.id === id);
  const below = async (id) => {
    const list = await libs();
    return list[list.findIndex((l) => l.id === id) + 1];
  };
  const cache = (id) => api("libraryCache", { id });
  const more = (id) => ui.locator(`[data-library-more="${id}"]`);
  const menu = ui.locator("#libraryMenu");
  const item = (name) => menu.getByRole("menuitem", { name, exact: true });
  const choose = async (id, name) => {
    await more(id).click();
    await item(name).click();
    await menu.waitFor({ state: "hidden" });
  };
  const confirm = async () => {
    await ui.locator("dialog .primary").click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
  };
  await worker.evaluate(() => {
    chrome.permissions.contains = async () => true;
    globalThis.fetch = async (url) => {
      const u = new URL(url);
      if (u.hostname === "api.steampowered.com")
        return Response.json({ response: { store_items: [] } });
      if (u.pathname === "/71") return new Response(null, { status: 500 });
      return Response.json({
        name:
          u.hostname === "one.example.test" && u.pathname === "/70"
            ? "半条命"
            : "",
      });
    };
  });
  const create = (name, host) =>
    api("save", {
      lib: {
        platform: "json",
        name,
        enabled: true,
        key: "test-key",
        endpoint: `https://${host}.example.test/{appid}`,
        field: "name",
      },
    });
  const { id } = await create("独立来源", "one");
  const other = await create("另一来源", "two");
  const ids = ["70", "71", "72"];
  await api("query", {
    page: "library",
    items: ids.map((id) => ({ id, original: "Test " + id })),
  });
  await api("set", { key: "offline", value: false });
  await api("batch", { action: "refresh", ids });
  await api("set", { key: "offline", value: true });
  await api("save", { lib: { id, enabled: false } });
  await ui.setViewportSize({ width: 390, height: 620 });
  await ui.reload();
  await ui.locator("[data-tab=libs]").click();
  await more(id).click();
  await menu.waitFor();
  const rect = await menu.boundingBox();
  assert.ok(
    rect.x >= 0 &&
      rect.y >= 0 &&
      rect.x + rect.width <= 390 &&
      rect.y + rect.height <= 620,
  );
  await ui.screenshot({ path: "output/playwright/library-menu-mobile.png" });
  await ui.keyboard.press("End");
  assert.equal(await menu.locator(":focus").innerText(), "删除来源");
  await ui.keyboard.press("Escape");
  assert.ok(await more(id).evaluate((el) => el === document.activeElement));
  await ui.setViewportSize({ width: 1180, height: 850 });
  await more(id).click();
  await more(id).click();
  assert.equal(await menu.isVisible(), false);
  await more(id).click();
  await ui.screenshot({ path: "output/playwright/library-menu.png" });
  await item("查看缓存").click();
  const view = ui.locator("#libraryCache");
  assert.ok(await view.evaluate((el) => el.readOnly));
  assert.match(
    await view.inputValue(),
    /70.*半条命.*\n71.*查询失败.*\n72.*未找到译名/,
  );
  await ui.screenshot({ path: "output/playwright/library-cache.png" });
  await ui.locator("dialog input[type=search]").fill("71");
  assert.doesNotMatch(await view.inputValue(), /半条命|未找到译名/);
  await confirm();
  await choose(id, "复制");
  await ui.getByText("独立来源（副本）", { exact: true }).waitFor();
  const copy = await below(id);
  assert.equal(copy.platform, "json");
  assert.equal(copy.configured, false);
  assert.equal(copy.enabled, false);
  assert.equal(copy.cacheCount, 0);
  await choose(id, "生成本地词典");
  await ui.getByText("独立来源（本地词典）", { exact: true }).waitFor();
  const generated = await below(id);
  assert.equal(generated.enabled, false);
  assert.deepEqual(await api("localNames", generated), { 70: "半条命" });
  assert.equal(Object.keys(await cache(id)).length, 3);
  await more(other.id).click();
  assert.ok(await item("生成本地词典").isDisabled());
  await item("清空缓存").click();
  await ui.locator("dialog .cancel").click();
  assert.match((await cache(other.id))[71].error, /500/);
  await choose(other.id, "清空缓存");
  await confirm();
  assert.deepEqual(await cache(other.id), {});
  assert.equal(Object.keys(await cache(id)).length, 3);
  const order = (await libs()).map((l) => l.id);
  await choose(id, "转为本地词典");
  await confirm();
  assert.deepEqual(
    (await libs()).map((l) => l.id),
    order,
  );
  assert.equal((await source(id)).enabled, false);
  assert.deepEqual(await api("localNames", { id }), { 70: "半条命" });
  await assert.rejects(cache(id), /仅在线来源/);
  await assert.rejects(api("clearCache", { id: "manual" }), /仅在线来源/);
  await choose(id, "复制");
  await ui
    .locator(`[data-library="${id}"] + [data-library]`)
    .filter({ hasText: "副本" })
    .waitFor();
  assert.deepEqual(await api("localNames", await below(id)), { 70: "半条命" });
  await api("save", { lib: { id, names: {}, enabled: true } });
  assert.deepEqual(await api("localNames", await below(id)), { 70: "半条命" });
  const remote = await api("save", {
    lib: {
      platform: "github",
      repository: "example/library",
      branch: "main",
      path: "names.json",
      enabled: true,
      name: "仓库",
      mirrors: [
        {
          platform: "gitee",
          repository: "example/library",
          branch: "main",
          path: "names.json",
        },
      ],
    },
  });
  await worker.evaluate(() => {
    globalThis.fetch = async (url, opts) => {
      if (opts.headers["If-None-Match"]) throw Error("Unexpected ETag");
      const updated_at = "2026-01-01";
      return Response.json(
        {
          version: 1,
          updated_at,
          entries: {
            70: {
              name: "同步译名",
              updated_at,
              locked: false,
              aliases: ["别名"],
            },
          },
        },
        { headers: { ETag: "v1" } },
      );
    };
  });
  await api("set", { key: "offline", value: false });
  await api("sync", remote);
  const original = await source(remote.id);
  await api("copyLibrary", original);
  const clone = await below(remote.id);
  assert.equal(clone.count, 0);
  assert.ok(!clone.synced && !clone.autoPushSince);
  assert.notEqual(clone.mirrors[0].sourceId, original.mirrors[0].sourceId);
  await api("clearCache", original);
  assert.deepEqual(await cache(remote.id), {});
  await api("sync", remote);
  await api("selectSource", { id: "70", library: remote.id });
  await api("convertLocal", await source(remote.id));
  assert.equal((await source(remote.id)).enabled, true);
  const selected = (await api("snapshot")).rows.find((r) => r.id === "70");
  assert.equal(selected.preferred, remote.id);
  assert.equal(selected.choice.library, remote.id);
  assert.deepEqual((await api("exportLibrary", remote)).entries[70].aliases, [
    "别名",
  ]);
  await assert.rejects(api("sync", remote));
  await api("set", { key: "offline", value: true });
  console.log(
    "Library menu, cache isolation, copies, snapshot reset and conversion OK",
  );
}

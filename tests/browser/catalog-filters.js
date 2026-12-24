import assert from "node:assert/strict";
import { pick } from "./picker.js";

export async function testCatalogFilters(ui, api) {
  await api("set", { key: "offline", value: true });
  await api("set", { key: "library", value: true });
  await api("set", { key: "includeTools", value: true });
  await api("query", {
    page: "store",
    items: [{ id: "963005", original: "Store only" }],
  });
  const client = await ui.context().newPage();
  await client.route("https://steamloopback.host/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<body></body>" }),
  );
  await client.addInitScript(() => {
    window.indexUpdates = [];
    document.addEventListener("steam-zh:sort", (event) => {
      window.indexUpdates.push(JSON.parse(event.detail).ids ?? "full");
    });
    window.appStore = {
      allApps: [1, 8192, 2, 4, 1073741824].map((app_type, i) => ({
        appid: i === 4 ? 963006 : 963001 + i,
        app_type,
        BIsBorrowed: () => i === 1,
        BIsOwned: () => i === 0,
        display_name: [
          "Portal",
          "Portal Soundtrack",
          "Wallpaper Engine",
          "SteamVR",
          "Shortcut",
        ][i],
      })),
    };
    window.collectionStore = {
      userCollections: [
        {
          id: "favorite",
          displayName: "最爱",
          apps: new Set([963001, 963002]),
        },
        {
          id: "uc-a,b",
          displayName: "常用, 软件",
          apps: new Set([963001, 963003]),
        },
        { id: "type-music", displayName: "系统音轨", apps: new Set([963002]) },
        {
          id: "uncategorized",
          displayName: "系统未分类",
          apps: new Set([963004]),
        },
      ],
    };
  });
  await client.goto("https://steamloopback.host/index.html");
  await client.waitForFunction(() => indexUpdates.length >= 2);
  assert.deepEqual(await client.evaluate(() => indexUpdates), [
    "full",
    ["963001", "963002", "963003", "963004"],
  ]);
  await ui.bringToFront();
  await ui.reload();
  await ui.locator('[data-row="963004"]').waitFor();
  await ui.locator("#keyword").fill("96300");
  const type = ui.locator("#appType"),
    group = ui.locator("#collection");
  const expectIds = async (...indexes) =>
    assert.deepEqual(
      await ui
        .locator("#rows [data-row]")
        .evaluateAll((nodes) => nodes.map((n) => n.dataset.row).sort()),
      indexes.map((i) => String(963000 + i)),
    );
  await expectIds(1, 2, 3, 4, 5);
  const more = ui.locator("#moreFilters");
  const unowned = ui.locator('[data-group="unowned"]');
  const ignore = ui.getByRole("switch", { name: "隐藏未拥有的应用" });
  const ownership = ui.locator("#ownership");
  assert.equal(await unowned.locator("small").innerText(), "1");
  await more.click();
  assert.equal(await ignore.isChecked(), false);
  await ignore.check();
  await expectIds(1, 2, 3, 4);
  assert.equal(await more.locator("small").innerText(), "1");
  await pick(ownership, "unowned");
  await expectIds(5);
  assert.equal(await ignore.isChecked(), false);
  await pick(ownership, "owned");
  await expectIds(1, 2, 3, 4);
  await pick(ownership, "");
  await ignore.check();
  await more.click();
  await unowned.click();
  await expectIds(5);
  await ui.locator('[data-group="all"]').click();
  await expectIds(1, 2, 3, 4, 5);
  const layout = () =>
    ui
      .locator(".filters, #tabs, #games .scroll")
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect().toJSON()),
      );
  await more.click();
  const search = ui.locator('#pickerOptions input[type="search"]');
  await group.click();
  assert.ok(await search.isHidden());
  await ui.keyboard.press("Escape");
  await type.click();
  await search.fill("影音不存在");
  await ui.getByText("未找到匹配的选项").waitFor();
  await expectIds(1, 2, 3, 4, 5);
  await search.fill("ruanjian");
  await ui.keyboard.press("ArrowDown");
  await ui.keyboard.press("Space");
  await expectIds(3);
  assert.equal(await search.inputValue(), "ruanjian");
  await ui.keyboard.press("ArrowUp");
  assert.ok(await search.evaluate((el) => el === document.activeElement));
  await search.fill("原生音轨");
  await ui.locator('#pickerOptions [value="type:8192"] input').click();
  await expectIds(2, 3);
  await ui.keyboard.press("Escape");
  await type.click();
  assert.equal(await search.inputValue(), "");
  await search.fill("游戏");
  await ui.keyboard.press("Enter");
  await expectIds(1);
  await pick(type, "unknown");
  await expectIds(5);
  assert.equal(
    await ui.locator("#rows td:nth-child(2) small").innerText(),
    "AppID 963005",
  );
  for (const [i, t] of [1, 8192, 2, 4].entries()) {
    await pick(type, "type:" + t);
    await expectIds(i + 1);
  }
  await pick(type, "");
  await pick(group, "ungrouped");
  await expectIds(4);
  await pick(group, "group:favorite");
  await expectIds(1, 2);
  await group.click();
  await ui.locator('#pickerOptions [value="group:uc-a%2Cb"] input').click();
  await expectIds(1, 2, 3);
  assert.equal(await group.locator("small").innerText(), "3");
  await ui.keyboard.press("Escape");
  await type.click();
  for (const t of [8192, 2])
    await ui.locator('#pickerOptions [value="type:' + t + '"] input').click();
  await ui.keyboard.press("Escape");
  await expectIds(2, 3);
  for (const width of [1400, 390]) {
    await ui.setViewportSize({ width, height: 820 });
    await more.click();
    assert.equal(await more.locator("small").innerText(), "2");
    assert.equal(await group.isVisible(), false);
    await expectIds(2, 3);
    await ui.locator(".filters").screenshot({
      path: "output/playwright/filters-" + width + ".png",
    });
    const before = await layout();
    await more.click();
    assert.deepEqual(await layout(), before);
    const panel = await ui.locator("#extraFilters").boundingBox();
    const trigger = await more.boundingBox();
    assert.ok(Math.abs(panel.x + panel.width - trigger.x - trigger.width) < 1);
    assert.ok(Math.abs(panel.y - trigger.y - trigger.height - 6) < 1);
    assert.ok(panel.x >= 0 && panel.x + panel.width <= width);
    assert.ok(panel.y >= 0 && panel.y + panel.height <= 820);
    await ui.screenshot({
      path: "output/playwright/more-filters-" + width + ".png",
    });
    await group.click();
    assert.equal(await more.getAttribute("aria-expanded"), "true");
    assert.equal(await ui.locator("#pickerOptions").isVisible(), true);
    await ui.screenshot({
      path: "output/playwright/catalog-" + width + ".png",
    });
    assert.ok(
      await ui
        .locator(".filters")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    await ui.keyboard.press("Escape");
  }
  await pick(type, "");
  await pick(group, "group:uc-a%2Cb");
  await client.evaluate(() => {
    const c = window.collectionStore.userCollections[1];
    c.apps.delete(963001);
    c.displayName = "创作";
    document.dispatchEvent(new Event("steam-zh:read-catalog"));
  });
  await group.filter({ hasText: "创作" }).waitFor();
  await expectIds(3);
  await pick(group, "");
  await more.click();
  await unowned.click();
  await client.evaluate(() => {
    window.appStore.allApps[0] = {
      appid: 963005,
      app_type: 1,
      display_name: "Store only",
    };
    document.dispatchEvent(new Event("steam-zh:read-catalog"));
  });
  await ui.locator('[data-row="963001"]').waitFor();
  await expectIds(1);
  await api("query", {
    page: "wishlist",
    items: [
      { id: "963005", original: "Store revisited" },
      { id: "963007", original: "New wishlist game" },
    ],
  });
  const rows = (await api("snapshot")).rows;
  assert.equal(rows.find((r) => r.id === "963005").owned, true);
  assert.equal(rows.find((r) => r.id === "963007").owned, false);
  await ui.reload();
  await ui.locator('[data-row="963007"]').waitFor();
  await ui.locator("#keyword").fill("96300");
  await unowned.click();
  await expectIds(1, 7);
  await client.evaluate(() => {
    for (const [index, app_type] of [8, 32, 2048].entries())
      window.appStore.allApps.push({
        appid: 963011 + index,
        app_type,
        display_name: "Extra " + index,
      });
    document.dispatchEvent(new Event("steam-zh:read-catalog"));
  });
  await ui.locator('[data-group="all"]').click();
  await ui.locator("#keyword").fill("96301");
  await ui.locator('[data-row="963013"]').waitFor();
  await client.waitForFunction(() => indexUpdates.at(-1).includes("963013"));
  // The wishlist changed 963005's original to "Store revisited" above.
  assert.deepEqual(await client.evaluate(() => indexUpdates.slice(2)), [
    ["963005", "963011", "963012", "963013"],
  ]);
  await more.click();
  for (const [i, t] of [8, 32, 2048].entries()) {
    await pick(type, "type:" + t);
    await expectIds(i + 11);
  }
  await client.close();
  console.log(
    "Catalog types, ownership, overlapping collections, membership changes and layout OK",
  );
}

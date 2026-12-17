import assert from "node:assert/strict";

async function testLinkFormats(ui) {
  const sub = ui.locator("#gameSubmenu");
  const link = sub.getByText("查游戏", { exact: true });
  const arrow = link.locator(".link-arrow");
  const options = sub.getByRole("menu", { name: "查游戏" });
  const original = "https://example.org/570?q=Dota%202";
  const combined =
    "https://example.com/?q=" + encodeURIComponent("Dota 2 第一来源");
  const open = async () => {
    await ui
      .locator('#rows tr:has([data-row="570"]) td:nth-child(2)')
      .click({ button: "right" });
    await ui.locator('[data-command="links"]').hover();
    await link.hover();
    assert.ok(await options.isHidden());
  };
  await open();
  const site = sub.getByText("游侠网", { exact: true });
  await site.locator(".link-arrow").hover();
  const defaults = sub.getByRole("menu", { name: "游侠网" });
  await defaults.waitFor();
  assert.deepEqual(await defaults.getByRole("menuitem").allTextContents(), [
    "Dota 2",
    "第一来源",
  ]);
  await ui.screenshot({ path: "output/playwright/game-link-titles.png" });
  await site.hover();
  await defaults.waitFor({ state: "hidden" });
  await link.hover();
  const tip = ui.getByRole("tooltip");
  await tip.filter({ hasText: original }).waitFor();
  await arrow.hover();
  await options.waitFor();
  assert.ok(await tip.isHidden());
  assert.deepEqual(await options.getByRole("menuitem").allTextContents(), [
    "Dota 2",
    "Dota 2 第一来源",
    "第一来源",
  ]);
  const box = await arrow.boundingBox();
  assert.ok(Math.abs((await options.boundingBox()).x - box.x - box.width) < 1);
  await ui.screenshot({ path: "output/playwright/game-link-formats.png" });
  const custom = options.getByText("Dota 2 第一来源");
  await custom.hover();
  await tip.filter({ hasText: combined }).waitFor();
  await ui.evaluate(() => {
    window.openedLinks = [];
    const create = chrome.tabs.create;
    chrome.tabs.create = ({ url }) => {
      window.openedLinks.push(url);
      if (window.openedLinks.length === 2) chrome.tabs.create = create;
    };
  });
  await custom.click();
  await open();
  await link.press("ArrowRight");
  await ui.keyboard.press("ArrowDown");
  assert.ok(await custom.evaluate((el) => el === document.activeElement));
  await ui.keyboard.press("ArrowLeft");
  assert.ok(await options.isHidden());
  assert.ok(await link.evaluate((el) => el === document.activeElement));
  await link.click();
  assert.deepEqual(await ui.evaluate(() => window.openedLinks), [
    combined,
    original,
  ]);
  await ui.setViewportSize({ width: 390, height: 580 });
  await open();
  await arrow.click();
  await options.waitFor();
  assert.ok(
    await options.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.left >= 0 &&
        r.right <= innerWidth &&
        r.top >= 0 &&
        r.bottom <= innerHeight
      );
    }),
  );
  await ui.screenshot({
    path: "output/playwright/game-link-formats-mobile.png",
  });
  await ui.keyboard.press("Escape");
  await ui.setViewportSize({ width: 1200, height: 844 });
}

export async function testLinkEditor(ui, api) {
  const open = async () => {
    await ui.locator("[data-tab=prefs]").click();
    await ui.locator("[data-action=editLinks]").click();
    await ui.locator("#linkEditor").waitFor();
  };
  const save = async () => {
    await ui.locator("dialog .primary").click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
  };
  const groups = ui.locator("#linkGroups .link-group");
  const first = groups.first();
  const rows = first.locator(".link-row");
  const tool = (el, key) => el.locator(`[data-link-tool="${key}"]`).first();
  await open();
  for (const width of [1200, 390]) {
    await ui.setViewportSize({ width, height: 844 });
    assert.ok(
      await ui
        .locator("#linkGroups")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    await ui
      .locator("dialog")
      .screenshot({ path: `output/playwright/link-editor-${width}.png` });
  }
  await ui.setViewportSize({ width: 1200, height: 844 });
  await tool(first, "down").click();
  await first.getByLabel("分组名称").fill("游戏信息");
  await tool(first, "add").click();
  await rows.last().getByLabel("链接名称").fill("查游戏");
  await rows
    .last()
    .getByLabel("链接地址")
    .fill("https://example.org/{appid}?q={name}");
  await tool(rows.last(), "format").click();
  const formats = rows.last().locator(".link-format");
  assert.equal(
    await formats.first().getByLabel("格式名称").inputValue(),
    "{original}",
  );
  assert.equal(
    await formats.last().getByLabel("链接地址").inputValue(),
    "https://example.org/{appid}?q={name}",
  );
  await tool(rows.last(), "format").click();
  await formats.last().getByLabel("格式名称").fill("{original} {name}");
  await formats
    .last()
    .getByLabel("链接地址")
    .fill("https://example.com/?q={original}%20{name}");
  await tool(formats.last(), "up").click();
  await tool(rows.last(), "up").click();
  await tool(rows.first(), "remove").click();
  await ui
    .locator("dialog")
    .screenshot({ path: "output/playwright/link-formats.png" });
  await save();
  const file = await api("exportSettings");
  const group = file.gameLinks[0];
  assert.equal(group.name, "游戏信息");
  assert.deepEqual(
    group.links[3].formats.map((item) => item.name),
    ["{original}", "{original} {name}", "{name}"],
  );
  assert.deepEqual(
    group.links.map((link) => link.name),
    ["3DM", "游民星空", "游侠网", "查游戏", "哔哩哔哩"],
  );
  await ui.reload();
  await testLinkFormats(ui);
  await open();
  const saved = rows.nth(3);
  await ui.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await ui
      .locator("#linkGroups")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await saved.scrollIntoViewIfNeeded();
  await ui
    .locator("dialog")
    .screenshot({ path: "output/playwright/link-formats-mobile.png" });
  await tool(saved.locator(".link-format").first(), "remove").click();
  await tool(saved.locator(".link-format").last(), "remove").click();
  assert.equal(await saved.getByLabel("格式名称").count(), 0);
  assert.equal(
    await saved.getByLabel("链接地址").inputValue(),
    group.links[3].formats[1].url,
  );
  await ui.locator("dialog .cancel").click();
  await ui.setViewportSize({ width: 1200, height: 844 });
  await open();
  await ui.locator("#resetLinks").click();
  await ui.locator("dialog .cancel").click();
  assert.deepEqual((await api("snapshot")).gameLinks, file.gameLinks);
  await open();
  await ui.locator("#resetLinks").click();
  await save();
  assert.equal((await api("snapshot")).gameLinks[0].name, "Steam");
  await ui.locator("[data-tab=games]").click();
  console.log("Link editor, order, cancellation, menu and reset OK");
}

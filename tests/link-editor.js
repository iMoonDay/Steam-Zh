import assert from "node:assert/strict";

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
    .fill("https://example.org/{appid}?q={original}");
  await tool(rows.last(), "up").click();
  await tool(rows.first(), "remove").click();
  await save();
  const file = await api("exportSettings");
  const group = file.gameLinks[0];
  assert.equal(group.name, "游戏信息");
  assert.deepEqual(
    group.links.map((link) => link.name),
    ["3DM", "游民星空", "查游戏", "哔哩哔哩"],
  );
  await ui.reload();
  await ui
    .locator('#rows tr:has([data-row="570"]) td:nth-child(2)')
    .click({ button: "right" });
  await ui.locator('[data-command="links"]').hover();
  assert.equal(
    await ui
      .locator("#gameSubmenu")
      .getByText("查游戏")
      .getAttribute("data-url"),
    "https://example.org/570?q=Dota%202",
  );
  await ui.keyboard.press("Escape");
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

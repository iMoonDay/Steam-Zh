import assert from "node:assert/strict";

export async function testGameMenu(ui, api, two) {
  const menu = ui.locator("#gameMenu");
  const sub = menu.locator("#gameSubmenu");
  const command = (key) => menu.locator(`[data-command="${key}"]`);
  const open = async (id) => {
    await ui
      .locator(`#rows tr:has([data-row="${id}"]) td:nth-child(2)`)
      .click({ button: "right" });
    await menu.waitFor();
  };
  const dismiss = async () => {
    await ui.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
  };
  await ui.reload();
  await open(570);
  assert.ok(await command("fill").isDisabled());
  assert.ok(await command("refresh").isDisabled());
  await ui.keyboard.press("ArrowDown");
  await ui.keyboard.press("ArrowRight");
  await command("source").last().waitFor();
  assert.equal(await command("source").count(), 4);
  assert.equal(
    await command("source").last().locator("b").innerText(),
    "第二来源",
  );
  assert.ok(
    await sub
      .locator("button")
      .evaluateAll((items) =>
        items.every(
          (item) =>
            item.querySelector("small").getBoundingClientRect().top >=
            item.querySelector("b").getBoundingClientRect().bottom,
        ),
      ),
  );
  await ui.keyboard.press("ArrowLeft");
  await sub.waitFor({ state: "hidden" });
  await command("sources").hover();
  await sub.waitFor();
  assert.ok(await command("edit").isVisible());
  await ui.screenshot({ path: "output/playwright/game-submenu.png" });
  await menu.locator(`[data-library="${two.id}"]`).click();
  await ui
    .locator("#rows td:nth-child(3)")
    .filter({ hasText: "第二来源" })
    .waitFor();
  await open(570);
  await command("auto").click();
  await ui
    .locator("#rows td:nth-child(3)")
    .filter({ hasText: "第一来源" })
    .waitFor();
  await open(570);
  await command("copy").hover();
  await command("copyLink").hover();
  assert.equal(await sub.locator("button").count(), 4);
  assert.ok(await command("copy").isVisible());
  await command("sources").hover();
  await command("source").last().waitFor();
  await command("copy").click();
  await command("copyLink").waitFor();
  await dismiss();
  await open(570);
  await command("edit").click();
  await ui.locator("dialog .cancel").click();
  const items = [
    { id: "716001", original: "Test A" },
    { id: "716002", original: "Test B" },
  ];
  await api("query", { items, page: "library" });
  await ui.reload();
  const search = ui.locator("#keyword");
  await ui.locator('[data-row="716001"]').waitFor();
  await ui.locator("#source").click();
  const multiple = ui.getByRole("option", { name: /多来源/ });
  assert.equal(await multiple.locator("small").innerText(), "1");
  await multiple.click();
  assert.deepEqual(
    await ui
      .locator("#rows [data-row]")
      .evaluateAll((boxes) => boxes.map((box) => box.dataset.row)),
    ["570"],
  );
  await ui.locator("#source").click();
  await ui.getByRole("option", { name: /全部来源/ }).click();
  await search.fill("71600");
  const status = ui.locator("#status");
  const source = ui.locator("#source");
  assert.equal(await status.locator("small").innerText(), "2");
  await status.press("ArrowDown");
  const panel = ui.locator("#pickerOptions");
  const count = (value) =>
    panel.locator(`[value="${value}"] small`).innerText();
  assert.equal(await count("pending"), "2");
  assert.equal(await count("translated"), "0");
  await ui.keyboard.press("ArrowDown");
  await ui.keyboard.press("Enter");
  assert.equal(await status.locator("span").innerText(), "待查询");
  await source.click();
  assert.equal(await count(""), "2");
  assert.equal(await count("manual"), "0");
  assert.equal(await count("multiple"), "0");
  await panel.locator('[value="manual"]').click();
  assert.equal(await status.locator("small").innerText(), "0");
  await ui.locator("[data-action=reset]").click();
  await ui.locator("[data-group=missing]").click();
  assert.equal(
    await source.locator("small").innerText(),
    await ui.locator("[data-group=missing] small").innerText(),
  );
  await ui.locator("[data-group=all]").click();
  for (const { id } of items) await ui.locator(`[data-row="${id}"]`).check();
  await open(570);
  await command("lock").click();
  await ui.locator("#rows .locked").waitFor();
  const checked = ui.locator("#rows input[data-row]:checked");
  assert.deepEqual(
    await checked.evaluateAll((boxes) => boxes.map((box) => box.dataset.row)),
    items.map((item) => item.id),
  );
  await open(570);
  await command("unlock").click();
  await ui.locator("#rows .locked").waitFor({ state: "detached" });
  const more = ui.locator('[data-more="716002"]');
  await more.click();
  assert.match(await menu.innerText(), /当前游戏/);
  await ui.keyboard.press("Escape");
  assert.ok(await more.evaluate((b) => b === document.activeElement));
  await open(716002);
  assert.match(await menu.innerText(), /已选 2 款游戏/);
  await command("links").hover();
  await sub.getByText("小黑盒").waitFor();
  assert.equal(await sub.getByRole("menuitem").count(), 25);
  assert.equal(
    await sub.getByText("小黑盒").getAttribute("data-url"),
    "https://api.xiaoheihe.cn/game/get_game_detail_share/?steam_appid=716002",
  );
  await ui.screenshot({ path: "output/playwright/game-links.png" });
  const tip = ui.getByRole("tooltip");
  for (const label of ["小黑盒", "3DM", "游侠网"]) {
    const link = sub.getByText(label, { exact: true });
    await link.hover();
    const url = await link.getAttribute("data-url");
    await tip.filter({ hasText: url }).waitFor();
    assert.equal(await tip.textContent(), url);
    assert.equal(await tip.evaluate((el) => getComputedStyle(el).pointerEvents), "none");
  }
  await ui.screenshot({ path: "output/playwright/game-link-preview.png" });
  await command("links").focus();
  await ui.keyboard.press("ArrowRight");
  await ui.evaluate(() => {
    const create = chrome.tabs.create;
    chrome.tabs.create = ({ url }) => {
      chrome.tabs.create = create;
      window.openedLink = url;
    };
  });
  await ui.keyboard.press("Enter");
  assert.equal(
    await ui.evaluate(() => window.openedLink),
    "https://store.steampowered.com/app/716002/",
  );
  await menu.waitFor({ state: "hidden" });
  await tip.waitFor({ state: "hidden" });
  assert.equal(await checked.count(), 2);
  await open(716002);
  await ui.screenshot({ path: "output/playwright/game-menu.png" });
  await command("deleteGames").click();
  await ui.locator("dialog").filter({ hasText: "所选 2 款游戏" }).waitFor();
  await ui.locator("dialog .cancel").click();
  await ui.setViewportSize({ width: 390, height: 580 });
  await open(716001);
  assert.ok(
    await menu.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.left >= 0 &&
        r.top >= 0 &&
        r.bottom <= innerHeight &&
        r.right <= innerWidth
      );
    }),
  );
  await ui.screenshot({ path: "output/playwright/game-menu-mobile.png" });
  await command("links").click();
  await ui.keyboard.press("End");
  assert.ok(
    await sub.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth &&
        el.getBoundingClientRect().bottom <= innerHeight &&
        el.lastElementChild === document.activeElement,
    ),
  );
  await ui.screenshot({ path: "output/playwright/game-links-mobile.png" });
  await ui.keyboard.press("ArrowLeft");
  await command("copy").hover();
  await sub.waitFor();
  await ui.screenshot({ path: "output/playwright/game-submenu-mobile.png" });
  const primary = await menu.boundingBox();
  const secondary = await sub.boundingBox();
  assert.ok(secondary.x >= 0 && secondary.x + secondary.width <= 390);
  assert.ok(
    secondary.x >= primary.x + primary.width - 7 ||
      secondary.x + secondary.width <= primary.x + 7,
  );
  await command("original").click();
  await ui.locator("#rows .source-picker").filter({hasText: "游戏原名"}).nth(1).waitFor();
  assert.equal(await checked.count(), 0);
  await api("deleteGames", { ids: items.map((r) => r.id) });
  await ui.setViewportSize({ width: 1200, height: 844 });
  console.log(
    "Game menu, keyboard, single and batch scope, confirmation and viewport OK",
  );
}

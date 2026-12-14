import assert from "node:assert/strict";

export async function testGameSelection(ui, api) {
  await api("set", { key: "offline", value: true });
  const items = Array.from({ length: 30 }, (_, i) => ({
    id: String(730001 + i),
    original: "Selection " + i,
  }));
  await api("query", { items, page: "library" });
  await ui.setViewportSize({ width: 1200, height: 950 });
  await ui.reload();
  await ui.locator('[data-row="730001"]').waitFor();
  await ui.locator("#keyword").fill("Selection");
  const list = ui.locator("#games .scroll");
  const header = list.locator("thead");
  assert.ok(await list.evaluate((el) => el.scrollHeight > el.clientHeight));
  assert.equal(
    await ui.evaluate(() => document.documentElement.scrollHeight),
    950,
  );
  const rows = ui.locator("#rows tr");
  const count = () => ui.locator("#rows :checked").count();
  const click = (i, ...modifiers) =>
    rows.nth(i).locator("td:nth-child(2)").click({ modifiers });
  const press = (key) => ui.keyboard.press(key);
  const check = async (...indexes) =>
    assert.deepEqual(
      await ui
        .locator("#rows :checked")
        .evaluateAll((boxes) =>
          boxes.map((box) => box.closest("tr").sectionRowIndex),
        ),
      indexes,
    );
  await click(0);
  await check();
  assert.equal(await ui.locator("#bulk").isVisible(), false);
  await click(0, "Control");
  await click(2, "Control");
  await click(4, "Control");
  await check(0, 2, 4);
  await click(2, "Control");
  await check(0, 4);
  await click(1);
  await click(4, "Shift");
  await check(1, 2, 3, 4);
  await press("Shift+ArrowUp");
  await check(1, 2, 3);
  await click(5, "Control");
  await click(7, "Control", "Shift");
  await check(1, 2, 3, 5, 6, 7);
  await press("Control+Shift+ArrowUp");
  await check(1, 2, 3, 5, 6);
  await press("Control+ArrowUp");
  await press("Space");
  await check(1, 2, 3, 6);
  await press("Escape");
  await check();
  await press("Home");
  await press("Shift+End");
  assert.equal(await count(), items.length);
  assert.ok(await ui.locator("#all").isChecked());
  await press("PageUp");
  assert.equal(await count(), 1);
  const focusedIndex = () =>
    ui
      .locator("#rows :focus:checked")
      .evaluate((box) => box.closest("tr").sectionRowIndex);
  const previous = await focusedIndex();
  assert.ok(previous < items.length - 1);
  // The first page can end on a row already fully visible.
  await press("PageUp");
  assert.ok((await focusedIndex()) < previous);
  assert.ok(
    (await list.evaluate((el) => el.scrollTop)) <
      (await list.evaluate((el) => el.scrollHeight - el.clientHeight)),
  );
  await press("PageDown");
  await press("Home");
  await press("F2");
  await ui.locator("dialog input[name=name]").fill("Keyboard");
  await press("Control+a");
  await press("Delete");
  assert.equal(await ui.locator("dialog input[name=name]").inputValue(), "");
  await press("Escape");
  await check(0);
  await press("Shift+F10");
  await ui.locator("#gameMenu").waitFor();
  await press("Escape");
  await check(0);
  await press("Control+f");
  assert.ok(
    await ui
      .locator("#keyword")
      .evaluate((el) => el === document.activeElement),
  );
  await ui.locator("#keyword").fill("Selection 2");
  await press("Control+a");
  await check();
  await press("ArrowDown");
  await press("Control+a");
  assert.equal(await count(), 11);
  await press("Delete");
  await ui.locator("dialog").filter({ hasText: "所选 11 款游戏" }).waitFor();
  await press("Escape");
  await press("Escape");
  await check();
  await ui.locator("#keyword").fill("Selection");
  await rows.nth(1).locator("[data-row]").click();
  await rows
    .nth(4)
    .locator("[data-row]")
    .click({ modifiers: ["Shift"] });
  await check(1, 2, 3, 4);
  await press("Escape");
  await check();
  console.log(
    "Ctrl and Shift selection, navigation, filtered scope, menu and dialog shortcuts OK",
  );
  const point = async (i, selector = "[data-row]") => {
    const box = await rows.nth(i).locator(selector).boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const start = async (i, selector) => {
    await ui.mouse.move(...(await point(i, selector)));
    await ui.mouse.down();
  };
  const move = async (i) => ui.mouse.move(...(await point(i)));
  await start(0);
  await move(5);
  assert.equal(await count(), 6);
  await move(3);
  await ui.mouse.up();
  assert.equal(await count(), 4);
  assert.match(await ui.locator("#bulk").innerText(), /已选 4 项/);
  assert.equal(
    await ui.locator("#all").evaluate((el) => el.indeterminate),
    true,
  );
  await start(3, "td:nth-child(2)");
  await move(1);
  await ui.mouse.up();
  assert.equal(await count(), 1);
  await start(1);
  await move(4);
  await ui.keyboard.press("Escape");
  await ui.mouse.up();
  assert.equal(await count(), 1);
  await rows.first().locator("[data-row]").uncheck();
  assert.equal(await count(), 0);
  await click(1);
  await check();
  await start(0);
  await ui.mouse.move(90, 943);
  await ui.waitForFunction(
    () => document.querySelectorAll("#rows :checked").length >= 12,
  );
  await ui.mouse.up();
  assert.ok((await count()) >= 12);
  assert.ok(await list.evaluate((el) => el.scrollTop > 0));
  assert.ok(
    Math.abs((await header.boundingBox()).y - (await list.boundingBox()).y) < 1,
  );
  assert.equal(await ui.evaluate(() => window.scrollY), 0);
  await ui.locator("#keyword").fill("Selection 29");
  assert.equal(await list.evaluate((el) => el.scrollTop), 0);
  assert.equal(await count(), 0);
  await rows.first().locator("[data-action=edit]").click();
  await ui.locator("dialog .cancel").click();
  await ui.locator("#keyword").fill("Selection");
  await ui.setViewportSize({ width: 390, height: 844 });
  await list.evaluate((el) => el.scrollTo(0, 0));
  const client = await ui.context().newCDPSession(ui);
  const touch = async (type, i) => {
    const [x, y] = await point(i);
    await client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
    });
  };
  await touch("touchStart", 0);
  await touch("touchMove", 2);
  await touch("touchEnd", 2);
  assert.equal(await count(), 3);
  await client.detach();
  const original = ui.locator('#bulk [data-action="original"]');
  await original.click();
  await ui.locator("#bulk").waitFor({ state: "hidden" });
  assert.equal(await count(), 0);
  assert.equal(
    await ui
      .locator("#rows .source-picker")
      .filter({ hasText: "游戏原名" })
      .count(),
    3,
  );
  const backup = (await api("backups"))[0];
  assert.equal(backup.count, 3);
  await ui.reload();
  await ui.locator('[data-row="730001"]').waitFor();
  for (const item of items.slice(0, 3))
    assert.equal((await api("exportSettings")).rules[item.id].mode, "original");
  assert.equal((await api("exportSettings")).rules[items[3].id], undefined);
  await ui.locator('[data-row="730001"]').check();
  await original.click();
  await ui.locator("#notice").filter({ hasText: "跳过 1" }).waitFor();
  assert.equal((await api("backups"))[0].id, backup.id);
  await api("restore", { id: backup.id });
  const restored = await api("exportSettings");
  for (const item of items.slice(0, 3))
    assert.equal(restored.rules[item.id], undefined);
  console.log("Offline bulk keep-original, persistence, skip and restore OK");
  await ui.reload();
  console.log(
    "Mouse and touch range selection, reversal, cancellation, auto-scroll and filtering OK",
  );
}

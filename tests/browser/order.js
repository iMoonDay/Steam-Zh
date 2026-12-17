import assert from "node:assert/strict";
export async function testOrder(ui, worker, api) {
  const order = async () => (await api("snapshot")).libs.map((l) => l.id);
  const initial = await order();
  const imported = initial.at(-1);
  assert.equal(initial[0], "manual");
  const local = initial[1];
  const waitTop = async (id) => {
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      if ((await order())[1] === id) return;
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.fail("order did not persist " + id);
  };
  const grip = (id) => ui.locator('[data-library="' + id + '"] .grip');
  const drag = async (from, to, down = false) => {
    await grip(from).scrollIntoViewIfNeeded();
    const box = await grip(from).boundingBox();
    const target = await grip(to).boundingBox();
    await ui.mouse.move(box.x + 10, box.y + 10);
    await ui.mouse.down();
    await ui.mouse.move(target.x + 10, target.y + (down ? target.height : 0), {
      steps: 15,
    });
    await ui.mouse.up();
  };
  await ui.setViewportSize({ width: 1200, height: 1500 });
  await ui.reload();
  await ui.locator("[data-tab=libs]").click();
  await grip(imported).waitFor();
  await assert.rejects(api("reorder", { ids: initial.slice(1) }), /重新排序/);
  await drag(imported, local);
  await waitTop(imported);
  assert.equal((await api("export")).entries[400].name, "传送门一");
  await ui.reload();
  await ui.locator("[data-tab=libs]").click();
  await grip(imported).waitFor();
  assert.equal(
    await ui.locator("#libraries .line").nth(1).getAttribute("data-library"),
    imported,
  );
  await drag(imported, local, true);
  await waitTop(local);
  assert.equal((await api("export")).entries[400].name, "传送门");
  await grip(imported).press("ArrowUp");
  await waitTop(imported);
  await ui.screenshot({ path: "output/playwright/order.png", fullPage: true });
  await ui.setViewportSize({ width: 390, height: 844 });
  await ui.screenshot({ path: "output/playwright/order-mobile.png" });
  await ui.setViewportSize({ width: 1200, height: 820 });
  console.log(
    "Drag both ways, keyboard order, persistence and effective names OK",
  );
}

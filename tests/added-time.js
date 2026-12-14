import { pick } from "./picker.js";
import assert from "node:assert/strict";
export async function testAddedTime(ui, time) {
  const date = await ui.evaluate((ms) => {
    const d = new Date(ms);
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
  }, time);
  const count = () => ui.locator("#rows [data-row]").count();
  const field = ui.locator("#addedPeriod");
  const more = ui.locator("#moreFilters");
  const from = ui.locator("#addedFrom"),
    to = ui.locator("#addedTo");
  for (const [width, height] of [
    [1200, 820],
    [390, 820],
    [1000, 340],
  ]) {
    await ui.setViewportSize({ width, height });
    await more.click();
    for (const value of ["today", "week", "month", "recent"]) {
      await pick(field, value);
      assert.equal(await count(), 3);
    }
    await pick(field, "yesterday");
    assert.equal(await count(), 0);
    await pick(field, "custom");
    await from.fill(date);
    await to.fill(date);
    assert.equal(await count(), 3);
    assert.equal(await more.locator("small").innerText(), "1");
    const panel = ui.locator("#extraFilters");
    assert.ok(
      await panel.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.getBoundingClientRect().bottom <= innerHeight,
      ),
    );
    await ui.screenshot({ path: "output/playwright/added-" + width + ".png" });
    await to.fill("2000-01-01");
    assert.ok(await ui.locator("#dateError").isVisible());
    assert.equal(await count(), 0);
    await from.fill("");
    assert.equal(await count(), 0);
    await more.click();
    await ui.locator('[data-action="reset"]').click();
    assert.equal(await count(), 3);
    assert.equal(await to.inputValue(), "");
    assert.equal(await field.getAttribute("value"), "");
  }
  console.log("Added time presets, calendar limits, reset and popup bounds OK");
}

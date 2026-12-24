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
  const modified = ui.locator("#modifiedPeriod");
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
    await pick(modified, "yesterday");
    assert.equal(await count(), 0);
    await pick(modified, "custom");
    await ui.locator("#modifiedFrom").fill(date);
    await ui.locator("#modifiedTo").fill("2000-01-01");
    assert.ok(await ui.locator("#modifiedDateError").isVisible());
    await ui.locator("#modifiedTo").fill(date);
    assert.equal(await count(), 3);
    assert.equal(await more.locator("small").innerText(), "2");
    await pick(modified, "");
    assert.equal(await ui.locator("#modifiedFrom").inputValue(), "");
    assert.equal(await from.inputValue(), date);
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

export async function testAdvancedSearch(ui, ids) {
  await ui.setViewportSize({ width: 1200, height: 820 });
  const keyword = ui.locator("#keyword");
  await keyword.fill("-");
  assert.deepEqual(await ids(), []);
  await keyword.fill("™");
  assert.deepEqual(await ids(), ["32"]);
  await keyword.fill('"Resident Evil 2"');
  assert.deepEqual(await ids(), []);
  await keyword.fill("Resident Evil 2");
  assert.deepEqual(await ids(), ["32"]);
  await keyword.fill("");
  const more = ui.locator("#moreFilters");
  await more.click();
  const search = ui.getByRole("group", { name: "高级搜索" });
  assert.equal(await search.locator("input").count(), 3);
  await pick(ui.locator("#modifiedPeriod"), "today");
  const original = search.getByRole("searchbox", { name: "原名", exact: true });
  await original.fill("™");
  assert.deepEqual(await ids(), ["32"]);
  await original.fill("");
  await search.getByRole("searchbox", { name: "译名", exact: true }).fill(" ");
  assert.deepEqual(await ids(), ["15", "32"]);
  await search
    .getByRole("searchbox", { name: "译名", exact: true })
    .fill("“古堡 2”");
  assert.deepEqual(await ids(), ["32"]);
  await search.getByRole("searchbox", { name: "译名", exact: true }).fill("");
  await original.fill("恶灵古堡");
  assert.deepEqual(await ids(), []);
  await original.fill("resident");
  assert.deepEqual(await ids(), ["15", "32"]);
  await search.getByRole("searchbox", { name: "AppID", exact: true }).fill("3");
  assert.deepEqual(await ids(), ["32"]);
  await search
    .getByRole("searchbox", { name: "译名", exact: true })
    .fill("resident");
  assert.deepEqual(await ids(), []);
  await search
    .getByRole("searchbox", { name: "译名", exact: true })
    .fill("elgb2");
  assert.deepEqual(await ids(), ["32"]);
  assert.equal(await more.locator("small").innerText(), "4");
  await ui.screenshot({ path: "output/playwright/advanced-search.png" });
  await search.getByRole("button", { name: "清空高级搜索" }).click();
  assert.equal(await more.locator("small").innerText(), "1");
  assert.equal(
    await ui.locator("#modifiedPeriod").getAttribute("value"),
    "today",
  );
  await search
    .getByRole("searchbox", { name: "AppID", exact: true })
    .fill("999");
  await more.click();
  await ui.locator('[data-action="reset"]').click();
  assert.deepEqual(await ids(), ["3", "15", "32"]);
  assert.equal(await more.locator("small").isVisible(), false);
}

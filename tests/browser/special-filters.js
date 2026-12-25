import assert from "node:assert/strict";
import { pick } from "./picker.js";

export async function testSpecialFilters(ui, api) {
  await api("set", { key: "offline", value: true });
  await api("query", {
    page: "library",
    items: [
      { id: "975001", original: "Portal" },
      { id: "975002", original: "Portal™ 2" },
      { id: "975003", original: "传送门" },
      { id: "975004", original: "Missing" },
      { id: "975005", original: "Frozen" },
      { id: "975006", original: "Unavailable" },
      { id: "975008", original: "Star" },
      { id: "975009", original: "Adventure" },
    ],
  });
  for (const [id, name] of Object.entries({
    975001: "Portal",
    975002: "portal2",
    975003: "传送门",
    975005: "旧译名®",
    975007: "仅译名 DLC",
    975008: "星空™",
    975009: "冒险：启程 - 第 2 章（重制版）· +＋",
  }))
    await api("edit", { id, action: "manual", name });
  await api("edit", { id: "975005", action: "lock" });
  await api("edit", { id: "975005", action: "manual", name: "新译名" });
  const lib = await api("save", {
    lib: {
      name: "临时来源",
      platform: "local",
      enabled: true,
      names: { 975006: "临时译名" },
    },
  });
  await api("selectSource", { id: "975006", library: lib.id });
  await api("remove", { lib });
  await api("save", {
    lib: {
      name: "对照来源",
      platform: "local",
      enabled: true,
      names: { 975001: "Portal", 975002: "传送门™ 2" },
    },
  });
  await ui.reload();
  await ui.locator("#status").waitFor();
  assert.equal(await ui.locator("#source").isVisible(), true);
  const more = ui.locator("#moreFilters");
  assert.equal(await more.getAttribute("aria-expanded"), "false");
  assert.equal(await ui.locator("#extraFilters").isVisible(), false);
  const panel = ui.locator("#pickerOptions");
  const checkToggle = async (button) => {
    await button.click();
    assert.equal(await panel.isVisible(), true);
    await button.click();
    assert.equal(await panel.isVisible(), false);
    assert.equal(await button.getAttribute("aria-expanded"), "false");
  };
  await checkToggle(ui.locator("#status"));
  await checkToggle(ui.locator("#source"));
  await ui.locator("#status").click();
  await ui.locator("#source").click();
  assert.equal(
    await ui.locator("#status").getAttribute("aria-expanded"),
    "false",
  );
  assert.equal(await panel.getAttribute("aria-label"), "来源");
  await ui.locator("#source").click();
  assert.equal(await panel.isVisible(), false);
  await ui.locator("#keyword").fill("97500");
  await more.click();
  const field = ui.locator("#special");
  await checkToggle(field);
  assert.equal(await ui.locator("#extraFilters").isVisible(), true);
  const ids = () =>
    ui
      .locator("#rows [data-row]")
      .evaluateAll((items) => items.map((i) => i.dataset.row).sort());
  const cases = {
    same: [1, 3],
    format: [2],
    noHan: [1, 2],
    hasEnglish: [1, 2, 7],
    hasSpecialSymbol: [5, 8],
    hasAnySymbol: [5, 8, 9],
    noOriginal: [7],
    multipleNames: [2],
    manual: [5],
    orphan: [5],
    unavailable: [6],
    pushable: [],
  };
  for (const [key, expected] of Object.entries(cases)) {
    await pick(field, key);
    assert.deepEqual(
      await ids(),
      expected.map((n) => String(975000 + n)),
      key,
    );
    assert.equal(
      await field.locator("small").innerText(),
      String(expected.length),
    );
  }
  const option = (key) => panel.locator(`[role="option"][value="${key}"]`);
  const toggle = (key) => option(key).locator("input").click();
  await pick(field, "hasSpecialSymbol");
  await field.click();
  await option("hasSpecialSymbol").press("ArrowDown");
  await ui.keyboard.press("Space");
  assert.deepEqual(await ids(), ["975005", "975008", "975009"]);
  assert.equal(await field.locator("small").innerText(), "3");
  await ui.keyboard.press("Escape");
  await pick(field, "same");
  await field.click();
  await toggle("noHan");
  assert.deepEqual(await ids(), ["975001", "975002", "975003"]);
  assert.equal(await field.locator("small").innerText(), "3");
  assert.equal(await option("same").locator("input").isChecked(), true);
  assert.equal(await option("noHan").locator("input").isChecked(), true);
  await field.click();
  assert.equal(await panel.isVisible(), false);
  await field.click();
  await option("same").locator("span").click();
  assert.equal(await panel.isVisible(), false);
  assert.deepEqual(await ids(), ["975001", "975003"]);
  await field.click();
  await toggle("same");
  assert.equal((await ids()).length, 9);
  assert.equal(await field.getAttribute("value"), "");
  await ui.keyboard.press("Space");
  assert.deepEqual(await ids(), ["975001", "975003"]);
  await ui.keyboard.press("Escape");
  await ui.locator("#status").click();
  assert.equal(await field.isVisible(), false);
  await toggle("locked");
  await toggle("translated");
  await ui.keyboard.press("Escape");
  await ui.locator("#source").click();
  await toggle("manual");
  await toggle("multiple");
  await ui.keyboard.press("Escape");
  await ui.locator('[data-remove-filter="source"][value="multiple"]').click();
  assert.equal(await ui.locator("#source").getAttribute("value"), "manual");
  assert.equal(await ui.locator('[data-remove-filter="status"]').count(), 2);
  await ui.locator("#source").click();
  await toggle("multiple");
  await ui.keyboard.press("Escape");
  await more.click();
  await field.click();
  await toggle("orphan");
  assert.deepEqual(await ids(), ["975001", "975003", "975005"]);
  await option("same").locator("small").click();
  await pick(ui.locator("#source"), "manual");
  await pick(ui.locator("#status"), "translated");
  assert.deepEqual(await ids(), ["975001", "975003"]);
  await more.click();
  await field.click();
  assert.equal(
    await ui.locator('#pickerOptions [value="noHan"] small').innerText(),
    "2",
  );
  await ui.keyboard.press("Escape");
  await ui.keyboard.press("Escape");
  assert.equal(await field.isVisible(), false);
  assert.equal(await more.locator("small").innerText(), "1");
  await ui.locator('[data-group="locked"]').click();
  await ui.locator('[data-action="reset"]').click();
  assert.equal(await more.locator("small").isVisible(), false);
  assert.equal(await field.getAttribute("value"), "");
  assert.equal(await ui.locator("#keyword").inputValue(), "");
  await more.click();
  for (const [width, height] of [
    [1200, 820],
    [390, 820],
    [1000, 340],
  ]) {
    await ui.setViewportSize({ width, height });
    const bounds = await ui.locator("#extraFilters").boundingBox();
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= height);
    await pick(field, "orphan");
    await field.click();
    await toggle("same");
    await ui.screenshot({
      path: "output/playwright/special-" + width + ".png",
    });
    assert.ok(
      await ui.locator("#pickerOptions").evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return (
          rect.left >= 0 &&
          rect.right <= innerWidth &&
          rect.bottom <= innerHeight
        );
      }),
    );
    await ui.keyboard.press("Escape");
  }
  console.log("Special filters, overlapping counts, reset and viewports OK");
}

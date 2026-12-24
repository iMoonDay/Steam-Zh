import assert from "node:assert/strict";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { pick } from "./picker.js";
const path = resolve("extension");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  ignoreDefaultArgs: ["--hide-scrollbars"],
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
context.setDefaultTimeout(6000);
const errors = [];
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const ui = await context.newPage();
  ui.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  await ui.goto(new URL("options.html", worker.url()).href);
  await ui.locator("#empty h2").waitFor();
  const api = async (type, params = {}) => {
    const result = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
      type,
      ...params,
    });
    if (result.error) throw Error(result.error);
    return result.data;
  };
  await api("set", { key: "offline", value: true });
  const query = ui.locator("#keyword");
  await query.fill("Portal");
  await ui.locator("#games .filters .ui-clear").first().click();
  assert.equal(await query.inputValue(), "");
  assert.ok(await query.evaluate((el) => el === document.activeElement));
  await ui.locator("[data-action=new]").first().click();
  const id = ui.locator("dialog input[name=appid]");
  await id.fill("x");
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog .ui-error").first().waitFor();
  assert.equal(await id.getAttribute("aria-invalid"), "true");
  assert.ok(await id.evaluate((el) => el === document.activeElement));
  await id.fill("620");
  assert.equal(await id.getAttribute("aria-invalid"), null);
  await ui.locator("dialog .cancel").click();
  await ui.locator("[data-tab=prefs]").click();
  const count = ui.locator("input[data-pref=aiConcurrency]");
  const plus = ui.getByRole("button", { name: "增加并发请求数" });
  const minus = ui.getByRole("button", { name: "减少并发请求数" });
  await plus.click();
  assert.equal(await count.inputValue(), "4");
  await count.fill("11");
  await count.press("Tab");
  await ui.locator("#settings .ui-error").waitFor();
  assert.equal((await api("snapshot")).prefs.aiConcurrency, 4);
  await count.fill("1");
  await count.press("Tab");
  assert.ok(await minus.isDisabled());
  await plus.hover();
  await ui.mouse.down();
  await ui.waitForFunction(
    () =>
      Number(document.querySelector("[data-pref=aiConcurrency]").value) >= 3,
  );
  await ui.mouse.up();
  await ui.waitForFunction(
    async () =>
      (await chrome.runtime.sendMessage({ type: "snapshot" })).data.prefs
        .aiConcurrency ===
      Number(document.querySelector("[data-pref=aiConcurrency]").value),
  );
  await ui.screenshot({ path: "output/playwright/ui-stepper.png" });
  await ui.locator("[data-action=saveBackup]").click();
  await ui.locator("[data-part][name=games]").check();
  assert.ok(await ui.locator("#allParts").evaluate((el) => el.indeterminate));
  await ui.waitForFunction(() => {
    const checked = getComputedStyle(
      document.querySelector("input[name=output]:checked"),
    ).backgroundColor;
    return ["#allParts", "[data-part][name=games]"].every(
      (selector) =>
        getComputedStyle(document.querySelector(selector)).backgroundColor ===
        checked,
    );
  });
  await ui.screenshot({ path: "output/playwright/ui-backup.png" });
  await ui.locator("input[name=output][value=single]").check();
  assert.ok(await ui.locator("input[name=output][value=single]").isChecked());
  await ui.locator("dialog .cancel").click();
  console.log(
    "Search, first invalid field, numeric bounds, press and hold, radio and indeterminate controls OK",
  );
  await ui.locator("[data-tab=games]").click();
  await ui.locator("#moreFilters").click();
  await pick(ui.locator("#addedPeriod"), "custom");
  const start = ui.locator("#addedFrom"),
    end = ui.locator("#addedTo");
  await start.fill("2024-01-31");
  await start.press("Alt+ArrowDown");
  const panel = ui.locator(".ui-calendar:popover-open");
  await panel.waitFor();
  await ui.keyboard.press("PageDown");
  await ui.locator('[data-day="2024-02-29"]:focus').waitFor();
  await ui.keyboard.press("Enter");
  await ui.keyboard.press("ArrowRight");
  await ui.keyboard.press("Enter");
  await ui.screenshot({ path: "output/playwright/ui-calendar.png" });
  await panel.locator("[data-apply]").click();
  assert.equal(await start.inputValue(), "2024-02-29");
  assert.equal(await end.inputValue(), "2024-03-01");
  assert.ok(await ui.locator("#extraFilters").isVisible());
  await start.press("Alt+ArrowDown");
  await panel.locator("[data-range='7']").click();
  await ui.keyboard.press("Escape");
  assert.equal(await start.inputValue(), "2024-02-29");
  await ui.locator("#moreFilters").click();
  await ui.locator("[data-tab=logs]").click();
  await ui.setViewportSize({ width: 390, height: 760 });
  const calendarButton = ui.locator(".log-dates .ui-date button").first();
  await calendarButton.click();
  await panel.waitFor();
  await calendarButton.click();
  await panel.waitFor({ state: "hidden" });
  await calendarButton.click();
  await panel.locator("[data-range='7']").click();
  await panel.locator("[data-apply]").click();
  assert.ok(await ui.locator("[name=from]").inputValue());
  await ui.locator(".log-export").click();
  await ui.locator(".export-dates .ui-date button").first().click();
  await panel.locator("[data-range='1']").click();
  await panel.locator("input").first().fill("12");
  await panel.locator("input").last().fill("34");
  await ui.screenshot({ path: "output/playwright/ui-time-mobile.png" });
  for (const [width, height] of [
    [390, 760],
    [1000, 340],
  ]) {
    await ui.setViewportSize({ width, height });
    await ui.waitForFunction(() => {
      const el = document.querySelector(".ui-calendar");
      const b = el?.getBoundingClientRect();
      return (
        b &&
        b.left >= 0 &&
        b.right <= innerWidth &&
        b.top >= 0 &&
        b.bottom <= innerHeight &&
        el.scrollWidth <= el.clientWidth
      );
    });
  }
  await panel.locator("[data-apply]").click();
  assert.match(await ui.locator("[name=start]").inputValue(), /T12:34$/);
  assert.match(await ui.locator("[name=end]").inputValue(), /T23:59$/);
  await ui.locator(".log-export-dialog .cancel").click();
  console.log(
    "Keyboard calendar, leap day, draft cancellation, shortcuts, date range and time in modal OK",
  );
  await ui.setViewportSize({ width: 960, height: 580 });
  await ui.locator("[data-tab=games]").click();
  await api("query", {
    page: "library",
    items: Array.from({ length: 30 }, (_, i) => ({
      id: String(730001 + i),
      original: "Scroll " + i,
    })),
  });
  await ui.reload();
  await ui.locator('[data-row="730001"]').waitFor();
  const list = ui.locator("#games .scroll");
  // Force both axes regardless of the responsive table breakpoint.
  await list.locator("table").evaluate((el) => (el.style.minWidth = "150%"));
  const box = await list.boundingBox();
  const { x, y, width, height } = box;
  assert.deepEqual(
    await list.evaluate((el) => [
      el.offsetWidth - el.clientWidth,
      el.offsetHeight - el.clientHeight,
      getComputedStyle(el, "::-webkit-scrollbar-thumb").borderRadius,
    ]),
    [12, 12, "999px"],
  );
  await ui.mouse.move(x + 20, y + height - 6);
  await ui.mouse.down();
  await ui.mouse.move(x + 120, y + height - 6, { steps: 5 });
  await ui.mouse.up();
  await ui.waitForFunction(() => document.querySelector("#games .scroll").scrollLeft > 0);
  await ui.mouse.move(x + width - 6, y + 12);
  await ui.mouse.down();
  await ui.mouse.move(x + width - 6, y + height / 2, { steps: 5 });
  await ui.mouse.up();
  await ui.waitForFunction(() => document.querySelector("#games .scroll").scrollTop > 0);
  await ui.screenshot({ path: "output/playwright/ui-scrollbars.png" });
  await ui.emulateMedia({ forcedColors: "active" });
  assert.equal(
    await list.evaluate((el) => getComputedStyle(el, "::-webkit-scrollbar").width),
    "auto",
  );
  console.log("Horizontal and vertical scrollbar dragging and forced colors OK");
  assert.deepEqual(errors, []);
} finally {
  await context.close();
}

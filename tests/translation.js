import assert from "node:assert/strict";

export async function testTranslation(ui, api, worker, one, two) {
  const items = [
    { id: "914001", original: "First Light" },
    { id: "914002", original: "Unlisted" },
    { id: "914003", original: "Rain" },
  ];
  const ids = items.map((r) => r.id);
  const [id, blank, custom] = ids;
  const row = async (key = id) =>
    (await api("snapshot")).rows.find((r) => r.id === key);
  await api("query", { items, page: "library" });
  await worker.evaluate(() => {
    globalThis.previousFetch = fetch;
    globalThis.requests = [];
    globalThis.fetch = async (url) => {
      const u = new URL(url);
      if (u.hostname === "api.steampowered.com")
        return Response.json({ response: { store_items: [] } });
      const key = u.hostname.split(".")[0];
      const id = u.pathname.split("/").at(-1);
      requests.push([key, id]);
      if (id === "914002") return Response.json({ result: [] });
      if (globalThis.gate && id === "914003" && key === "two")
        await globalThis.gate;
      const title = id === "914003" ? "雨" : key === "one" ? "初光" : "晨曦";
      return Response.json({ result: [{ title }] });
    };
  });
  await api("set", { key: "offline", value: false });
  await api("batch", { action: "refresh", ids: [id] });
  await api("selectSource", { id, library: two.id });
  await ui.reload();
  const menu = ui.locator("#gameMenu");
  const command = (key) => menu.locator(`[data-command="${key}"]`);
  const open = async () => {
    await ui
      .locator(`#rows tr:has([data-row="${id}"]) td:nth-child(2)`)
      .click({ button: "right" });
    await menu.waitFor();
  };
  const closeJob = async () => {
    await ui.locator("#job [data-action=dismiss]").click();
    await ui.locator("#job").waitFor({ state: "hidden" });
  };
  for (const key of ["fill", "autoFill"]) {
    await open();
    if (key === "autoFill") {
      await command("fill").focus();
      await ui.keyboard.press("ArrowRight");
      assert.deepEqual(
        await menu
          .locator("#gameSubmenu button")
          .allTextContents()
          .then((a) => a.map((v) => v.trim())),
        ["自动汉化", "完整汉化", "手动汉化"],
      );
    }
    await command(key).click();
    await ui.locator("#fillLog li").filter({ hasText: id }).waitFor();
    assert.equal((await api("snapshot")).job.skipped, 1);
    await closeJob();
  }
  assert.equal(await worker.evaluate(() => requests.length), 2);
  await api("edit", { id, action: "manual", name: "自定义初光" });
  await ui
    .locator(`[data-source-game="${id}"]`)
    .filter({ hasText: "手动指定" })
    .waitFor();
  await open();
  await command("fill").getByText("汉化", { exact: true }).hover();
  assert.equal(await command("fill").getAttribute("aria-expanded"), "false");
  await command("fill").locator(".fill-arrow").hover();
  assert.equal(await command("fill").getAttribute("aria-expanded"), "true");
  await command("compare").click();
  await ui.locator("#fillLog li").filter({ hasText: id }).waitFor();
  assert.equal(await worker.evaluate(() => requests.length), 4);
  assert.equal((await api("backups"))[0].label, "完整汉化");
  assert.equal((await row()).choice.library, one.id);
  assert.deepEqual(
    (await row()).candidates.map((c) => c.name),
    ["自定义初光", "初光", "晨曦"],
  );
  await closeJob();
  for (const key of ids) await ui.locator(`[data-row="${key}"]`).check();
  await worker.evaluate(() => {
    globalThis.gate = new Promise((resolve) => (globalThis.release = resolve));
  });
  await open();
  await command("fill").locator(".fill-arrow").click();
  await command("manualFill").click();
  const input = (key) => ui.locator(`#translations [data-game="${key}"] input`);
  const submit = ui.locator("dialog .primary");
  await ui.getByText("正在查询 · 2 / 3").waitFor();
  assert.ok(await submit.isHidden());
  assert.ok(await ui.locator("dialog .cancel").isVisible());
  assert.equal(await ui.locator("#translations [data-game]").count(), 0);
  await worker.evaluate(() => globalThis.release());
  await ui.getByText(/查询完成 · 3/).waitFor();
  assert.equal(await ui.locator("#translations [data-game]").count(), 3);
  assert.equal(await input(custom).inputValue(), "雨");
  await input(custom).fill("雨夜");
  assert.equal(await input(custom).inputValue(), "雨夜");
  assert.equal(await input(blank).inputValue(), "");
  assert.equal(await input(id).inputValue(), "初光");
  await ui
    .locator(
      `[data-game="${id}"] .translation-options [data-library="${two.id}"]`,
    )
    .click();
  assert.equal(await input(id).inputValue(), "晨曦");
  assert.equal((await row()).choice.library, one.id);
  for (const width of [1200, 390]) {
    await ui.setViewportSize({ width, height: 844 });
    assert.ok(
      await ui
        .locator("dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    await ui
      .locator("dialog")
      .screenshot({ path: `output/playwright/manual-fill-${width}.png` });
  }
  await submit.click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  assert.equal((await row()).choice.library, two.id);
  assert.equal((await row(custom)).manualName, "雨夜");
  assert.equal((await row(custom)).choice.library, "manual");
  assert.equal((await row(custom)).candidates.length, 3);
  assert.equal((await row(blank)).choice, undefined);
  await open();
  await command("fill").locator(".fill-arrow").hover();
  await command("manualFill").click();
  await ui.getByText(/查询完成 · 1/).waitFor();
  await ui.locator("dialog .cancel").click();
  assert.equal((await row()).choice.library, two.id);
  await ui.reload();
  const picker = ui.locator(`[data-source-game="${id}"]`);
  const listedName = (key) =>
    ui.locator(`#rows tr:has([data-row="${key}"]) td:nth-child(3)`).innerText();
  const panel = ui.locator("#sourceOptions");
  const count = () => worker.evaluate(() => requests.length);
  const before = await count();
  await picker.click();
  await panel.locator('[data-library="original"]').click();
  await picker.filter({ hasText: "游戏原名" }).waitFor();
  assert.equal(await listedName(id), "First Light");
  assert.equal((await row()).mode, "original");
  assert.equal((await row()).choice, undefined);
  assert.equal((await api("export")).entries[id], undefined);
  assert.equal((await api("export", { delta: true })).entries[id], undefined);
  await api("query", { items: [items[0]], page: "library" });
  await api("batch", { ids: [id], action: "fill" });
  await assert.rejects(api("previewNames", { id }), /游戏原名/);
  assert.equal(await count(), before);
  await ui.reload();
  await ui.locator("#source").click();
  await ui.locator('#pickerOptions [value="original"] span').click();
  await picker.filter({ hasText: "游戏原名" }).waitFor();
  assert.equal(await ui.locator("#rows tr").count(), 1);
  await picker.click();
  assert.equal(
    await panel.locator('[aria-selected="true"]').getAttribute("data-library"),
    "original",
  );
  await panel.locator(`[data-library="${two.id}"]`).click();
  await picker.waitFor({ state: "detached" });
  assert.equal((await row()).choice.library, two.id);
  await ui.reload();
  const blankPicker = ui.locator(`[data-source-game="${blank}"]`);
  await blankPicker.click();
  await panel.locator('[data-library="original"]').click();
  await blankPicker.filter({ hasText: "游戏原名" }).waitFor();
  assert.equal(await listedName(blank), "Unlisted");
  const originals = ui.locator('#tabs [data-group="original"]');
  assert.equal(await originals.locator("small").innerText(), "1");
  await originals.click();
  assert.equal(await ui.locator("#rows tr").count(), 1);
  await blankPicker.click();
  await panel.locator('[data-library=""]').click();
  await originals.locator("small").filter({ hasText: /^0$/ }).waitFor();
  assert.equal(await ui.locator("#rows tr").count(), 0);
  await ui.locator('#tabs [data-group="missing"]').click();
  await blankPicker.filter({ hasText: "自动选择" }).waitFor();
  assert.equal(await listedName(blank), "·");
  await ui.locator('#tabs [data-group="all"]').click();
  assert.equal((await row(blank)).mode, "auto");
  await api("set", { key: "offline", value: true });
  await api("deleteGames", { ids });
  await worker.evaluate(() => {
    globalThis.fetch = previousFetch;
  });
  await ui.setViewportSize({ width: 1200, height: 844 });
  console.log("Automatic, comparative and manual translation menu OK");
}

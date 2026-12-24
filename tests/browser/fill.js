import assert from "node:assert/strict";
export async function testFill(ui, worker, api) {
  const until = async (fn) => {
    const end = Date.now() + 10000;
    while (Date.now() < end) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 60));
    }
    throw Error("Fill timeout " + JSON.stringify((await api("snapshot")).job));
  };
  await api("set", { key: "offline", value: true });
  const items = Array.from({ length: 45 }, (_, i) => ({
    id: String(810001 + i),
    original: "Test " + i,
  }));
  await api("query", { items, page: "library" });
  await api("edit", { id: "810001", action: "manual", name: "锁定测试" });
  await api("edit", { id: "810002", action: "original" });
  await worker.evaluate(() => {
    globalThis.fillRequests = [];
    const gate = new Promise(
      (resolve) => (globalThis.allowFirstBatch = resolve),
    );
    globalThis.fetch = async (url) => {
      const u = new URL(url);
      const id =
        u.searchParams.get("steam_appid") || u.searchParams.get("appids");
      fillRequests.push([u.hostname, id]);
      if (u.hostname === "store.steamchina.com") {
        return Response.json({
          [id]: {
            success: true,
            data: { name: "后备译名", steam_appid: Number(id) },
          },
        });
      }
      await gate;
      if (id === "810003") return new Response(null, { status: 404 });
      if (id === "810004") return new Response(null, { status: 500 });
      return Response.json({
        status: "ok",
        result: { steam_appid: id, name: "新译名" },
      });
    };
    chrome.permissions.contains = async () => true;
  });
  const steam = await api("save", {
    lib: { platform: "steamChina", enabled: true },
  });
  await api("set", { key: "offline", value: false });
  await ui.setViewportSize({ width: 1200, height: 900 });
  await ui.reload();
  await ui.locator("#rows tr").first().waitFor();
  await ui.locator("[data-tab=libs]").click();
  await ui.locator(`[data-lib="${steam.id}"]`).waitFor();
  await ui.screenshot({
    path: "output/playwright/providers.png",
    fullPage: true,
  });
  await ui.locator("[data-tab=games]").click();
  await ui.locator("#keyword").fill("8100");
  await ui.locator('[data-row="810045"]').waitFor();
  assert.equal(await ui.locator("#rows tr").count(), 45);
  await ui.locator("#all").check();
  assert.equal(await ui.locator("#rows :checked").count(), 45);
  await ui.locator('[data-row="810045"]').uncheck();
  assert.equal(
    await ui.locator("#all").evaluate((el) => el.indeterminate),
    true,
  );
  await ui.locator("#keyword").fill("810004");
  assert.equal(await ui.locator("#rows :checked").count(), 0);
  const fillAll = ui.getByRole("button", { name: "一键汉化", exact: true });
  await fillAll.hover();
  const scopeTip = ui.getByRole("tooltip").filter({ hasText: "处理全部未汉化条目，忽略当前筛选" });
  await scopeTip.waitFor();
  await ui.keyboard.press("Escape");
  await scopeTip.waitFor({ state: "hidden" });
  await fillAll.click();
  await ui
    .locator("#job p")
    .getByText(/当前批次/)
    .waitFor();
  await ui.locator("[data-action=pause]").click();
  await until(async () => (await api("snapshot")).job?.paused);
  await worker.evaluate(() => globalThis.allowFirstBatch());
  await until(async () => {
    const j = (await api("snapshot")).job;
    return j?.paused && !j.draining;
  });
  const partial = (await api("snapshot")).job;
  assert.ok(partial.total > 40 && partial.done < partial.total);
  assert.ok(partial.done > 0);
  assert.equal(partial.log.length, partial.done);
  await ui.reload();
  await ui.locator("[data-action=resume]").waitFor();
  assert.equal(await ui.locator("#fillLog li").count(), partial.done);
  await ui.screenshot({ path: "output/playwright/fill.png" });
  await ui.setViewportSize({ width: 390, height: 844 });
  await ui.screenshot({ path: "output/playwright/fill-mobile.png" });
  await ui.locator("[data-action=resume]").click();
  await until(async () => {
    const j = (await api("snapshot")).job;
    return j.done === j.total;
  });
  const { rows, job } = await api("snapshot");
  assert.equal(job.log.length, job.total);
  assert.ok(
    job.log.every((e) => e.sources.every((lib) => lib.id !== "manual")),
  );
  assert.doesNotMatch(await ui.locator("#fillLog").innerText(), /手动指定/);
  assert.equal(new Set(job.log.map((entry) => entry.id)).size, job.total);
  assert.match(
    job.log.find((entry) => entry.id === "810003").detail,
    /后备译名/,
  );
  await ui.locator("#fillLog li").filter({ hasText: "810045" }).waitFor();
  const source = (id, key) =>
    job.log.find((e) => e.id === id).sources.find((l) => l.id === key);
  assert.equal(source("810003", "heybox").status, "empty");
  assert.equal(source("810004", "heybox").status, "failed");
  assert.match(source("810004", "heybox").detail, /500/);
  assert.equal(source("810004", steam.id).status, "ok");
  assert.equal(source("810045", steam.id).status, "unqueried");
  const result = ui.locator("#fillLog li").filter({ hasText: "810004" });
  assert.match(await result.innerText(), /500/);
  assert.match(await result.innerText(), /后备译名/);
  assert.equal(job.ok + job.failed + job.empty + job.skipped, job.total);
  assert.equal(rows.find((r) => r.id === "810003").choice.name, "后备译名");
  assert.equal(rows.find((r) => r.id === "810045").choice.name, "新译名");
  assert.equal(rows.find((r) => r.id === "810001").choice.name, "锁定测试");
  const calls = await worker.evaluate(() => fillRequests);
  assert.ok(!calls.some(([, id]) => id === "810001" || id === "810002"));
  assert.equal(calls.filter(([, id]) => id === "810045").length, 1);
  assert.equal((await api("backups"))[0].label, "一键汉化");
  await api("fillAll", { action: "start", ids: ["810004"] });
  await until(async () => (await api("snapshot")).job.done === 1);
  const hit = (await api("snapshot")).job.log[0];
  assert.equal(hit.sources.find((l) => l.id === steam.id).status, "cached");
  assert.equal(await worker.evaluate(() => fillRequests.length), calls.length);
  await ui.locator("#keyword").fill("810001");
  await ui.locator("#all").check();
  await ui.locator('#bulk [data-action="fill"]').click();
  await ui.locator("#fillLog li").filter({ hasText: "锁定测试" }).waitFor();
  const selected = (await api("snapshot")).job;
  assert.equal(selected.total, 1);
  assert.equal(selected.skipped, 1);
  assert.equal(selected.log[0].id, "810001");
  assert.ok(selected.log[0].sources.every((lib) => lib.id !== "manual"));
  assert.equal(await worker.evaluate(() => fillRequests.length), calls.length);
  await ui.locator('#job [data-action="dismiss"]').click();
  await ui.locator("#job").waitFor({ state: "hidden" });
  assert.equal((await api("snapshot")).job, null);
  console.log(
    "Continuous list, selection, fill logs, priority fallback, pause and resume OK",
  );
}

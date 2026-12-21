import assert from "node:assert/strict";
export async function testDelete(ui, api, worker) {
  const id = "981221";
  const other = "981222";
  const items = [{ id, original: "Test game" }];
  const query = () => api("query", { items, page: "library" });
  await api("set", { key: "offline", value: true });
  await query();
  await api("edit", { id, action: "manual", name: "手动译名" });
  await api("organize", { id, value: { aliases: ["别名"], sortName: "AAA" } });
  await api("organize", {
    id: other,
    value: { aliases: ["别名2"], sortName: "" },
  });
  await worker.evaluate(() => {
    globalThis.fetch = async (url) => {
      const u = new URL(url);
      if (u.hostname !== "api.xiaoheihe.cn") return Response.json({});
      return Response.json({
        status: "ok",
        result: {
          steam_appid: u.searchParams.get("steam_appid"),
          name: "在线译名",
        },
      });
    };
  });
  const source = await api("save", {
    lib: { platform: "heybox", enabled: true },
  });
  await api("set", { key: "offline", value: false });
  await api("batch", { ids: [id], action: "refresh" });
  await api("set", { key: "offline", value: true });
  await api("save", { lib: { id: source.id, enabled: false } });
  const cacheCount = async () =>
    (await api("snapshot")).libs.find((l) => l.id === source.id).count;
  assert.equal(await cacheCount(), 1);
  await api("save", {
    lib: {
      platform: "local",
      name: "本地词典",
      enabled: true,
      names: { [id]: "词典译名" },
    },
  });
  await ui.reload();
  const button = ui.locator(`#rows [data-more="${id}"]`);
  const confirm = async () => {
    await ui.locator("dialog .primary").click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
  };
  await button.click();
  await ui.locator("#gameMenu [data-command=deleteGames]").click();
  await ui.locator("dialog .cancel").click();
  await assert.rejects(api("deleteGames", { ids: [id, "-1"] }), /AppID/);
  const rows = async () =>
    (await api("snapshot")).rows.filter((r) => [id, other].includes(r.id));
  assert.equal((await rows()).length, 2);
  await button.click();
  await ui.locator("#gameMenu [data-command=deleteGames]").click();
  await confirm();
  await button.waitFor({ state: "detached" });
  assert.deepEqual(
    (await rows()).map((r) => r.id),
    [other],
  );
  assert.deepEqual(await api("history", { id }), []);
  assert.equal(await cacheCount(), 0);
  assert.equal((await api("export", { delta: true })).entries[id], undefined);
  assert.equal((await api("export")).entries[id].name, "词典译名");
  const backup = (await api("backups"))[0];
  assert.equal(backup.count, 1);
  await api("restore", { id: backup.id });
  assert.equal(await cacheCount(), 1);
  const restored = (await rows()).find((r) => r.id === id);
  assert.equal(restored.choice.name, "手动译名");
  assert.equal(restored.organization.sortName, "AAA");
  assert.equal((await api("history", { id })).length, 1);
  await ui.reload();
  await ui.setViewportSize({ width: 390, height: 844 });
  for (const key of [id, other])
    await ui.locator(`[data-row="${key}"]`).check();
  await ui.locator("#bulk [data-action=deleteGames]").click();
  await confirm();
  assert.equal((await rows()).length, 0);
  await query();
  const fresh = (await rows())[0];
  assert.equal(fresh.mode, "auto");
  assert.equal(fresh.choice.name, "词典译名");
  assert.equal(fresh.manualName, "手动译名");
  assert.equal(fresh.organization, undefined);
  console.log("Delete, cancel, backup, restore, batch and rediscovery OK");
}

import assert from "node:assert/strict";
export async function testRecovery(ui, worker, api) {
  const row = async () =>
    (await api("snapshot")).rows.find((r) => r.id === "220");
  await ui.setViewportSize({ width: 1200, height: 820 });
  await api("set", { key: "offline", value: true });
  await api("edit", { id: "220", action: "manual", name: "历史测试™" });
  await api("batch", { ids: ["220", "400"], action: "original" });
  assert.equal((await row()).mode, "original");
  const backup = (await api("backups"))[0];
  await api("restore", { id: backup.id });
  assert.equal((await row()).choice.name, "历史测试™");
  await ui.reload();
  await ui.locator('[data-id="220"][data-action=edit]').click();
  await ui.locator("[data-action=history]").click();
  await ui.locator("input[name=history]").first().check();
  await ui.screenshot({ path: "output/playwright/history.png" });
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  assert.equal((await row()).mode, "original");
  await api("undo", {
    id: "220",
    key: (await api("history", { id: "220" }))[0].key,
  });
  assert.equal((await row()).choice.name, "历史测试™");
  const file = await api("exportSettings");
  const archive = await api("exportLibraries");
  assert.doesNotMatch(
    JSON.stringify(archive),
    /test-github|test-gitee|token|credentials|sourceId/,
  );
  const remote = archive.libraries.find((l) => l.access === "auth_write");
  assert.ok(remote.entries[220].name);
  const cached = archive.libraries.find((l) => l.id === "heybox");
  assert.equal(cached.entries[999].name, "在线名称");
  const archived = await api("importLibraries", { file: archive });
  assert.ok(archived.preserved > 0);
  assert.deepEqual((await api("exportLibraries")).libraries, archive.libraries);
  await api("restore", { id: (await api("backups"))[0].id });
  assert.doesNotMatch(
    JSON.stringify(file),
    /test-github|test-gitee|token|credentials|sourceId/,
  );
  delete file.prefs.replacements;
  file.prefs.clean = true;
  file.subscriptions.push({
    ...file.subscriptions.find((l) => l.access === "auth_write"),
    repository: "test/private",
  });
  const previous = await api("snapshot");
  await assert.rejects(
    api("importSettings", {
      file: { ...file, rules: { "-1": { mode: "original" } } },
    }),
  );
  assert.deepEqual((await api("snapshot")).prefs.replacements, []);
  assert.equal(await api("importSettings", { file }), 1);
  const next = await api("snapshot");
  assert.equal(next.libs.length, previous.libs.length + 1);
  assert.equal(
    next.libs.find((l) => l.repository === "test/private").enabled,
    false,
  );
  assert.deepEqual(next.prefs.replacements, [
    { regex: true, find: "[®™]", replace: "" },
  ]);
  await api("restore", { id: (await api("backups"))[0].id });
  assert.equal((await api("snapshot")).libs.length, previous.libs.length);
  assert.deepEqual((await api("snapshot")).prefs.replacements, []);
  await ui.locator("[data-tab=prefs]").click();
  await ui.locator("[data-action=backups]").click();
  await ui.locator("input[name=backup]").first().check();
  await ui.setViewportSize({ width: 390, height: 844 });
  await ui.screenshot({ path: "output/playwright/backups-mobile.png" });
  await ui.locator(".cancel").click();
  await api("set", { key: "offline", value: false });
  const lib = next.libs.find((l) => l.name === "个人译名");
  await worker.evaluate(() => {
    const entries = repos.github.entries;
    entries[220].name = "远程新译名";
    entries[400] = { ...entries[220], name: "门" };
  });
  const data = await api("previewPull", { id: lib.id });
  assert.equal(data.rows.find((r) => r.id === "220").conflict, "历史测试™");
  assert.equal(data.rows.find((r) => r.id === "400").kind, "新增");
  const candidate = async () =>
    (await row()).candidates.find((c) => c.library === lib.id)?.name;
  // Identical names from the two repositories appear only once in candidates.
  assert.equal(data.rows.find((r) => r.id === "220").before, "半条命 2");
  assert.ok((await row()).candidates.some((c) => c.name === "半条命 2"));
  assert.equal((await candidate()) === "远程新译名", false);
  await api("applyPull", { id: lib.id, key: data.key });
  assert.equal(await candidate(), "远程新译名");
  assert.equal((await row()).choice.name, "历史测试™");
  await worker.evaluate(() => delete repos.github.entries[220]);
  const removal = await api("previewPull", { id: lib.id });
  assert.equal(removal.rows[0].kind, "删除");
  await api("set", { key: "offline", value: true });
  await assert.rejects(api("applyPull", { id: lib.id, key: removal.key }));
  assert.equal(await candidate(), "远程新译名");
  console.log(
    "History, backups, settings migration, credentials and pull previews OK",
  );
}

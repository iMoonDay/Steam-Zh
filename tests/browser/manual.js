import assert from "node:assert/strict";

export async function testManual(ui, api, source) {
  const id = "220";
  const edit = (action, name) => api("edit", { id, action, name });
  const row = async () => (await api("snapshot")).rows.find((r) => r.id === id);
  const libs = (await api("snapshot")).libs;
  const manual = libs[0];
  assert.equal(manual.platform, "local");
  await assert.rejects(api("remove", { lib: manual }), /不可删除/);
  await assert.rejects(
    api("reorder", { ids: libs.map((l) => l.id).reverse() }),
    /排序/,
  );
  await edit("manual", "第一版");
  assert.equal((await row()).status, "translated");
  assert.equal((await row()).choice.library, "manual");
  assert.equal((await row()).preferred, "manual");
  await edit("auto");
  assert.equal((await row()).choice.library, source);
  assert.equal((await row()).manualName, "第一版");
  await ui.reload();
  const picker = ui.locator('[data-source-game="220"]');
  await picker.click();
  await ui.locator('#sourceOptions [data-library="manual"]').click();
  await picker.filter({ hasText: "手动指定" }).waitFor();
  await ui.locator('[data-id="220"][data-action=edit]').click();
  const editor = ui.getByRole("dialog");
  await editor.getByRole("heading", { name: "编辑译名" }).waitFor();
  assert.equal(await editor.getByLabel("手动译名", { exact: true }).inputValue(), "第一版");
  await editor.getByRole("button", { name: "清除手动译名" }).click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  assert.equal((await row()).mode, "auto");
  assert.equal((await row()).manualName, undefined);
  assert.equal((await row()).choice.library, source);
  await api("undo", { id, key: (await api("history", { id }))[0].key });
  assert.equal((await row()).choice.library, "manual");
  await api("selectSource", { id, library: source });
  await ui.reload();
  await picker.click({ button: "right" });
  await ui.locator('#gameMenu [data-command="clearManualName"]').click();
  await ui.locator("#notice").filter({ hasText: "已清除手动译名" }).waitFor();
  assert.equal((await row()).preferred, source);
  assert.equal((await row()).manualName, undefined);
  await edit("manual", "第一版");
  assert.equal(
    (await api("export", { delta: true })).entries[id].locked,
    false,
  );
  await edit("lock");
  await edit("manual", "第二版");
  assert.equal((await row()).choice.name, "第一版");
  assert.equal((await row()).manualName, "第二版");
  assert.equal(
    (await api("export", { delta: true })).entries[id].name,
    "第一版",
  );
  await assert.rejects(api("selectSource", { id, library: source }), /解锁/);
  for (const action of ["original", "auto", "lock"])
    assert.equal((await edit(action)).skipped, 1);
  await edit("unlock");
  assert.equal((await row()).choice.name, "第二版");
  await edit("lock");
  await ui.reload();
  await ui.locator("[data-tab=libs]").click();
  const pinned = ui.locator('[data-library="manual"]');
  assert.equal(await pinned.locator(".grip,[data-action=delete]").count(), 0);
  await ui.locator('[data-library="' + source + '"] .grip').press("ArrowUp");
  assert.equal(
    await ui.locator("#libraries .line").first().getAttribute("data-library"),
    "manual",
  );
  await pinned.locator("[data-action=config]").click();
  assert.equal(
    JSON.parse(await ui.locator("[name=names]").inputValue())[id],
    "第二版",
  );
  await ui.locator("dialog .cancel").click();
  await pinned.locator("[data-library-more]").click();
  await ui.locator("#libraryMenu [data-action=clearManual]").click();
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  assert.deepEqual(await api("localNames", { id: "manual" }), {});
  assert.equal((await row()).choice.name, "第二版");
  await edit("unlock");
  assert.equal((await row()).choice.library, source);
  assert.equal((await row()).mode, "auto");
  await api("restore", {
    id: (await api("backups")).find((b) => b.label === "清空手动指定词典").id,
  });
  assert.equal((await row()).manualName, "第二版");
  assert.equal((await row()).choice.library, source);
  await api("save", { lib: { ...manual, names: {} } });
  const names = { [id]: "来源旧名" };
  const lib = { name: "来源测试", platform: "local", enabled: true, names };
  const selected = await api("save", { lib });
  await api("selectSource", { id, library: selected.id });
  await edit("lock");
  await api("save", {
    lib: { ...lib, ...selected, names: { [id]: "来源新名" } },
  });
  assert.equal((await row()).choice.name, "来源旧名");
  await edit("unlock");
  assert.equal((await row()).choice.name, "来源新名");
  await edit("lock");
  await api("remove", { lib: selected });
  assert.equal((await row()).choice.name, "来源新名");
  assert.deepEqual(await api("localNames", { id: "manual" }), {});
  await edit("unlock");
  assert.equal((await row()).choice.library, source);
  await edit("auto");
  await edit("manual", "词条撤销测试");
  const [change] = await api("history", { id });
  await edit("lock");
  await api("undo", { id, key: change.key });
  assert.equal((await row()).status, "locked");
  assert.equal((await row()).manualName, undefined);
  await edit("unlock");
  assert.equal((await row()).choice.library, source);
  await ui.reload();
  console.log(
    "Pinned local dictionary, editing, snapshot lock, clear, unlock and restore OK",
  );
}

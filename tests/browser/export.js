import assert from "node:assert/strict";
import { pick } from "./picker.js";

export async function testExport(ui, api) {
  assert.equal(
    await ui.evaluate(() => typeof window.showSaveFilePicker),
    "function",
  );
  const downloads = [];
  const onDownload = (file) => downloads.push(file.suggestedFilename());
  ui.on("download", onDownload);
  await ui.evaluate(() => {
    window.savedFiles = [];
    window.showSaveFilePicker = async ({ suggestedName }) => {
      if (!navigator.userActivation.isActive) throw Error("No user activation");
      if (window.cancelSave) throw new DOMException("Cancelled", "AbortError");
      let content;
      return {
        createWritable: async () => ({
          write: async (text) => {
            content = JSON.parse(text);
          },
          close: async () => {
            savedFiles.push([suggestedName, content]);
          },
        }),
      };
    };
  });
  try {
    for (const scope of ["all", "delta"]) {
      await ui.locator("[data-action=export]").click();
      await pick(ui.locator("[name=scope]"), scope);
      await ui.locator("dialog .primary").click();
      await ui.locator("dialog").waitFor({ state: "hidden" });
    }
    await ui.locator('[data-row="220"]').check();
    await ui.locator("[data-action=download]").click();
    await ui.waitForFunction(() => savedFiles.length === 3);
    await ui.locator("[data-action=clear]").click();
    await ui.locator("[data-tab=prefs]").click();
    await ui.locator("[data-action=savePrefs]").click();
    await ui.waitForFunction(() => savedFiles.length === 4);
    await ui.evaluate(() => {
      window.cancelSave = true;
    });
    await ui.locator("[data-action=savePrefs]").click();
    await ui.locator("#notice").filter({ hasText: "已取消导出" }).waitFor();
    const files = await ui.evaluate(() => savedFiles);
    assert.deepEqual(
      files.map(([name]) => name),
      [
        "steam-zh.json",
        "steam-zh-changes.json",
        "steam-zh.json",
        "steam-zh-settings.json",
      ],
    );
    assert.deepEqual(files[0][1].entries, (await api("export")).entries);
    assert.deepEqual(
      files[1][1].entries,
      (await api("export", { delta: true })).entries,
    );
    assert.deepEqual(Object.keys(files[2][1].entries), ["220"]);
    assert.deepEqual(files[3][1].prefs, (await api("exportSettings")).prefs);
    assert.ok(!files[3][1].rules && !files[3][1].subscriptions);
    await ui.evaluate(() => {
      window.cancelSave = false;
    });
    await testLibraryFiles(ui, api);
    assert.deepEqual(downloads, []);
    console.log("Manual save for all exports and cancellation OK");
  } finally {
    ui.off("download", onDownload);
    await ui.reload();
  }
}

async function testLibraryFiles(ui, api) {
  const names = { 220: "单库译名", 400: "保留词条" };
  const { id } = await api("save", {
    lib: { name: "独立词典", platform: "local", enabled: false, names },
  });
  const before = await api("exportSettings");
  await ui.locator("[data-tab=libs]").click();
  const row = ui.locator(`[data-library="${id}"]`);
  const more = row.locator("[data-library-more]");
  await more.click();
  await ui.locator("#libraryMenu [data-action=exportLibrary]").click();
  await ui.waitForFunction(() => savedFiles.length === 5);
  const [filename, file] = await ui.evaluate(() => savedFiles.at(-1));
  assert.equal(filename, "steam-zh-独立词典.json");
  assert.deepEqual(Object.keys(file.entries), ["220", "400"]);
  assert.equal(file.entries[220].name, names[220]);
  const upload = async (button, content) => {
    const chooser = ui.waitForEvent("filechooser");
    await button.click();
    await (
      await chooser
    ).setFiles({
      name: filename,
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(content)),
    });
  };
  const merge = ui.locator("#libraryMenu [data-action=importLibrary]");
  const changes = {
    ...file,
    entries: {
      220: { ...file.entries[220], name: "覆盖", locked: true },
      570: { ...file.entries[220], name: "新增", aliases: ["别名"] },
    },
  };
  await more.click();
  await upload(merge, changes);
  await ui.locator("dialog .cancel").click();
  assert.deepEqual(await api("localNames", { id }), names);
  await more.click();
  await upload(merge, changes);
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  const merged = await api("exportLibrary", { id });
  assert.equal(merged.entries[220].name, "覆盖");
  assert.equal(merged.entries[400].name, "保留词条");
  assert.deepEqual(merged.entries[570].aliases, ["别名"]);
  assert.deepEqual(await api("exportSettings"), before);
  await api("restore", { id: (await api("backups"))[0].id });
  assert.deepEqual(await api("localNames", { id }), names);
  await assert.rejects(api("importLibrary", { id: "heybox", file }));
  await ui.locator("#importMenuButton").click();
  await upload(ui.locator("#libs .heading [data-action=importLibrary]"), file);
  await ui
    .locator("#libraries .line")
    .filter({ hasText: "独立词典" })
    .nth(1)
    .waitFor();
  const copy = (await api("snapshot")).libs.at(-1);
  assert.equal(copy.name, "独立词典");
  assert.notEqual(copy.id, id);
  assert.deepEqual(await api("localNames", { id: copy.id }), names);
  await ui.locator("[data-action=exportLibraries]").click();
  await ui.waitForFunction(() => savedFiles.length === 6);
  const [bundleName, bundle] = await ui.evaluate(() => savedFiles.at(-1));
  assert.equal(bundleName, "steam-zh-libraries.json");
  assert.equal(bundle.format, "steam-zh-libraries");
  const ids = bundle.libraries.map((l) => l.id);
  assert.deepEqual(
    ids,
    (await api("snapshot")).libs.map((l) => l.id),
  );
  assert.equal(bundle.libraries.find((l) => l.id === id).enabled, false);
  assert.deepEqual(bundle.libraries.at(-1).entries, file.entries);
  assert.doesNotMatch(JSON.stringify(bundle), /"prefs"|"rules"|"credentials"/);
  await api("remove", { lib: { id: copy.id } });
  const button = ui.locator("[data-action=importLibraries]");
  await ui.locator("#importMenuButton").click();
  await upload(button, bundle);
  await ui.locator("dialog .cancel").click();
  assert.deepEqual(await api("exportSettings"), before);
  const broken = structuredClone(bundle);
  broken.libraries.at(-1).entries[400].name = "";
  await assert.rejects(api("importLibraries", { file: broken }));
  assert.deepEqual(await api("exportSettings"), before);
  await ui.locator("#importMenuButton").click();
  await upload(button, bundle);
  await ui.locator("#allParts").check();
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog .transfer-summary").waitFor();
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  const restored = await api("exportLibraries");
  assert.deepEqual(
    restored.libraries.map((lib) => lib.id),
    ids,
  );
  await ui.locator("[data-tab=prefs]").click();
  await ui.locator("[data-action=undoImport]").click();
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  await ui.locator("[data-tab=libs]").click();
  assert.deepEqual(await api("exportSettings"), before);
  console.log(
    "Whole library archive, validation, cancellation and rollback OK",
  );
  await api("remove", { lib: { id } });
  console.log(
    "Single library export, merge, cancellation, restore and reimport OK",
  );
}

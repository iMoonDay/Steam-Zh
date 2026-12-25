import { unzipSync, zipSync, strFromU8 } from "fflate";
import { chromium } from "playwright";
import { pick } from "./picker.js";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const path = resolve("extension");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
context.setDefaultTimeout(8000);
const worker =
  context.serviceWorkers()[0] || (await context.waitForEvent("serviceworker"));
const ui = await context.newPage();
ui.on("pageerror", (e) => console.error(e));
const api = async (type, args = {}) => {
  const r = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
    type,
    ...args,
  });
  if (r.error) throw Error(r.error);
  return r.data;
};
const read = () =>
  ui.evaluate(async () => {
    const { fullSnapshot } = await import("./background/db.js");
    return JSON.parse(JSON.stringify(await fullSnapshot()));
  });
try {
  await ui.goto(new URL("options.html", worker.url()).href);
  await api("set", { key: "offline", value: true });
  await api("set", { key: "retranslatePrompt", value: "重译时保留特殊符号" });
  await api("query", {
    items: [{ id: "220", original: "Half-Life 2" }],
    page: "library",
  });
  await api("edit", { id: "220", action: "manual", name: "半条命 2" });
  await api("batch", { ids: ["220"], action: "lock" });
  const item = {kind:"achievement.name",appId:"220",original:"First Blood"};
  await api("textEdit",{items:[item],translation:"第一滴血",locked:true});
  await api("organize", {
    id: "220",
    value: { aliases: ["别名"], sortName: "HL2" },
  });
  await api("save", {
    lib: {
      name: "测试词典",
      platform: "local",
      enabled: true,
      names: { 220: "其他译名" },
    },
  });
  await ui.evaluate(async () => {
    const { write } = await import("./background/db.js");
    await write(() => ({
      credentials: { demo: "fixture-token", sample: { key: "fixture-key" } },
      jobs: { fill: { ids: ["220"], offset: 0, log: [], paused: false } },
      heyboxCache: { 220: { name: "缓存", until: 123 } },
    }));
  });
  const original = await read();
  assert.ok(
    Object.keys(original.history).length &&
      Object.keys(original.backups).length,
  );
  await ui.reload();
  await ui.locator('[data-tab="prefs"]').click();
  await ui.evaluate(() => {
    window.showSaveFilePicker = async ({ suggestedName }) => {
      if (
        !navigator.userActivation.isActive ||
        !(
          suggestedName.endsWith(".steamzh") ||
          suggestedName.endsWith(".json") ||
          suggestedName.endsWith(".enc")
        )
      )
        throw Error("Invalid save");
      return {
        createWritable: async () => ({
          write: async (blob) => {
            window.saved = blob;
          },
          close: async () => {},
        }),
      };
    };
  });
  const readFile = async () =>
    Buffer.from(
      await ui.evaluate(async () =>
        Array.from(new Uint8Array(await saved.arrayBuffer())),
      ),
    );
  const password = "测试-password-42";
  const hint = "第一次旅行 <b>地点</b> & 年份";
  const hintInput = ui.locator("dialog [name=passwordHint]");
  const submit = ui.locator("dialog .primary");
  const field = ui.locator("dialog [name=password]");
  await ui.locator('[data-action="saveBackup"]').click();
  assert.ok(await submit.isDisabled());
  await ui.locator("#allParts").check();
  assert.ok(await submit.isDisabled());
  await ui.locator("[name=mode][value=encrypted]").check();
  await field.fill(password);
  await ui.locator("[name=repeat]").fill("mismatch");
  await submit.click();
  await ui.locator("#feedback").filter({ hasText: "不一致" }).waitFor();
  await ui.locator("[name=repeat]").fill(password);
  await hintInput.fill(password);
  await submit.click();
  await ui
    .locator("#feedback")
    .filter({ hasText: "不能包含完整密码" })
    .waitFor();
  await hintInput.fill("  " + hint + "  ");
  await submit.click();
  await ui.locator("#notice").filter({ hasText: "已导出备份" }).waitFor();
  const buffer = Buffer.from(
    await ui.evaluate(async () =>
      Array.from(new Uint8Array(await saved.arrayBuffer())),
    ),
  );
  const files = unzipSync(buffer);
  assert.equal(
    JSON.parse(strFromU8(files["manifest.json"])).databaseVersion,
    16,
  );
  assert.deepEqual(Object.keys(files).sort(), [
    "backups.json",
    "credentials.enc",
    "games.json",
    "libraries.json",
    "manifest.json",
    "settings.json",
    "texts.json",
  ]);
  assert.ok(!buffer.includes("fixture-token"));
  assert.equal(
    JSON.parse(strFromU8(files["manifest.json"])).passwordHint,
    hint,
  );
  assert.ok(!buffer.includes(password));
  const standaloneFiles = [];
  for (const part of [
    "settings",
    "texts",
    "games",
    "backups",
    "libraries",
    "credentials",
  ]) {
    await ui.locator('[data-action="saveBackup"]').click();
    await ui.locator("[name=output][value=single]").check();
    await ui.locator("[data-part][name=" + part + "]").check();
    if (part === "credentials") {
      await ui.locator("[name=mode][value=encrypted]").check();
      await field.fill(password);
      await ui.locator("[name=repeat]").fill(password);
      await hintInput.fill(hint);
    }
    await submit.click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
    const body = await ui.evaluate(() => saved);
    const name = part + (part === "credentials" ? ".enc" : ".json");
    const data = JSON.parse(body);
    if (part === "credentials") {
      assert.equal(data.passwordHint, hint);
      assert.ok(!body.includes("fixture-token"));
    } else {
      const packed = JSON.parse(strFromU8(files[name]));
      delete data.updated_at;
      delete packed.updated_at;
      assert.deepEqual(data, packed);
    }
    standaloneFiles.push({
      name,
      mimeType: "application/octet-stream",
      buffer: Buffer.from(body),
    });
  }
  await api("deleteGames", { ids: ["220"] });
  await api("textEdit",{items:[item],translation:"另一译文"});
  await api("edit", { id: "400", action: "manual", name: "恢复后消失" });
  const changed = await read();
  const gameLogs = async () => (await api("queryLogs", { appId: "400" })).rows;
  const priorLogs = await gameLogs();
  await ui.setViewportSize({ width: 390, height: 844 });
  const open = async (bytes = buffer, all = true) => {
    const chosen = ui.waitForEvent("filechooser");
    await ui.locator('[data-action="loadBackup"]').click();
    await (
      await chosen
    ).setFiles({
      name: "data.steamzh",
      mimeType: "application/octet-stream",
      buffer: bytes,
    });
    if (all) {
      await ui.locator("#allParts").waitFor();
      assert.ok(await submit.isDisabled());
      await ui.locator("#allParts").check();
      for (const mode of await ui.locator(".part-row .picker").all())
        await pick(mode, "replace");
    }
  };
  const preview = async () => {
    await field.fill(password);
    await submit.click();
    await ui.getByText("确认导入数据").waitFor();
    assert.ok(
      await ui
        .locator("dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
  };
  const cancel = async () => ui.locator("dialog .cancel").click();
  await open(Buffer.from('{"format":"steam-zh-full"}'), false);
  await ui.locator("#notice").filter({ hasText: "损坏" }).waitFor();
  await open();
  await ui.getByText("密码提示：" + hint, { exact: true }).waitFor();
  await field.fill("wrong-password");
  await submit.click();
  await ui.locator("dialog .bad").filter({ hasText: "密码错误" }).waitFor();
  await cancel();
  assert.deepEqual(await read(), changed);
  await open();
  await preview();
  await worker.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      IDBObjectStore.prototype.add = add;
      throw Error("测试写入中断");
    };
  });
  await submit.click();
  await ui.locator("#feedback").filter({ hasText: "测试写入中断" }).waitFor();
  assert.deepEqual(await read(), changed);
  assert.deepEqual(await gameLogs(), priorLogs);
  await submit.click();
  await ui.locator("#notice").filter({ hasText: "已恢复所选数据" }).waitFor();
  original.jobs.fill.paused = true;
  assert.deepEqual(await read(), original);
  await ui.locator("[data-action=undoImport]").click();
  await submit.click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  changed.jobs.fill.paused = true;
  assert.deepEqual(await read(), changed);
  const restoredLogs = await gameLogs();
  assert.ok(
    restoredLogs.some(
      (row) =>
        row.action === "恢复所选数据" &&
        row.fields.some((f) => f.before === "恢复后消失"),
    ),
  );
  assert.ok(
    restoredLogs.some(
      (row) =>
        row.action === "撤销上次导入" &&
        row.fields.some((f) => f.after === "恢复后消失"),
    ),
  );
  assert.deepEqual(restoredLogs.slice(-priorLogs.length), priorLogs);
  const selectFiles = async (files) => {
    const choose = ui.waitForEvent("filechooser");
    await ui.locator("[data-action=loadBackup]").click();
    await (await choose).setFiles(files);
  };
  await selectFiles([
    standaloneFiles[0],
    { ...standaloneFiles[0], name: "another.json" },
  ]);
  await ui.locator("#notice").filter({ hasText: "重复" }).waitFor();
  await selectFiles(standaloneFiles);
  await ui.locator("#allParts").check();
  for (const mode of await ui.locator(".part-row .picker").all())
    await pick(mode, "replace");
  await preview();
  await ui
    .locator("dialog")
    .screenshot({ path: "output/playwright/transfer-mobile.png" });
  await ui.setViewportSize({ width: 1280, height: 850 });
  await ui
    .locator("dialog")
    .screenshot({ path: "output/playwright/transfer-desktop.png" });
  await ui.setViewportSize({ width: 390, height: 844 });
  await submit.click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  assert.deepEqual(await read(), original);
  const state = await api("snapshot");
  assert.equal(state.rows[0].choice.name, "半条命 2");
  assert.equal(state.job.paused, true);
  for (const mode of ["none", "plain"]) {
    await ui.locator('[data-action="saveBackup"]').click();
    assert.equal(
      await ui.locator("#backupChoices [data-part]:checked").count(),
      0,
    );
    assert.ok(await submit.isDisabled());
    await ui.locator("#allParts").check();
    if (mode === "none")
      await ui.locator("[data-part][name=credentials]").uncheck();
    if (mode === "plain") {
      assert.ok(await submit.isDisabled());
      await ui.locator("[name=mode][value=plain]").check();
      await ui.locator("#backupChoices .bad").waitFor();
    }
    assert.ok(await field.isHidden());
    assert.ok(await hintInput.isHidden());
    await submit.click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
    const saved = await readFile();
    const entries = unzipSync(saved);
    assert.equal("credentials.json" in entries, mode === "plain");
    if (mode === "plain")
      assert.ok(
        strFromU8(entries["credentials.json"]).includes("fixture-token"),
      );
    assert.equal(
      JSON.parse(strFromU8(entries["manifest.json"])).passwordHint,
      undefined,
    );
    await open(saved);
    await submit.click();
    await ui.getByText("确认导入数据").waitFor();
    await submit.click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
    assert.deepEqual(await read(), original);
    if (mode === "none") {
      await open();
      await preview();
      await submit.click();
      await ui.locator("dialog").waitFor({ state: "hidden" });
    }
  }
  await ui.locator('[data-action="saveBackup"]').click();
  await ui.locator("#allParts").check();
  await ui.locator("[name=mode][value=encrypted]").check();
  assert.equal(await hintInput.inputValue(), "");
  await field.fill(password);
  await ui.locator("[name=repeat]").fill(password);
  await submit.click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  const noHint = await readFile();
  assert.equal(
    JSON.parse(strFromU8(unzipSync(noHint)["manifest.json"])).passwordHint,
    undefined,
  );
  await open(noHint);
  await field.waitFor();
  assert.equal(await ui.getByText(/密码提示/).count(), 0);
  await preview();
  await cancel();
  for (const value of ["", "bad-password"]) {
    await api("edit", { id: "400", action: "manual", name: "新增译名" });
    await open();
    await field.fill(value);
    await submit.click();
    await ui.locator("dialog .bad").filter({ hasText: "跳过凭据" }).waitFor();
    await submit.click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
    assert.deepEqual(await read(), original);
  }
  await api("edit", { id: "400", action: "manual", name: "保留这条" });
  await api("set", { key: "skip", value: true });
  const before = await read();
  await open(buffer, false);
  await ui.locator("[data-part][name=settings]").check();
  assert.ok(await field.isHidden());
  await submit.click();
  await ui.getByText("确认导入数据").waitFor();
  await submit.click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  assert.deepEqual(await read(), {
    ...before,
    settings: { ...before.settings, default: original.settings.default },
  });
  for (const key of [
    "games",
    "texts",
    "settings",
    "libraries",
    "backups",
    "credentials",
  ]) {
    await ui.locator('[data-action="saveBackup"]').click();
    await ui.locator(`[data-part][name=${key}]`).check();
    if (key === "credentials")
      await ui.locator("[name=mode][value=plain]").check();
    await submit.click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
    const single = await readFile();
    assert.deepEqual(
      Object.keys(unzipSync(single)).sort(),
      ["manifest.json", key + ".json"].sort(),
    );
    await open(single);
    assert.equal(await ui.locator("[data-part]").count(), 1);
    const now = await read();
    await submit.click();
    await ui.getByText("确认导入数据").waitFor();
    await submit.click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
    assert.deepEqual(await read(), now);
  }
  const corrupted = Buffer.from(
    zipSync({ ...files, "credentials.enc": new Uint8Array([1, 2, 3]) }),
  );
  await open(corrupted);
  await preview();
  await ui.locator("dialog .bad").filter({ hasText: "凭据损坏" }).waitFor();
  await cancel();
  const restoreOne = async (action, name, content) => {
    const picked = ui.waitForEvent("filechooser");
    await ui.locator(`[data-action="${action}"]`).click();
    await (
      await picked
    ).setFiles({
      name,
      mimeType: "application/json",
      buffer: Buffer.from(content),
    });
    await ui.locator("#allParts").check();
    await pick(ui.locator(".part-row .picker"), "replace");
    await submit.click();
    await ui.locator("dialog .transfer-summary").waitFor();
    assert.ok(
      await ui
        .locator("dialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    if (action === "importLibraries")
      assert.ok((await ui.locator("dialog meter").count()) >= 2);
    await submit.click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
  };
  const current = await read();
  await api("set", { key: "skip", value: true });
  await restoreOne("loadPrefs", "settings.json", files["settings.json"]);
  assert.equal((await api("snapshot")).prefs.skip, false);
  assert.deepEqual((await read()).rules, current.rules);
  await ui.locator('[data-tab="libs"]').click();
  const local = Object.values(original.libs).find(
    (lib) => lib.platform === "local",
  );
  await api("remove", { lib: { id: local.id } });
  await ui.locator("#importMenuButton").click();
  await restoreOne(
    "importLibraries",
    "libraries.json",
    files["libraries.json"],
  );
  assert.equal((await api("localNames", { id: local.id }))[220], "其他译名");
  await ui.locator('[data-tab="games"]').click();
  await restoreOne("import", "games.json", files["games.json"]);
  assert.deepEqual((await read()).games, original.games);
  assert.deepEqual((await read()).rules, original.rules);
  await ui.locator('[data-action="export"]').click();
  await pick(ui.locator("[name=scope]"), "games");
  await submit.click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  const standalone = await ui.evaluate(() => JSON.parse(saved));
  assert.deepEqual(
    standalone.records,
    JSON.parse(strFromU8(files["games.json"])).records,
  );
  assert.equal(standalone.概览.已锁定, 1);
  console.log(
    "Extracted settings, libraries, game records and standalone game export OK",
  );
  console.log(
    "Encrypted full restore, password, corruption, cancel, rollback, all stores and live state OK",
  );
} catch (error) {
  console.error(
    await ui
      .locator("dialog")
      .innerText({ timeout: 500 })
      .catch(() => ""),
  );
  throw error;
} finally {
  await context.close();
}

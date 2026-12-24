import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { pick } from "./picker.js";

const path = resolve("extension");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
context.setDefaultTimeout(7500);
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const ui = await context.newPage();
  const errors = [];
  ui.on("pageerror", (e) => errors.push(e.message));
  await ui.goto(new URL("options.html", worker.url()).href);
  const api = async (type, args = {}) => {
    const r = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
      type,
      ...args,
    });
    if (r.error) throw Error(r.error);
    return r.data;
  };
  const click = (key) =>
    ui
      .locator('#texts [data-action="' + key + '"]')
      .first()
      .click();
  const submit = async () => {
    await ui.locator("dialog .primary").click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
  };
  const edit = async (text, translation) =>
    api("textEdit", {
      items: [{ appId: "620", original: text, kind: "achievement.name" }],
      translation,
    });
  await api("set", { key: "schedule", value: "manual" });
  await edit("Shared", "共享");
  const file = await api("exportAchievements");
  const [shared] = Object.keys(file.entries);
  await api("achievementBatch", { ids: [shared], action: "delete" });
  await worker.evaluate((file) => {
    globalThis.remote = file;
    globalThis.version = 1;
    globalThis.writes = 0;
    globalThis.fetch = async (url, opts) => {
      const u = new URL(url);
      if (
        u.hostname !== "api.github.com" ||
        u.pathname !== "/repos/example/achievements/contents/achievements.json"
      )
        throw Error("unexpected target");
      if (opts.method === "GET")
        return Response.json({
          type: "file",
          sha: "sha" + version,
          encoding: "base64",
          content: btoa(
            String.fromCharCode(
              ...new TextEncoder().encode(JSON.stringify(remote)),
            ),
          ),
        });
      const data = JSON.parse(opts.body);
      if (data.sha !== "sha" + version)
        return new Response(null, { status: 409 });
      remote = JSON.parse(
        new TextDecoder().decode(
          Uint8Array.from(atob(data.content), (c) => c.charCodeAt(0)),
        ),
      );
      globalThis.writes++;
      return Response.json({ content: { sha: "sha" + ++globalThis.version } });
    };
  }, file);
  await ui.evaluate(() => {
    window.showSaveFilePicker = async () => ({
      createWritable: async () => ({
        write: async (value) => (window.saved = value),
        close: async () => {},
      }),
    });
  });
  await ui.locator("[data-tab=texts]").click();
  await click("achRepo");
  assert.equal(
    await ui.locator("dialog [name=content]").getAttribute("value"),
    "achievements",
  );
  assert.equal(
    await ui.locator("dialog [name=path]").inputValue(),
    "achievements.json",
  );
  await ui.locator("dialog [name=name]").fill("测试成就库");
  await ui.locator("dialog [name=repository]").fill("example/achievements");
  await pick(ui.locator("dialog [name=access]"), "auth_write");
  await ui.locator("dialog [name=token]").fill("fixture");
  await submit();
  const lib = (await api("snapshot")).libs.find(
    (l) => l.content === "achievements",
  );
  assert.ok(lib);
  const repo = async (op) => {
    await click("achRepo");
    await pick(ui.locator("dialog [name=target]"), op + ":" + lib.id);
    await ui.locator("dialog .primary").click();
  };
  await repo("sync");
  await ui.locator(".pull-row").waitFor();
  await submit();
  assert.equal((await api("textList")).rows[0].translation, "共享");
  assert.deepEqual((await api("export")).entries, {});
  assert.deepEqual(
    (await api("exportAchievements", { delta: true })).entries,
    {},
  );
  await ui.locator("#achievementList summary").first().click();
  await ui
    .locator("#achievementList details details summary")
    .first()
    .waitFor();
  await click("edit");
  await ui.locator("dialog [name=translation]").fill("本地修正");
  await submit();
  await edit("Extra", "其他");
  await repo("preview");
  await ui
    .locator("dialog .diff-row")
    .filter({ hasText: "本地修正" })
    .locator("input")
    .check();
  await submit();
  assert.equal(await worker.evaluate(() => writes), 1);
  assert.equal(
    await worker.evaluate((id) => remote.entries[id].translation, shared),
    "本地修正",
  );
  assert.equal(
    await worker.evaluate(() => Object.keys(remote.entries).length),
    1,
  );
  const preview = await api("preview", { id: lib.id });
  assert.equal(preview.rows.length, 1);
  await worker.evaluate(() => globalThis.version++);
  await assert.rejects(
    api("push", { id: lib.id, ...preview, selected: preview.rows }),
    /远端文件已变化/,
  );
  assert.equal(await worker.evaluate(() => writes), 1);
  await click("achExport");
  await pick(ui.locator("dialog [name=scope]"), "delta");
  await submit();
  const exported = await ui.evaluate(() => JSON.parse(saved));
  assert.equal(exported.format, "steam-zh-achievements");
  assert.equal(Object.keys(exported.entries).length, 2);
  assert.ok(!JSON.stringify(exported).includes("history"));
  await click("achBackup");
  await ui.locator("dialog [data-action=achRestore]").click();
  await ui.locator("dialog [name=backup]").first().waitFor();
  await ui.keyboard.press("Escape");
  await click("achBackup");
  assert.ok(await ui.locator("dialog input[name=texts]").isChecked());
  await submit();
  assert.ok(await ui.evaluate(() => saved instanceof Blob && saved.size > 0));
  await ui.locator("#allAchievementFields").check();
  await click("achLock");
  await ui.waitForFunction(async () =>
    (await chrome.runtime.sendMessage({ type: "textList" })).data.rows.every(
      (r) => r.locked,
    ),
  );
  await pick(ui.locator("#achievementFilter"), "locked");
  assert.equal((await api("textList")).rows.filter((r) => r.locked).length, 2);
  await click("achHistory");
  await ui.locator("dialog input[name=index]").first().check();
  await submit();
  assert.equal((await api("textList")).rows.filter((r) => r.locked).length, 1);
  const extra = Object.keys(exported.entries).find((id) => id !== shared);
  await api("achievementBatch", { ids: [extra], action: "delete" });
  await ui.locator("#backupFile").setInputFiles({
    name: "achievements.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(exported)),
  });
  await ui.locator("#modalTitle").filter({ hasText: "导入成就词典" }).waitFor();
  await submit();
  assert.equal((await api("textList")).rows.length, 2);
  const local = await api("importLibrary", { name: "本地成就", file });
  assert.equal(local.count, 1);
  const source = (await api("snapshot")).libs.find(
    (l) => l.name === "本地成就",
  );
  assert.equal(
    (await api("exportLibrary", { id: source.id })).format,
    file.format,
  );
  await api("save", { lib: { ...lib, autoPush: true } });
  await edit("Automatic", "自动补译");
  await worker.evaluate(() =>
    chrome.alarms.create("github-auto-push", {
      when: Date.now() + 120,
      periodInMinutes: 5,
    }),
  );
  await worker.evaluate(async () => {
    const deadline = Date.now() + 5000;
    while (writes < 2 && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 50));
  });
  await ui.waitForFunction(async () =>
    (await chrome.runtime.sendMessage({ type: "snapshot" })).data.libs.some(
      (l) => l.autoPushSha === "sha4",
    ),
  );
  assert.equal(await worker.evaluate(() => writes), 2);
  assert.equal(
    await worker.evaluate(() => Object.keys(remote.entries).length),
    2,
  );
  await pick(ui.locator("#achievementFilter"), "");
  await pick(ui.locator("#achievementSort"), "name");
  await click("achAdd");
  await ui.locator("dialog [name=appId]").fill("400");
  await pick(ui.locator("dialog [name=kind]"), "achievement.description");
  await ui.locator("dialog [name=original]").fill("Reach the exit");
  await ui.locator("dialog [name=translation]").fill("到达出口");
  await submit();
  await pick(ui.locator("#achievementSource"), "手动指定");
  const second = ui.locator('#achievementList > details[data-key="400"]');
  await second.locator("summary").first().click();
  await second.locator("details summary").first().waitFor();
  await second.locator("[data-field]").check();
  await click("achExportSelected");
  assert.equal(
    await ui.evaluate(
      () => Object.values(JSON.parse(saved).entries)[0].translation,
    ),
    "到达出口",
  );
  await click("achCancel");
  await pick(ui.locator("#achievementSource"), "");
  const sharedRow = ui
    .locator("#achievementList .achievement-field")
    .filter({ hasText: "Shared" });
  await sharedRow.waitFor({ state: "attached" });
  if (!(await sharedRow.isVisible()))
    await ui
      .locator('#achievementList [data-key="620"] details summary')
      .first()
      .click();
  await sharedRow.locator("[data-action=edit]").click();
  await pick(ui.locator("dialog [name=preferred]"), source.id);
  await ui.locator("dialog [name=locked]").uncheck();
  await submit();
  await sharedRow.getByText("本地成就", { exact: true }).waitFor();
  await ui.screenshot({ path: "output/playwright/achievement-sources.png" });
  const restored = await ui.evaluate(async () => {
    const { request } = await import("./options/backup-dialog.js");
    const parts = ["texts", "libraries", "games"];
    const file = await request("export", { parts, mode: "none" });
    const modes = { texts: "replace", libraries: "replace", games: "replace" };
    const info = await request("inspect", { file, parts, modes });
    await request("restore", { file, parts, modes, expected: info.diff });
    return info.diff.texts.incoming;
  });
  assert.equal(restored, 4);
  const recovered = (await api("textList")).rows.find((r) => r.id === shared);
  assert.equal(recovered.translation, "共享");
  assert.equal(recovered.source, "本地成就");
  assert.deepEqual((await api("export")).entries, {});
  await api("edit", { id: "620", action: "manual", name: "传送门2" });
  await ui.reload();
  await ui.locator("[data-tab=texts]").click();
  await ui.locator("#textQuery").fill("cs m2");
  await ui
    .locator("#achievementList summary")
    .filter({ hasText: "传送门2" })
    .first()
    .waitFor();
  await ui
    .locator('#achievementList > details[data-key="400"]')
    .waitFor({ state: "detached" });
  assert.equal(await ui.locator("#achievementList > details").count(), 1);
  assert.deepEqual(errors, []);
  console.log(
    "Achievement navigation, file exchange, backups, history, selective GitHub push, conflict and auto-push OK",
  );
} finally {
  await context.close();
}

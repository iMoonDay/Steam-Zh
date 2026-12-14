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
  const alarm = () =>
    worker.evaluate(() => chrome.alarms.get("github-auto-push"));
  const tick = () =>
    worker.evaluate(() =>
      chrome.alarms.create("github-auto-push", {
        when: Date.now() + 150,
        periodInMinutes: 5,
      }),
    );
  await worker.evaluate(() => {
    globalThis.version = 1;
    globalThis.writes = 0;
    globalThis.reads = 0;
    const updated_at = new Date().toISOString();
    globalThis.documentFile = {
      version: 1,
      updated_at,
      概览: { 译名: 1, 已锁定: 0 },
      entries: { 220: { name: "原译名", locked: false, updated_at } },
    };
    globalThis.fetch = async (url, opts) => {
      const u = new URL(url);
      if (u.hostname === "api.steampowered.com")
        return Response.json({ response: { store_items: [] } });
      if (
        u.hostname !== "api.github.com" ||
        u.pathname !== "/repos/example/names/contents/zh-Hans.json"
      )
        throw Error("unexpected target");
      if (opts.method === "GET") {
        reads++;
        if (u.searchParams.get("ref") !== "translations")
          throw Error("unexpected ref");
        return Response.json({
          type: "file",
          sha: "sha" + version,
          encoding: "base64",
          content: btoa(
            String.fromCharCode(
              ...new TextEncoder().encode(JSON.stringify(documentFile)),
            ),
          ),
        });
      }
      const data = JSON.parse(opts.body);
      if (data.branch !== "translations" || data.sha !== "sha" + version)
        return new Response(null, { status: 409 });
      globalThis.documentFile = JSON.parse(
        new TextDecoder().decode(
          Uint8Array.from(atob(data.content), (c) => c.charCodeAt(0)),
        ),
      );
      globalThis.writes++;
      return Response.json({ content: { sha: "sha" + ++globalThis.version } });
    };
  });
  await api("edit", { id: "400", action: "manual", name: "历史增量" });
  await api("set", { key: "schedule", value: "manual" });
  await ui.locator("[data-tab=libs]").click();
  await ui.locator("[data-action=add]").click();
  for (const [name, value] of Object.entries({
    name: "自动备份",
    repository: "example/names",
    branch: "translations",
    path: "zh-Hans.json",
  }))
    await ui.locator("input[name=" + name + "]").fill(value);
  const toggle = ui.locator("[name=autoPush]");
  assert.ok(await toggle.isHidden());
  await pick(ui.locator("[name=access]"), "auth_write");
  assert.ok(!(await toggle.isChecked()));
  await toggle.check();
  await ui.locator("input[name=token]").fill("test-only");
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  const lib = async () =>
    (await api("snapshot")).libs.find((l) => l.name === "自动备份");
  assert.equal((await lib()).autoPushSha, "sha1");
  assert.equal((await alarm()).periodInMinutes, 5);
  await api("edit", { id: "220", action: "manual", name: "新译名" });
  await api("edit", { id: "570", action: "manual", name: "新增" });
  await api("edit", { id: "571", action: "manual", name: "保留原名" });
  await api("edit", { id: "571", action: "original" });
  await tick();
  await worker.evaluate(async () => {
    const deadline = Date.now() + 5500;
    while (globalThis.writes === 0 && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 50));
  });
  assert.equal(await worker.evaluate(() => globalThis.reads), 2);
  const remote = await worker.evaluate(() => globalThis.documentFile);
  assert.equal(await worker.evaluate(() => globalThis.writes), 1);
  await ui.waitForFunction(async () => {
    const r = await chrome.runtime.sendMessage({ type: "snapshot" });
    return r.data.libs.some((l) => l.autoPushSha === "sha2");
  });
  assert.equal((await lib()).count, 2);
  assert.deepEqual(Object.keys(remote.entries), ["220", "570"]);
  assert.equal(remote.entries[220].name, "新译名");
  assert.equal(remote.概览.译名, 2);
  await tick();
  await ui.waitForTimeout(600);
  assert.equal(await worker.evaluate(() => writes), 1);
  assert.equal(await worker.evaluate(() => reads), 2);
  await api("set", { key: "offline", value: true });
  assert.equal(await alarm(), undefined);
  await api("edit", { id: "220", action: "manual", name: "离线改名" });
  await worker.evaluate(() => globalThis.version++);
  await api("set", { key: "offline", value: false });
  await tick();
  await ui.getByText(/自动推送已暂停/).waitFor();
  assert.equal(await worker.evaluate(() => writes), 1);
  await ui
    .locator("#libraries .line")
    .filter({ hasText: "自动备份" })
    .locator("[data-action=config]")
    .click();
  await toggle.uncheck();
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  assert.equal(await alarm(), undefined);
  assert.deepEqual(errors, []);
  console.log(
    "GitHub push opt-in, timer, incremental merge, no duplicates, offline and conflicts OK",
  );
} finally {
  await context.close();
}

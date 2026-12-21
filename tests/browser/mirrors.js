import assert from "node:assert/strict";
import { pick } from "./picker.js";
export async function testMirrors(ui, worker, api) {
  await worker.evaluate(() => {
    globalThis.mirrorLog = [];
    globalThis.primaryOnline = false;
    globalThis.fetch = async (url, opts) => {
      const mirror = url.startsWith("https://gitee.com/");
      mirrorLog.push([new URL(url).hostname, opts.method || "GET"]);
      if (!mirror && !primaryOnline) return new Response(null, { status: 503 });
      const updated_at = mirror ? "2026-02-01" : "2026-02-02";
      const data = {
        version: 1,
        updated_at,
        entries: {
          220: { updated_at, name: mirror ? "乙" : "丙", locked: false },
        },
      };
      if (!mirror) return Response.json(data);
      if (opts.headers.Authorization !== "token mirror-test")
        return new Response(null, { status: 403 });
      const content = btoa(
        Array.from(new TextEncoder().encode(JSON.stringify(data)), (b) =>
          String.fromCharCode(b),
        ).join(""),
      );
      return Response.json({
        type: "file",
        encoding: "base64",
        content,
        sha: "mirror-1",
      });
    };
  });
  await api("set", { key: "schedule", value: "manual" });
  await api("set", { key: "offline", value: false });
  await ui.setViewportSize({ width: 1180, height: 850 });
  await ui.reload();
  await ui.locator("[data-tab=libs]").click();
  await ui.locator("[data-action=add]").click();
  await ui.locator("[name=name]").fill("镜像测试库");
  await ui.locator("[name=repository]").fill("example/steam-zh");
  await ui.locator("#addMirror").click();
  await pick(ui.locator("[data-field=access]"), "auth_read");
  await ui.locator("[data-field=token]").fill("mirror-test");
  await ui.locator("[data-tool=test]").click();
  await ui.locator(".mirror small").filter({ hasText: "成功读取" }).waitFor();
  await ui.screenshot({ path: "output/playwright/mirrors.png" });
  await ui.setViewportSize({ width: 390, height: 844 });
  await ui.locator("dialog .primary").scrollIntoViewIfNeeded();
  await ui.screenshot({ path: "output/playwright/mirrors-mobile.png" });
  await ui.locator("#addMirror").click();
  await ui
    .locator(".mirror")
    .last()
    .locator("[data-field=repository]")
    .fill("other/steam-zh");
  await ui.locator(".mirror").last().locator("[data-tool=up]").click();
  assert.equal(
    await ui
      .locator(".mirror")
      .first()
      .locator("[data-field=repository]")
      .inputValue(),
    "other/steam-zh",
  );
  await ui.locator(".mirror").first().locator("[data-tool=down]").click();
  await ui.locator("dialog .primary").click();
  const row = ui.locator("#libraries .line").filter({ hasText: "镜像测试库" });
  await row.locator("[data-action=sync]").click();
  await ui
    .locator("dialog")
    .getByText(/读取来源：镜像 1/)
    .waitFor();
  await ui.locator("dialog .primary").click();
  await row.locator("details summary").click();
  await row.getByText(/最近读取镜像 1/).waitFor();
  const snapshot = async () =>
    (await api("snapshot")).libs.find((l) => l.name === "镜像测试库");
  const first = await snapshot();
  assert.deepEqual(
    first.mirrors.map((m) => m.repository),
    ["example/steam-zh", "other/steam-zh"],
  );
  assert.equal(first.activeSource, first.mirrors[0].sourceId);
  const settings = await api("exportSettings");
  assert.doesNotMatch(JSON.stringify([settings, first]), /mirror-test/);
  assert.equal(
    settings.subscriptions.find((l) => l.name === first.name).mirrors.length,
    2,
  );
  await worker.evaluate(() => (globalThis.primaryOnline = true));
  await api("sync", { id: first.id });
  assert.equal((await snapshot()).activeSource, first.sourceId);
  await worker.evaluate(() => (globalThis.primaryOnline = false));
  await assert.rejects(api("sync", { id: first.id }), /早于/);
  assert.equal((await snapshot()).activeSource, first.sourceId);
  await api("set", { key: "offline", value: true });
  console.log(
    "Mirror editor, authenticated fallback, primary recovery and stale rejection OK",
  );
}

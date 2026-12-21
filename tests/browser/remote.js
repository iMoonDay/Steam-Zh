import assert from "node:assert/strict";
import { pick } from "./picker.js";

export async function testRemote(ui, worker, api) {
  await worker.evaluate(() => {
    const updated_at = new Date().toISOString();
    const file = {
      version: 1,
      updated_at,
      entries: {
        220: { name: "旧名称", updated_at, locked: false, aliases: ["HL2"] },
      },
    };
    globalThis.repos = {
      github: structuredClone(file),
      gitee: structuredClone(file),
    };
    globalThis.version = 1;
    globalThis.writes = 0;
    globalThis.rejectPut = false;
    const encode = (file) =>
      btoa(
        Array.from(new TextEncoder().encode(JSON.stringify(file)), (x) =>
          String.fromCharCode(x),
        ).join(""),
      );
    globalThis.fetch = async (url, opts) => {
      const u = new URL(url);
      const key = u.hostname === "api.github.com" ? "github" : "gitee";
      const auth = key === "github" ? "Bearer test-github" : "token test-gitee";
      const prefix = key === "github" ? "" : "/api/v5";
      if (
        u.pathname !== prefix + "/repos/example/data/contents/names.json" ||
        opts.headers.Authorization !== auth ||
        opts.redirect !== "error" ||
        url.includes("test-")
      )
        return new Response(null, { status: 403 });
      if (opts.method === "GET" && u.searchParams.get("ref") === "main")
        return Response.json({
          type: "file",
          sha: "file-" + version,
          encoding: "base64",
          content: encode(repos[key]),
        });
      const body = JSON.parse(opts.body);
      if (
        opts.method !== "PUT" ||
        body.sha !== "file-" + version ||
        body.branch !== "main" ||
        rejectPut
      )
        return new Response(null, { status: 409 });
      repos[key] = JSON.parse(
        new TextDecoder().decode(
          Uint8Array.from(atob(body.content), (c) => c.charCodeAt(0)),
        ),
      );
      writes++;
      version++;
      return Response.json({ content: { sha: "file-" + version } });
    };
  });
  await api("set", { key: "offline", value: false });
  await api("edit", { id: "220", action: "manual", name: "半条命 2" });
  await api("edit", { id: "999", action: "manual", name: "未选译名" });
  const lib = {
    platform: "gitee",
    name: "码云测试",
    enabled: true,
    priority: 90,
    repository: "example/data",
    branch: "main",
    path: "names.json",
    token: "test-gitee",
    access: "auth_read",
  };
  const remote = await api("save", { lib });
  await api("sync", remote);
  const snapshotName = async () =>
    (await api("exportLibraries")).libraries.find((l) => l.id === remote.id)
      .entries[220].name;
  await api("set", { key: "offline", value: true });
  await api("save", { lib: { ...lib, ...remote, path: "missing.json" } });
  assert.equal(await snapshotName(), "旧名称");
  await api("set", { key: "offline", value: false });
  await assert.rejects(api("sync", remote));
  assert.equal(await snapshotName(), "旧名称");
  await api("save", { lib: { ...lib, ...remote } });
  await api("sync", remote);
  const pushable = async (id) =>
    (await api("snapshot")).rows.find((r) => r.id === id).pushable;
  assert.equal(await pushable("220"), false);
  await assert.rejects(api("preview", remote), /授权读写/);
  await assert.rejects(api("push", remote), /授权读写/);
  await assert.rejects(
    api("test", { lib: { ...lib, ...remote, platform: "github", token: "" } }),
    /Token/,
  );
  await api("save", {
    lib: { ...lib, ...remote, access: "auth_write", token: "" },
  });
  const before = await api("preview", remote);
  assert.equal(await pushable("220"), true);
  const payload = {
    ...remote,
    sha: before.sha,
    revision: before.revision,
    selected: [before.rows.find((r) => r.id === "220")],
  };
  await worker.evaluate(() => globalThis.version++);
  await assert.rejects(api("push", payload), /远端文件已变化/);
  const again = await api("preview", remote);
  payload.sha = again.sha;
  await worker.evaluate(() => (globalThis.rejectPut = true));
  await assert.rejects(api("push", payload), /冲突/);
  assert.equal(await worker.evaluate(() => writes), 0);
  await worker.evaluate(() => (globalThis.rejectPut = false));
  await api("push", payload);
  assert.equal(await pushable("220"), false);
  assert.equal(await pushable("999"), true);
  assert.equal(
    (await api("preview", remote)).rows.some((r) => r.id === "220"),
    false,
  );
  await ui.reload();
  await ui.locator("#rows tr").first().waitFor();
  await ui.locator("#moreFilters").click();
  await pick(ui.locator("#special"), "pushable");
  await ui.locator("#moreFilters").click();
  await ui.locator("#keyword").fill("999");
  assert.ok(await ui.locator('[data-row="999"]').isVisible());
  await ui.locator("#keyword").fill("220");
  assert.equal(await ui.locator('[data-row="220"]').count(), 0);
  await ui.locator("#moreFilters").click();
  await pick(ui.locator("#special"), "");
  await ui.locator("#moreFilters").click();
  await ui.locator("#keyword").fill("");
  await ui.locator("[data-tab=libs]").click();
  await ui.locator("[data-action=add]").click();
  await ui.locator("input[name=name]").fill("个人译名");
  await ui.locator("input[name=repository]").fill("example/data");
  await pick(ui.locator("[name=access]"), "auth_write");
  await ui.locator("input[name=token]").fill("test-github");
  await ui.locator("[data-action=test]").click();
  await ui.getByText(/成功读取/).waitFor();
  await ui.locator("dialog .primary").click();
  const row = ui.locator("#libraries .line").filter({ hasText: "个人译名" });
  await row.locator("[data-library-more]").click();
  await ui.locator("#libraryMenu [data-action=preview]").click();
  assert.equal(await pushable("220"), true);
  const submit = ui.locator("dialog .primary");
  assert.equal(await submit.isDisabled(), true);
  const all = ui.locator("dialog").getByRole("checkbox", { name: /^全选/ });
  const boxes = ui.locator("dialog [name=change]");
  const total = await boxes.count();
  assert.ok(total >= 2);
  await all.check();
  assert.equal(await ui.locator("dialog [name=change]:checked").count(), total);
  assert.equal(await submit.textContent(), `确认推送（${total}）`);
  await all.uncheck();
  assert.equal(await ui.locator("dialog [name=change]:checked").count(), 0);
  assert.equal(await submit.isDisabled(), true);
  await ui
    .getByLabel("选择 220", { exact: true })
    .filter({ visible: true })
    .last()
    .check();
  assert.ok(await all.evaluate((box) => box.indeterminate));
  assert.equal(await submit.textContent(), "确认推送（1）");
  await ui.screenshot({ path: "output/playwright/push.png" });
  await ui.setViewportSize({ width: 390, height: 844 });
  await ui.screenshot({ path: "output/playwright/push-mobile.png" });
  await submit.click();
  await ui.getByText("已推送 1 条译名").waitFor();
  assert.equal(await pushable("220"), false);
  const result = await worker.evaluate(() => ({ repos, writes }));
  assert.equal(result.writes, 2);
  for (const file of Object.values(result.repos)) {
    assert.equal(file.entries[220].name, "半条命 2");
    assert.equal(file.entries[220].locked, false);
    assert.deepEqual(file.entries[220].aliases, ["HL2"]);
    assert.equal(file.entries[999], undefined);
  }
  for (const type of ["snapshot", "export"])
    assert.doesNotMatch(
      JSON.stringify(await api(type)),
      /test-github|test-gitee/,
    );
  console.log(
    "Authenticated reads, conditional writes, conflicts and selective push UI OK",
  );
}

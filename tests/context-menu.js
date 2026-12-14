import assert from "node:assert/strict";

// Read button positions inside the closed shadow root, then use real pointer events.
async function clickControl(session, page, selector) {
  const { root } = await session.send("DOM.getDocument", {
    depth: -1,
    pierce: true,
  });
  const host = root.children
    .find((n) => n.nodeName === "HTML")
    .children.find((n) =>
      n.shadowRoots?.some((s) => s.shadowRootType === "closed"),
    );
  assert.ok(host, "no context menu");
  const { nodeId } = await session.send("DOM.querySelector", {
    nodeId: host.shadowRoots[0].nodeId,
    selector,
  });
  const { model } = await session.send("DOM.getBoxModel", { nodeId });
  const [x, y, , , right, bottom] = model.content;
  await page.mouse.click((x + right) / 2, (y + bottom) / 2);
}

export async function testContextMenu(page, worker, api) {
  const session = await page.context().newCDPSession(page);
  const click = (selector) => clickControl(session, page, selector);
  const first = page.locator("span").first();
  const saved = async () =>
    (await api("snapshot")).rows.find((r) => r.id === "220").choice?.name;
  const edit = async (name) => {
    await first.click({ button: "right" });
    await click("#edit");
    await page.keyboard.press("Control+a");
    await page.keyboard.insertText(name);
  };
  const rules = [{ find: "[®™]", replace: "", regex: true }];
  await api("set", { key: "replacements", value: rules });
  await page.waitForFunction(
    () => document.querySelector("span").textContent === "半条命2",
  );
  await api("edit", { id: "220", action: "manual", name: "半条命®2™" });
  await api("set", { key: "replacements", value: [] });
  await page.waitForFunction(
    () => document.querySelector("span").textContent === "半条命®2™",
  );
  await api("set", { key: "replacements", value: rules });
  await page.waitForFunction(
    () => document.querySelector("span").textContent === "半条命2",
  );
  assert.equal((await api("export")).entries[220].name, "半条命®2™");
  await api("set", { key: "replacements", value: [] });
  await page.waitForFunction(
    () => document.querySelector("span").textContent === "半条命®2™",
  );
  await api("save", {
    lib: { id: "manual", platform: "local", enabled: true, names: {} },
  });
  await page.waitForFunction(
    () => document.querySelector("span").textContent === "半条命2",
  );
  // The Steam desktop can run outside the worker's list of browser tabs.
  await worker.evaluate(() => {
    globalThis.savedQuery = chrome.tabs.query;
    chrome.tabs.query = async () => [];
  });
  try {
    const panelCount = () => page.locator("html > div").count();
    await first.hover();
    assert.equal(await panelCount(), 0);
    await page.evaluate(() => {
      window.nativeMenus = 0;
      document.addEventListener("contextmenu", (event) => {
        window.nativeMenus++;
        event.preventDefault();
      });
    });
    await first.click({ button: "right", modifiers: ["Shift"] });
    assert.equal(await panelCount(), 0);
    assert.equal(await page.evaluate(() => window.nativeMenus), 1);
    await first.click({ button: "right" });
    assert.equal(await panelCount(), 1);
    assert.equal(await page.evaluate(() => window.nativeMenus), 1);
    await page.screenshot({ path: "output/playwright/context-menu.png" });
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    assert.ok(nodes.some((node) => node.name?.value === "Half-Life 2"));
    assert.ok(nodes.some((node) => node.name?.value === "AppID 220"));
    assert.deepEqual(
      nodes
        .filter((node) => node.role?.value === "menuitem")
        .map((node) => node.name.value),
      ["编辑", "汉化", "管理中心"],
    );
    await page.keyboard.press("ArrowRight");
    const focused = (
      await session.send("Accessibility.getFullAXTree")
    ).nodes.find(
      (node) =>
        node.role?.value === "menuitem" &&
        node.properties.some(
          (prop) => prop.name === "focused" && prop.value.value,
        ),
    );
    assert.equal(focused?.name.value, "管理中心");
    await page.keyboard.press("Escape");
    for (const selector of ["#clearManualName", "#clearInEditor"]) {
      await edit("待清除");
      await click("button[type=submit]");
      await page.waitForFunction(
        () => document.querySelector("span").textContent === "待清除",
      );
      await first.click({ button: "right" });
      if (selector === "#clearInEditor") await click("#edit");
      await click(selector);
      await page.waitForFunction(
        () => document.querySelector("span").textContent === "半条命2",
      );
      assert.equal((await api("localNames", { id: "manual" }))[220], undefined);
    }
    await edit("右键测试");
    await click("button[type=submit]");
    await page.waitForFunction(
      () => document.querySelector("span").textContent === "右键测试",
      null,
      { timeout: 1500 },
    );
    assert.equal(await saved(), "右键测试");
    await edit("重绘后保存");
    await page.evaluate(() => {
      const name = document.querySelector("span");
      const next = name.cloneNode();
      next.textContent = "Half-Life 2";
      name.replaceWith(next);
    });
    await page.waitForFunction(
      () => document.querySelector("span").textContent === "右键测试",
    );
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () => document.querySelector("span").textContent === "重绘后保存",
    );
    assert.equal(await saved(), "重绘后保存");
    await edit("不应写入其他游戏");
    await page.evaluate(() => {
      document.querySelector("img").src = "/assets/400/abcdef.jpg?c=3";
      document.querySelector("span").textContent = "Portal";
    });
    await page.waitForFunction(
      () => document.querySelector("span").textContent === "传送门",
    );
    await click("button[type=submit]");
    await click("#close");
    assert.equal(await saved(), "重绘后保存");
    const portal = (await api("snapshot")).rows.find((r) => r.id === "400");
    assert.equal(portal.mode, "auto");
    assert.equal(portal.choice.name, "传送门");
    console.log("Three-item menu, native bypass, redraw and Enter save OK");
  } finally {
    await worker.evaluate(() => {
      chrome.tabs.query = globalThis.savedQuery;
      delete globalThis.savedQuery;
    });
    await session.detach();
  }
}

export async function testStoreMenu(page, worker, ui) {
  const session = await page.context().newCDPSession(page);
  const title = page.locator("#appHubAppName");
  await worker.evaluate(() => {
    globalThis.savedOpen = chrome.runtime.openOptionsPage;
    globalThis.openedOptions = new Promise((resolve) => {
      chrome.runtime.openOptionsPage = async () => resolve(true);
    });
  });
  try {
    await page.goto("https://store.steampowered.com/app/99901/");
    await ui.waitForFunction(async () =>
      (await chrome.runtime.sendMessage({ type: "snapshot" })).data.rows.some(
        (row) => row.id === "99901" && row.status === "missing",
      ),
    );
    await worker.evaluate(() => (globalThis.mode = "good"));
    await title.click({ button: "right" });
    await clickControl(session, page, "#fill");
    await page.getByText("在线名称（Half-Life 2）").waitFor();
    await title.click({ button: "right" });
    await clickControl(session, page, "#open");
    assert.ok(
      await worker.evaluate(() =>
        Promise.race([
          globalThis.openedOptions,
          new Promise((resolve) => setTimeout(() => resolve(false), 2000)),
        ]),
      ),
    );
    console.log("Store menu translation and management center OK");
  } finally {
    await worker.evaluate(() => {
      chrome.runtime.openOptionsPage = globalThis.savedOpen;
      delete globalThis.savedOpen;
      delete globalThis.openedOptions;
    });
    await session.detach();
  }
}

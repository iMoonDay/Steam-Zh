import assert from "node:assert/strict";

// Read button positions inside the closed shadow root, then use real pointer events.
export async function clickControl(session, page, selector, button = "left") {
  for (let attempt = 0; attempt < 60; attempt++) {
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
    if (nodeId) {
      try {
        const { model } = await session.send("DOM.getBoxModel", { nodeId });
        const [x, y, , , right, bottom] = model.content;
        await page.mouse.click((x + right) / 2, (y + bottom) / 2, { button });
        return;
      } catch (error) {
        if (!error.message.includes("Could not find node")) throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`control not available: ${selector}`);
}

async function visibleControl(session, selector) {
  const { root } = await session.send("DOM.getDocument", {
    depth: -1,
    pierce: true,
  });
  const host = root.children
    .find((n) => n.nodeName === "HTML")
    .children.find((n) =>
      n.shadowRoots?.some((s) => s.shadowRootType === "closed"),
    );
  const { nodeId } = await session.send("DOM.querySelector", {
    nodeId: host.shadowRoots[0].nodeId,
    selector,
  });
  if (!nodeId) return false;
  try {
    await session.send("DOM.getBoxModel", { nodeId });
    return true;
  } catch (error) {
    if (
      error.message.includes("Could not find node") ||
      error.message.includes("Could not compute box model")
    )
      return false;
    throw error;
  }
}

async function valueControl(session, selector) {
  const { root } = await session.send("DOM.getDocument", {
    depth: -1,
    pierce: true,
  });
  const host = root.children
    .find((n) => n.nodeName === "HTML")
    .children.find((n) =>
      n.shadowRoots?.some((s) => s.shadowRootType === "closed"),
    );
  const { nodeId } = await session.send("DOM.querySelector", {
    nodeId: host.shadowRoots[0].nodeId,
    selector,
  });
  const { object } = await session.send("DOM.resolveNode", { nodeId });
  const { result } = await session.send("Runtime.callFunctionOn", {
    objectId: object.objectId,
    functionDeclaration: "function () { return this.value; }",
    returnByValue: true,
  });
  return result.value;
}

async function clickOutsideMenu(session, page, button) {
  const { root } = await session.send("DOM.getDocument", {
    depth: -1,
    pierce: true,
  });
  const host = root.children
    .find((n) => n.nodeName === "HTML")
    .children.find((n) =>
      n.shadowRoots?.some((s) => s.shadowRootType === "closed"),
    );
  const getBox = async (selector) => {
    const { nodeId } = await session.send("DOM.querySelector", {
      nodeId: host.shadowRoots[0].nodeId,
      selector,
    });
    const { model } = await session.send("DOM.getBoxModel", { nodeId });
    const points = model.content;
    return {
      left: Math.min(points[0], points[2], points[4], points[6]),
      top: Math.min(points[1], points[3], points[5], points[7]),
      right: Math.max(points[0], points[2], points[4], points[6]),
      bottom: Math.max(points[1], points[3], points[5], points[7]),
    };
  };
  const backdrop = await getBox("#backdrop");
  const menu = await getBox("#gameMenu");
  const corners = [
    [backdrop.left + 5, backdrop.top + 5],
    [backdrop.right - 5, backdrop.top + 5],
    [backdrop.left + 5, backdrop.bottom - 5],
    [backdrop.right - 5, backdrop.bottom - 5],
  ];
  const [x, y] = corners.find(
    ([x, y]) =>
      x < menu.left || x > menu.right || y < menu.top || y > menu.bottom,
  );
  await page.mouse.click(x, y, { button });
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
    assert.equal(await visibleControl(session, "#backdrop"), true);
    assert.equal(await visibleControl(session, "form"), false);
    assert.equal(await page.evaluate(() => window.nativeMenus), 1);
    await clickOutsideMenu(session, page, "right");
    assert.equal(await visibleControl(session, "#backdrop"), false);
    assert.equal(await page.evaluate(() => window.nativeMenus), 2);
    await first.click({ button: "right" });
    await clickOutsideMenu(session, page, "middle");
    assert.equal(await visibleControl(session, "#backdrop"), false);
    await first.click({ button: "right" });
    await page.screenshot({ path: "output/playwright/context-menu.png" });
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    assert.ok(nodes.some((node) => node.name?.value === "Half-Life 2"));
    assert.ok(nodes.some((node) => node.name?.value === "AppID 220"));
    assert.deepEqual(
      nodes
        .filter((node) => node.role?.value === "menuitem")
        .map((node) => node.name.value),
      ["编辑", "汉化", "拉取成就", "管理中心"],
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
    assert.equal(await visibleControl(session, "#backdrop"), false);
    await edit("待清除");
    await click("button[type=submit]");
    await page.waitForFunction(
      () => document.querySelector("span").textContent === "待清除",
    );
    await first.click({ button: "right" });
    await click("#edit");
    assert.equal(await visibleControl(session, "#clearInEditor"), true);
    await click("#clearInEditor");
    assert.equal(
      await valueControl(session, '[aria-label="手动翻译"]'),
      "Half-Life 2",
    );
    assert.equal(await page.locator("span").first().textContent(), "待清除");
    assert.equal(await visibleControl(session, "#clearInEditor"), false);
    await click("button[type=submit]");
    await page.waitForFunction(
      () => document.querySelector("span").textContent === "半条命2",
    );
    assert.equal((await api("localNames", { id: "manual" }))[220], undefined);

    await edit("未保存译名");
    assert.equal(await visibleControl(session, "#clearInEditor"), true);
    await click("#clearInEditor");
    assert.equal(
      await valueControl(session, '[aria-label="手动翻译"]'),
      "Half-Life 2",
    );
    assert.equal(await page.locator("span").first().textContent(), "半条命2");
    await click("button[type=submit]");
    await page.waitForFunction(
      () => document.querySelector("span").textContent === "半条命2",
    );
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
    console.log("Game name and achievement menu, native bypass, redraw and Enter save OK");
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
    const original = await ui.evaluate(() =>
      chrome.runtime.sendMessage({
        type: "batch",
        action: "original",
        ids: ["99901"],
      }),
    );
    assert.equal(original.error, undefined);
    await title.click({ button: "right" });
    await clickControl(session, page, "#fill");
    assert.ok(await visibleControl(session, "#gameMenu"));
    assert.ok(await visibleControl(session, "#namesPopup"));
    await clickControl(session, page, "#refreshNames");
    await ui.waitForFunction(async () => {
      const result = await chrome.runtime.sendMessage({ type: "snapshot" });
      return result.data.rows
        .find((row) => row.id === "99901")
        ?.candidates.some((candidate) => candidate.name === "在线名称");
    });
    assert.equal(
      await ui.evaluate(
        async () =>
          (
            await chrome.runtime.sendMessage({ type: "snapshot" })
          ).data.rows.find((row) => row.id === "99901").mode,
      ),
      "original",
    );
    await clickControl(session, page, "#names button:first-of-type");
    await ui.waitForFunction(async () => {
      const result = await chrome.runtime.sendMessage({ type: "snapshot" });
      return (
        result.data.rows.find((row) => row.id === "99901")?.choice?.name ===
        "在线名称"
      );
    });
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

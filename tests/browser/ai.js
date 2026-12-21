import assert from "node:assert/strict";
import { defaultAiPrompt } from "../../extension/shared/model.js";
import { pick } from "./picker.js";

async function testConcurrentBatches(worker, api, ids) {
  const waitFor = async (condition) => {
    const end = Date.now() + 10000;
    while (Date.now() < end) {
      if (await condition()) return;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    throw Error("Timed out waiting for concurrent AI batches");
  };
  await worker.evaluate(() => {
    globalThis.gates = [];
    globalThis.normalFetch = fetch;
    globalThis.fetch = async (url, opts) => {
      if (url.endsWith("/chat/completions"))
        await new Promise((release) => gates.push(release));
      return normalFetch(url, opts);
    };
  });
  const count = () => worker.evaluate(() => gates.length);
  const release = (index) => worker.evaluate((i) => gates[i](), index);
  const job = async () => (await api("snapshot")).job;
  try {
    await api("fillAll", { action: "compare", ids });
    await waitFor(async () => (await count()) === 3);
    assert.equal((await job()).current.length, 6);
    await release(1);
    await waitFor(async () => (await count()) === 4);
    assert.equal((await job()).done, 2);
    await api("fillAll", { action: "pause" });
    for (const index of [3, 2, 0]) await release(index);
    await waitFor(async () => !(await job()).draining);
    assert.equal((await job()).done, 8);
    assert.equal(await count(), 4);
    await api("set", { key: "aiConcurrency", value: 1 });
    await api("fillAll", { action: "resume" });
    await waitFor(async () => (await count()) === 5);
    assert.equal((await job()).current.length, 2);
    await release(4);
    await waitFor(async () => (await count()) === 6);
    assert.equal((await job()).done, 10);
    await release(5);
    await waitFor(async () => (await job()).done === ids.length);
    const result = await job();
    assert.equal(result.ok, ids.length);
    assert.deepEqual(result.log.map((o) => o.id).sort(), ids);
    await api("fillAll", { action: "dismiss" });
  } finally {
    await worker.evaluate(() => {
      globalThis.fetch = normalFetch;
      for (const release of gates) release();
    });
  }
}

export async function testAI(ui, worker, api) {
  await api("set", { key: "offline", value: true });
  const ai = await api("save", { lib: { platform: "ai", enabled: false } });
  await ui.setViewportSize({ width: 1200, height: 880 });
  await ui.reload();
  await ui.locator("#stats b").first().waitFor();
  await ui.locator("[data-tab=libs]").click();
  const toggle = ui.locator(`[data-lib="${ai.id}"]`);
  assert.equal(await toggle.isChecked(), false);
  await worker.evaluate(() => {
    globalThis.aiRequests = [];
    globalThis.storeHints = [];
    globalThis.prompts = [];
    chrome.permissions.contains = async (opt) =>
      opt.origins[0] === "https://ai.example.test/*";
    globalThis.fetch = async (url, options) => {
      const store = new URL(url);
      if (store.hostname === "api.steampowered.com") {
        const params = JSON.parse(store.searchParams.get("input_json"));
        const items = params.context.language === "schinese"
          ? params.ids.map(({ appid }) => ({
              id: appid, appid, item_type: 0, success: 1,
              basic_info: { short_description: "欢迎体验《作品" + appid + "》" },
            })).reverse()
          : [];
        return Response.json({ response: { store_items: items } });
      }
      if (
        url === "https://ai.example.test/v1/models" &&
        options.method === "GET" &&
        options.headers.Authorization === "Bearer fake-test"
      )
        return Response.json({
          data: [{ id: "demo-model" }, { id: "other-model" }],
        });
      if (
        url !== "https://ai.example.test/v1/chat/completions" ||
        options.headers.Authorization !== "Bearer fake-test"
      )
        throw Error("Incorrect request");
      const request = JSON.parse(options.body);
      prompts.push(request.messages[0].content);
      const input = JSON.parse(request.messages[1].content);
      for (const { appid, steam } of [input].flat()) storeHints.push({ appid, steam });
      if (Array.isArray(input)) {
        aiRequests.push(input.map((v) => v.appid));
        const rows = input.reverse().map(({ appid }) => ({ appid, name: "译名" + appid }));
        return Response.json({
          choices: [{ message: { content: JSON.stringify(rows) } }],
        });
      }
      const { appid } = input;
      aiRequests.push(appid);
      return Response.json({
        choices: [
          { message: { content: JSON.stringify({ appid, name: "测试译名" }) } },
        ],
      });
    };
  });
  const mockPermission = () =>
    ui.evaluate(() => {
      chrome.permissions.request = async (opt) =>
        opt.origins[0] === "https://ai.example.test/*";
    });
  await mockPermission();
  await toggle.click();
  const preset = ui.locator("#aiPreset");
  const endpoint = ui.locator("input[name=endpoint]");
  const key = ui.locator("input[name=key]");
  const model = ui.locator("input[name=model]");
  const fetchModels = ui.locator("#getModels");
  const choices = ui.locator("#modelChoices button");
  assert.ok(await fetchModels.isDisabled());
  await assert.rejects(api("listAiModels", ai), /离线/);
  await pick(preset, "https://api.deepseek.com/v1");
  assert.equal(await endpoint.inputValue(), "https://api.deepseek.com/v1");
  await key.fill("only-for-deepseek");
  await model.fill("old-model");
  await pick(preset, "https://api.openai.com/v1");
  assert.equal(await endpoint.inputValue(), "https://api.openai.com/v1");
  assert.equal(await key.inputValue(), "");
  assert.equal(await model.inputValue(), "");
  const prompt = ui.locator("#aiPrompt");
  const follow = ui.locator('[name="useGlobalPrompt"]');
  assert.ok(await follow.isChecked());
  assert.ok(await prompt.isHidden());
  await follow.uncheck();
  assert.equal(await prompt.inputValue(), defaultAiPrompt);
  assert.ok(await prompt.isVisible());
  await follow.check();
  await ui.locator("input[name=endpoint]").fill("https://ai.example.test/v1");
  await ui.locator("input[name=model]").fill("demo-model");
  await ui.locator("input[name=key]").fill("fake-test");
  await ui.screenshot({ path: "output/playwright/ai.png" });
  await ui.setViewportSize({ width: 390, height: 844 });
  await ui.screenshot({ path: "output/playwright/ai-mobile.png" });
  await ui.locator("dialog .primary").click();
  await ui.locator("dialog").waitFor({ state: "hidden" });
  const lib = async () =>
    (await api("snapshot")).libs.find((l) => l.id === ai.id);
  assert.equal((await lib()).enabled, true);
  await assert.rejects(api("testProvider", ai), /无法测试/);
  for (const l of (await api("snapshot")).libs) {
    if (l.enabled && ["heybox", "steamChina"].includes(l.platform))
      await api("save", { lib: { ...l, enabled: false } });
  }
  const id = "920031";
  const query = () =>
    api("query", { page: "library", items: [{ id, original: "Title Test" }] });
  await query();
  await api("set", { key: "offline", value: false });
  await assert.rejects(
    api("listAiModels", { ...ai, endpoint: "https://another.test/v1" }),
    /API Key/,
  );
  await ui.reload();
  await mockPermission();
  await ui.locator("[data-tab=libs]").click();
  await ui.locator("[data-action=add]").click();
  await pick(ui.locator("[name=platform]"), "ai");
  await endpoint.fill("https://ai.example.test/v1/");
  await key.fill("fake-test");
  await fetchModels.click();
  await choices.first().waitFor();
  await ui.screenshot({ path: "output/playwright/ai-models-mobile.png" });
  await ui.setViewportSize({ width: 1200, height: 900 });
  await ui.screenshot({ path: "output/playwright/ai-models.png" });
  await choices.first().click();
  assert.equal(await model.inputValue(), "demo-model");
  await ui.locator("dialog .cancel").click();
  await ui.locator(`[data-action=config][data-id="${ai.id}"]`).click();
  assert.equal(await key.inputValue(), "");
  await fetchModels.click();
  await choices.first().waitFor();
  assert.equal(await choices.count(), 2);
  await model.fill("OTHER");
  assert.equal(await choices.count(), 1);
  await choices.first().click();
  assert.equal(await model.inputValue(), "other-model");
  await key.fill("replacement");
  assert.equal(await choices.count(), 0);
  await ui.locator("dialog .cancel").click();
  assert.equal(await api("testProvider", ai), "测试译名");
  assert.equal((await api("batch", { ids: [id], action: "fill" })).ok, 1);
  await api("set", { key: "offline", value: true });
  assert.equal((await query())[id].name, "测试译名");
  assert.equal(
    (await api("export", { delta: true })).entries[id].source,
    ai.id,
  );
  assert.deepEqual(await worker.evaluate(() => aiRequests), ["570", id]);
  const mixed = "920032";
  await api("query", { page: "library", items: [{ id: mixed, original: "Title Test 试玩版" }] });
  await api("set", { key: "skip", value: true });
  await api("set", { key: "offline", value: false });
  const fill = async () => {
    await api("fillAll", { action: "start", ids: [mixed] });
    await ui.waitForFunction(async () => {
      const { data } = await chrome.runtime.sendMessage({ type: "snapshot" });
      return data.job?.done === 1;
    });
    const { job } = await api("snapshot");
    await api("fillAll", { action: "dismiss" });
    return job;
  };
  const skipped = await fill();
  assert.equal(skipped.skipped, 1);
  assert.match(skipped.log[0].detail, /已开启跳过含汉字的原名/);
  assert.deepEqual(await worker.evaluate(() => aiRequests), ["570", id]);
  await api("set", { key: "skip", value: false });
  const translated = await fill();
  assert.equal(translated.ok, 1);
  assert.equal(translated.log[0].sources.find((s) => s.id === ai.id).status, "ok");
  assert.deepEqual(await worker.evaluate(() => aiRequests), ["570", id, mixed]);
  await api("set", { key: "offline", value: true });
  const items = Array.from({ length: 31 }, (_, i) => ({
    id: String(960000 + i), original: "Sample Game " + i,
  }));
  const ids = items.map((v) => v.id);
  await api("query", { page: "library", items });
  await api("set", { key: "offline", value: false });
  await api("fillAll", { action: "start", ids });
  for (let i = 0; i < 100; i++) {
    if ((await api("snapshot")).job?.done === 31) break;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  assert.deepEqual(await worker.evaluate(() => aiRequests.slice(-2)), [ids.slice(0, 30), ids[30]]);
  assert.equal((await api("snapshot")).job.ok, 31);
  const hints = await worker.evaluate(() => storeHints.slice(-31));
  assert.equal(hints.length, 31);
  for (const { appid, steam } of hints)
    assert.equal(steam, "欢迎体验《作品" + appid + "》");
  await api("fillAll", { action: "dismiss" });
  await api("set", { key: "offline", value: true });
  const translatedRows = await api("query", { page: "library", items });
  for (const appid of ids.slice(0, 30))
    assert.equal(translatedRows[appid].name, "译名" + appid);
  const edit = ui.locator(`[data-action=config][data-id="${ai.id}"]`);
  const save = async () => {
    await ui.locator("dialog .primary").click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
  };
  const custom = "保留系列名。\n优先采用大陆常用译名。";
  const previous = (await api("export", { delta: true })).entries[id];
  assert.equal(previous.name, "测试译名");
  const checkPreserved = async () => {
    assert.equal((await query())[id].name, previous.name);
    assert.deepEqual((await api("export", { delta: true })).entries[id], previous);
  };
  await ui.locator("[data-tab=prefs]").click();
  const size = ui.locator('[data-pref="aiBatchSize"]');
  const concurrency = ui.locator('[data-pref="aiConcurrency"]');
  assert.equal(await concurrency.inputValue(), "3");
  assert.equal(await size.inputValue(), "30");
  await size.fill("2");
  await size.blur();
  await ui.waitForFunction(async () =>
    (await chrome.runtime.sendMessage({ type: "snapshot" })).data.prefs.aiBatchSize === 2,
  );
  await ui.locator('[data-action="editAiPrompt"]').click();
  const shared = ui.locator("#globalAiPrompt");
  assert.equal(await shared.inputValue(), defaultAiPrompt);
  await shared.fill("临时提示词");
  await ui.locator("#resetGlobalPrompt").click();
  assert.equal(await shared.inputValue(), defaultAiPrompt);
  await shared.fill("通用译名规则");
  await save();
  await checkPreserved();
  assert.equal((await lib()).useGlobalPrompt, true);
  assert.equal((await api("exportSettings")).prefs.aiPrompt, "通用译名规则");
  await api("set", { key: "offline", value: false });
  await testConcurrentBatches(worker, api, ids.slice(0, 12));
  await concurrency.fill("2");
  await concurrency.blur();
  await ui.waitForFunction(async () => {
    const { data } = await chrome.runtime.sendMessage({ type: "snapshot" });
    return data.prefs.aiConcurrency === 2;
  });
  assert.equal((await api("exportSettings")).prefs.aiConcurrency, 2);
  await ui.locator("[data-tab=libs]").click();
  await api("batch", { ids: ids.slice(0, 3), action: "refresh" });
  assert.deepEqual(await worker.evaluate(() => aiRequests.slice(-2)), [ids.slice(0, 2), ids[2]]);
  assert.ok(await worker.evaluate(() => prompts.at(-1).startsWith("通用译名规则")));
  await api("set", { key: "offline", value: true });
  await edit.click();
  await follow.uncheck();
  assert.equal(await prompt.inputValue(), "通用译名规则");
  await prompt.fill(custom);
  await save();
  await checkPreserved();
  await edit.click();
  assert.equal(await prompt.inputValue(), custom);
  assert.equal(await follow.isChecked(), false);
  await ui.locator("dialog .cancel").click();
  await api("set", { key: "aiPrompt", value: "" });
  assert.equal((await lib()).prompt, custom);
  await api("set", { key: "offline", value: false });
  await api("testProvider", ai);
  const sent = await worker.evaluate(() => prompts);
  assert.ok(sent[0].startsWith(defaultAiPrompt));
  assert.ok(sent.at(-1).startsWith(custom));
  assert.match(sent.at(-1), /appid/);
  await edit.click();
  await follow.check();
  assert.ok(await prompt.isHidden());
  await save();
  assert.equal((await lib()).prompt, defaultAiPrompt);
  assert.ok((await lib()).useGlobalPrompt);
  await api("set", { key: "offline", value: true });
  await checkPreserved();
  for (const type of ["snapshot", "exportSettings", "export"])
    assert.doesNotMatch(JSON.stringify(await api(type)), /fake-test/);
  await api("save", { lib: { ...(await lib()), model: "new-model" } });
  await checkPreserved();
  const count = (await lib()).count;
  await api("save", {
    lib: { ...(await lib()), key: "new-key", cacheDays: 1 },
  });
  await checkPreserved();
  await api("save", {
    lib: { ...(await lib()), enabled: false, clearKey: true },
  });
  assert.equal((await lib()).configured, false);
  assert.equal((await lib()).count, count);
  await api("save", { lib: { ...(await lib()), enabled: true, key: "new-key" } });
  await checkPreserved();
  await api("save", { lib: { ...(await lib()), enabled: false, clearKey: true } });
  console.log(
    "AI configuration, test, fill, offline cache, model change and credential removal OK",
  );
}

import assert from "node:assert/strict";
import { defaultAiPrompt } from "../../extension/shared/model.js";
import { pick } from "./picker.js";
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
    globalThis.prompts = [];
    chrome.permissions.contains = async (opt) =>
      opt.origins[0] === "https://ai.example.test/*";
    globalThis.fetch = async (url, options) => {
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
      const { appid } = JSON.parse(request.messages[1].content);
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
  assert.equal(await prompt.inputValue(), defaultAiPrompt);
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
  const edit = ui.locator(`[data-action=config][data-id="${ai.id}"]`);
  const save = async () => {
    await ui.locator("dialog .primary").click();
    await ui.locator("dialog").waitFor({ state: "hidden" });
  };
  const custom = "保留系列名。\n优先采用大陆常用译名。";
  await edit.click();
  await prompt.fill(custom);
  await save();
  assert.equal((await query())[id].name, undefined);
  await edit.click();
  assert.equal(await prompt.inputValue(), custom);
  await ui.locator("#resetPrompt").click();
  assert.equal(await prompt.inputValue(), defaultAiPrompt);
  await ui.locator("dialog .cancel").click();
  await api("set", { key: "offline", value: false });
  await api("testProvider", ai);
  const sent = await worker.evaluate(() => prompts);
  assert.ok(sent[0].startsWith(defaultAiPrompt));
  assert.ok(sent.at(-1).startsWith(custom));
  assert.match(sent.at(-1), /appid/);
  await edit.click();
  await prompt.fill("  ");
  await save();
  assert.equal((await lib()).prompt, defaultAiPrompt);
  await api("batch", { ids: [id], action: "fill" });
  await api("set", { key: "offline", value: true });
  assert.equal((await query())[id].name, "测试译名");
  for (const type of ["snapshot", "exportSettings", "export"])
    assert.doesNotMatch(JSON.stringify(await api(type)), /fake-test/);
  await api("save", { lib: { ...(await lib()), model: "new-model" } });
  assert.equal((await query())[id].name, undefined);
  await api("save", {
    lib: { ...(await lib()), enabled: false, clearKey: true },
  });
  assert.equal((await lib()).configured, false);
  console.log(
    "AI configuration, test, fill, offline cache, model change and credential removal OK",
  );
}

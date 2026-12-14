import { pick } from "./picker.js";

export async function testNameSettings(ui, worker, desktop) {
  await desktop.evaluate(() => {
    const row = document.createElement("div");
    row.id = "nameTest";
    row.dataset.appid = "400";
    row.innerHTML = '<div class="game_name">Portal™ 中文</div>';
    document.body.append(row);
  });
  const expectTitle = (text) =>
    desktop.waitForFunction(
      (value) =>
        document.querySelector("#nameTest .game_name").textContent === value,
      text,
    );
  await expectTitle("传送门");
  await desktop.locator("#nameTest").evaluate((el) => (el.hidden = true));
  await ui.bringToFront();
  await ui.locator("[data-tab=prefs]").click();
  await worker.evaluate(() => {
    globalThis.originalTabsQuery = chrome.tabs.query;
    chrome.tabs.query = async () => [];
  });
  try {
    const mode = ui.locator("[data-pref=display]");
    const rules = ui.locator("[data-action=editReplacements]");
    const save = ui.locator("dialog .primary");
    const skip = ui.locator("[data-pref=skip]");
    await pick(mode, "zhFirst");
    await expectTitle("传送门（Portal™ 中文）");
    await rules.click();
    await ui.locator("#addRule").click();
    await ui.getByLabel("查找", { exact: true }).fill("传送");
    await ui.getByLabel("替换为", { exact: true }).fill("测试");
    await ui.locator("#addRule").click();
    await ui.locator(".replace-row").last().getByRole("checkbox").check();
    const find = ui.getByLabel("查找", { exact: true }).last();
    await find.fill("[");
    await save.click();
    await ui.locator("#feedback").filter({ hasText: "第 2 条规则" }).waitFor();
    await find.fill("试$|门$");
    await save.click();
    await expectTitle("测试（Portal™ 中文）");
    await pick(mode, "custom");
    await ui.locator("[data-action=editTemplate]").click();
    await ui.locator("[name=nameTemplate]").fill("【{译名}】{原名}");
    await ui
      .locator("#nameTokens")
      .getByText("{英文原名}", { exact: true })
      .click();
    await ui.locator("#namePreview").filter({ hasText: "Portal 2" }).waitFor();
    await save.click();
    await expectTitle("【测试】Portal™ 中文Portal™ 中文");
    await pick(mode, "originalFirst");
    await expectTitle("Portal™ 中文（测试）");
    await skip.check();
    await expectTitle("Portal™ 中文");
    await skip.uncheck();
    await expectTitle("Portal™ 中文（测试）");
    await rules.click();
    await ui.locator("[data-rule=remove]").first().click();
    await ui.locator("[data-rule=remove]").click();
    await save.click();
    await expectTitle("Portal™ 中文（传送门）");
    await pick(mode, "zh");
    await expectTitle("传送门");
  } finally {
    await worker.evaluate(() => {
      chrome.tabs.query = globalThis.originalTabsQuery;
      delete globalThis.originalTabsQuery;
    });
    await desktop.locator("#nameTest").evaluate((el) => el.remove());
    await ui.locator("[data-tab=games]").click();
    await desktop.bringToFront();
  }
  console.log("Live name settings for hidden Steam desktop titles OK");
}

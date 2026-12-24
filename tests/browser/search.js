import assert from "node:assert/strict";
import { starter } from "../../extension/shared/model.js";
export async function testLibrarySearch(launcher, ui, api) {
  await launcher.evaluate(() => {
    window.uiStore = {
      currentAppFilter: {
        searchText: "btm2",
        searchSuggestions: new Set([999]),
        SetSearchSuggestions(values) {
          this.searchSuggestions = new Set(values);
        },
      },
    };
    window.appStore = {
      batches: [],
      m_mapApps: new Map([
        [
          220,
          { appid: 220, display_name: "Half-Life 2", sort_as: "half life 2" },
        ],
        [400, { appid: 400, display_name: "Portal", sort_as: "portal" }],
      ]),
    };
    appStore.m_mapApps.merge = function (entries) {
      appStore.batches.push(entries.map(([id]) => id));
      for (const [id, app] of entries) this.set(id, app);
    };
  });
  const match = (found) =>
    launcher.waitForFunction(
      (value) => uiStore.currentAppFilter.searchSuggestions.has(220) === value,
      found,
    );
  await match(true);
  await launcher.evaluate(() => {
    uiStore.currentAppFilter.searchSuggestions = new Set([999]);
  });
  await match(true);
  const expectDefaultSort = () =>
    launcher.waitForFunction(
      (name) => appStore.m_mapApps.get(220).sort_as === name,
      starter[220].toLocaleLowerCase(),
    );
  await expectDefaultSort();
  assert.deepEqual(await launcher.evaluate(() => appStore.batches), [
    [220, 400],
  ]);
  await launcher.evaluate(() => {
    const current = appStore.m_mapApps.get(220);
    appStore.m_mapApps.set(220, {
      ...current,
      sort_as: "half life 2",
    });
  });
  await expectDefaultSort();
  await launcher.evaluate(
    () => (uiStore.currentAppFilter.searchText = "独立昵称"),
  );
  await match(false);
  await ui.reload();
  await ui.locator("#keyword").fill("btm2");
  await ui.locator('button[data-id="220"][data-action=edit]').click();
  await ui.locator("[data-action=organize]").click();
  assert.equal(
    await ui.locator("[name=sortName]").getAttribute("placeholder"),
    starter[220],
  );
  await ui.locator("[name=aliases]").fill("独立昵称，别名");
  await ui.locator("[name=sortName]").fill("AAA");
  await ui.screenshot({ path: "output/playwright/aliases.png" });
  await ui.setViewportSize({ width: 390, height: 844 });
  await ui.screenshot({ path: "output/playwright/aliases-mobile.png" });
  await ui.setViewportSize({ width: 1280, height: 720 });
  await ui.locator("dialog .primary").click();
  await match(true);
  assert.equal(
    await launcher.evaluate(() =>
      uiStore.currentAppFilter.searchSuggestions.has(999),
    ),
    true,
  );
  assert.equal(
    await launcher.evaluate(() => appStore.m_mapApps.get(220).sort_as),
    "aaa",
  );
  assert.equal(
    await launcher.evaluate(() => appStore.m_mapApps.get(220).display_name),
    "Half-Life 2",
  );
  assert.ok(
    (await api("exportSettings")).organization[220].aliases.includes(
      "独立昵称",
    ),
  );
  assert.doesNotMatch(JSON.stringify(await api("export")), /独立昵称|AAA/);
  await api("set", { key: "library", value: false });
  await match(false);
  assert.equal(
    await launcher.evaluate(() => appStore.m_mapApps.get(220).sort_as),
    "half life 2",
  );
  assert.deepEqual(
    await launcher.evaluate(() => appStore.batches.at(-1).sort()),
    [220, 400],
  );
  await api("set", { key: "library", value: true });
  await match(true);
  await api("organize", { id: "220", value: { aliases: [], sortName: "" } });
  await match(false);
  await expectDefaultSort();
  console.log(
    "Native suggestions, pinyin, settings isolation and sort restoration OK",
  );
}

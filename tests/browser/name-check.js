import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { pick } from "./picker.js";

const path = resolve("extension");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
ctx.setDefaultTimeout(6000);
try {
  const worker =
    ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  const ui = await ctx.newPage();
  const errors = [];
  ui.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  await ui.goto(new URL("/options.html", worker.url()).href);
  const api = async (type, args = {}) => {
    const result = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
      type,
      ...args,
    });
    if (result.error) throw Error(result.error);
    return result.data;
  };
  const row = async (id) =>
    (await api("snapshot")).rows.find((r) => r.id === id);
  const edit = (id, action, name) => api("edit", { id, action, name });
  const add = (items) => api("query", { page: "library", items });
  const preset = "colon";
  const preview = () => api("previewNameFormat", { preset });
  const apply = (items) => api("applyNameFormat", { preset, items });
  const $ = (selector) => ui.locator(selector);
  const open = async () => {
    await $('[data-action="checkNames"]').click();
    assert.equal(await $("dialog[open]").count(), 0);
    await $("#checkStart:enabled").waitFor();
  };
  const field = $('#checkControls [name="preset"]');
  const protect = $('#protectNames [name="protect"]');
  const submit = $("#nameReview .primary"),
    all = $("#checkAll");
  const box = (id) => $(`[data-app="${id}"] [type=checkbox]`);
  const proposal = (id) => $("#proposal" + id);
  const backups = async () =>
    (await api("backups")).filter((b) => b.label === "批量修正译名格式");
  await api("set", { key: "offline", value: true });
  await open();
  assert.match(await $("#checkStats").innerText(), /暂无生效/);
  assert.ok(await submit.isDisabled());
  await ui.keyboard.press("Escape");

  await add(
    Array.from({ length: 8 }, (_, i) => ({
      id: String(i + 1),
      original: "Example " + (i + 1),
    })),
  );
  await api("save", {
    lib: {
      platform: "local",
      name: "检查样本",
      enabled: true,
      names: {
        1: "游戏™ - 重制版：序章！",
        2: "星海 : 远征：序章",
        3: "锁定®",
        4: "不检查！",
        5: "正常名称",
        6: "©！",
        7: "教程+",
      },
    },
  });
  await edit("2", "manual", "备用译名");
  await edit("2", "auto");
  await edit("3", "lock");
  await edit("4", "original");
  await edit("7", "manual", "教程++");
  const value = { aliases: ["别名"], sortName: "示例" };
  await api("organize", { id: "1", value });
  await ui.reload();
  await $('[data-row="1"]').check();
  await $("#keyword").fill("Example 1");
  await open();
  assert.equal(await field.getAttribute("value"), preset);
  assert.match(
    await $("#checkStats").innerText(),
    /已检查 6 项 · 不符合 5 项 · 已锁定 1 项/,
  );
  assert.equal(await proposal(1).inputValue(), "游戏 重制版：序章");
  assert.equal(await proposal(2).inputValue(), "星海：远征 序章");
  assert.match(await $('[data-app="2"]').innerText(), /备用译名/);
  assert.ok(!(await proposal(3).isEditable()));
  assert.ok(await box(6).isDisabled());
  assert.equal(await submit.innerText(), "一键修正（3）");

  for (const [width, height] of [
    [1200, 800],
    [820, 680],
    [390, 680],
    [720, 360],
  ]) {
    await ui.setViewportSize({ width, height });
    assert.ok(
      await ui.evaluate(() => {
        const review = document.querySelector("#nameReview");
        const list = document.querySelector("#checkList");
        return (
          review.scrollWidth <= review.clientWidth &&
          list.scrollWidth <= list.clientWidth &&
          review.querySelector(".primary").getBoundingClientRect().bottom <=
            innerHeight &&
          list.clientHeight > 60 &&
          document.documentElement.scrollWidth <= innerWidth
        );
      }),
      "layout " + width,
    );
    await ui.screenshot({ path: `output/playwright/name-check-${width}.png` });
  }
  await ui.setViewportSize({ width: 390, height: 680 });
  await pick(field, "clean");
  assert.ok(await protect.isHidden());
  await $("#checkStart:enabled").waitFor();
  assert.equal(await proposal(1).inputValue(), "游戏 - 重制版：序章！");
  await pick(field, "plain");
  assert.ok(await protect.isChecked());
  await $("#checkStart:enabled").waitFor();
  assert.equal(await proposal(1).inputValue(), "游戏 重制版 序章");
  await field.press("ArrowDown");
  await ui.keyboard.press("ArrowDown");
  await ui.keyboard.press("Enter");
  assert.equal(await field.getAttribute("value"), preset);
  await $("#checkStart:enabled").waitFor();
  await proposal(1).fill("暂存");
  await $('[data-tab="prefs"]').click();
  await $('[data-tab="games"]').click();
  assert.equal(await proposal(1).inputValue(), "暂存");
  await $("#checkBack").click();
  await $("#discardCheck button").first().click();
  assert.equal(await proposal(1).inputValue(), "暂存");
  await protect.press("Space");
  await $("#discardCheck button").first().click();
  assert.ok(await protect.isChecked());
  assert.equal(await proposal(1).inputValue(), "暂存");
  await pick(field, "clean");
  await $("#discardCheck button").first().click();
  assert.equal(await proposal(1).inputValue(), "暂存");
  assert.equal(await field.getAttribute("value"), preset);
  await $("#checkStart").click();
  await $("#discardCheck button").last().click();
  await $("#checkStart:enabled").waitFor();
  assert.equal(await proposal(1).inputValue(), "游戏 重制版：序章");
  await $("#checkBack").click();
  assert.equal(await $("#keyword").inputValue(), "Example 1");
  assert.equal((await backups()).length, 0);

  await ui.setViewportSize({ width: 1100, height: 760 });
  await open();
  await all.uncheck();
  assert.ok(await submit.isDisabled());
  await all.check();
  await box(7).press("Space");
  assert.ok(await all.evaluate((b) => b.indeterminate));
  for (const bad of ["   ", "星海 : 远征：序章", "字".repeat(513)]) {
    await proposal(2).fill(bad);
    assert.ok(await box(2).isDisabled());
  }
  await $('[data-app="2"] button').click();
  assert.equal(await proposal(2).inputValue(), "星海：远征 序章");
  await proposal(6).fill("补充标题");
  assert.ok(await box(6).isChecked());
  await proposal(1).fill("C++ 教程");
  assert.doesNotMatch(await $('[data-app="1"]').innerText(), /仍不符合/);
  await proposal(1).fill("C++ 教程！");
  assert.match(await $('[data-app="1"]').innerText(), /仍不符合/);
  await proposal(1).press("Enter");
  assert.ok(await submit.isVisible());
  await submit.click();
  await $("#nameReview").waitFor({ state: "hidden" });
  await $('#rows tr[data-game="1"]')
    .getByText("C++ 教程！", { exact: true })
    .first()
    .waitFor();
  assert.equal((await row("1")).choice.library, "manual");
  assert.deepEqual((await row("1")).organization, value);
  assert.equal((await row("2")).manualName, "星海：远征 序章");
  assert.equal((await row("6")).manualName, "补充标题");
  assert.equal((await row("3")).mode, "locked");
  assert.equal((await row("7")).choice.name, "教程++");
  assert.deepEqual(
    (await preview()).items.map((i) => i.id),
    ["1", "3", "7"],
  );
  const history = (await api("history", { id: "1" }))[0];
  assert.equal(history.afterManual.name, "C++ 教程！");
  assert.equal(
    (await api("queryLogs", { appId: "1", limit: 1 })).rows[0].action,
    "批量修正译名格式",
  );
  await api("undo", { id: "1", key: history.key });
  assert.equal((await row("1")).choice.name, "游戏™ - 重制版：序章！");
  const [backup] = await backups();
  await api("restore", { id: backup.id });
  assert.equal((await row("2")).manualName, "备用译名");
  assert.equal((await row("2")).mode, "auto");
  assert.equal((await row("6")).choice.name, "©！");

  const [first, second, locked] = (await preview()).items.map((i) => ({
    ...i,
    name: i.suggestion,
  }));
  await assert.rejects(apply([first, locked]), /重新检查/);
  await assert.rejects(apply([first, first]), /重新检查/);
  await assert.rejects(apply([{ ...first, name: first.before }]), /相同/);
  await assert.rejects(apply([{ ...first, name: "x".repeat(513) }]), /过长/);
  await edit("2", "manual", "其他备用");
  await edit("2", "auto");
  await assert.rejects(apply([first, second]), /重新检查/);
  assert.equal((await row("1")).mode, "auto");
  const library = (await row("1")).choice.library;
  await api("selectSource", { id: "1", library });
  await assert.rejects(apply([first]), /重新检查/);
  await edit("1", "auto");
  await open();
  await edit("2", "lock");
  await submit.click();
  await $("#checkError")
    .getByText(/重新检查/)
    .waitFor();
  assert.equal((await row("1")).mode, "auto");
  await $("#checkBack").click();
  await api("deleteGames", {
    ids: Array.from({ length: 8 }, (_, i) => String(i + 1)),
  });
  await edit("100", "manual", "全部合规");
  await edit("91", "manual", "红色管弦乐：东线41-45");
  await edit("92", "manual", "毁灭战士1+2");
  await edit("93", "manual", "NieR:Automata");
  await edit("94", "manual", "Half-Life");
  await edit("95", "manual", "C++ 教程");
  await open();
  assert.match(await $("#checkStats").innerText(), /全部符合要求/);
  assert.ok(await protect.isChecked());
  await protect.uncheck();
  await $("#checkStart:enabled").waitFor();
  assert.equal(await proposal(91).inputValue(), "红色管弦乐：东线41 45");
  assert.equal(await proposal(92).inputValue(), "毁灭战士1 2");
  assert.equal(await proposal(93).inputValue(), "NieR：Automata");
  assert.equal(await proposal(94).inputValue(), "Half Life");
  assert.equal(await proposal(95).inputValue(), "C 教程");
  await all.uncheck();
  await box(94).check();
  await submit.click();
  await $("#nameReview").waitFor({ state: "hidden" });
  assert.equal((await row("94")).choice.name, "Half Life");
  assert.equal((await row("92")).choice.name, "毁灭战士1+2");
  await edit("96", "manual", "东线41-45™ - 重制版");
  await open();
  assert.ok(await protect.isChecked());
  assert.equal(await $(".check-row").count(), 1);
  assert.equal(await proposal(96).inputValue(), "东线41-45 重制版");
  await submit.click();
  await $("#nameReview").waitFor({ state: "hidden" });
  assert.equal((await row("96")).choice.name, "东线41-45 重制版");

  await add([
    { id: "101", original: "Portal 2" },
    { id: "102", original: "Portal 2 Demo" },
  ]);
  await edit("101", "manual", "传送门™2");
  const smart = (await row("102")).candidates.find(
    (c) => c.library === "smart",
  );
  await api("selectSource", {
    id: "102",
    library: "smart",
    smartKey: smart.smartKey,
  });
  await api("set", {
    key: "replacements",
    value: [{ find: "™", replace: "", regex: false }],
  });
  const pair = (await preview()).items;
  assert.deepEqual(
    pair.map((i) => i.source),
    ["手动指定", "智能推荐"],
  );
  await apply(pair.map((i) => ({ ...i, name: i.suggestion })));
  assert.equal((await row("102")).choice.library, "manual");
  assert.equal((await row("102")).choice.name, "传送门2 试玩版");
  assert.equal((await row("101")).choice.name, "传送门2");

  const many = Array.from({ length: 120 }, (_, i) => ({
    id: String(1000 + i),
    original: "Large " + i,
  }));
  await add(many);
  await api("save", {
    lib: {
      platform: "local",
      name: "连续审阅",
      enabled: true,
      names: Object.fromEntries(many.map(({ id }) => [id, "标题™ " + id])),
    },
  });
  await $("#keyword").fill("");
  await ui.setViewportSize({ width: 1200, height: 800 });
  const gamesList = $("#games .scroll");
  await ui.waitForFunction(
    () => document.querySelector("#games table").ariaRowCount > 120,
  );
  await gamesList.evaluate((el) => {
    el.scrollTop = 800;
  });
  await ui.waitForFunction(
    () => document.querySelector("#games .scroll").scrollTop === 800,
  );
  await open();
  await $("#checkBack").click();
  assert.equal(await gamesList.evaluate((el) => el.scrollTop), 800);
  await open();
  assert.equal(
    await $("#checkList table").getAttribute("aria-rowcount"),
    "121",
  );
  assert.equal(await $("#nameReview [aria-label=下一页]").count(), 0);
  assert.ok((await $(".check-row").count()) < 120);
  const visible = await $(".check-row").evaluateAll((rows) => {
    const end = document
      .querySelector("#checkList")
      .getBoundingClientRect().bottom;
    return rows.filter((row) => row.getBoundingClientRect().bottom <= end)
      .length;
  });
  assert.ok(visible >= 8, "visible rows: " + visible);
  await $("#notice").waitFor({ state: "hidden", timeout: 7000 });
  await ui.screenshot({ path: "output/playwright/name-check-long.png" });
  await proposal(1000).fill("保留编辑");
  await box(1001).uncheck();
  const list = $("#checkList");
  await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await proposal(1119).waitFor();
  assert.ok(
    await proposal(1119).evaluate(
      (input) =>
        input.getBoundingClientRect().bottom <=
        input.closest("#checkList").getBoundingClientRect().bottom,
    ),
    "最后一条译名可见",
  );
  assert.equal(await proposal(1000).count(), 0);
  assert.ok(await all.evaluate((input) => input.indeterminate));
  await all.click();
  assert.equal(await submit.innerText(), "一键修正（120）");
  await all.uncheck();
  assert.ok(await submit.isDisabled());
  await all.check();
  assert.equal(await submit.innerText(), "一键修正（120）");
  await box(1119).uncheck();
  await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight * 0.4;
  });
  await box(1050).uncheck();
  await list.evaluate((el) => {
    el.scrollTop = 0;
  });
  assert.equal(await proposal(1000).inputValue(), "保留编辑");
  assert.ok(await box(1001).isChecked());
  assert.equal(await submit.innerText(), "一键修正（118）");
  await submit.click();
  await $("#nameReview").waitFor({ state: "hidden" });
  assert.equal((await row("1000")).choice.name, "保留编辑");
  assert.equal((await row("1118")).choice.name, "标题 1118");
  assert.equal((await row("1119")).choice.name, "标题™ 1119");
  assert.equal((await row("1050")).choice.name, "标题™ 1050");
  assert.deepEqual(errors, []);
  console.log(
    "Name check: presets, editing, continuous scrolling, conflicts, backup, history and responsive layout OK",
  );
} finally {
  await ctx.close();
}

import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { pick } from "./picker.js";
import { defaultRetranslatePrompt } from "../../extension/shared/model.js";

const path = resolve("extension");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + path, "--load-extension=" + path],
});
ctx.setDefaultTimeout(7500);
try {
  const worker =
    ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  await worker.evaluate(() => {
    globalThis.calls = [];
    globalThis.delayed = false;
    globalThis.release = [];
    globalThis.suffix = "";
    globalThis.aborts = 0;
    globalThis.attempts = 0;
    chrome.permissions.contains = async () => true;
    globalThis.fetch = async (url, options) => {
      if (!url.endsWith("/chat/completions"))
        return Response.json({ response: { store_items: [] } });
      const { messages, model } = JSON.parse(options.body);
      const items = JSON.parse(messages[1].content);
      calls.push({ url, model, items, prompt: messages[0].content });
      const omit = items.some((i) => i.appid === "5") && attempts++ === 0;
      if (delayed)
        await new Promise((done, reject) => {
          const cancel = () => {
            aborts++;
            reject(options.signal.reason);
          };
          release.push(() => {
            options.signal.removeEventListener("abort", cancel);
            done();
          });
          options.signal.addEventListener("abort", cancel, { once: true });
        });
      const rows = items
        .filter((i) => !(omit && i.appid === "5"))
        .reverse()
        .map(({ appid, title, translation }) => ({
          appid,
          name:
            {
              1: "星露谷物语",
              2: "毁灭战士1+2",
              3: "空洞骑士：丝之歌",
              4: "Half-Life",
              5: "半条命2",
              6: "传送门2",
            }[appid] + suffix,
        }));
      return Response.json({
        choices: [{ message: { content: JSON.stringify(rows) } }],
      });
    };
  });
  const ui = await ctx.newPage();
  const errors = [];
  ui.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  await ui.goto(new URL("/options.html", worker.url()).href);
  const api = async (type, payload = {}) => {
    const response = await ui.evaluate((m) => chrome.runtime.sendMessage(m), {
      type,
      ...payload,
    });
    if (response.error) throw Error(response.error);
    return response.data;
  };
  const set = (key, value) => api("set", { key, value });
  const row = async (id) =>
    (await api("snapshot")).rows.find((r) => r.id === id);
  const edit = (id, action, name) => api("edit", { id, action, name });
  const add = (items) => api("query", { items, page: "library" });
  const $ = (s) => ui.locator(s);
  const show = async (id, more = false) => {
    if (more) await $(`[data-more="${id}"]`).click();
    else await $(`#rows [data-row="${id}"]`).click({ button: "right" });
    await $("#gameMenu").waitFor();
  };
  const parent = $('[data-command="retranslate"]');
  const start = $("#checkStart"),
    submit = $("#nameReview .primary"),
    back = $("#checkBack");
  const input = (id) => $("#proposal" + id);
  const box = (id) => $(`[data-app="${id}"] [type=checkbox]`);
  const filter = $("#checkControls .picker");
  const calls = () => worker.evaluate(() => calls);
  const wait = async (test) => {
    const end = Date.now() + 8000;
    while (Date.now() < end) {
      if (await test()) return;
      await ui.waitForTimeout(50);
    }
    throw Error("重译状态等待超时 " + (await $("#nameReview").innerText()));
  };
  await set("offline", true);
  await set("autoTranslateApps", false);
  await set("aiBatchSize", 2);
  await set("aiConcurrency", 1);
  const titles = [
    "Stardew Valley",
    "DOOM + DOOM II",
    "Hollow Knight: Silksong",
    "Half-Life",
    "Half-Life 2",
    "Portal 2",
    "Locked",
    "Original",
    "Missing",
  ];
  await add(titles.map((original, i) => ({ id: String(i + 1), original })));
  const names = {
    1: "星露谷物语（Stardew Valley）",
    2: "毁灭战士1+2",
    3: "空洞骑士 - 丝之歌™",
    4: "Half-Life™",
    5: "半条命 2",
    6: "传送门 2",
    7: "锁定项",
    8: "保留原名",
  };
  await api("save", {
    lib: { platform: "local", name: "本地词典", enabled: true, names },
  });
  await edit("7", "lock");
  await edit("8", "original");
  await edit("10", "manual", "缺少原名测试");
  const make = (name, model, enabled = true, host = "mock.test") =>
    api("save", {
      lib: {
        platform: "ai",
        name,
        enabled,
        model,
        endpoint: "https://" + host + "/v1",
        key: "dummy",
        prompt: "普通应用翻译指令",
      },
    });
  const first = await make("常规来源", "model-a");
  const second = await make("润色来源", "model-b");
  await make("未授权", "no-access", true, "denied.test");
  await make("停用来源", "disabled", false);
  await worker.evaluate(() => {
    chrome.permissions.contains = async ({ origins }) =>
      origins?.[0] !== "https://denied.test/*";
  });
  await ui.reload();
  await show(1);
  assert.ok(await parent.isDisabled());
  assert.match(await parent.getAttribute("data-tip"), /离线/);
  await ui.keyboard.press("Escape");
  await set("offline", false);
  await ui.reload();
  const ids = (await api("snapshot")).libs
    .filter((l) => l.canRetranslate)
    .map((l) => l.id);
  assert.deepEqual(ids.sort(), [first.id, second.id].sort());
  const open = async (id = 1, more = false) => {
    await show(id, more);
    await parent.hover();
    await $("#gameSubmenu [data-library]").first().waitFor();
    await $(`#gameSubmenu [data-library="${second.id}"]`).click();
    await $("#nameReview").waitFor();
  };
  const abandon = async () => {
    await back.click();
    if (await $("#discardCheck").isVisible())
      await $("#discardCheck button").last().click();
    await $("#nameReview").waitFor({ state: "hidden" });
  };
  const save = async () => {
    await submit.click();
    await $("#nameReview").waitFor({ state: "hidden" });
  };
  await $("#all").check();
  await open(1, true);
  assert.equal(await $(".check-row").count(), 1);
  await abandon();
  await show(1);
  await parent.press("ArrowRight");
  const options = $("#gameSubmenu [data-library]");
  assert.equal(await options.count(), 2);
  assert.match(
    await options.allInnerTexts().then((arr) => arr.join(" ")),
    /model-b/,
  );
  await ui.keyboard.press("ArrowLeft");
  await parent.press("Enter");
  await $(`#gameSubmenu [data-library="${second.id}"]`).press("Enter");
  await $("#nameReview").waitFor();
  assert.equal(await $(".check-row").count(), 10);
  assert.match(await $("#checkControls").innerText(), /可重译 6 项/);
  assert.match(await $("#nameReview").innerText(), /可能产生费用/);
  for (const reason of ["已锁定", "保留原名", "缺少生效译名", "缺少原名"])
    assert.match(await $("#checkRows").innerText(), new RegExp(reason));
  assert.equal(await input(1).inputValue(), "");
  assert.equal((await calls()).length, 0);
  await $("#reviewPrompt summary").click();
  assert.equal(
    await $("#retranslatePrompt").inputValue(),
    defaultRetranslatePrompt,
  );
  await $("#retranslatePrompt").fill("只整理已有译名");
  await input(1).fill("手动输入");
  await worker.evaluate(() => (globalThis.delayed = true));
  await start.click();
  await wait(async () => (await calls()).length === 1);
  const req = (await calls())[0];
  assert.equal(req.model, "model-b");
  assert.match(req.prompt, /只整理已有译名/);
  assert.doesNotMatch(req.prompt, /普通应用翻译指令/);
  assert.equal(req.items.length, 2);
  for (const i of req.items)
    assert.deepEqual(i, {
      appid: i.appid,
      title: titles[+i.appid - 1],
      translation: names[i.appid],
    });
  await input(3).fill("手动清空");
  await input(3).fill("");
  await input(6).fill("传送门二");
  await worker.evaluate(() => release.shift()());
  await wait(async () => (await calls()).length === 2);
  assert.ok(await submit.isDisabled());
  await start.click();
  await wait(async () => await worker.evaluate(() => aborts === 1));
  assert.equal(await start.innerText(), "继续重译");
  assert.equal((await row("1")).choice.name, names[1]);
  await worker.evaluate(() => (globalThis.delayed = false));
  await start.click();
  await $('[data-tab="prefs"]').click();
  await $('[data-tab="games"]').click();
  await $("#retryNames").waitFor();
  assert.equal(await input(1).inputValue(), "手动输入");
  assert.equal(await input(3).inputValue(), "");
  assert.equal(await input(4).inputValue(), "Half-Life");
  assert.ok(await box(2).isDisabled());
  assert.ok(!(await box(2).isChecked()));
  assert.match(await $('[data-app="2"]').innerText(), /无变化/);
  assert.equal(
    (await api("exportSettings")).prefs.retranslatePrompt,
    "只整理已有译名",
  );
  await pick(filter, "failed");
  assert.equal(await $(".check-row").count(), 1);
  await $("#retryNames").click();
  await $("#retryNames").waitFor({ state: "hidden" });
  await wait(async () => (await calls()).length === 5);
  assert.deepEqual(
    (await calls()).at(-1).items.map((i) => i.appid),
    ["5"],
  );
  await pick(filter, "manual");
  assert.equal(await $(".check-row").count(), 3);
  await $('[data-app="3"] button').click();
  await pick(filter, "unchanged");
  assert.equal(await $(".check-row").count(), 1);
  await pick(filter, "changed");
  assert.equal(await $(".check-row").count(), 5);
  await pick(filter, "all");
  assert.equal(await input(3).inputValue(), "空洞骑士：丝之歌");
  for (const [width, height] of [
    [1240, 820],
    [390, 680],
    [740, 370],
  ]) {
    await ui.setViewportSize({ width, height });
    await ui.mouse.move(1, 1);
    await ui.screenshot({ path: `output/playwright/retranslate-${width}.png` });
    assert.ok(
      await ui.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector("#checkList").clientWidth >=
            document.querySelector("#checkList").scrollWidth,
      ),
      "layout " + width,
    );
  }
  await ui.setViewportSize({ width: 1240, height: 820 });
  assert.equal(await submit.innerText(), "应用译名（5）");
  await save();
  assert.equal((await row("1")).manualName, "手动输入");
  assert.ok(!(await row("1")).candidates.some((c) => c.library === second.id));
  assert.equal((await row("3")).choice.library, second.id);
  assert.equal((await row("4")).choice.name, "Half-Life");
  assert.equal((await row("6")).choice.library, "manual");
  assert.notEqual((await row("2")).choice.library, second.id);
  const backup = (await api("backups")).find((b) => b.label === "AI 重译");
  assert.ok(backup);
  assert.equal(
    (await api("queryLogs", { appId: "3", limit: 1 })).rows[0].action,
    "AI 重译",
  );
  console.log(
    "AI menu, prompt, skip, manual precedence, retries and separate writes OK",
  );
  // Replacing a result on the already-selected source still needs undo history.
  await open(3, true);
  assert.equal(await $("#retranslatePrompt").inputValue(), "只整理已有译名");
  await $("#reviewPrompt summary").click();
  await $("#reviewPrompt button").click();
  assert.equal(
    await $("#retranslatePrompt").inputValue(),
    defaultRetranslatePrompt,
  );
  await worker.evaluate(() => (globalThis.suffix = "修订"));
  await start.click();
  await wait(() => submit.isEnabled());
  await save();
  assert.equal((await row("3")).choice.name, "空洞骑士：丝之歌修订");
  const history = (await api("history", { id: "3" }))[0];
  assert.equal(history.beforeAI.name, "空洞骑士：丝之歌");
  await api("undo", { id: "3", key: history.key });
  assert.equal((await row("3")).choice.name, "空洞骑士：丝之歌");
  assert.equal((await row("3")).choice.library, second.id);
  await api("restore", { id: backup.id });
  assert.equal((await row("1")).choice.name, names[1]);
  assert.equal((await row("3")).choice.name, names[3]);
  assert.ok(!(await row("3")).candidates.some((c) => c.library === second.id));
  assert.equal(
    (await api("snapshot")).prefs.retranslatePrompt,
    defaultRetranslatePrompt,
  );
  const target = (await api("snapshot")).libs.find((l) => l.id === second.id);
  const config = { library: target.id, revision: target.revision };
  const snapshot = async (ids) =>
    (await api("previewRetranslation", { ...config, ids })).map((r) => ({
      id: r.id,
      revision: r.revision,
      name: "新值",
      manual: false,
    }));
  const apply = (items) => api("applyRetranslation", { ...config, items });
  const draft = await snapshot(["1", "3"]);
  await edit("3", "lock");
  await assert.rejects(apply(draft), /变化/);
  assert.equal((await row("1")).choice.name, names[1]);
  await edit("3", "unlock");
  await assert.rejects(apply(await snapshot(["7"])), /变化/);
  const two = await snapshot(["1", "3"]);
  await apply([two[1]]);
  await assert.rejects(apply(two), /变化/);
  assert.equal((await row("1")).choice.name, names[1]);
  await assert.rejects(apply([{ ...two[0], name: " ".repeat(4) }]), /无效/);
  console.log("Same-source cache history, rollback and atomic conflicts OK");

  // A delayed refresh from the conflict fixture closes menus on changed rows.
  await $('#rows [data-game="3"]')
    .getByText("新值", { exact: true })
    .first()
    .waitFor();
  await worker.evaluate(() => (globalThis.delayed = true));
  const beforeCancel = (await calls()).length;
  const backupCount = (await api("backups")).length;
  await open(1, true);
  await start.click();
  await wait(async () => (await calls()).length > beforeCancel);
  await back.click();
  await $("#discardCheck button").first().click();
  assert.ok(await submit.isVisible());
  await abandon();
  await wait(() => worker.evaluate(() => aborts >= 2));
  assert.equal((await api("backups")).length, backupCount);
  assert.equal((await row("1")).choice.name, names[1]);
  await open(1, true);
  await start.click();
  await wait(async () => (await calls()).length > beforeCancel + 1);
  await ui.reload();
  await wait(() => worker.evaluate(() => aborts >= 3));
  assert.ok(!(await $("#nameReview").count()));
  assert.equal((await row("1")).choice.name, names[1]);
  console.log("Discard and page reload abort without applying previews OK");

  // Steam's parent_appid is authoritative, including when a title has no prefix.
  await worker.evaluate(() => {
    globalThis.delayed = false;
    globalThis.metadataRequests = [];
    globalThis.relatedRequests = [];
    globalThis.fetch = async (url, options) => {
      if (!url.endsWith("/chat/completions")) {
        const ids = JSON.parse(new URL(url).searchParams.get("input_json")).ids;
        const records = ids.map(({ appid }) => {
          const queried = metadataRequests.includes(appid);
          metadataRequests.push(appid);
          const base = {
            42: 41,
            43: 41,
            44: 999,
            45: 45,
            46: 41,
            47: 41,
            48: 41,
            49: 41,
            51: 42,
            53: 41,
            54: 4294967296,
          }[appid];
          if (appid === 47 && queried) throw new Error("Steam unavailable");
          return {
            id: appid,
            appid,
            success: 1,
            item_type: 0,
            type:
              { 43: 0, 46: 11, 48: 1, 49: 13, 51: 12, 53: 1, 54: 6 }[appid] ??
              (base ? 4 : 0),
            related_items: {
              parent_appid:
                [46, 47].includes(appid) && !queried ? undefined : base,
            },
          };
        });
        return Response.json({ response: { store_items: records.reverse() } });
      }
      const { messages } = JSON.parse(options.body);
      const items = JSON.parse(messages[1].content);
      relatedRequests.push({ items, instruction: messages[0].content });
      const rows = [...items].reverse().map((i) => ({
        appid: i.appid,
        name: i.translation.replace("旧称", i.baseTranslation || "旧称"),
      }));
      return Response.json({
        choices: [{ message: { content: JSON.stringify(rows) } }],
      });
    };
  });
  const titlesWithParents = [
    "Base",
    "Expansion - Winter",
    "Expansion Game",
    "Expansion - Other",
    "Expansion - Self",
    "Expansion - Soundtrack",
    "Expansion - Unknown",
    "Expansion Demo",
    "Expansion Editor",
    null,
    "Expansion Playtest",
    "Expansion Unrelated",
    null,
    "Expansion Software",
  ];
  await set("includeTools", true);
  await add(
    titlesWithParents.flatMap((original, i) =>
      original ? [{ id: String(i + 41), original }] : [],
    ),
  );
  const client = await ctx.newPage();
  await client.route("https://steamloopback.host/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<body></body>" }),
  );
  await client.addInitScript(() => {
    window.appStore = {
      allApps: [
        {
          appid: 50,
          app_type: 4,
          display_name: "Expansion Client Tool",
          optional_parent_app_id: 41,
        },
        { appid: 53, app_type: 8, display_name: "Expansion Legacy Demo" },
      ],
    };
  });
  await client.goto("https://steamloopback.host/index.html");
  await wait(async () => (await row("50"))?.appType === 4);
  await client.close();
  await api("save", {
    lib: {
      platform: "local",
      enabled: true,
      name: "关联应用词典",
      names: {
        41: "本体旧译名",
        42: "旧称 冬日",
        43: "旧称 特别版",
        44: "无本体译名",
        45: "无效关联",
        46: "原声带",
        47: "无法查证",
        48: "旧称 试玩版",
        49: "旧称 编辑器",
        50: "旧称 工具",
        51: "测试版",
        52: "无所属关系",
        53: "旧称 旧试玩版",
        54: "无效父级",
      },
    },
  });
  await wait(async () => (await row("47")).appType === 32);
  await edit("41", "manual", "本体新译名");
  await edit("41", "lock");
  await set("aiBatchSize", 5);
  await ui.reload();
  await $("#keyword").fill("Expansion");
  await ui.waitForFunction(
    () => document.querySelector("#games table").ariaRowCount === "14",
  );
  await $("#all").check();
  await open(42);
  assert.match(await $(".review-cost").innerText(), /可用的本体译名/);
  assert.equal(await worker.evaluate(() => relatedRequests.length), 0);
  await start.click();
  await start.waitFor({ state: "hidden" });
  const batches = await worker.evaluate(() => relatedRequests);
  const sent = batches.flatMap((r) => r.items);
  assert.equal(sent.length, 13);
  assert.deepEqual(
    sent
      .filter((i) => i.baseTranslation)
      .map((i) => [i.appid, i.baseTranslation]),
    [
      ["42", "本体新译名"],
      ["43", "本体新译名"],
      ["46", "本体新译名"],
      ["48", "本体新译名"],
      ["49", "本体新译名"],
      ["50", "本体新译名"],
      ["51", "旧称 冬日"],
      ["53", "本体新译名"],
    ],
  );
  assert.match(
    batches[0].instruction,
    /试玩版、音轨、工具、DLC.*不要补加本体名/,
  );
  assert.equal(await input(42).inputValue(), "本体新译名 冬日");
  assert.equal(await input(46).inputValue(), "原声带");
  assert.equal(await input(48).inputValue(), "本体新译名 试玩版");
  assert.equal(await input(49).inputValue(), "本体新译名 编辑器");
  assert.equal(await input(50).inputValue(), "本体新译名 工具");
  assert.equal(await $(".review-base:visible").count(), 8);
  assert.equal(
    await worker.evaluate(() => metadataRequests.includes(50)),
    false,
  );
  assert.match(
    await $('[data-app="42"] .review-base').innerText(),
    /本体新译名/,
  );
  assert.equal(
    await worker.evaluate(
      () => metadataRequests.filter((id) => id === 42).length,
    ),
    1,
  );
  assert.equal(
    await worker.evaluate(
      () => metadataRequests.filter((id) => id === 46).length,
    ),
    2,
  );
  await ui.screenshot({
    path: "output/playwright/retranslate-parents.png",
    animations: "disabled",
    style: "progress::-webkit-progress-value { transition: none !important; }",
  });
  await save();
  assert.equal((await row("41")).choice.name, "本体新译名");
  assert.equal((await row("41")).mode, "locked");
  assert.equal((await row("42")).choice.name, "本体新译名 冬日");
  assert.equal((await row("46")).choice.name, "原声带");
  // Refreshing a base translation must not require another metadata lookup.
  await edit("41", "unlock");
  await edit("41", "manual", "本体改名");
  await ui.reload();
  await $("#keyword").fill("Expansion");
  await open(53, true);
  await start.click();
  await start.waitFor({ state: "hidden" });
  assert.match(await $('[data-app="53"] .review-base').innerText(), /本体改名/);
  assert.equal(
    await worker.evaluate(
      () => metadataRequests.filter((id) => id === 53).length,
    ),
    1,
  );
  await abandon();
  console.log(
    "Base references: DLC, game, soundtrack, demo, tools, playtest, client and fallback OK",
  );

  const many = Array.from({ length: 1000 }, (_, i) => ({
    id: String(1000 + i),
    original: "Sample " + i,
  }));
  for (let i = 0; i < many.length; i += 100) await add(many.slice(i, i + 100));
  await api("save", {
    lib: {
      platform: "local",
      name: "长列表",
      enabled: true,
      names: Object.fromEntries(many.map((i) => [i.id, "示例" + i.id])),
    },
  });
  await ui.reload();
  await $("#keyword").fill("Sample");
  await ui.waitForFunction(
    () => document.querySelector("#games table").ariaRowCount === "1001",
  );
  await $("#all").check();
  await open(1000);
  assert.equal(
    await $("#checkList table").getAttribute("aria-rowcount"),
    "1001",
  );
  assert.ok((await $(".check-row").count()) < 100);
  await input(1000).fill("第一项");
  await box(1000).uncheck();
  await $("#checkList").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await input(1999).fill("最后一项");
  await $("#checkList").evaluate((el) => {
    el.scrollTop = 0;
  });
  assert.equal(await input(1000).inputValue(), "第一项");
  assert.ok(!(await box(1000).isChecked()));
  await pick(filter, "manual");
  assert.equal(await $(".check-row").count(), 2);
  await abandon();
  assert.equal(await $("#keyword").inputValue(), "Sample");
  assert.equal((await calls()).length, beforeCancel + 2);
  console.log(
    "1,000 rows, virtual scrolling, manual drafts, selection and navigation OK",
  );
  await $("#keyword").fill("Stardew Valley");
  await worker.evaluate(() => {
    globalThis.delayed = false;
    globalThis.fetch = async (url) => {
      if (url.endsWith("/chat/completions"))
        return new Response(null, { status: 429 });
      return Response.json({ response: { store_items: [] } });
    };
  });
  await open(1, true);
  await start.click();
  await $("#checkError").filter({ hasText: "429" }).waitFor();
  await $("#retryNames").waitFor();
  await input(1).fill("x".repeat(513));
  assert.ok(await submit.isDisabled());
  await input(1).fill("限流后手动编辑");
  assert.ok(await submit.isEnabled());
  await abandon();
  const blocked = (await api("snapshot")).libs.find((l) => l.id === second.id);
  assert.ok(blocked.blocked && !blocked.canRetranslate);
  assert.equal((await row("1")).choice.name, names[1]);
  await api("save", { lib: { ...target, model: "changed-model" } });
  await assert.rejects(apply([two[0]]), /翻译源已变更/);
  console.log("Throttled source and stale configuration rejected OK");
  assert.deepEqual(errors, []);
} finally {
  await ctx.close();
}

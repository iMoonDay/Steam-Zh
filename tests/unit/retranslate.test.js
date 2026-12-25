import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultRetranslatePrompt,
  validatePref,
  cached,
  libraryEntries,
} from "../../extension/shared/model.js";
import { queryRetranslation } from "../../extension/background/providers.js";

const source = {
  model: "mock",
  endpoint: "https://mock.test/v1",
  key: "dummy",
};
const items = [
  "Stardew Valley",
  "DOOM + DOOM II",
  "Half-Life",
  "A",
  "B",
  "C",
  "D",
  "E",
].map((title, i) => ({
  title,
  appid: String(i + 1),
  translation:
    ["星露谷物语（Stardew Valley）", "毁灭战士1+2", "半条命"][i] ?? "原译名",
}));
test("重译提示词独立、可恢复且限制长度", () => {
  assert.equal(
    validatePref("retranslatePrompt", "  "),
    defaultRetranslatePrompt,
  );
  assert.match(defaultRetranslatePrompt, /不根据原名补充/);
  assert.match(defaultRetranslatePrompt, /东线41-45/);
  assert.throws(() => validatePref("retranslatePrompt", "a".repeat(4001)));
  assert.equal(validatePref("retranslatePrompt", " 定制 "), "定制");
});
test("重译只发送原名、原译名和 AppID，允许英文专名及无变化，隔离错项", async (t) => {
  const names = [
    { appid: 3, name: "Half-Life" },
    { appid: "1", name: "星露谷物语" },
    { appid: 2, name: "毁灭战士1+2" },
    { appid: 4, name: "重复" },
    { appid: 4, name: "重复2" },
    { appid: 6, name: "\n坏" },
    { appid: 7, name: " " },
    { appid: 8, name: "A".repeat(513) },
    { appid: 9, name: "无关" },
  ];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://mock.test/v1/chat/completions");
    const { model, messages } = JSON.parse(options.body);
    assert.equal(model, "mock");
    assert.ok(messages[0].content.startsWith("自定重译要求"));
    assert.doesNotMatch(messages[0].content, /baseTranslation/);
    assert.deepEqual(JSON.parse(messages[1].content), items);
    return Response.json({
      choices: [{ message: { content: JSON.stringify(names) } }],
    });
  });
  const results = await queryRetranslation(
    items,
    source,
    new AbortController().signal,
    "自定重译要求",
  );
  assert.deepEqual(
    results.slice(0, 3).map((r) => r.name),
    ["星露谷物语", "毁灭战士1+2", "Half-Life"],
  );
  assert.match(results[3].error, /重复/);
  assert.match(results[4].error, /遗漏/);
  assert.ok(results.slice(5).every((r) => r.error));
});
test("关联类型只统一原译名已有的本体名，混合批次按条目隔离", async (t) => {
  const input = [
    {
      appid: "20",
      title: "Game - Winter",
      translation: "老译名 冬日",
      baseTranslation: "本体译名",
    },
    {
      appid: "21",
      title: "Game - Summer",
      translation: "夏日",
      baseTranslation: "本体译名",
    },
    { appid: "22", title: "Another", translation: "另一款游戏" },
    {
      appid: "23",
      title: "Portal 2 Demo",
      translation: "传送门二 试玩版",
      baseTranslation: "传送门2",
    },
  ];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    const { messages } = JSON.parse(options.body);
    assert.deepEqual(JSON.parse(messages[1].content), input);
    assert.match(
      messages[0].content,
      /baseTranslation.*试玩版、音轨、工具、DLC.*统一为本体译名.*不要补加本体名/,
    );
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify([
              { appid: 23, name: "传送门2 试玩版" },
              { appid: 22, name: "另一款游戏" },
              { appid: 21, name: "夏日" },
              { appid: 20, name: "本体译名 冬日" },
            ]),
          },
        },
      ],
    });
  });
  const output = await queryRetranslation(
    input,
    source,
    new AbortController().signal,
    "只整理已有译名",
  );
  assert.deepEqual(
    output.map((r) => r.name),
    ["本体译名 冬日", "夏日", "另一款游戏", "传送门2 试玩版"],
  );
});

test("重译同名缓存只作用于选中的 AI 实例，普通同名仍视为未命中", () => {
  const a = { id: "a", platform: "ai" },
    b = { ...a, id: "b" };
  const state = {
    games: { 1: { original: "Half-Life" } },
    aiCache: {
      "a:1": { name: "Half-Life", retranslated: true, source: "a" },
      "b:1": { name: "Half-Life", source: "b" },
    },
  };
  assert.equal(cached(state, a, "1").name, "Half-Life");
  assert.equal(libraryEntries(state, a)["1"].name, "Half-Life");
  assert.equal(cached(state, b, "1").name, "");
});

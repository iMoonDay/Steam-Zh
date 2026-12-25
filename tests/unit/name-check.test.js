import test from "node:test";
import assert from "node:assert/strict";
import {
  checkNameFormat,
  formatPresets,
} from "../../extension/shared/name-check.js";

const cases = [
  [
    "游戏™ - 重制版：序章！",
    "游戏 重制版 序章",
    "游戏 重制版：序章",
    "游戏 - 重制版：序章！",
  ],
  [
    "星海 : 远征：序章",
    "星海 远征 序章",
    "星海：远征 序章",
    "星海 : 远征：序章",
  ],
  [" \tA®B　 C\n©™ ", "AB C", "AB C", "AB C"],
  ["：++A:::／ B：", "A B", "A：B", "：++A:::／ B："],
  ["©️🚀™️---‼️", "", "", "🚀---‼️"],
  [
    "Half-Life™ ２ / 第Ⅲ章",
    "Half-Life ２ 第Ⅲ章",
    "Half-Life ２ 第Ⅲ章",
    "Half-Life ２ / 第Ⅲ章",
  ],
  ["A👩‍🚀B", "A B", "A B", "A👩‍🚀B"],
];
for (const [index, preset] of Object.keys(formatPresets).entries()) {
  test(formatPresets[preset] + " preserves words and is idempotent", () => {
    for (const [input, ...expected] of cases) {
      const result = checkNameFormat(input, preset);
      assert.equal(result.suggestion, expected[index]);
      assert.equal(result.changed, input !== result.suggestion);
      assert.equal(result.changed, result.reasons.length > 0);
      assert.deepEqual(checkNameFormat(result.suggestion, preset), {
        changed: false,
        reasons: [],
        suggestion: result.suggestion,
      });
    }
    const valid = "Cafe\u0301 旅人2 𠮷 हिंदी ゲーム";
    assert.equal(checkNameFormat(valid, preset).changed, false);
  });
}
test("冒号可选，位置错误或数量不对时说明原因", () => {
  assert.equal(checkNameFormat("甲：乙", "colon").changed, false);
  assert.equal(checkNameFormat("甲乙", "colon").changed, false);
  assert.deepEqual(checkNameFormat("甲：", "colon").reasons, ["冒号位置不当"]);
  assert.deepEqual(checkNameFormat("甲 : 乙：丙", "colon").reasons, [
    "半角冒号",
    "冒号旁有空格",
    "多个冒号",
  ]);
  assert.throws(() => checkNameFormat("甲", "constructor"), /未知/);
});

test("数字范围、合集和专名保留符号，严格检查仍可拆分", () => {
  for (const name of [
    "东线41-45",
    "毁灭战士1+2",
    "1 + 2 + 3",
    "１９４１–４５",
    "版本1.5.2",
    "第1/2章",
    "C++ 教程",
    "C# 工具",
    "NieR:Automata",
    "Half-Life 2",
    "Baldur's Gate",
    "D&D",
  ]) {
    for (const preset of ["plain", "colon"]) {
      assert.deepEqual(checkNameFormat(name, preset), {
        suggestion: name,
        reasons: [],
        changed: false,
      });
      assert.ok(checkNameFormat(name, preset, false).changed, name);
    }
    assert.equal(checkNameFormat(name, "clean", false).suggestion, name);
  }
  assert.equal(
    checkNameFormat("红色管弦乐：东线41-45", "colon").changed,
    false,
  );
  assert.equal(
    checkNameFormat("毁灭战士1+2", "plain", false).suggestion,
    "毁灭战士1 2",
  );
});

test("仅报告和清理实际分隔符，专名冒号不占用副标题名额", () => {
  for (const [name, expected] of [
    ["NieR:Automata : 序章：结局", "NieR:Automata：序章 结局"],
    ["Half-Life - 重制版™", "Half-Life 重制版"],
    ["合集1+2：版本1.5！", "合集1+2：版本1.5"],
    ["甲-乙 + 丙++ 2-重制版", "甲 乙 丙 2 重制版"],
    ["Game - Demo", "Game Demo"],
    ["Game: Demo", "Game：Demo"],
    ["A--B 1++2", "A B 1 2"],
  ]) {
    assert.equal(checkNameFormat(name, "colon").suggestion, expected);
    assert.equal(checkNameFormat(expected, "colon").changed, false);
  }
  assert.deepEqual(checkNameFormat("东线41-45！", "colon").reasons, [
    "不允许的符号 ！",
  ]);
});

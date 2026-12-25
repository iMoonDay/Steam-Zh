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
    "Half Life ２ 第Ⅲ章",
    "Half Life ２ 第Ⅲ章",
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

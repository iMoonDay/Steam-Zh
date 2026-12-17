import assert from "node:assert/strict";
import test from "node:test";
import "../../extension/shared/wishlist.js";

test("wishlist rejects standalone price, discount and free labels", () => {
  for (const text of [
    "¥ 35",
    "￥19.99",
    "HK$ 98.00",
    "NT$ 1,280",
    "$4.99 USD",
    "3,99 €",
    "₩ 11,000",
    "1 399 ₽",
    "R$ 25,99",
    "12.50元",
    "CNY 48",
    "CHF 19.90",
    "-75%",
    "−30% ¥ 98 ¥ 68.60",
    "免费开玩",
    "免费",
    "Free to Play",
  ])
    assert.equal(globalThis.steamWishlistPrice(text), true, text);
});

test("wishlist keeps numeric titles and words with currency characters", () => {
  for (const text of [
    "2048",
    "198X",
    "100% Orange Juice",
    "PAYDAY 2",
    "Free Solo",
    "The $1 Game",
    "Portal 2",
    "价格人生",
    "Half-Life 2",
  ])
    assert.equal(globalThis.steamWishlistPrice(text), false, text);
});

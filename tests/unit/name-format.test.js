import test from "node:test";
import assert from "node:assert/strict";
import { defaults, upgradePrefs, validatePref } from "../../extension/shared/model.js";
import "../../extension/shared/name-format.js";

test("English title is distinct from the page title and translation", () => {
  const prefs = {
    ...defaults,
    display: "custom",
    nameTemplate: validatePref("nameTemplate", "{英文原名}"),
  };
  const english = globalThis.steamNameFormatter(prefs);
  assert.equal(english(undefined, "傳送門", "Portal"), "Portal");
  assert.equal(english("传送门", "傳送門"), "傳送門");
  const both = globalThis.steamNameFormatter({
    ...prefs,
    nameTemplate: "{译名} / {原名} / {英文原名}",
  });
  assert.equal(both("传送门", "傳送門", "Portal"), "传送门 / 傳送門 / Portal");
});

test("Custom names apply ordered literal and regex replacements only to translations", () => {
  const replacements = validatePref("replacements", [
    { find: ".", replace: "$1", regex: false },
    { find: "(门)(2)", replace: "$2$1", regex: true },
    { find: "™", replace: "", regex: false },
  ]);
  const format = globalThis.steamNameFormatter({
    ...defaults,
    replacements,
    display: "custom",
    nameTemplate: "{原名} / {译名}",
  });
  assert.equal(format("门2..™", "Game™"), "Game™ / 2门$1$1");
  assert.equal(format("™", "Game™"), "Game™");
  assert.equal(format(undefined, "Game™"), "Game™");
});

test("Old clean setting, template and rule validation", () => {
  const prefs = {
    ...defaults,
    ...upgradePrefs({ clean: true }),
    display: "originalFirst",
  };
  assert.equal(
    globalThis.steamNameFormatter(prefs)("门®™", "Game™"),
    "Game™（门）",
  );
  assert.deepEqual(upgradePrefs({ clean: false }), { replacements: [] });
  assert.throws(() => validatePref("nameTemplate", "{}"), /译名/);
  assert.throws(
    () =>
      validatePref("replacements", [{ find: "[", replace: "", regex: true }]),
    /第 1 条/,
  );
  assert.throws(
    () =>
      validatePref("replacements", [{ find: "", replace: "", regex: false }]),
    /第 1 条/,
  );
});

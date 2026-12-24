import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function checkTemplates(native, message) {
  const root = fileURLToPath(new URL("../../extension/", import.meta.url));
  const hits = [];
  for (const path of readdirSync(root, { recursive: true })) {
    if (!/\.(?:html|js)$/.test(path) || /^vendor[\\/]/.test(path)) continue;
    const source = readFileSync(join(root, path), "utf8");
    for (const match of source.matchAll(native)) {
      const line = source.slice(0, match.index).split("\n").length;
      hits.push(`${path}:${line}`);
    }
  }
  assert.equal(hits.length, 0, message + "\n" + hits.join("\n"));
}
test("extension UI uses project pickers instead of native dropdowns", () => {
  checkTemplates(
    /<(?:select|option)(?=[\s>])|\bcreateElement\s*\(\s*["'`](?:select|option)["'`]/gi,
    "请复用项目的 picker() 或 sourcePicker()。",
  );
});
test("UI templates use shared tooltips and confirmation panels", () => {
  checkTemplates(
    /\bwindow\.(?:confirm|alert|prompt)\s*\(|<[\w-]+\b[^<>]*\stitle\s*=\s*["']/gi,
    "请使用 data-tip、项目弹窗或行内提示。",
  );
});

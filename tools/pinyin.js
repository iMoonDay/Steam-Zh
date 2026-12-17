import { copyFileSync } from "node:fs";
copyFileSync(
  "node_modules/pinyin-pro/dist/index.js",
  "extension/vendor/pinyin-pro.js",
);
copyFileSync("node_modules/pinyin-pro/LICENSE", "extension/vendor/PINYIN-LICENSE.txt");

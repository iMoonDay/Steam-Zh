import { copyFileSync } from "node:fs";
copyFileSync(
  "node_modules/pinyin-pro/dist/index.js",
  "extension/pinyin-pro.js",
);
copyFileSync("node_modules/pinyin-pro/LICENSE", "extension/PINYIN-LICENSE.txt");

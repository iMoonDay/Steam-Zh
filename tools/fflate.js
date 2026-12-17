import { copyFileSync } from "node:fs";
copyFileSync("node_modules/fflate/esm/browser.js", "extension/vendor/fflate.js");
copyFileSync("node_modules/fflate/LICENSE", "extension/vendor/FFLATE-LICENSE.txt");

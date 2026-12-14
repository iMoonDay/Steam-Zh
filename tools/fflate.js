import { copyFileSync } from "node:fs";
copyFileSync("node_modules/fflate/esm/browser.js", "extension/fflate.js");
copyFileSync("node_modules/fflate/LICENSE", "extension/FFLATE-LICENSE.txt");

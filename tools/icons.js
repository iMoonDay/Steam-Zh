import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
const dir = "node_modules/lucide-static/";
const names =
  "grip-vertical rotate-ccw play pause languages library-big settings-2 gamepad-2 search plus upload download pencil trash-2 refresh-cw lock-keyhole lock-keyhole-open eye-off chevron-left chevron-right check x hard-drive cloud cloud-off list-filter file-json folder-input list-checks book-open globe arrow-left wifi-off history ellipsis copy eye eraser".split(
    " ",
  );
const icons = names.map((name) => {
  const svg = readFileSync(dir + "icons/" + name + ".svg", "utf8");
  return (
    '<symbol viewBox="0 0 24 24" id="' +
    name +
    '">' +
    svg.split(">\n").slice(2).join(">\n").replace("</svg>", "") +
    "</symbol>"
  );
});
writeFileSync(
  "extension/icons.svg",
  '<svg xmlns="http://www.w3.org/2000/svg">' + icons.join("\n") + "</svg>",
);
copyFileSync(dir + "LICENSE", "extension/vendor/LUCIDE-LICENSE.txt");

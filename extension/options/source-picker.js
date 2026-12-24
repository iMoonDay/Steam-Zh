import { sourceOptionsHTML } from "./view.js";
import { bindPicker } from "../shared/ui/picker.js";
export { fieldPickers } from "../shared/ui/picker.js";

export function sourcePicker(rows, panel, findRow, choose) {
  let row;
  const picker = bindPicker(panel, (_, option) =>
    choose(row.id, option.dataset.library, option.dataset.smartKey),
  );
  rows.addEventListener("click", (e) => {
    const button = e.target.closest("[data-source-game]");
    if (!button) return;
    row = findRow(button.dataset.sourceGame);
    panel.innerHTML = sourceOptionsHTML(row);
    globalThis.steamSmartMenu(panel);
    picker.open(button);
  });
  return () => {
    if (!panel.matches(":popover-open")) return;
    const button = rows.querySelector(`[data-source-game="${row.id}"]`);
    if (
      !button ||
      sourceOptionsHTML(findRow(row.id)) !== sourceOptionsHTML(row)
    )
      return picker.close();
    picker.sync(button);
  };
}

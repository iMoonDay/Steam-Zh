export function escape(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export const icon = (name) =>
  `<svg aria-hidden="true"><use href="icons.svg#${name}"></use></svg>`;
export const button = (
  action,
  image,
  label,
  id = "",
  compact = false,
  disabled = false,
) =>
  `<button type="button" data-action="${action}" data-id="${escape(id)}" data-tip="${escape(label)}" aria-label="${escape(label)}" class="${compact ? "icon" : ""}" ${disabled ? "disabled" : ""}>${icon(image)}${compact ? "" : escape(label)}</button>`;

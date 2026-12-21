import { rowHTML } from "./view.js";

export function gameWindow(body, selected) {
  const list = body.closest(".scroll");
  const table = body.parentElement;
  const header = table.tHead;
  const top = document.createElement("tbody");
  const bottom = document.createElement("tbody");
  for (const spacer of [top, bottom]) {
    spacer.setAttribute("aria-hidden", "true");
    spacer.innerHTML =
      '<tr style="display:table-row;border:0"><td colspan="6" style="padding:0;border:0"></td></tr>';
  }
  body.before(top);
  body.after(bottom);
  let rows = [],
    positions = [0],
    heights = new WeakMap(),
    width, sortKey;
  let first = 0,
    last = 0;
  const buffer = 24;
  function offsets() {
    const estimate = (matchMedia("(max-width:910px)").matches ? 100 : 66) +
      (sortKey === "addedAt" || sortKey === "modifiedAt" ? 18 : 0);
    positions = [0];
    for (const row of rows)
      positions.push(positions.at(-1) + (heights.get(row) ?? estimate));
  }
  function indexAt(y) {
    let low = 0,
      high = rows.length;
    while (low + 1 < high) {
      const mid = (low + high) >> 1;
      if (positions[mid] <= y) low = mid;
      else high = mid;
    }
    return low;
  }
  const indexOf = (box) => first + box.closest("tr").sectionRowIndex;
  function draw(target, force = false) {
    const start = target ?? indexAt(list.scrollTop);
    const end = indexAt(positions[start] + list.clientHeight) + 1;
    if (
      !force &&
      (first === 0 || start >= first + 8) &&
      (last === rows.length || end <= last - 8)
    )
      return;
    const small = rows.length <= 2 * buffer;
    first = small ? 0 : Math.max(0, start - buffer);
    last = small ? rows.length : Math.min(rows.length, end + buffer);
    const focused = document.activeElement.dataset.row;
    // Keep unchanged nodes stable while notifications refresh nearby rows.
    const old = new Map(Array.from(body.rows, (tr) => [tr.dataset.game, tr]));
    let next = body.firstElementChild;
    for (let i = first; i < last; i++) {
      const row = rows[i];
      const html = rowHTML(row, selected.has(row.id), sortKey);
      let tr = old.get(row.id);
      if (!tr || tr.sourceHTML !== html) {
        const temp = document.createElement("tbody");
        temp.innerHTML = html;
        tr = temp.firstElementChild;
        tr.dataset.game = row.id;
        tr.sourceHTML = html;
      }
      tr.querySelector("[data-row]").checked = selected.has(row.id);
      tr.setAttribute("aria-rowindex", i + 2);
      if (next !== tr) body.insertBefore(tr, next);
      next = tr.nextElementSibling;
    }
    while (next) {
      const stale = next;
      next = stale.nextElementSibling;
      stale.remove();
    }
    const anchor = positions[start];
    let changed = false;
    for (const [i, tr] of Array.from(body.rows).entries()) {
      const height = tr.getBoundingClientRect().height;
      if (!height) continue;
      heights.set(rows[first + i], height);
      if (height !== positions[first + i + 1] - positions[first + i])
        changed = true;
    }
    if (changed) offsets();
    top.style.height = positions[first] + "px";
    bottom.style.height = positions.at(-1) - positions[last] + "px";
    top.hidden = first === 0;
    bottom.hidden = last === rows.length;
    if (target === undefined && positions[start] !== anchor)
      list.scrollTop += positions[start] - anchor;
    if (focused && document.activeElement.dataset.row !== focused)
      (body.querySelector('[data-row="' + focused + '"]') || list).focus({
        preventScroll: true,
      });
  }
  list.addEventListener("scroll", () => draw());
  new ResizeObserver(() => {
    if (!list.clientWidth) return;
    if (width !== list.clientWidth) {
      width = list.clientWidth;
      heights = new WeakMap();
      offsets();
      draw(undefined, true);
    } else draw();
  }).observe(list);

  return {
    get rows() {
      return rows;
    },
    reset(next, key) {
      if (key !== sortKey) heights = new WeakMap();
      sortKey = key;
      rows = next;
      table.setAttribute("aria-rowcount", rows.length + 1);
      offsets();
      draw(undefined, true);
    },
    indexOf,
    indexAt(y) {
      draw();
      return indexAt(
        list.scrollTop + y - header.getBoundingClientRect().bottom,
      );
    },
    boxAt(index) {
      if (index < first || index >= last) draw(index);
      return body.rows[index - first].querySelector("[data-row]");
    },
  };
}

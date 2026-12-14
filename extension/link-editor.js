import { $, escape as esc, icon } from "./view.js";
import { defaultGameLinks } from "./game-links.js";

const tool = (key, symbol, label) =>
  `<button type="button" class="icon" data-link-tool="${key}" data-tip="${label}" aria-label="${label}">${icon(symbol)}</button>`;

function controls(type) {
  return `<div class="actions">
    ${tool("up", "chevron-left", "上移" + type)}
    ${tool("down", "chevron-right", "下移" + type)}
    ${tool("remove", "trash-2", "删除" + type)}
  </div>`;
}

function linkRow(link = {}) {
  return `<div class="link-row">
    <input required aria-label="链接名称" placeholder="链接名称" value="${esc(link.name)}">
    <input required aria-label="链接地址" placeholder="https://example.com/{appid}" value="${esc(link.url)}" spellcheck="false">
    ${controls("链接")}
  </div>`;
}

function groupRow(group = { links: [] }) {
  return `<div class="link-group">
    <div class="link-heading">
      <input required aria-label="分组名称" placeholder="分组名称" value="${esc(group.name)}">
      <button type="button" data-link-tool="add">${icon("plus")}添加链接</button>
      ${controls("分组")}
    </div>
    <div class="link-items">${group.links.map(linkRow).join("")}</div>
  </div>`;
}

function readGroups(list) {
  return Array.from(list.children, (group) => ({
    name: group.querySelector("input").value.trim(),
    links: Array.from(group.querySelectorAll(".link-row"), (row) => {
      const [name, url] = row.querySelectorAll("input");
      return { name: name.value.trim(), url: url.value.trim() };
    }),
  }));
}

export function editLinks(groups, modal, call) {
  modal(
    "相关链接",
    `<div id="linkEditor">
      <div class="link-bar">
        <div><code>{appid}</code> AppID　<code>{name}</code> 译名　<code>{original}</code> 原名</div>
        <button type="button" data-link-tool="group">${icon("plus")}添加分组</button>
      </div>
      <div id="linkGroups">${groups.map(groupRow).join("")}</div>
    </div>`,
    "保存",
    async () => {
      await call("saveGameLinks", { groups: readGroups(list) });
      return "相关链接已保存";
    },
    `<button type="button" id="resetLinks">${icon("rotate-ccw")}恢复默认</button>`,
  );
  const list = $("#linkGroups");
  $("#resetLinks").onclick = () => {
    list.innerHTML = defaultGameLinks.map(groupRow).join("");
    list.scrollTop = 0;
  };
  $("#linkEditor").onclick = (e) => {
    const button = e.target.closest("[data-link-tool]");
    if (!button) return;
    const key = button.dataset.linkTool;
    const row = button.closest(".link-row, .link-group");
    if (key === "group" || key === "add") {
      const parent = key === "group" ? list : row.querySelector(".link-items");
      parent.insertAdjacentHTML(
        "beforeend",
        key === "group" ? groupRow() : linkRow(),
      );
      parent.lastElementChild.querySelector("input").focus();
    } else if (key === "remove") {
      row.remove();
    } else {
      const up = key === "up";
      const neighbor = up ? row.previousElementSibling : row.nextElementSibling;
      if (neighbor) {
        if (up) neighbor.before(row);
        else neighbor.after(row);
      } else if (row.matches(".link-row")) {
        const group = row.closest(".link-group");
        const other = up
          ? group.previousElementSibling
          : group.nextElementSibling;
        if (!other) return;
        const items = other.querySelector(".link-items");
        if (up) items.append(row);
        else items.prepend(row);
      }
      button.focus();
      button.scrollIntoView({ block: "nearest" });
    }
  };
}

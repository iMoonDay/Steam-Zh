import { $, escape as esc, icon } from "../view.js";
import { defaultGameLinks, titleFormats } from "../../shared/game-links.js";

const tool = (key, symbol, label) =>
  `<button type="button" class="icon" data-link-tool="${key}" data-tip="${label}" aria-label="${label}">${icon(symbol)}</button>`;

function controls(type) {
  return `<div class="actions">
    ${tool("up", "chevron-left", "上移" + type)}
    ${tool("down", "chevron-right", "下移" + type)}
    ${tool("remove", "trash-2", "删除" + type)}
  </div>`;
}

function addressInput(url) {
  return `<input class="link-url" required aria-label="链接地址" placeholder="https://example.com/{appid}" value="${esc(url)}" spellcheck="false">`;
}

function formatRow(format) {
  return `<div class="link-format">
    <input required aria-label="格式名称" placeholder="格式名称" value="${esc(format.name)}">
    ${addressInput(format.url)}
    ${controls("格式")}
  </div>`;
}

function formatList(formats) {
  return `<div class="link-formats">${formats.map(formatRow).join("")}</div>`;
}

function linkRow(link = {}) {
  return `<div class="link-row">
    <div class="link-main">
      <input required aria-label="链接名称" placeholder="链接名称" value="${esc(link.name)}">
      ${link.formats ? "" : addressInput(link.url)}
      <button type="button" data-link-tool="format">${icon("plus")}添加格式</button>
      ${controls("链接")}
    </div>
    ${link.formats ? formatList(link.formats) : ""}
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
      const [title, url] = row.querySelectorAll(".link-main input");
      const name = title.value.trim();
      if (url) return { name, url: url.value.trim() };
      const formats = Array.from(
        row.querySelectorAll(".link-format"),
        (item) => {
          const [label, address] = item.querySelectorAll("input");
          return { name: label.value.trim(), url: address.value.trim() };
        },
      );
      return { name, formats };
    }),
  }));
}

export function editLinks(groups, modal, call) {
  modal(
    "相关链接",
    `<div id="linkEditor">
      <div class="link-bar">
        <div>格式名称和网址均可使用 <code>{appid}</code> AppID　<code>{name}</code> 译名　<code>{original}</code> 原名
          <br>点击站点名称时，默认打开排在第一位的格式。</div>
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
    const row = button.closest(".link-format, .link-row, .link-group");
    if (key === "group" || key === "add") {
      const parent = key === "group" ? list : row.querySelector(".link-items");
      parent.insertAdjacentHTML(
        "beforeend",
        key === "group" ? groupRow() : linkRow(),
      );
      parent.lastElementChild.querySelector("input").focus();
    } else if (key === "format") {
      const formats = row.querySelector(".link-formats");
      if (formats) {
        formats.insertAdjacentHTML("beforeend", formatRow({}));
      } else {
        const input = row.querySelector(".link-url");
        row.insertAdjacentHTML(
          "beforeend",
          formatList(titleFormats(input.value) ?? [{ url: input.value }, {}]),
        );
        input.remove();
      }
      const field =
        row.querySelector(".link-format input:placeholder-shown") ||
        row.querySelector(".link-format:last-child input");
      field.select();
    } else if (key === "remove") {
      const formats = row.closest(".link-formats");
      row.remove();
      if (formats?.childElementCount === 1) {
        const input = formats.querySelector(".link-url");
        formats
          .closest(".link-row")
          .querySelector('[data-link-tool="format"]')
          .before(input);
        formats.remove();
      }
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

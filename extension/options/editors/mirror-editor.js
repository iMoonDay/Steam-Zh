import { escape as esc, icon, picker } from "../view.js";
const tool = (key, symbol, label) =>
  `<button type="button" data-tool="${key}" class="icon" data-tip="${label}" aria-label="${label}">${icon(symbol)}</button>`;

export function mirrorEditor(root, lib, offline, test) {
  root.innerHTML = `<div class="mirror-bar"><b>只读镜像</b><button type="button" id="addMirror">${icon("plus")}添加镜像</button></div><div class="mirror-list"></div>`;
  const list = root.querySelector(".mirror-list");
  function renumber() {
    Array.from(list.children).forEach((el, i) => {
      el.querySelector("b").textContent = "镜像 " + (i + 1);
      el.querySelector("[data-tool=up]").disabled = i === 0;
      el.querySelector("[data-tool=down]").disabled =
        i === list.children.length - 1;
    });
  }
  function append(m) {
    const el = document.createElement("div");
    el.className = "mirror";
    const field = (key, label, value) =>
      `<label>${label}<input required data-field="${key}" value="${esc(value)}"></label>`;
    el.innerHTML = `<div class="mirror-bar"><b></b>${tool("up", "chevron-left", "上移")}${tool("down", "chevron-right", "下移")}${tool("test", "globe", "测试镜像")}${tool("remove", "trash-2", "删除镜像")}</div>
      <div class="mirror-grid">
        <label>平台${picker('data-field="platform"', { github: "GitHub", gitee: "Gitee" }, m.platform)}</label>
        ${field("repository", "仓库", m.repository)}
        ${field("branch", "分支", m.branch)}
        ${field("path", "文件路径", m.path)}
        <label>访问模式${picker('data-field="access"', { public_read: "公开只读", auth_read: "授权只读" }, m.access)}</label>
        <label hidden>Token<input type="password" autocomplete="new-password" data-field="token"></label>
      </div><small role="status"></small>`;
    const fields = Object.fromEntries(
      [...el.querySelectorAll("[data-field]")].map((f) => [f.dataset.field, f]),
    );
    const { platform, repository, access, token } = fields;
    const feedback = el.querySelector("small");
    function auth() {
      const active = access.value === "auth_read";
      const reuse =
        m.access === "auth_read" &&
        platform.value === m.platform &&
        repository.value === m.repository;
      token.parentElement.hidden = !active;
      token.disabled = !active;
      token.required = active && !reuse;
      token.placeholder = reuse ? "留空以保留现有令牌" : "镜像仓库访问令牌";
      token.value = "";
    }
    platform.onchange = repository.oninput = access.onchange = auth;
    auth();
    el.oninput = () => (feedback.textContent = "");
    el.readSource = () => ({
      sourceId: m.sourceId,
      ...Object.fromEntries(
        Object.entries(fields).map(([k, f]) => [k, f.value.trim()]),
      ),
    });
    const testButton = el.querySelector("[data-tool=test]");
    testButton.disabled = offline;
    el.onclick = async (e) => {
      const key = e.target.closest("button")?.dataset.tool;
      if (key === "remove") el.remove();
      else if (key === "up") list.insertBefore(el, el.previousElementSibling);
      else if (key === "down") list.insertBefore(el.nextElementSibling, el);
      else if (key === "test") {
        if (!Object.values(fields).every((f) => f.reportValidity())) return;
        testButton.disabled = true;
        feedback.textContent = "正在测试连接";
        try {
          const count = await test(el.readSource());
          feedback.textContent = "读取成功 · " + count + " 条译名";
          feedback.className = "";
        } catch (error) {
          feedback.className = "bad";
          feedback.textContent = error.message;
        } finally {
          testButton.disabled = false;
        }
      }
      if (key) renumber();
    };
    list.append(el);
    return el;
  }
  for (const m of lib.mirrors ?? []) append(m);
  renumber();
  root.querySelector("#addMirror").onclick = () => {
    const form = root.closest("form").elements;
    const next = append({
      platform: form.platform.value === "github" ? "gitee" : "github",
      repository: form.repository.value,
      branch: form.branch.value,
      path: form.path.value,
    });
    renumber();
    next.querySelector("[data-field=repository]").select();
    next.scrollIntoView({ block: "nearest" });
  };
  return () => Array.from(list.children, (el) => el.readSource());
}

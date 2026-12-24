// Applied inside extension-owned closed shadow roots only.
globalThis.steamPanel = function (shadow, signal) {
  const doc = shadow.ownerDocument;
  globalThis.steamScrollbars(shadow);
  const style = doc.createElement("style");
  style.textContent = `
    :host{--surface:#202930;--text:#f0f5f4;--muted:#a9bfcc;--border:#475b68;--accent:#218367;--hover:#374c59;--focus:#86e0c5;--danger:#ffb1a7;color-scheme:dark}
    :focus-visible{outline:2px solid var(--focus);outline-offset:1px}
    button:enabled:hover{background:var(--hover)}
    button[type=submit]{background:var(--accent)}
    button[type=submit]:enabled:hover{background:#197457}
    input[type=checkbox]{accent-color:var(--accent);width:16px;height:16px;margin:0 5px 0 0;vertical-align:middle}
    [role=tooltip]:not(:popover-open){display:none!important}
    [role=tooltip]{position:fixed;inset:auto;pointer-events:none;margin:0;padding:6px 10px;background:#10191f;border:1px solid var(--border);color:var(--text);border-radius:6px;font:13px/1.5 "Microsoft YaHei UI",sans-serif;max-width:min(320px,94vw);overflow-wrap:anywhere;box-shadow:0 6px 18px #0005}
    @media(forced-colors:none){
      input[type=checkbox]{appearance:none;box-sizing:border-box;background:#142029;border:1px solid #849ca9;border-radius:4px;display:inline-grid;place-content:center;cursor:pointer}
      input[type=checkbox]:checked{background:var(--accent);border-color:var(--focus)}
      input[type=checkbox]:checked::before{content:"";width:8px;height:4px;border:solid white;border-width:0 0 2px 2px;transform:translateY(-1px) rotate(-45deg)}
    }
    dialog{box-sizing:border-box;width:min(374px,94vw);max-height:92vh;padding:20px;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:var(--text);box-shadow:0 16px 48px #0007;font:14px/1.55 "Microsoft YaHei UI",sans-serif;overflow:auto}
    dialog::backdrop{background:#07121bc4}
    dialog h2{font-size:18px;margin:0 0 14px}
    dialog dl{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;padding:12px;margin:0;background:#142029;border-radius:8px}
    dialog dd{text-align:right;margin:0;overflow-wrap:anywhere;font-weight:600}
    dialog dt{color:var(--muted)}
    dialog p{font-size:13px;max-height:none;margin:14px 0;color:#eed4a3}
    dialog footer{justify-content:flex-end;margin-top:18px}
    dialog button{padding:7px 14px}
    dialog button[data-confirm]{background:var(--accent)}
    dialog button[data-confirm]:enabled:hover{background:#197457}
    [aria-invalid=true]{outline:1px solid var(--danger)}
  `;
  const tip = doc.createElement("div");
  tip.id = "steam-zh-tip";
  tip.popover = "manual";
  tip.role = "tooltip";
  shadow.append(style, tip);
  globalThis.steamTooltips(tip, shadow, signal);
};

globalThis.steamConfirm = function (
  shadow,
  signal,
  { source, count, chars, referenceChars = 0 },
) {
  const dialog = shadow.ownerDocument.createElement("dialog");
  dialog.setAttribute("aria-labelledby", "batch-title");
  dialog.setAttribute("aria-describedby", "batch-warning");
  dialog.innerHTML = `<h2 id="batch-title">AI 汉化当前游戏</h2>
    <dl><dt>翻译来源</dt><dd></dd><dt>待翻译</dt><dd></dd><dt>原文字符数</dt><dd></dd></dl>
    <p id="batch-warning">包含本体、DLC、隐藏成就、游戏名称、AppID 及匹配术语，每批附带所有已汉化成就的原译文。AI 服务可能按用量收费。</p>
    <footer><button type="button" autofocus>取消</button><button type="button" data-confirm>开始翻译</button></footer>`;
  const fields = dialog.querySelectorAll("dd");
  fields[0].textContent = source;
  fields[1].textContent = count + " 条";
  fields[2].textContent = chars.toLocaleString("zh-CN");
  dialog
    .querySelector("#batch-warning")
    .prepend("现有参考 " + referenceChars + " 字符。");
  shadow.append(dialog);
  shadow.host.setAttribute("data-confirming", "");
  return new Promise((resolve) => {
    function finish(accepted) {
      signal.removeEventListener("abort", cancel);
      dialog.close();
      dialog.remove();
      shadow.host.removeAttribute("data-confirming");
      resolve(accepted);
    }
    const cancel = () => finish(false);
    signal.addEventListener("abort", cancel, { once: true });
    dialog.oncancel = (e) => {
      e.preventDefault();
      cancel();
    };
    dialog.onclick = (e) => {
      if (!e.isTrusted) return;
      const button = e.target.closest("button");
      if (button) finish(button.hasAttribute("data-confirm"));
    };
    dialog.showModal();
  });
};

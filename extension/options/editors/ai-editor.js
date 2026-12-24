import { families } from "../../shared/texts.js";
import { aiEndpoint, defaultAiPrompt } from "../../shared/model.js";
import { escape as esc, icon, picker, setPickerValue } from "../view.js";

export const aiPresets = {
  国内: {
    DeepSeek: "https://api.deepseek.com/v1",
    "阿里云百炼（通义千问）":
      "https://dashscope.aliyuncs.com/compatible-mode/v1",
    "硅基流动 SiliconFlow": "https://api.siliconflow.cn/v1",
    "月之暗面 Kimi": "https://api.moonshot.cn/v1",
    "智谱 GLM": "https://open.bigmodel.cn/api/paas/v4",
    "火山方舟（豆包）": "https://ark.cn-beijing.volces.com/api/v3",
    百度智能云千帆: "https://qianfan.baidubce.com/v2",
    腾讯混元: "https://api.hunyuan.cloud.tencent.com/v1",
    腾讯云知识引擎: "https://api.lkeap.cloud.tencent.com/v1",
    MiniMax: "https://api.minimaxi.com/v1",
    "阶跃星辰 StepFun": "https://api.stepfun.com/v1",
    "魔搭 ModelScope": "https://api-inference.modelscope.cn/v1",
    讯飞星火: "https://spark-api-open.xf-yun.com/v1",
  },
  海外: {
    OpenAI: "https://api.openai.com/v1",
    "Google Gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "Anthropic Claude": "https://api.anthropic.com/v1",
    OpenRouter: "https://openrouter.ai/api/v1",
    "xAI Grok": "https://api.x.ai/v1",
    Groq: "https://api.groq.com/openai/v1",
    "Mistral AI": "https://api.mistral.ai/v1",
    "Together AI": "https://api.together.xyz/v1",
    "Fireworks AI": "https://api.fireworks.ai/inference/v1",
    "NVIDIA NIM": "https://integrate.api.nvidia.com/v1",
    Cerebras: "https://api.cerebras.ai/v1",
    阿里云百炼国际版: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    "Kimi 国际版": "https://api.moonshot.ai/v1",
    "智谱 Z.ai": "https://api.z.ai/api/paas/v4",
    "MiniMax 国际版": "https://api.minimax.io/v1",
  },
};

export function editAiPrompt(prefs, modal, call) {
  modal(
    "应用名称提示词",
    `<div class="prompt-heading"><label for="globalAiPrompt">提示词（最多 4000 字）</label>
      <button type="button" id="resetGlobalPrompt">${icon("rotate-ccw")}恢复默认</button></div>
    <textarea id="globalAiPrompt" name="aiPrompt" maxlength="4000" spellcheck="false">${esc(prefs.aiPrompt)}</textarea>
    <p>扩展会自动附上游戏名称、AppID、匹配的术语、可用的 Steam 中文商店摘录及返回格式。留空使用内置提示词。</p>
    <p>保存后保留已有译名。新提示词用于后续请求，想重新翻译时可在“翻译管理 → 应用名称”中刷新所选游戏。</p>`,
    "保存",
    ({ aiPrompt }) => call("set", { key: "aiPrompt", value: aiPrompt }),
  );
  const field = document.querySelector("#globalAiPrompt");
  document.querySelector("#resetGlobalPrompt").onclick = () => {
    field.value = defaultAiPrompt;
    field.focus();
  };
}

export function aiFields(lib, field, secret, sharedPrompt) {
  const follow = lib.useGlobalPrompt ?? !lib.prompt;
  const options = { "": "自定义" };
  for (const [region, presets] of Object.entries(aiPresets))
    for (const [name, url] of Object.entries(presets))
      options[url] = `【${region}】${name}`;
  return `<div class="ai-fields">
    <label>服务商预设${picker('id="aiPreset" aria-label="服务商预设"', options, "")}</label>
    ${field("接口地址（OpenAI 兼容）", "endpoint", "https://api.openai.com/v1", 'type="url" autocomplete="off"')}
    ${secret("key", "API Key")}
    <div class="ai-model">
      ${field("模型 ID", "model", "选择或输入模型 ID", 'maxlength="200" autocomplete="off" spellcheck="false"')}
      <button type="button" id="getModels">${icon("refresh-cw")}<span>获取模型</span></button>
    </div>
    <small id="modelStatus" role="status"></small>
    <div id="modelChoices" hidden></div>
    <details><summary>适用范围</summary><p>用于应用名称。勾选成就后，可手动补译或在设置中允许后台补译。</p>
      <div class="text-groups">${Object.entries(families).map(([key,name])=>
        `<label><input type="checkbox" name="aiGroup" value="${key}" ${!lib.textGroups || lib.textGroups.includes(key)?"checked":""}>${name}</label>`).join("")}</div>
    </details>
    <label class="record"><input type="checkbox" name="useGlobalPrompt" ${follow ? "checked" : ""}>使用应用名称通用提示词</label>
    <label id="customPrompt" ${follow ? "hidden" : ""}>独立应用名称提示词
      <textarea id="aiPrompt" name="prompt" rows="6" maxlength="4000" required ${follow ? "disabled" : ""}>${esc(follow ? sharedPrompt : lib.prompt)}</textarea>
    </label>
  </div>`;
}

export function bindAiEditor(form, lib, offline, permission, call) {
  const {
    endpoint,
    key,
    model,
    enabled,
    clearKey,
    aiPreset: preset,
    getModels: fetchButton,
  } = form.elements;
  const status = form.querySelector("#modelStatus");
  const list = form.querySelector("#modelChoices");
  const label = fetchButton.querySelector("span");
  let version = 0,
    models = [];
  function reset() {
    version++;
    models = [];
    list.hidden = true;
    list.replaceChildren();
    status.classList.remove("bad");
    status.textContent = offline ? "离线模式下无法获取模型" : "";
    label.textContent = "获取模型";
    fetchButton.disabled = offline || !!clearKey?.checked;
  }
  function syncPreset() {
    const url = endpoint.value
      .trim()
      .replace(/\/+$/, "")
      .replace(/\/chat\/completions$/, "");
    const options = Array.from(preset.nextElementSibling.content.children);
    setPickerValue(
      preset,
      options.find((item) => item.value === url) ?? options[0],
    );
  }
  preset.onchange = () => {
    endpoint.value = preset.value;
    endpoint.dispatchEvent(new Event("input"));
    if (!preset.value) endpoint.focus();
  };
  endpoint.addEventListener("input", () => {
    syncPreset();
    model.value = "";
    reset();
  });
  key.oninput = reset;
  const required = () => {
    endpoint.required = model.required = enabled.checked && !clearKey?.checked;
  };
  enabled.onchange = required;
  if (clearKey)
    clearKey.onchange = () => {
      required();
      reset();
    };
  const { useGlobalPrompt, prompt } = form.elements;
  useGlobalPrompt.onchange = () => {
    form.querySelector("#customPrompt").hidden = prompt.disabled = useGlobalPrompt.checked;
    if (!prompt.disabled) prompt.focus();
  };
  syncPreset();
  required();
  reset();

  function showModels(filter) {
    const matches = models.filter((id) => id.toLowerCase().includes(filter));
    status.textContent = matches.length
      ? `共 ${matches.length} 个模型`
      : "无匹配模型";
    list.hidden = !matches.length;
    list.replaceChildren(
      ...matches.map((id) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = id;
        button.onclick = () => {
          model.value = id;
          list.hidden = true;
          status.textContent = "";
          model.focus();
        };
        return button;
      }),
    );
  }
  model.oninput = () => {
    if (models.length) showModels(model.value.trim().toLowerCase());
  };
  fetchButton.onclick = async () => {
    reset();
    const current = version;
    const active = () =>
      current === version &&
      fetchButton.isConnected &&
      form.closest("dialog").open;
    fetchButton.disabled = true;
    label.textContent = "获取中…";
    try {
      const url = aiEndpoint(endpoint.value);
      if (!key.value.trim() && !(lib.configured && lib.endpoint === url))
        throw new Error("请为当前接口填写 API Key");
      await permission("ai", url);
      if (!active()) return;
      const ids = await call("listAiModels", {
        id: lib.id,
        endpoint: url,
        key: key.value,
      });
      if (!active()) return;
      models = ids;
      showModels("");
    } catch (error) {
      if (!active()) return;
      status.classList.add("bad");
      status.textContent = error.message + "，可手动填写模型 ID";
    } finally {
      if (active()) {
        fetchButton.disabled = false;
        label.textContent = "获取模型";
      }
    }
  };
}

import { textPreference } from "../shared/texts.js";
import {
  providers,
  online,
  title,
  validId,
  check,
  now,
  httpsURL,
  aiConfig,
  aiPrompt,
  aiEndpoint,
  storeFor,
  cacheKey,
  sourceEntries,
  hasRecord,
} from "../shared/model.js";

export function manualPatch(s, entries, replace) {
  const manual = {},
    games = {};
  for (const [key, entry] of Object.entries(entries)) {
    if (entry === s.manual[key]) continue;
    manual[key] = { ...entry, source: "manual" };
    if (!hasRecord(s, key)) games[key] = { original: "" };
  }
  if (replace)
    for (const key of Object.keys(s.manual))
      if (!entries[key]) manual[key] = null;
  return { manual, games };
}

export function localEntries(values, previous = {}) {
  check(
    values && typeof values === "object" && !Array.isArray(values),
    "请填写 AppID 与译名的 JSON 对象",
  );
  const entries = {};
  for (const [id, value] of Object.entries(values)) {
    check(validId(id), "无效的 AppID " + id);
    const name = title(value);
    const old = previous[id];
    entries[id] =
      old?.name === name
        ? old
        : { ...old, name, locked: false, source: "local", updated_at: now() };
  }
  return entries;
}

function number(value, min, max, label) {
  check(
    value !== "" &&
      Number.isInteger(Number(value)) &&
      value >= min &&
      value <= max,
    label + "须为 " + min + " 至 " + max + " 的整数",
  );
  return Number(value);
}
export function sourceOptions(input) {
  check(online(input), "未知来源类型");
  const type = input.platform;
  const info = providers[type];
  const data = { cacheDays: number(input.cacheDays ?? 7, 1, 365, "缓存天数") };
  if (info.origin) {
    const url = httpsURL(input.endpoint ?? info.origin);
    check(!url.search, "接口基础地址不能包含查询参数");
    data.endpoint = url.href.replace(/\/+$/, "");
  }
  if (type === "json") {
    const template = input.endpoint?.trim();
    httpsURL(template);
    check(
      /^https:\/\/[^/{}\\?#]+\//i.test(template) &&
        /\{(appid|name)\}/.test(template) &&
        !/[{}]/.test(template.replace(/\{(appid|name)\}/g, "")),
      "请在路径或查询参数中使用 {appid} 或 {name}",
    );
    data.endpoint = template;
    data.field = title(input.field);
    check(
      data.field
        .split(".")
        .every(
          (k) => k && !["__proto__", "prototype", "constructor"].includes(k),
        ),
      "返回字段路径无效",
    );
  }
  if (type === "heybox") {
    data.lookupMode = input.lookupMode ?? "auto";
    check(["auto", "json", "html"].includes(data.lookupMode), "查询方式无效");
  }
  if (type === "mymemory")
    data.threshold = number(input.threshold ?? 85, 0, 100, "匹配阈值");
  if (type === "ai") {
    if (input.textGroups !== undefined) data.textGroups = textPreference("textGroups", input.textGroups);
    // Empty means this source follows the current shared prompt.
    data.prompt = input.useGlobalPrompt ? "" : aiPrompt(input.prompt, "");
    if (input.endpoint || input.model || input.enabled) {
      data.endpoint = aiEndpoint(input.endpoint);
      data.model = title(input.model);
      check(data.model.length <= 200, "模型名称过长");
    }
  }
  return data;
}

export function sourceAuth(input, old, previous) {
  const type = input.platform;
  if (input.clearKey) {
    check(!input.enabled, "清除凭据时需停用来源");
    return null;
  }
  if (type === "ai") {
    if (!input.enabled && !input.key && !previous) return null;
    return aiConfig(input, previous);
  }
  const { secret, optionalSecret } = providers[type];
  if (!secret && !optionalSecret) return null;
  const same =
    old && (old.endpoint ?? providers[type].origin) === input.endpoint;
  const key = input.key?.trim() || (same && previous?.key);
  const clientId = input.clientId?.trim() || (same && previous?.clientId);
  check(
    !input.enabled || !secret || (key && (type !== "igdb" || clientId)),
    "请填写当前接口的凭据",
  );
  if (!same && previous && !key)
    throw new Error("切换接口需重新填写凭据或先清除凭据");
  check(!key || /^[!-~]+$/.test(key), "密钥格式无效");
  return key ? { key, clientId } : null;
}

export function clearSource(s, patch, lib) {
  const store = storeFor(lib.platform);
  patch[store] ??= {};
  patch.changes ??= {};
  for (const id of Object.keys(sourceEntries(s, lib))) {
    patch[store][cacheKey(lib, id)] = null;
    if (s.changes[id]?.source === lib.id) patch.changes[id] = null;
  }
}

export function invalidateSharedPrompt(s, patch) {
  if (patch.settings.default.aiPrompt === s.prefs.aiPrompt) return;
  for (const lib of Object.values(s.libs)) {
    if (lib.platform !== "ai" || (lib.prompt ?? s.credentials[lib.id]?.prompt))
      continue;
    // Invalidate pending requests and previews using the previous prompt.
    patch.libs ??= {};
    patch.libs[lib.id] = { ...(patch.libs[lib.id] ?? lib), revision: crypto.randomUUID() };
  }
}

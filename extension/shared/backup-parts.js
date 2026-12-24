import { check, providerIds, storeFor } from "./model.js";

export const labels = {
  games: "应用名称",
  texts: "游戏成就",
  libraries: "翻译源",
  settings: "设置",
  backups: "自动备份",
  credentials: "凭据",
};
const groups = {
  texts: ["texts"],
  games: [
    "games",
    "rules",
    "history",
    "changes",
    "registration",
    "organization",
    "jobs",
    "settings",
  ],
  libraries: [
    "libs",
    "manual",
    ...providerIds.map(storeFor),
    "settings",
    "jobs",
  ],
  settings: ["settings"],
  backups: ["backups", "backupIndex"],
  credentials: ["credentials"],
};

export function checkParts(parts, available = Object.keys(labels)) {
  check(
    Array.isArray(parts) &&
      parts.length &&
      new Set(parts).size === parts.length &&
      parts.every((id) => available.includes(id) && Object.hasOwn(labels, id)),
    "请选择有效的备份内容",
  );
}

export function selectedStores(parts) {
  checkParts(parts);
  const names = new Set(parts.flatMap((id) => groups[id]));
  if (parts.includes("libraries")) names.add("credentials");
  if (parts.includes("credentials")) names.add("libs");
  return [...names];
}

function owner(store, key) {
  if (store === "jobs") return key === "fill" ? "games" : "libraries";
  if (key === "ownedAppIds") return "games";
  if (["libraryOrder", "lastRun"].includes(key)) return "libraries";
  return "settings";
}

function targets(libs) {
  const result = new Map();
  for (const lib of Object.values(libs)) {
    for (const item of [lib, ...(lib.mirrors ?? [])]) {
      const id = item === lib ? lib.id : item.sourceId;
      result.set(
        id,
        JSON.stringify([item.platform, item.repository ?? item.endpoint ?? ""]),
      );
    }
  }
  return result;
}

export function splitData(data, parts) {
  checkParts(parts);
  const result = {};
  for (const part of parts) {
    const content = {};
    for (const store of groups[part]) {
      content[store] = ["settings", "jobs"].includes(store)
        ? Object.fromEntries(
            Object.entries(data[store]).filter(
              ([key]) => owner(store, key) === part,
            ),
          )
        : data[store];
    }
    if (part === "libraries")
      content.credentialIds = Object.keys(data.credentials);
    if (part === "credentials") {
      const bindings = targets(data.libs);
      content.bindings = Object.fromEntries(
        Object.keys(data.credentials).map((key) => [
          key,
          bindings.get(key) ?? null,
        ]),
      );
    }
    result[part] = content;
  }
  return result;
}

// Shared stores contain keys from more than one section. Only replace the selected keys.
export function selectedData(sections) {
  const data = {};
  for (const [part, content] of Object.entries(sections)) {
    for (const store of groups[part]) {
      const records = content?.[store];
      check(
        records && typeof records === "object" && !Array.isArray(records),
        "备份内容不完整",
      );
      if (["settings", "jobs"].includes(store)) {
        check(
          Object.keys(records).every((key) => owner(store, key) === part),
          "备份分区错误",
        );
        data[store] = { ...data[store], ...records };
      } else data[store] = records;
    }
  }
  return data;
}

export function restoreData(state, sections) {
  const data = selectedData(sections);
  for (const store of ["settings", "jobs"]) {
    if (!data[store]) continue;
    for (const [key, value] of Object.entries(state[store]))
      if (!Object.hasOwn(sections, owner(store, key))) data[store][key] = value;
  }
  if (sections.games && data.jobs.fill?.offset < data.jobs.fill?.ids.length)
    data.jobs.fill = { ...data.jobs.fill, paused: true };
  if (!sections.credentials && !sections.libraries) return data;
  const credentials = data.credentials ?? state.credentials;
  const bindings = sections.credentials
    ? new Map(Object.entries(sections.credentials.bindings))
    : targets(state.libs);
  const next = targets(data.libs ?? state.libs);
  for (const key of Object.keys(credentials)) {
    if (!data.credentials && !next.has(key)) continue;
    check(
      bindings.has(key) && bindings.get(key) === (next.get(key) ?? null),
      "凭据与翻译源不匹配，请同时选择对应的翻译源和凭据",
    );
  }
  if (data.libs) {
    const missing = new Set(
      sections.libraries.credentialIds.filter(
        (id) => !Object.hasOwn(credentials, id),
      ),
    );
    for (const lib of Object.values(data.libs))
      if (
        missing.has(lib.id) ||
        lib.mirrors?.some((m) => missing.has(m.sourceId))
      )
        lib.enabled = false;
  }
  return data;
}

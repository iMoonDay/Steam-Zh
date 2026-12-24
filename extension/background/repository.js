import {forAchievements,achievementChanges} from "./achievement-library.js";
import {
  check,
  parseFile,
  repositoryURL,
  now,
  validId,
  ordered,
  resolve,
} from "../shared/model.js";

export function credential(lib, previous, saved) {
  repositoryURL(lib);
  if (!lib.access || lib.access === "public_read") return null;
  check(["auth_read", "auth_write"].includes(lib.access), "不支持的访问模式");
  const same =
    previous?.platform === lib.platform &&
    previous.repository === lib.repository;
  const token = lib.token?.trim() || (same && saved);
  check(
    typeof token === "string" && /^[!-~]+$/.test(token),
    "请为当前仓库填写有效的 Token",
  );
  return token;
}

function encode(file) {
  const bytes = new TextEncoder().encode(JSON.stringify(file, null, 2) + "\n");
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

async function contents(lib, token, signal, update) {
  const github = lib.platform === "github";
  const host = github ? "https://api.github.com" : "https://gitee.com/api/v5";
  const path = lib.path.split("/").map(encodeURIComponent).join("/");
  const url = new URL(host + "/repos/" + lib.repository + "/contents/" + path);
  if (!update) url.searchParams.set("ref", lib.branch);
  const headers = {
    Authorization: (github ? "Bearer " : "token ") + token,
    Accept: "application/json",
  };
  if (update) headers["Content-Type"] = "application/json";
  const response = await fetch(url.href, {
    method: update ? "PUT" : "GET",
    headers,
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    body: update ? JSON.stringify(update) : undefined,
  });
  if (update && [409, 412, 422].includes(response.status))
    throw new Error("远端版本冲突或提交被拒绝，请重新预览并确认");
  check(response.ok, "仓库请求失败 HTTP " + response.status);
  try {
    return await response.json();
  } catch {
    throw new Error("仓库 API 未返回 JSON");
  }
}

export async function readPrivate(lib, token, signal) {
  const auth=credential({ ...lib, token });
  const file = await contents(lib, auth, signal);
  // The GitHub Contents API omits inline base64 above 1 MiB. Read the
  // exact blob described by the response so preview and SHA stay paired.
  if(lib.platform==="github"&&file?.type==="file"&&file.encoding==="none"&&/^[0-9a-f]{40,64}$/i.test(file.sha)){
    const url="https://api.github.com/repos/"+lib.repository+"/git/blobs/"+file.sha;
    const response=await fetch(url,{headers:{Authorization:"Bearer "+auth,Accept:"application/vnd.github.raw+json"},redirect:"error",credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
    check(response.ok,"仓库大文件读取失败 HTTP "+response.status);
    return {body:await response.json(),sha:file.sha};
  }
  check(
    file?.type === "file" &&
      file.encoding === "base64" &&
      file.sha &&
      file.content,
    "无法读取文件内容或 SHA，请检查路径和文件大小",
  );
  let body;
  try {
    const bytes = Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new Error("翻译源必须是 UTF-8 JSON 文件");
  }
  return { body, sha: file.sha };
}

export function isPendingChange(id, change, lib, remote, getChoice) {
  if (
    !change?.name ||
    change.source === "steam" ||
    remote[id]?.name === change.name ||
    lib.pushed?.[id] === change.updated_at
  )
    return false;
  const choice = getChoice(id);
  return choice?.name === change.name && choice.library !== lib.id;
}

export function pendingRows(state, lib, remote) {
  if(forAchievements(lib))return achievementChanges(state,lib,remote);
  const rows = [];
  const sources = ordered(state.libs, state.settings.libraryOrder);
  const getChoice = (id) =>
    resolve(state, id, state.games[id]?.original, sources).choice;
  for (const [id, v] of Object.entries(state.changes)) {
    if (!isPendingChange(id, v, lib, remote, getChoice)) continue;
    rows.push({
      id,
      before: remote[id]?.name ?? "",
      name: v.name,
      version: v.updated_at,
      source: v.source || "manual",
    });
  }
  return rows;
}

export function automaticRows(state, lib) {
  if (
    !lib.autoPushSince ||
    lib.platform !== "github" ||
    !lib.enabled ||
    lib.access !== "auth_write" ||
    state.prefs.offline
  )
    return [];
  const since = Date.parse(lib.autoPushSince);
  return pendingRows(state, lib, lib.entries).filter(
    (row) => Date.parse(row.version) >= since,
  );
}

export function mergeSelected(state, lib, file, selected) {
  check(Array.isArray(selected) && selected.length, "请先勾选译名");
  const rows = new Map(
    pendingRows(state, lib, parseFile(file)).map((r) => [r.id, r]),
  );
  const entries = { ...file.entries },
    pushed = { ...lib.pushed };
  const seen = new Set();
  for (const { id, version, name } of selected) {
    const row = rows.get(id);
    check(
      validId(id) &&
        !seen.has(id) &&
        row &&
        row.version === version &&
        row.name === name,
      "本地译名已变化，请重新预览",
    );
    seen.add(id);
    const entry = {
      ...entries[id],
      name: row.name,
      source: row.source,
      updated_at: version,
      locked: entries[id]?.locked ?? false,
    };
    delete entry.confidence;
    entries[id] = entry;
    pushed[id] = version;
  }
  const updated = { ...file, entries, updated_at: now() };
  if (updated.概览) {
    updated.概览 = {
      译名: Object.keys(entries).length,
      已锁定: Object.values(entries).filter((e) => e.locked).length,
    };
  }
  return { file: updated, pushed };
}

export async function putFile(lib, token, signal, file, sha, count) {
  check(lib.access === "auth_write" && sha, "缺少写权限或文件版本");
  const result = await contents(lib, credential({ ...lib, token }), signal, {
    branch: lib.branch,
    sha,
    message: "更新 " + count + (forAchievements(lib)?" 条成就翻译":" 条应用名称翻译"),
    content: encode(file),
  });
  check(result?.content?.sha, "提交结果未确认，请重新同步后核对");
  return result.content.sha;
}

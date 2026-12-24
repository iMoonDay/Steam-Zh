import {parseDictionary} from "./achievement-library.js";
import { check, repositoryURL } from "../shared/model.js";
import { credential } from "./repository.js";

export function mirrorConfigs(lib) {
  const urls = new Set([repositoryURL(lib)]);
  check(Array.isArray(lib.mirrors ?? []), "镜像列表无效");
  return (lib.mirrors ?? []).map(
    ({ platform, repository, branch, path, access = "public_read" }) => {
      const mirror = { platform, repository, branch, path, access };
      const url = repositoryURL(mirror);
      check(!urls.has(url), "镜像与主仓库或其他镜像重复");
      check(["public_read", "auth_read"].includes(access), "镜像仅支持读取");
      urls.add(url);
      return mirror;
    },
  );
}

export function bindMirrors(input, old, credentials, patch) {
  const before = old?.mirrors ?? [];
  for (const m of before) patch[m.sourceId] = null;
  return mirrorConfigs(input).map((m, i) => {
    const value = input.mirrors[i];
    const previous = before.find((item) => item.sourceId === value.sourceId);
    const same =
      previous &&
      repositoryURL(m) === repositoryURL(previous) &&
      m.access === previous.access;
    const sourceId = same ? previous.sourceId : crypto.randomUUID();
    const token = credential(
      { ...m, token: value.token },
      previous,
      credentials[previous?.sourceId],
    );
    patch[sourceId] = token;
    return { ...m, sourceId };
  });
}

function equivalent(a, b) {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((id) => JSON.stringify(a[id]) === JSON.stringify(b[id]))
  );
}

export async function readSnapshot(lib, signal, fetchOne) {
  const errors = [];
  for (const [i, source] of [lib, ...(lib.mirrors ?? [])].entries()) {
    signal.throwIfAborted();
    const sourceId = source.sourceId ?? lib.id;
    const active = sourceId === (lib.activeSource ?? lib.sourceId ?? lib.id);
    const version = lib.versions?.[sourceId];
    // A 304 can only reuse the one snapshot we actually hold.
    const etag =
      active && lib.fileUpdated
        ? (version?.etag ?? (i === 0 ? lib.etag : null))
        : null;
    try {
      const result = await fetchOne(source, i, etag);
      signal.throwIfAborted();
      if (!result) {
        check(active && etag, "没有可复用的快照");
        return {
          entries: lib.entries,
          activeSource: sourceId,
          sourceErrors: errors,
        };
      }
      const entries = await parseDictionary(lib,result.body);
      signal.throwIfAborted();
      const updated = result.body.updated_at;
      const prior = lib.fileUpdated;
      if (
        i > 0 ||
        lib.mirrors?.length ||
        (lib.activeSource && lib.activeSource !== lib.sourceId)
      ) {
        if (prior) {
          check(Date.parse(updated) >= Date.parse(prior), "文件早于本地快照");
          if (Date.parse(updated) === Date.parse(prior))
            check(equivalent(entries, lib.entries), "版本时间相同但内容不一致");
        } else if (lib.synced && i > 0) {
          check(
            equivalent(entries, lib.entries),
            "旧快照缺少版本时间，请先同步主仓库",
          );
        }
      }
      return {
        entries,
        fileUpdated: updated,
        activeSource: sourceId,
        sourceErrors: errors,
        versions: {
          ...lib.versions,
          [sourceId]: { etag: result.etag ?? null, sha: result.sha ?? null },
        },
        ...(i === 0
          ? { sha: result.sha ?? null, etag: result.etag ?? null }
          : {}),
      };
    } catch (error) {
      signal.throwIfAborted();
      errors.push((i ? "镜像 " + i : "主仓库") + "：" + error.message);
    }
  }
  throw new Error(errors.join(" / "));
}

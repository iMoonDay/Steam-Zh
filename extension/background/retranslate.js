import { read, state, write } from "./db.js";
import { notify, retranslateBatch, sourceStatus } from "./network.js";
import {
  cacheKey,
  check,
  hasRecord,
  now,
  ordered,
  resolve,
  title,
  validId,
  validatePref,
} from "../shared/model.js";

function source({ library, revision }) {
  const lib = state.libs[library];
  check(
    lib?.platform === "ai" &&
      lib.enabled &&
      lib.revision === revision &&
      state.credentials[library]?.key,
    "AI 翻译源已变更，请返回重新选择",
  );
  return lib;
}

function inspect(id, lib, libs) {
  check(validId(id), "无效的 AppID");
  const game = state.games[id];
  const row = resolve(state, id, game?.original, libs);
  const skip = !hasRecord(state, id)
    ? "应用已移除"
    : game?.appType === 4 && !state.prefs.includeTools
      ? "工具已隐藏"
      : row.mode === "locked"
        ? "已锁定"
        : row.mode === "original"
          ? "保留原名"
          : !row.original.trim()
            ? "缺少原名"
            : !row.choice?.name
              ? "缺少生效译名"
              : "";
  return {
    id,
    skip,
    original: row.original,
    before: row.choice?.name,
    source: row.choice?.label,
    manual: row.manualName,
    // Detect changes to an inactive target cache or manual entry as well.
    revision: JSON.stringify([
      row.original,
      row.choice?.name,
      row.choice?.library,
      row.choice?.smartKey,
      row.choice?.updated_at,
      state.rules[id],
      state.manual[id],
      state.aiCache[cacheKey(lib, id)],
    ]),
  };
}

export function previewRetranslation(message) {
  const lib = source(message);
  check(
    !state.prefs.offline && !sourceStatus(lib.id),
    "当前无法使用此 AI 来源",
  );
  check(Array.isArray(message.ids) && message.ids.length, "请选择应用");
  const libs = ordered(state.libs, state.settings.libraryOrder);
  return [...new Set(message.ids)].map((id) => inspect(id, lib, libs));
}

function validate(items, lib, parents) {
  check(Array.isArray(items) && items.length, "请选择需要重译的应用");
  const libs = ordered(state.libs, state.settings.libraryOrder);
  const seen = new Set();
  const bases = new Map();
  return items.map(({ id, revision }) => {
    const item = inspect(id, lib, libs);
    check(
      !seen.has(id) && !item.skip && revision === item.revision,
      `AppID ${id} 的应用、译名或缓存已变化，请重新选择`,
    );
    seen.add(id);
    const input = { appid: id, title: item.original, translation: item.before };
    const parent = parents?.get(id);
    const type = state.games[id]?.appType;
    if (
      parent &&
      (type === 32 || type == null) &&
      state.games[parent]?.appType !== 32
    ) {
      if (!bases.has(parent)) {
        const base = resolve(
          state,
          parent,
          state.games[parent]?.original,
          libs,
        );
        bases.set(parent, base.choice?.name);
      }
      if (bases.get(parent)) input.baseTranslation = bases.get(parent);
    }
    return input;
  });
}

// One port per in-flight batch. Closing the page or disconnecting stops queued
// requests too, without cancelling another window's work on the same source.
export function retranslationPort(port) {
  if (port.name !== "retranslate") return;
  if (port.sender?.url !== chrome.runtime.getURL("options.html"))
    return port.disconnect();
  const controller = new AbortController();
  port.onDisconnect.addListener(() => controller.abort());
  async function run(message) {
    port.onMessage.removeListener(run);
    try {
      await read();
      const lib = source(message);
      const prompt = validatePref("retranslatePrompt", message.prompt);
      check(
        message.items.length <= state.prefs.aiBatchSize,
        "超过每批重译数量，请重新开始",
      );
      const rows = await retranslateBatch(
        lib,
        prompt,
        (parents) => validate(message.items, lib, parents),
        controller.signal,
      );
      if (!controller.signal.aborted) port.postMessage({ rows });
    } catch (e) {
      if (!controller.signal.aborted)
        port.postMessage({
          error: e.message,
          stop: !!(
            e.stop ||
            e.pause ||
            state.prefs.offline ||
            sourceStatus(message.library) ||
            state.libs[message.library]?.revision !== message.revision
          ),
        });
    }
  }
  port.onMessage.addListener(run);
}

export async function applyRetranslation(message) {
  const { items } = message;
  await write(
    () => {
      const lib = source(message);
      const originals = validate(items, lib);
      const patch = { rules: {} };
      const updated_at = now();
      for (const [i, { id, name, manual }] of items.entries()) {
        const value = title(name);
        check(
          typeof manual === "boolean" &&
            value !== originals[i].translation &&
            !/[\r\n]/u.test(name),
          "新译名无效或与原译名相同",
        );
        const library = manual ? "manual" : lib.id;
        patch.rules[id] = { mode: "source", library, updated_at };
        if (manual) {
          patch.manual ??= {};
          patch.manual[id] = {
            name: value,
            source: library,
            locked: false,
            updated_at,
          };
        } else {
          patch.aiCache ??= {};
          patch.aiCache[cacheKey(lib, id)] = {
            name: value,
            source: library,
            updated_at,
            retranslated: true,
            until: Date.now() + (lib.cacheDays ?? 7) * 86400000,
          };
        }
      }
      return patch;
    },
    { backupLabel: "AI 重译", retranslation: true },
  );
  notify(items.map((i) => i.id));
  return items.length;
}

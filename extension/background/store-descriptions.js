import { hasHan } from "../shared/model.js";

function plainText(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\[(img|video|previewyoutube)\b[^\]]*\][\s\S]*?\[\/\1\]/gi, " ")
    .replace(/\[\/?[a-z][^\]]*\]|<[^>]+>|https?:\/\/\S+/gi, " ")
    .replace(/&nbsp;|&quot;|&amp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Keep enough surrounding text to distinguish the game from related titles.
export function storeHint(item, original) {
  const name = plainText(item.name);
  const parts = [];
  if (name !== original && hasHan(name) && name.length <= 80) parts.push(name);
  const summary = plainText(item.basic_info?.short_description);
  const detail = plainText(item.full_description_bbcode ?? item.full_description);
  const seen = new Set([name, original]);
  for (const text of [summary, detail]) {
    for (const match of text.matchAll(/《([^《》]{1,60})》|「([^「」]{1,60})」/g)) {
      const title = (match[1] ?? match[2]).trim();
      if (!hasHan(title) || seen.has(title)) continue;
      seen.add(title);
      const start = Math.max(0, match.index - 10);
      parts.push(text.slice(start, match.index + match[0].length + 10).trim());
      break;
    }
  }
  if (!parts.length) {
    const text = [summary, detail].find((v) => hasHan(v.slice(0, 48)));
    if (text) parts.push(text.slice(0, 48));
  }
  return parts.join(" … ").slice(0, 96).trim();
}

// Fetch public store copy only for games that actually reach the AI source.
export async function addStoreHints(games, signal) {
  const timeout = AbortSignal.timeout(4000);
  for (let i = 0; i < games.length; i += 50) {
    signal.throwIfAborted();
    const batch = games.slice(i, i + 50);
    const url = new URL("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/");
    url.searchParams.set("input_json", JSON.stringify({
      ids: batch.map(({ appid }) => ({ appid: Number(appid) })),
      context: { language: "schinese", country_code: "US" },
      data_request: { include_basic_info: true, include_full_description: true },
    }));
    try {
      const response = await fetch(url.href, {
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.any([signal, timeout]),
      });
      if (!response.ok) return;
      const items = (await response.json())?.response?.store_items;
      if (!Array.isArray(items)) return;
      const byId = new Map(batch.map((game) => [game.appid, game]));
      for (const item of items) {
        if (item?.success !== 1 || item.item_type !== 0 || item.id !== item.appid)
          continue;
        const game = byId.get(String(item.appid));
        if (!game) continue;
        const hint = storeHint(item, game.title);
        if (hint) game.steam = hint;
      }
    } catch {
      // Store availability should never determine whether a title is translated.
      signal.throwIfAborted();
      return;
    }
  }
}

import { detailUrl } from "./heybox-url.js";
import { check, validId } from "../shared/model.js";

function chinese(value) {
  if (typeof value !== "string") return "";
  const name = value.trim();
  return name.length <= 512 &&
    /\p{Script=Han}/u.test(name) &&
    !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name)
    ? name
    : "";
}

export function jsonName(data, id) {
  if (data?.status !== "ok") {
    if (
      /^(非法游戏\s*id|游戏已被限制访问|游戏不存在)$/i.test(data?.msg?.trim())
    )
      return "";
    throw new Error("小黑盒详情响应无效");
  }
  const game = data.result;
  if (!game) return "";
  check(String(game.steam_appid ?? game.appid) === id, "小黑盒 AppID 不匹配");
  return chinese(game.name);
}

// Service workers have no DOMParser. Read only title metadata, never render HTML.
function titleText(raw) {
  const entities = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
  };
  const label = raw
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, entity) => {
      if (!entity.startsWith("#")) return entities[entity.toLowerCase()];
      const cp =
        entity[1].toLowerCase() === "x"
          ? parseInt(entity.slice(2), 16)
          : Number(entity.slice(1));
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/\s*[-|—]\s*小黑盒.*$/su, "")
    .replace(/\s+/g, " ")
    .trim();
  if (
    /^(小黑盒|错误|出错了|页面不存在|访问受限|游戏不存在|非法游戏\s*id|游戏已被限制访问|安全验证|登录|请求失败|404)/i.test(
      label,
    )
  )
    return "";
  return chinese(label);
}

export function shareName(html) {
  const head = html.split(/<\/head\s*>|<body\b/i, 1)[0];
  for (const [meta] of head.matchAll(/<meta\b[^>]*>/gi)) {
    if (!/\bproperty\s*=\s*["']og:title["']/i.test(meta)) continue;
    const content = meta.match(/\bcontent\s*=\s*(["'])(.*?)\1/is)?.[2];
    const name = titleText(content || "");
    if (name) return name;
  }
  const title = head.match(/<title\b[^>]*>([^<]*)<\/title\s*>/i)?.[1];
  check(title !== undefined, "小黑盒分享页缺少标题");
  return titleText(title);
}

async function read(url, signal, format) {
  signal.throwIfAborted();
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  if ([404, 410].includes(response.status)) return null;
  if ([401, 403, 429].includes(response.status)) {
    const error = new Error("小黑盒 HTTP " + response.status);
    error.stop = true;
    throw error;
  }
  check(response.ok, "小黑盒 HTTP " + response.status);
  return response[format]();
}

export async function heyboxName(id, signal, mode = "auto") {
  check(validId(id), "AppID 无效");
  let failure;
  if (mode !== "html")
    try {
      const json = await read(detailUrl(id), signal, "json");
      const name = json === null ? "" : jsonName(json, id);
      if (name || mode === "json") return { name, via: "json" };
    } catch (error) {
      signal.throwIfAborted();
      if (error.stop || mode === "json") throw error;
      failure = error;
    }
  signal.throwIfAborted();
  const html = await read(
    "https://api.xiaoheihe.cn/game/get_game_detail_share/?steam_appid=" + id,
    signal,
    "text",
  );
  const name = html === null ? "" : shareName(html);
  if (!name && failure) throw failure;
  return { name, via: "html" };
}

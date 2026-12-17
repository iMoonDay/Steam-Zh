import { zipSync, unzipSync } from "../../vendor/fflate.js";
import { checkParts, labels } from "../../shared/backup-parts.js";
import { check } from "../../shared/model.js";
import { sectionFile, readSection } from "../../shared/transfer.js";

const encoder = new TextEncoder();
async function fileKey(password, salt) {
  check(typeof password === "string" && password.length > 0, "请输入凭据密码");
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    key,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

const encode = (value) => encoder.encode(JSON.stringify(value));
const decode = (bytes) => JSON.parse(new TextDecoder().decode(bytes));
const digest = async (bytes) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
const filename = (part, mode) =>
  part === "credentials" && mode === "encrypted"
    ? "credentials.enc"
    : part + ".json";
const damaged = "备份文件已损坏";

export async function encodePart(
  snapshot,
  part,
  mode,
  password,
  hint = "",
  pretty = false,
) {
  const { created, databaseVersion, sections } = snapshot;
  const value = sectionFile(part, sections[part], created, databaseVersion);
  const serialize = (v) =>
    encoder.encode(JSON.stringify(v, null, pretty ? 2 : 0));
  if (part !== "credentials") return serialize(value);
  check(["plain", "encrypted"].includes(mode), "请选择凭据保存方式");
  if (mode === "plain") return serialize(value);
  check(password?.length >= 8, "凭据密码至少需要 8 个字符");
  check(hint.length <= 128 && !hint.includes(password), "密码提示无效");
  const header = {
    format: "steam-zh-encrypted",
    version: 1,
    databaseVersion,
    updated_at: created,
    ...(hint.trim() ? { passwordHint: hint.trim() } : {}),
  };
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encode(header) },
    await fileKey(password, salt),
    encode(value),
  );
  return serialize({
    ...header,
    salt: [...salt],
    iv: [...iv],
    ciphertext: Array.from(new Uint8Array(encrypted)),
  });
}

async function decodePart(part, raw, mode, password) {
  let doc = decode(raw);
  if (part === "credentials" && mode === "encrypted") {
    const { salt, iv, ciphertext, ...header } = doc;
    check(
      header.format === "steam-zh-encrypted" &&
        salt.length === 16 &&
        iv.length === 12,
      damaged,
    );
    const key = await fileKey(password, new Uint8Array(salt));
    doc = decode(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: new Uint8Array(iv),
          additionalData: encode(header),
        },
        key,
        new Uint8Array(ciphertext),
      ),
    );
  }
  return readSection(part, doc);
}

export async function packBackup(snapshot, mode, password, passwordHint = "") {
  const { created, databaseVersion, sections } = snapshot;
  const parts = Object.keys(sections);
  checkParts(parts);
  if (!sections.credentials) mode = "none";
  const manifest = {
    format: "steam-zh",
    version: 1,
    databaseVersion,
    created,
    mode,
    files: {},
  };
  if (mode === "encrypted" && passwordHint.trim())
    manifest.passwordHint = passwordHint.trim();
  const files = {};
  for (const part of parts) {
    const name = filename(part, mode);
    const bytes = await encodePart(
      snapshot,
      part,
      mode,
      password,
      passwordHint,
    );
    manifest.files[name] = await digest(bytes);
    files[name] = bytes;
  }
  return new Blob(
    [zipSync({ "manifest.json": encode(manifest), ...files }, { level: 6 })],
    { type: "application/zip" },
  );
}

function extract(bytes, names) {
  try {
    const seen = new Set();
    return unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (!names.includes(name)) return false;
        check(
          !seen.has(name) &&
            originalSize <=
              (name === "manifest.json" ? 65536 : 512 * 1024 * 1024),
          damaged,
        );
        seen.add(name);
        return true;
      },
    });
  } catch {
    throw new Error(damaged);
  }
}

async function source(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 80 || bytes[1] !== 75) {
    let doc;
    try {
      doc = decode(bytes);
    } catch {
      throw new Error("文件损坏或格式无效");
    }
    const encrypted = doc?.format === "steam-zh-encrypted";
    const part = encrypted
      ? "credentials"
      : Object.keys(labels).find((p) => doc?.format === "steam-zh-" + p);
    check(part && doc.version === 1, "不支持此数据文件或文件已损坏");
    return {
      parts: [part],
      databaseVersion: doc.databaseVersion,
      created: doc.updated_at,
      mode: encrypted ? "encrypted" : part === "credentials" ? "plain" : "none",
      passwordHint: doc.passwordHint,
      read: () => bytes,
    };
  }
  let manifest;
  try {
    manifest = decode(extract(bytes, ["manifest.json"])["manifest.json"]);
  } catch {
    throw new Error("备份损坏或不是 ZIP 格式的 .steamzh 文件");
  }
  check(
    manifest?.format === "steam-zh" && manifest.version === 1 && manifest.files,
    "不支持此备份格式或版本",
  );
  const { databaseVersion, created, mode, files, passwordHint } = manifest;
  const parts = Object.keys(labels).filter((p) =>
    Object.hasOwn(files, filename(p, mode)),
  );
  checkParts(parts);
  check(
    parts.length === Object.keys(files).length &&
      (parts.includes("credentials")
        ? ["plain", "encrypted"].includes(mode)
        : mode === "none") &&
      (passwordHint === undefined ||
        (mode === "encrypted" &&
          typeof passwordHint === "string" &&
          passwordHint.length <= 128)),
    damaged,
  );
  return {
    parts,
    databaseVersion,
    created,
    mode,
    passwordHint,
    read: async (part) => {
      const name = filename(part, mode),
        raw = extract(bytes, [name])[name];
      check(raw && (await digest(raw)) === files[name], damaged);
      return raw;
    },
  };
}

export async function unpackBackup(file, selected, password) {
  const items = Array.isArray(file) ? file : [file];
  check(
    items.length > 0 && items.length <= Object.keys(labels).length,
    "请选择 1 至 5 个数据文件",
  );
  const sources = new Map();
  let databaseVersion,
    created,
    mode = "none",
    passwordHint;
  for (const item of items) {
    const input = await source(item);
    check(
      !sources.size || databaseVersion === input.databaseVersion,
      "数据库版本不一致",
    );
    check(
      typeof input.created === "string" &&
        Number.isFinite(Date.parse(input.created)),
      damaged,
    );
    databaseVersion = input.databaseVersion;
    created = input.created;
    for (const part of input.parts) {
      check(!sources.has(part), labels[part] + "重复，请只选择一份");
      sources.set(part, input);
      if (part === "credentials") {
        mode = input.mode;
        passwordHint = input.passwordHint;
      }
    }
  }
  const parts = Object.keys(labels).filter((k) => sources.has(k));
  const info = { parts, databaseVersion, created, mode, passwordHint };
  if (!selected) return info;
  checkParts(selected, parts);
  let status = "none";
  const sections = {};
  for (const part of selected) {
    if (part === "credentials" && mode === "encrypted" && !password) {
      status = "skipped";
      continue;
    }
    try {
      sections[part] = await decodePart(
        part,
        await sources.get(part).read(part),
        mode,
        password,
      );
      if (part === "credentials")
        status = mode === "encrypted" ? "decrypted" : "plain";
    } catch {
      if (part !== "credentials") throw new Error(labels[part] + "文件已损坏");
      status = "failed";
    }
  }
  check(
    Object.keys(sections).length,
    status === "failed" ? "密码错误或凭据损坏" : "请输入凭据密码或选择其他内容",
  );
  return { ...info, sections, status };
}

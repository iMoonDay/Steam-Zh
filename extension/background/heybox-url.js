// Adapted from iMoonDay/steam-family-fit-analyzer 0.3.4 (MIT).
// See ../vendor/HEYBOX-LICENSE.txt for attribution.
const HEYBOX_NAME_URL = "https://api.xiaoheihe.cn/game/get_game_detail/";
let heyboxDeviceId = "";
export function detailUrl(appid) {
  heyboxDeviceId ||= crypto.randomUUID().replace(/-/g, "");
  const timestamp = Math.floor(Date.now() / 1000);
  const nonce = crypto.randomUUID().replace(/-/g, "").toUpperCase();
  const url = new URL(HEYBOX_NAME_URL);
  url.search = new URLSearchParams({
    steam_appid: appid,
    os_type: "web",
    app: "heybox",
    client_type: "web",
    version: "999.0.4",
    web_version: "2.5",
    x_client_type: "web",
    x_app: "heybox_website",
    x_os_type: "Windows",
    device_info: "Chrome",
    device_id: heyboxDeviceId,
    _time: timestamp,
    nonce,
    hkey: getHeyboxRequestKey(url.pathname, timestamp, nonce),
  }).toString();
  return url.href;
}

function getHeyboxRequestKey(path, timestamp, nonce) {
  // Heybox's public web client signs the path, timestamp and nonce.
  // https://github.com/aaabbbccc-ai/game-library-query-guide#hkey-签名算法最关键的逆向成果
  const alphabet = "AB45STUVWZEFGJ6CH01D237IXYPQRKLMN89";
  const map = (value, chars) =>
    Array.from(value, (char) => chars[char.charCodeAt(0) % chars.length]).join(
      "",
    );
  const parts = [
    map(String(timestamp), alphabet.slice(0, -2)),
    map(path, alphabet),
    map(nonce, alphabet),
  ];
  let input = "";
  for (let index = 0; index < 20 && input.length < 20; index += 1) {
    input += parts.map((part) => part[index] || "").join("");
  }
  const digest = md5HeyboxRequestInput(input.slice(0, 20));
  const [a, b, c, d, e, f] = Array.from(digest.slice(-6), (char) =>
    char.charCodeAt(0),
  );
  const double = (byte) => ((byte << 1) ^ (byte & 128 ? 27 : 0)) & 255;
  const mul3 = (byte) => double(byte) ^ byte;
  const mul9 = (byte) => mul3(double(byte));
  const mul14 = (byte) => mul9(mul3(double(byte)));
  const mul11 = (byte) => mul14(byte) ^ mul9(byte) ^ mul3(byte);
  const mixed = [
    mul11(a) ^ mul14(b) ^ mul9(c) ^ mul3(d),
    mul3(a) ^ mul11(b) ^ mul14(c) ^ mul9(d),
    mul9(a) ^ mul3(b) ^ mul11(c) ^ mul14(d),
    mul14(a) ^ mul9(b) ^ mul3(c) ^ mul11(d),
    e,
    f,
  ];
  const suffix = mixed.reduce((sum, byte) => sum + byte, 0) % 100;
  return (
    map(digest.slice(0, 5), alphabet.slice(0, -4)) +
    String(suffix).padStart(2, "0")
  );
}

function md5HeyboxRequestInput(input) {
  // RFC 1321, specialized to the single block used by the 20 ASCII characters above.
  const words = new Uint32Array(16);
  for (let index = 0; index < input.length; index += 1) {
    words[index >>> 2] |= input.charCodeAt(index) << ((index % 4) * 8);
  }
  words[input.length >>> 2] |= 128 << ((input.length % 4) * 8);
  words[14] = input.length * 8;

  const initial = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  const shifts = [
    [7, 12, 17, 22],
    [5, 9, 14, 20],
    [4, 11, 16, 23],
    [6, 10, 15, 21],
  ];
  let [a, b, c, d] = initial;
  for (let step = 0; step < 64; step += 1) {
    const round = step >>> 4;
    const stepInRound = step % 16;
    const wordIndices = [
      stepInRound,
      (5 * stepInRound + 1) % 16,
      (3 * stepInRound + 5) % 16,
      (7 * stepInRound) % 16,
    ];
    const mix = [
      (b & c) | (~b & d),
      (d & b) | (~d & c),
      b ^ c ^ d,
      c ^ (b | ~d),
    ][round];
    const constant = Math.floor(2 ** 32 * Math.abs(Math.sin(step + 1)));
    const sum = (a + mix + words[wordIndices[round]] + constant) >>> 0;
    const shift = shifts[round][step % 4];
    const next = (b + ((sum << shift) | (sum >>> (32 - shift)))) >>> 0;
    [a, b, c, d] = [d, next, b, c];
  }
  return [a, b, c, d]
    .map((value, index) => {
      const word = (value + initial[index]) >>> 0;
      return [0, 8, 16, 24]
        .map((shift) => ((word >>> shift) & 255).toString(16).padStart(2, "0"))
        .join("");
    })
    .join("");
}

// Mã 2FA dùng một lần theo thời gian (TOTP, RFC 6238), tính bằng WebCrypto.

export interface TotpSpec {
  secret: Uint8Array;
  digits: number;
  period: number;
  algorithm: "SHA-1" | "SHA-256" | "SHA-512";
}

/** Giải mã base32 (RFC 4648), bỏ qua khoảng trắng, gạch ngang và dấu = ; sai ký tự thì trả null. */
export function base32Decode(input: string): Uint8Array | null {
  const s = input.replace(/[\s=-]/g, "").toUpperCase();
  if (!s || /[^A-Z2-7]/.test(s)) return null;
  const out: number[] = [];
  let bits = 0, value = 0;
  for (const ch of s) {
    value = (value << 5) | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** Đọc khoá 2FA: URI otpauth://totp/...?secret=... hoặc chuỗi base32 trơn. Không hợp lệ thì trả null. */
export function parseTotp(raw: string): TotpSpec | null {
  const s = raw.trim();
  if (!s) return null;
  let secret = s, digits = 6, period = 30, algorithm: TotpSpec["algorithm"] = "SHA-1";
  if (/^otpauth:\/\//i.test(s)) {
    let u: URL;
    try { u = new URL(s); } catch { return null; }
    if (u.host.toLowerCase() !== "totp") return null;
    secret = u.searchParams.get("secret") ?? "";
    digits = Number(u.searchParams.get("digits") ?? 6);
    period = Number(u.searchParams.get("period") ?? 30);
    const alg = (u.searchParams.get("algorithm") ?? "SHA1").toUpperCase().replace("-", "");
    algorithm = alg === "SHA256" ? "SHA-256" : alg === "SHA512" ? "SHA-512" : alg === "SHA1" ? "SHA-1" : (null as never);
    if (!algorithm) return null;
  }
  const key = base32Decode(secret);
  if (!key || key.length < 10) return null;
  if (![6, 7, 8].includes(digits) || !(period >= 10 && period <= 120)) return null;
  return { secret: key, digits, period, algorithm };
}

/** Mã tại thời điểm `unixSeconds` (mặc định là bây giờ). */
export async function totpCode(spec: TotpSpec, unixSeconds = Date.now() / 1000): Promise<string> {
  const counter = Math.floor(unixSeconds / spec.period);
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setUint32(0, Math.floor(counter / 2 ** 32));
  new DataView(msg.buffer).setUint32(4, counter >>> 0);
  const key = await crypto.subtle.importKey("raw", spec.secret as BufferSource, { name: "HMAC", hash: spec.algorithm }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
  const off = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(bin % 10 ** spec.digits).padStart(spec.digits, "0");
}

/** Số giây còn lại trước khi mã đổi. */
export const totpRemaining = (spec: TotpSpec, unixSeconds = Date.now() / 1000) =>
  spec.period - Math.floor(unixSeconds) % spec.period;

// Các hàm mã hoá cấp thấp. Không tự viết thuật toán:
// - Argon2id: thư viện hash-wasm (WebAssembly, biên dịch từ mã tham chiếu Argon2).
// - AES-256-GCM và số ngẫu nhiên: WebCrypto có sẵn trong Chrome.
import { argon2id } from "hash-wasm";

export interface KdfParams {
  name: "argon2id";
  memoryKiB: number;
  iterations: number;
  parallelism: number;
  salt: string; // base64
}

/** Tham số mặc định: 32 MiB, 4 vòng (trên mức tối thiểu OWASP 19 MiB, 2 vòng).
 *  32 MiB để phần AutoFill trên iOS, vốn bị giới hạn bộ nhớ, vẫn mở khoá được.
 *  parallelism = 1 để khớp với libsodium trên iOS. */
export const DEFAULT_KDF = { memoryKiB: 32768, iterations: 4, parallelism: 1 } as const;

/** Giới hạn khi đọc file từ ngoài vào, để file lạ không làm treo máy. */
const KDF_LIMITS = { minMemoryKiB: 19456, maxMemoryKiB: 262144, minIterations: 2, maxIterations: 20 };

const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const utf8 = new TextEncoder();
const utf8d = new TextDecoder("utf-8", { fatal: true });
export const encodeUtf8 = (s: string) => utf8.encode(s);
export const decodeUtf8 = (b: Uint8Array) => utf8d.decode(b);

export function checkKdfParams(p: KdfParams): void {
  if (p.name !== "argon2id") throw new VaultError("Thuật toán sinh khoá không được hỗ trợ.");
  if (p.parallelism !== 1) throw new VaultError("Tham số parallelism phải bằng 1.");
  if (!Number.isInteger(p.memoryKiB) || p.memoryKiB < KDF_LIMITS.minMemoryKiB || p.memoryKiB > KDF_LIMITS.maxMemoryKiB)
    throw new VaultError("Tham số bộ nhớ của Argon2id không hợp lệ.");
  if (!Number.isInteger(p.iterations) || p.iterations < KDF_LIMITS.minIterations || p.iterations > KDF_LIMITS.maxIterations)
    throw new VaultError("Số vòng của Argon2id không hợp lệ.");
  if (fromBase64(p.salt).length !== 16) throw new VaultError("Salt phải dài 16 byte.");
}

/** Master password → khoá chủ 32 byte. Mật khẩu được chuẩn hoá NFC để gõ tiếng Việt trên máy nào cũng ra cùng khoá. */
export async function deriveMasterKey(password: string, p: KdfParams): Promise<Uint8Array> {
  checkKdfParams(p);
  return argon2id({
    password: encodeUtf8(password.normalize("NFC")),
    salt: fromBase64(p.salt),
    parallelism: p.parallelism,
    iterations: p.iterations,
    memorySize: p.memoryKiB,
    hashLength: 32,
    outputType: "binary",
  });
}

/** Chỉ dùng trong test: Argon2id với tham số tuỳ ý (không qua giới hạn). */
export async function argon2idRaw(password: Uint8Array, salt: Uint8Array, memoryKiB: number, iterations: number) {
  return argon2id({ password, salt, parallelism: 1, iterations, memorySize: memoryKiB, hashLength: 32, outputType: "binary" });
}

/** Khoá đăng nhập máy chủ đồng bộ = HKDF-SHA256(khoá chính, salt rỗng, info "usafe:v1:auth").
 *  Máy chủ chỉ thấy khoá này (và lưu mã băm của nó); từ nó không tính ngược ra khoá chính,
 *  nên máy chủ không mở được khoá kho. */
export async function deriveAuthKey(masterKey: Uint8Array): Promise<Uint8Array> {
  if (masterKey.length !== 32) throw new VaultError("Khoá phải dài 32 byte.");
  const k = await crypto.subtle.importKey("raw", masterKey as Uint8Array<ArrayBuffer>, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encodeUtf8("usafe:v1:auth") }, k, 256);
  return new Uint8Array(bits);
}

// WebCrypto chỉ nhận mảng dựa trên ArrayBuffer thường; các mảng ở đây đều như vậy.
const ab = (u: Uint8Array) => u as Uint8Array<ArrayBuffer>;

async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  if (raw.length !== 32) throw new VaultError("Khoá phải dài 32 byte.");
  return crypto.subtle.importKey("raw", ab(raw), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/** AES-256-GCM. Kết quả = nonce (12) || bản mã || tag (16), giống `AES.GCM.SealedBox.combined` của CryptoKit. */
export async function seal(key: Uint8Array, plaintext: Uint8Array, aad: string, nonce = randomBytes(NONCE_BYTES)): Promise<Uint8Array> {
  const k = await importAesKey(key);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: ab(nonce), additionalData: encodeUtf8(aad), tagLength: 128 }, k, ab(plaintext)),
  );
  const out = new Uint8Array(nonce.length + ct.length);
  out.set(nonce, 0);
  out.set(ct, nonce.length);
  return out;
}

/** Giải mã; ném lỗi nếu sai khoá hoặc dữ liệu bị sửa. */
export async function open(key: Uint8Array, combined: Uint8Array, aad: string): Promise<Uint8Array> {
  if (combined.length < NONCE_BYTES + TAG_BYTES) throw new DecryptError();
  const k = await importAesKey(key);
  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: combined.slice(0, NONCE_BYTES), additionalData: encodeUtf8(aad), tagLength: 128 },
      k,
      combined.slice(NONCE_BYTES),
    );
    return new Uint8Array(pt);
  } catch {
    throw new DecryptError();
  }
}

export class VaultError extends Error {}
export class DecryptError extends VaultError {
  constructor() {
    super("Không giải mã được: sai mật khẩu hoặc dữ liệu đã bị thay đổi.");
  }
}

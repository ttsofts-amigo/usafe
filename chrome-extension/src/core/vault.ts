// Định dạng vault v1 (mô tả đầy đủ ở docs/DINH-DANG-VAULT.md).
// Khoá chủ (từ master password) chỉ dùng để bọc khoá vault ngẫu nhiên;
// khoá vault mã hoá từng mục. Đổi master password chỉ cần bọc lại khoá vault.
import {
  DEFAULT_KDF, KdfParams, VaultError, checkKdfParams, decodeUtf8, deriveMasterKey, encodeUtf8,
  fromBase64, open, randomBytes, seal, toBase64,
} from "./crypto";

export interface VaultItem {
  title: string;
  username: string;
  password: string;
  urls: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface EncryptedItem {
  id: string;
  data: string; // base64(nonce || bản mã || tag)
}

export interface VaultFile {
  format: "pmvault";
  version: 1;
  kdf: KdfParams;
  wrappedKey: string;
  items: EncryptedItem[];
  updatedAt: string;
}

const WRAP_AAD = "pmvault:v1:vault-key";
const itemAad = (id: string) => `pmvault:v1:item:${id}`;
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;

export const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

/** Tạo vault mới, rỗng. Trả về file (để lưu) và khoá vault (để giữ khi đang mở). */
export async function createVault(masterPassword: string, kdf: Partial<Omit<KdfParams, "salt" | "name">> = {}) {
  const params: KdfParams = { name: "argon2id", ...DEFAULT_KDF, ...kdf, salt: toBase64(randomBytes(16)) };
  const masterKey = await deriveMasterKey(masterPassword, params);
  const vaultKey = randomBytes(32);
  const file: VaultFile = {
    format: "pmvault",
    version: 1,
    kdf: params,
    wrappedKey: toBase64(await seal(masterKey, vaultKey, WRAP_AAD)),
    items: [],
    updatedAt: nowIso(),
  };
  masterKey.fill(0);
  return { file, vaultKey };
}

/** Kiểm tra cấu trúc file trước khi tin dùng (file có thể đến từ ngoài). */
export function parseVaultFile(json: unknown): VaultFile {
  const v = json as VaultFile;
  if (!v || typeof v !== "object" || v.format !== "pmvault") throw new VaultError("Đây không phải file vault.");
  if (v.version !== 1) throw new VaultError("Phiên bản vault không được hỗ trợ.");
  checkKdfParams(v.kdf);
  if (typeof v.wrappedKey !== "string" || !Array.isArray(v.items)) throw new VaultError("File vault bị hỏng.");
  const seen = new Set<string>();
  for (const it of v.items) {
    if (!it || typeof it.id !== "string" || !ID_RE.test(it.id) || typeof it.data !== "string" || seen.has(it.id))
      throw new VaultError("File vault có mục không hợp lệ.");
    seen.add(it.id);
  }
  return v;
}

/** Mở vault bằng master password. Sai mật khẩu → DecryptError. */
export async function unlockVault(file: VaultFile, masterPassword: string): Promise<Uint8Array> {
  const masterKey = await deriveMasterKey(masterPassword, file.kdf);
  try {
    return await unwrapVaultKey(masterKey, file.wrappedKey);
  } finally {
    masterKey.fill(0);
  }
}

/** Mở khoá kho từ khoá chính đã có (dùng khi đồng bộ). */
export async function unwrapVaultKey(masterKey: Uint8Array, wrappedKey: string): Promise<Uint8Array> {
  const key = await open(masterKey, fromBase64(wrappedKey), WRAP_AAD);
  if (key.length !== 32) throw new VaultError("Khoá vault không hợp lệ.");
  return key;
}

/** Bọc khoá kho bằng khoá chính. */
export async function wrapVaultKey(masterKey: Uint8Array, vaultKey: Uint8Array): Promise<string> {
  return toBase64(await seal(masterKey, vaultKey, WRAP_AAD));
}

export const isValidItemId = (id: string) => ID_RE.test(id);

export async function encryptItem(vaultKey: Uint8Array, id: string, item: VaultItem): Promise<EncryptedItem> {
  if (!ID_RE.test(id)) throw new VaultError("Mã mục không hợp lệ.");
  const data = await seal(vaultKey, encodeUtf8(JSON.stringify(item)), itemAad(id));
  return { id, data: toBase64(data) };
}

export async function decryptItem(vaultKey: Uint8Array, enc: EncryptedItem): Promise<VaultItem> {
  const pt = await open(vaultKey, fromBase64(enc.data), itemAad(enc.id));
  const o = JSON.parse(decodeUtf8(pt));
  return {
    title: String(o.title ?? ""),
    username: String(o.username ?? ""),
    password: String(o.password ?? ""),
    urls: Array.isArray(o.urls) ? o.urls.map(String) : [],
    notes: String(o.notes ?? ""),
    createdAt: String(o.createdAt ?? ""),
    updatedAt: String(o.updatedAt ?? ""),
  };
}

export async function decryptAll(vaultKey: Uint8Array, file: VaultFile) {
  return Promise.all(file.items.map(async (e) => ({ id: e.id, item: await decryptItem(vaultKey, e) })));
}

/** Thêm mới hoặc ghi đè một mục; trả về file mới (không sửa file cũ). */
export async function upsertItem(file: VaultFile, vaultKey: Uint8Array, id: string, item: VaultItem): Promise<VaultFile> {
  const enc = await encryptItem(vaultKey, id, item);
  const items = file.items.filter((e) => e.id !== id);
  items.push(enc);
  return { ...file, items, updatedAt: nowIso() };
}

export function deleteItem(file: VaultFile, id: string): VaultFile {
  return { ...file, items: file.items.filter((e) => e.id !== id), updatedAt: nowIso() };
}

/** Đổi master password: kiểm tra mật khẩu cũ, sinh salt mới, bọc lại khoá vault. Các mục không đổi. */
export async function changeMasterPassword(file: VaultFile, oldPassword: string, newPassword: string): Promise<VaultFile> {
  const vaultKey = await unlockVault(file, oldPassword);
  const kdf: KdfParams = { ...file.kdf, salt: toBase64(randomBytes(16)) };
  const masterKey = await deriveMasterKey(newPassword, kdf);
  const wrappedKey = toBase64(await seal(masterKey, vaultKey, WRAP_AAD));
  masterKey.fill(0);
  vaultKey.fill(0);
  return { ...file, kdf, wrappedKey, updatedAt: nowIso() };
}

export function newItemId(): string {
  return crypto.randomUUID().toUpperCase();
}

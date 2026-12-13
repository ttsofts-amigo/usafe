// Định dạng vault v1 (mô tả đầy đủ ở docs/DINH-DANG-VAULT.md).
// Khoá chủ (từ master password) chỉ dùng để bọc khoá vault ngẫu nhiên;
// khoá vault mã hoá từng mục. Đổi master password chỉ cần bọc lại khoá vault.
import { t } from "../i18n";
import {
  DEFAULT_KDF, KdfParams, VaultError, checkKdfParams, decodeUtf8, deriveMasterKey, encodeUtf8,
  fromBase64, open, randomBytes, seal, toBase64,
} from "./crypto";

export type ItemType = "login" | "note" | "card" | "wifi";
export const ITEM_TYPES: ItemType[] = ["login", "note", "card", "wifi"];

/** Mật khẩu cũ của một mục, mới nhất trước. */
export interface PasswordHistoryEntry { password: string; changedAt: string }
/** Thẻ thanh toán. expiry dạng "MM/YY". */
export interface CardInfo { holder: string; number: string; expiry: string; cvv: string }
export interface WifiInfo { ssid: string; security: string }

export interface VaultItem {
  /** Không có = "login" (giữ nguyên dạng mục của các bản cũ). */
  type?: ItemType;
  title: string;
  username: string;
  password: string;
  urls: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
  /** Khoá 2FA: URI otpauth:// hoặc chuỗi base32. */
  totp?: string;
  history?: PasswordHistoryEntry[];
  card?: CardInfo;
  wifi?: WifiInfo;
  /** Trường do bản mới hơn thêm mà bản này chưa biết: giữ nguyên khi lưu để không làm mất dữ liệu. */
  extra?: Record<string, unknown>;
}

export const HISTORY_LIMIT = 5;
const KNOWN = new Set(["type", "title", "username", "password", "urls", "notes", "createdAt", "updatedAt",
  "totp", "history", "card", "wifi"]);

export const itemType = (it: VaultItem): ItemType => it.type ?? "login";

/** Đọc JSON của một mục (đã giải mã), chấp nhận cả dữ liệu từ bản cũ hoặc mới hơn. */
export function itemFromJson(o: Record<string, unknown>): VaultItem {
  const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
  const item: VaultItem = {
    title: str(o.title),
    username: str(o.username),
    password: str(o.password),
    urls: Array.isArray(o.urls) ? o.urls.map(String) : [],
    notes: str(o.notes),
    createdAt: str(o.createdAt),
    updatedAt: str(o.updatedAt),
  };
  if (typeof o.type === "string" && o.type !== "login") {
    if ((ITEM_TYPES as string[]).includes(o.type)) item.type = o.type as ItemType;
    else (item.extra ??= {}).type = o.type; // loại mới chưa biết: giữ nguyên
  }
  if (typeof o.totp === "string" && o.totp) item.totp = o.totp;
  if (Array.isArray(o.history)) {
    item.history = o.history
      .filter((h): h is Record<string, unknown> => !!h && typeof h === "object")
      .map((h) => ({ password: str(h.password), changedAt: str(h.changedAt) }));
  }
  if (o.card && typeof o.card === "object") {
    const c = o.card as Record<string, unknown>;
    item.card = { holder: str(c.holder), number: str(c.number), expiry: str(c.expiry), cvv: str(c.cvv) };
  }
  if (o.wifi && typeof o.wifi === "object") {
    const w = o.wifi as Record<string, unknown>;
    item.wifi = { ssid: str(w.ssid), security: str(w.security) };
  }
  for (const [k, v] of Object.entries(o)) if (!KNOWN.has(k)) (item.extra ??= {})[k] = v;
  return item;
}

/** JSON để mã hoá: trường lạ được giữ, trường tuỳ chọn rỗng thì bỏ (mục đăng nhập trông như bản cũ). */
export function itemToJson(it: VaultItem): Record<string, unknown> {
  const o: Record<string, unknown> = { ...(it.extra ?? {}) };
  if (it.type && it.type !== "login") o.type = it.type;
  Object.assign(o, {
    title: it.title, username: it.username, password: it.password, urls: it.urls, notes: it.notes,
    createdAt: it.createdAt, updatedAt: it.updatedAt,
  });
  if (it.totp) o.totp = it.totp;
  if (it.history?.length) o.history = it.history;
  if (it.card) o.card = it.card;
  if (it.wifi) o.wifi = it.wifi;
  return o;
}

/** Chuỗi so sánh nội dung (bỏ qua thời gian), thứ tự khoá cố định. */
export function contentKey(it: VaultItem): string {
  const o = itemToJson(it);
  delete o.createdAt;
  delete o.updatedAt;
  const norm = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(norm)
      : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])]))
        : v;
  return JSON.stringify(norm(o));
}

/** Khi sửa mục: nếu mật khẩu đổi thì đưa mật khẩu cũ vào lịch sử (giữ tối đa HISTORY_LIMIT). */
export function withPasswordHistory(before: VaultItem | undefined, after: VaultItem, now = nowIso()): VaultItem {
  if (!before || !before.password || before.password === after.password) return after;
  const history = [{ password: before.password, changedAt: now }, ...(after.history ?? before.history ?? [])]
    .filter((h, i, a) => h.password !== after.password && a.findIndex((x) => x.password === h.password) === i)
    .slice(0, HISTORY_LIMIT);
  return { ...after, history };
}

/** Lần đổi mật khẩu gần nhất (để biết mật khẩu đã cũ chưa). */
export const passwordChangedAt = (it: VaultItem) => it.history?.[0]?.changedAt || it.createdAt || it.updatedAt;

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
  if (!v || typeof v !== "object" || v.format !== "pmvault") throw new VaultError(t().notVaultFile);
  if (v.version !== 1) throw new VaultError(t().vaultVersion);
  checkKdfParams(v.kdf);
  if (typeof v.wrappedKey !== "string" || !Array.isArray(v.items)) throw new VaultError(t().vaultCorrupt);
  const seen = new Set<string>();
  for (const it of v.items) {
    if (!it || typeof it.id !== "string" || !ID_RE.test(it.id) || typeof it.data !== "string" || seen.has(it.id))
      throw new VaultError(t().vaultBadItem);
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
  if (key.length !== 32) throw new VaultError(t().vaultBadKey);
  return key;
}

/** Bọc khoá kho bằng khoá chính. */
export async function wrapVaultKey(masterKey: Uint8Array, vaultKey: Uint8Array): Promise<string> {
  return toBase64(await seal(masterKey, vaultKey, WRAP_AAD));
}

export const isValidItemId = (id: string) => ID_RE.test(id);

export async function encryptItem(vaultKey: Uint8Array, id: string, item: VaultItem): Promise<EncryptedItem> {
  if (!ID_RE.test(id)) throw new VaultError(t().badItemId);
  const data = await seal(vaultKey, encodeUtf8(JSON.stringify(itemToJson(item))), itemAad(id));
  return { id, data: toBase64(data) };
}

export async function decryptItem(vaultKey: Uint8Array, enc: EncryptedItem): Promise<VaultItem> {
  const pt = await open(vaultKey, fromBase64(enc.data), itemAad(enc.id));
  const o = JSON.parse(decodeUtf8(pt));
  if (!o || typeof o !== "object" || Array.isArray(o)) throw new VaultError(t().vaultCorrupt);
  return itemFromJson(o);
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

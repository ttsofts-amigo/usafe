// Lưu trữ trong Chrome:
// - chrome.storage.local: file vault đã mã hoá và cài đặt (nằm trên ổ đĩa).
// - chrome.storage.session: khoá vault khi đang mở khoá. Chỉ nằm trong bộ nhớ,
//   mất khi tắt Chrome, và content script của trang web không đọc được.
import { fromBase64, toBase64 } from "./core/crypto";
import { t } from "./i18n";
import { parseVaultFile, VaultFile } from "./core/vault";
import { emptySyncState, SyncState, SyncStore } from "./core/sync";

export interface Settings {
  autoLockMinutes: number;
  /** Hỏi lưu khi đăng nhập trên trang. */
  captureLogins: boolean;
  /** Tên miền không bao giờ hỏi lưu (người dùng chọn "Không bao giờ cho trang này"). */
  neverSave: string[];
  /** Hiện danh sách tài khoản đã lưu khi bấm vào ô đăng nhập trên trang. */
  inlineFill: boolean;
}
export const DEFAULT_SETTINGS: Settings = { autoLockMinutes: 15, captureLogins: true, neverSave: [], inlineFill: true };
const ALARM = "autolock";

export async function loadVault(): Promise<VaultFile | null> {
  const { vault } = await chrome.storage.local.get("vault");
  return vault ? parseVaultFile(vault) : null;
}

export async function saveVault(file: VaultFile): Promise<void> {
  await chrome.storage.local.set({ vault: file });
}

/** Xoá kho trên máy này. Cũng ngắt đồng bộ trên máy này (dữ liệu trên máy chủ giữ nguyên),
 *  để lần đồng bộ sau không hiểu nhầm là bạn muốn xoá mọi mục trên máy chủ. */
export async function removeVault(): Promise<void> {
  await lock();
  await chrome.storage.local.remove(["vault", "sync"]);
}

// ---------- Đồng bộ ----------

export async function loadSyncState(): Promise<SyncState> {
  const { sync } = await chrome.storage.local.get("sync");
  return sync ? { ...emptySyncState(), ...(sync as SyncState) } : emptySyncState();
}

export async function saveSyncState(s: SyncState): Promise<void> {
  await chrome.storage.local.set({ sync: s });
}

/** Ghi kho và trạng thái đồng bộ trong một lần ghi, để hai thứ không bao giờ lệch nhau. */
export async function saveVaultAndSync(file: VaultFile, s: SyncState): Promise<void> {
  await chrome.storage.local.set({ vault: file, sync: s });
}

let localChain: Promise<unknown> = Promise.resolve();

/** Khoá dùng chung giữa popup, trang cài đặt và nền (Web Locks), để không hai nơi cùng ghi kho. */
export function withVaultLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (locks?.request) return locks.request("usafe-vault", fn) as Promise<T>;
  const run = localChain.then(fn);
  localChain = run.catch(() => {});
  return run;
}

/** Sửa kho: đọc bản mới nhất trong kho lưu trữ (có thể vừa được đồng bộ), áp thay đổi, ghi lại. */
export function updateVault(op: (current: VaultFile) => Promise<VaultFile> | VaultFile): Promise<VaultFile> {
  return withVaultLock(async () => {
    const current = await loadVault();
    if (!current) throw new Error(t().vaultNotFound);
    const next = await op(current);
    await saveVault(next);
    return next;
  });
}

export const chromeSyncStore: SyncStore = {
  withLock: withVaultLock,
  load: async () => ({ file: await loadVault(), state: await loadSyncState() }),
  save: saveVaultAndSync,
  saveState: saveSyncState,
};

export async function loadSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
}

export async function saveSettings(s: Settings): Promise<void> {
  await chrome.storage.local.set({ settings: s });
}

async function scheduleLock(): Promise<number> {
  const { autoLockMinutes } = await loadSettings();
  const lockAt = Date.now() + autoLockMinutes * 60_000;
  await chrome.alarms.create(ALARM, { when: lockAt });
  return lockAt;
}

/** Ghi nhớ khoá vault đến khi tự khoá. */
export async function rememberKey(vaultKey: Uint8Array): Promise<void> {
  const lockAt = await scheduleLock();
  await chrome.storage.session.set({ vaultKey: toBase64(vaultKey), lockAt });
}

/** Lấy khoá nếu vault đang mở; mỗi lần dùng thì gia hạn thời gian tự khoá. */
export async function getKey(): Promise<Uint8Array | null> {
  const { vaultKey, lockAt } = await chrome.storage.session.get(["vaultKey", "lockAt"]);
  if (!vaultKey || typeof lockAt !== "number" || lockAt <= Date.now()) {
    if (vaultKey) await lock();
    return null;
  }
  const next = await scheduleLock();
  await chrome.storage.session.set({ lockAt: next });
  return fromBase64(String(vaultKey));
}

/** Lấy khoá nếu vault đang mở, KHÔNG gia hạn tự khoá (dùng cho đồng bộ chạy nền). */
export async function peekKey(): Promise<Uint8Array | null> {
  const { vaultKey, lockAt } = await chrome.storage.session.get(["vaultKey", "lockAt"]);
  if (!vaultKey || typeof lockAt !== "number" || lockAt <= Date.now()) return null;
  return fromBase64(String(vaultKey));
}

export async function lock(): Promise<void> {
  await chrome.storage.session.remove(["vaultKey", "lockAt"]);
  await chrome.alarms.clear(ALARM);
}

export const AUTOLOCK_ALARM = ALARM;

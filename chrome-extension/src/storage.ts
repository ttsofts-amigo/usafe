// Lưu trữ trong Chrome:
// - chrome.storage.local: file vault đã mã hoá và cài đặt (nằm trên ổ đĩa).
// - chrome.storage.session: khoá vault khi đang mở khoá. Chỉ nằm trong bộ nhớ,
//   mất khi tắt Chrome, và content script của trang web không đọc được.
import { fromBase64, toBase64 } from "./core/crypto";
import { parseVaultFile, VaultFile } from "./core/vault";

export interface Settings {
  autoLockMinutes: number;
}
export const DEFAULT_SETTINGS: Settings = { autoLockMinutes: 15 };
const ALARM = "autolock";

export async function loadVault(): Promise<VaultFile | null> {
  const { vault } = await chrome.storage.local.get("vault");
  return vault ? parseVaultFile(vault) : null;
}

export async function saveVault(file: VaultFile): Promise<void> {
  await chrome.storage.local.set({ vault: file });
}

export async function removeVault(): Promise<void> {
  await lock();
  await chrome.storage.local.remove("vault");
}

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

export async function lock(): Promise<void> {
  await chrome.storage.session.remove(["vaultKey", "lockAt"]);
  await chrome.alarms.clear(ALARM);
}

export const AUTOLOCK_ALARM = ALARM;

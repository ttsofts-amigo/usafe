// Phần nền của "hỏi lưu khi đăng nhập": nhận đăng nhập vừa bắt được từ trang, quyết định lưu mới/cập nhật,
// giữ tạm lời hỏi (trong chrome.storage.session, chỉ phần đáng tin của extension đọc được) và lưu khi người dùng đồng ý.
import { capturedItem, decideCapture, updatedItem } from "./core/capture";
import { hostOf, siteOf } from "./core/match";
import { decryptAll, decryptItem, newItemId, upsertItem } from "./core/vault";
import { loadSettings, loadVault, peekKey, saveSettings, updateVault } from "./storage";
import type { PromptInfo } from "./capture";

export const PENDING_TTL_MS = 3 * 60_000;

export interface Pending {
  tabId: number;
  url: string;
  host: string;
  /** Trang chính của tab (khác host khi form đăng nhập nằm trong iframe). */
  topHost?: string;
  username: string;
  password: string;
  at: number;
  /** Người dùng bấm "Mở khoá và lưu": lưu ngay khi kho được mở. */
  autoSave?: boolean;
}

type PendingMap = Record<string, Pending>;

async function loadPending(): Promise<PendingMap> {
  const { capturePending } = await chrome.storage.session.get("capturePending");
  const map = (capturePending ?? {}) as PendingMap;
  const now = Date.now();
  for (const k of Object.keys(map)) if (now - map[k].at > PENDING_TTL_MS) delete map[k];
  return map;
}

const savePending = (map: PendingMap) => chrome.storage.session.set({ capturePending: map });

const baseHost = (h: string) => h.replace(/^www\./, "");

// Đăng nhập hai bước (nhập email, bấm Tiếp, rồi mới tới ô mật khẩu): nhớ tạm tên đăng nhập của bước đầu.
export const USERNAME_TTL_MS = 5 * 60_000;
type SeenUser = { site: string; username: string; at: number };

export async function rememberUsername(tabId: number, pageUrl: string, username: string) {
  const host = hostOf(pageUrl);
  const name = username.trim();
  if (!host || !name || name.length > 200) return null;
  const { captureUser } = await chrome.storage.session.get("captureUser");
  const map = (captureUser ?? {}) as Record<string, SeenUser>;
  map[tabId] = { site: siteOf(host), username: name, at: Date.now() };
  await chrome.storage.session.set({ captureUser: map });
  return null;
}

async function recentUsername(tabId: number, host: string): Promise<string> {
  const { captureUser } = await chrome.storage.session.get("captureUser");
  const u = (captureUser as Record<string, SeenUser> | undefined)?.[tabId];
  return u && u.site === siteOf(host) && Date.now() - u.at <= USERNAME_TTL_MS ? u.username : "";
}

async function setBadge(tabId: number, on: boolean) {
  await chrome.action?.setBadgeText({ tabId, text: on ? "1" : "" }).catch(() => {});
  if (on) await chrome.action?.setBadgeBackgroundColor({ tabId, color: "#2f6fde" }).catch(() => {});
}

/** Đọc lời hỏi đang chờ của tab, kèm việc cần làm (mới/cập nhật/đang khoá). null nếu không cần hỏi. */
export async function promptFor(tabId: number, pageUrl?: string): Promise<PromptInfo | null> {
  const p = (await loadPending())[tabId];
  if (!p) return null;
  // Chỉ hỏi trên cùng trang web đã đăng nhập. Sau khi đăng nhập, trang hay chuyển sang tên miền con khác
  // (login.shop.vn → www.shop.vn), nên so theo tên miền gốc.
  if (pageUrl) {
    const site = siteOf(hostOf(pageUrl) ?? "");
    if (site !== siteOf(p.host) && site !== siteOf(p.topHost ?? p.host)) return null;
  }
  const key = await peekKey();
  const file = await loadVault();
  if (!key || !file) return { kind: "locked", host: baseHost(p.host), title: baseHost(p.host) };
  const d = decideCapture(await decryptAll(key, file), p.url, p.username, p.password);
  if (d.kind === "same") {
    await clearPending(tabId);
    return null;
  }
  return { kind: d.kind, host: baseHost(p.host), title: d.title };
}

/** Đánh dấu lưu ngay sau khi mở khoá, và cho lời hỏi thêm thời gian để người dùng mở khoá. */
export async function markAutoSave(tabId: number): Promise<boolean> {
  const map = await loadPending();
  if (!map[tabId]) return false;
  map[tabId] = { ...map[tabId], autoSave: true, at: Date.now() };
  await savePending(map);
  return true;
}

export async function clearPending(tabId: number) {
  const map = await loadPending();
  delete map[tabId];
  await savePending(map);
  const { captureUser } = await chrome.storage.session.get("captureUser");
  const users = captureUser as Record<string, SeenUser> | undefined;
  if (users && tabId in users) {
    delete users[tabId];
    await chrome.storage.session.set({ captureUser: users });
  }
  await setBadge(tabId, false);
}

/** Trang báo vừa gửi form đăng nhập. */
export async function onSubmitted(tabId: number, pageUrl: string, username: string, password: string, topUrl?: string): Promise<PromptInfo | null> {
  const settings = await loadSettings();
  const host = hostOf(pageUrl);
  if (!settings.captureLogins || !host || !password || password.length > 1000 || !(await loadVault())) return null;
  if (settings.neverSave.includes(baseHost(host))) return null;
  if (!username) username = await recentUsername(tabId, host);
  const map = await loadPending();
  map[tabId] = { tabId, url: pageUrl, host, topHost: (topUrl && hostOf(topUrl)) || host, username, password, at: Date.now() };
  await savePending(map);
  const prompt = await promptFor(tabId);
  if (prompt) await setBadge(tabId, true);
  return prompt;
}

export type Decision = "save" | "never" | "dismiss";

/** Người dùng trả lời lời hỏi. Lưu cần kho đang mở. */
export async function decide(tabId: number, decision: Decision): Promise<{ ok: boolean; kind?: "new" | "update"; locked?: boolean }> {
  const p = (await loadPending())[tabId];
  if (!p) return { ok: false };
  if (decision === "never") {
    const s = await loadSettings();
    const h = baseHost(p.host);
    if (!s.neverSave.includes(h)) await saveSettings({ ...s, neverSave: [...s.neverSave, h].sort() });
    await clearPending(tabId);
    return { ok: true };
  }
  if (decision === "dismiss") {
    await clearPending(tabId);
    return { ok: true };
  }
  const key = await peekKey();
  if (!key) return { ok: false, locked: true };
  let kind: "new" | "update" = "new";
  await updateVault(async (file) => {
    const entries = await decryptAll(key, file);
    const d = decideCapture(entries, p.url, p.username, p.password);
    if (d.kind === "same") return file;
    if (d.kind === "update") {
      kind = "update";
      const enc = file.items.find((e) => e.id === d.id)!;
      return upsertItem(file, key, d.id, updatedItem(await decryptItem(key, enc), p.password));
    }
    return upsertItem(file, key, newItemId(), capturedItem(p.url, p.username, p.password));
  });
  await clearPending(tabId);
  return { ok: true, kind };
}

// Quyết định làm gì với một lần đăng nhập vừa bắt được trên trang: lưu mới, cập nhật mật khẩu, hay đã có rồi.
import { hostOf, urlMatches } from "./match";
import { itemType, nowIso, VaultItem, withPasswordHistory } from "./vault";

export type CaptureDecision =
  | { kind: "same" }
  | { kind: "update"; id: string; title: string }
  | { kind: "new"; title: string };

const norm = (u: string) => u.trim().toLowerCase();

export function decideCapture(entries: { id: string; item: VaultItem }[], pageUrl: string, username: string, password: string): CaptureDecision {
  const host = (hostOf(pageUrl) ?? "").replace(/^www\./, "");
  const forSite = entries.filter((e) => itemType(e.item) === "login" && urlMatches(pageUrl, e.item.urls));
  if (forSite.some((e) => e.item.password === password && (!username || norm(e.item.username) === norm(username)))) return { kind: "same" };
  const sameUser = username ? forSite.find((e) => norm(e.item.username) === norm(username)) : forSite.length === 1 && !forSite[0].item.username ? forSite[0] : undefined;
  if (sameUser) return { kind: "update", id: sameUser.id, title: sameUser.item.title || host };
  return { kind: "new", title: host };
}

/** Mục mới từ lần đăng nhập vừa bắt được. */
export function capturedItem(pageUrl: string, username: string, password: string, now = nowIso()): VaultItem {
  const u = new URL(pageUrl);
  return { title: u.hostname.replace(/^www\./, ""), username, password, urls: [u.origin], notes: "", createdAt: now, updatedAt: now };
}

/** Mục cũ với mật khẩu mới (mật khẩu cũ vào lịch sử). */
export function updatedItem(before: VaultItem, password: string, now = nowIso()): VaultItem {
  return withPasswordHistory(before, { ...before, password, updatedAt: now }, now);
}

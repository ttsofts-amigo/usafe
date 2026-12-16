// Phần nền của "gợi ý điền trên trang": trả danh sách tài khoản khớp với trang (chỉ tên và tên đăng nhập),
// và chỉ trả mật khẩu khi người dùng chọn một tài khoản, sau khi kiểm tra lại đúng trang web đã lưu.
import { hostOf, urlMatches } from "./core/match";
import { parseTotp, totpCode } from "./core/totp";
import { decryptAll, itemType } from "./core/vault";
import { loadSettings, loadVault, peekKey } from "./storage";

export interface FillOption { id: string; title: string; username: string }
export type FillOptions = { locked: true } | { items: FillOption[] } | null;

async function matching(pageUrl: string, otp: boolean) {
  const file = await loadVault();
  const key = await peekKey();
  if (!file || !key) return null;
  return (await decryptAll(key, file)).filter((e) =>
    itemType(e.item) === "login" && urlMatches(pageUrl, e.item.urls) && (!otp || (e.item.totp && parseTotp(e.item.totp))));
}

/** Danh sách tài khoản cho ô vừa bấm. `otp`: ô nhập mã 2FA, chỉ lấy mục có mã 2FA. */
export async function fillOptions(pageUrl: string, otp: boolean): Promise<FillOptions> {
  if (!(await loadSettings()).inlineFill || !(await loadVault())) return null;
  const entries = await matching(pageUrl, otp);
  if (!entries) return { locked: true };
  const host = (hostOf(pageUrl) ?? "").replace(/^www\./, "");
  return {
    items: entries
      .map((e) => ({ id: e.id, title: e.item.title || host, username: e.item.username }))
      .sort((a, b) => a.title.localeCompare(b.title) || a.username.localeCompare(b.username)),
  };
}

/** Người dùng chọn một tài khoản: trả tên đăng nhập và mật khẩu (hoặc mã 2FA), nếu mục đó đúng là của trang này. */
export async function fillRequest(pageUrl: string, id: string, otp: boolean) {
  const entry = (await matching(pageUrl, otp))?.find((e) => e.id === id);
  if (!entry) return null;
  if (otp) return { code: await totpCode(parseTotp(entry.item.totp!)!) };
  return { username: entry.item.username, password: entry.item.password };
}

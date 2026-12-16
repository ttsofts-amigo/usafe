// So khớp tên miền: chỉ gợi ý và điền mật khẩu khi trang đang mở thuộc đúng tên miền đã lưu.

/** Lấy hostname từ một địa chỉ người dùng gõ ("github.com", "https://a.b.com/login"...). */
export function hostOf(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.toLowerCase().replace(/\.$/, "") || null;
  } catch {
    return null;
  }
}

const stripWww = (h: string) => (h.startsWith("www.") ? h.slice(4) : h);

/** Trang `pageUrl` có khớp với một trong các địa chỉ đã lưu không. */
export function urlMatches(pageUrl: string, savedUrls: string[]): boolean {
  let page: URL;
  try {
    page = new URL(pageUrl);
  } catch {
    return false;
  }
  if (page.protocol !== "https:" && page.protocol !== "http:") return false;
  const pageHost = stripWww(page.hostname.toLowerCase());
  return savedUrls.some((raw) => {
    const h = hostOf(raw);
    if (!h) return false;
    // Trang http chỉ khớp khi chính người dùng lưu địa chỉ http.
    if (page.protocol === "http:" && !/^http:\/\//i.test(raw.trim())) return false;
    const saved = stripWww(h);
    return sameSite(pageHost, saved) || equivalentSites(pageHost, saved);
  });
}

const sameSite = (pageHost: string, saved: string) => pageHost === saved || pageHost.endsWith("." + saved);

/** Nhóm tên miền dùng chung một tài khoản (cùng công ty, cùng trang đăng nhập).
 *  Chỉ gồm các trường hợp chắc chắn, vì điền nhầm mật khẩu sang trang khác là rủi ro. */
export const EQUIVALENT_DOMAINS: string[][] = [
  ["google.com", "youtube.com", "gmail.com", "google.com.vn"],
  ["apple.com", "icloud.com"],
  ["microsoft.com", "live.com", "outlook.com", "office.com", "microsoftonline.com", "xbox.com", "skype.com"],
  ["facebook.com", "messenger.com"],
  ["amazon.com", "aws.amazon.com", "primevideo.com"],
];

/** Hai tên miền có thuộc cùng một nhóm tương đương không (tính cả tên miền con). */
export function equivalentSites(pageHost: string, savedHost: string): boolean {
  const group = (host: string) => EQUIVALENT_DOMAINS.findIndex((g) => g.some((d) => sameSite(host, d)));
  const a = group(pageHost);
  return a >= 0 && a === group(savedHost);
}

const SECOND_LEVEL = new Set(["com", "net", "org", "edu", "gov", "co", "ac", "or", "ne", "go", "info", "biz", "name", "int", "health", "pro"]);

/** Tên miền gốc của một host ("login.shop.com.vn" → "shop.com.vn"). Gần đúng, chỉ dùng để biết
 *  hai trang có cùng một trang web không (ví dụ trang đăng nhập và trang sau khi đăng nhập). */
export function siteOf(host: string): string {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (/^[\d.]+$/.test(h) || h.includes(":")) return h;
  const p = h.split(".");
  if (p.length <= 2) return h;
  const n = p[p.length - 1].length === 2 && SECOND_LEVEL.has(p[p.length - 2]) ? 3 : 2;
  return p.slice(-n).join(".");
}

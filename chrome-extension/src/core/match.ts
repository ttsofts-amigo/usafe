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
    return pageHost === saved || pageHost.endsWith("." + saved);
  });
}

// Kiểm tra mật khẩu đã bị lộ qua dịch vụ Pwned Passwords của Have I Been Pwned.
// Cách k-anonymity: chỉ gửi 5 ký tự đầu của mã băm SHA-1; dịch vụ trả về mọi hậu tố có cùng
// tiền tố đó (kèm hậu tố giả để che kích thước), việc so khớp làm trên máy. Mật khẩu không rời máy.

export const PWNED_API = "https://api.pwnedpasswords.com/range/";

export async function sha1Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Trả về số lần mỗi mật khẩu xuất hiện trong các vụ lộ (0 = chưa thấy). */
export async function pwnedCounts(passwords: string[], fetcher: Fetcher = fetch): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  const byPrefix = new Map<string, { pw: string; suffix: string }[]>();
  for (const pw of new Set(passwords.filter(Boolean))) {
    const h = await sha1Hex(pw);
    const k = h.slice(0, 5);
    byPrefix.set(k, [...(byPrefix.get(k) ?? []), { pw, suffix: h.slice(5) }]);
  }
  for (const [prefix, list] of byPrefix) {
    const res = await fetcher(PWNED_API + prefix, { headers: { "Add-Padding": "true" }, credentials: "omit", referrerPolicy: "no-referrer" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const counts = new Map<string, number>();
    for (const line of (await res.text()).split("\n")) {
      const [suffix, n] = line.trim().split(":");
      if (suffix && n) counts.set(suffix.toUpperCase(), Number(n));
    }
    for (const { pw, suffix } of list) result.set(pw, counts.get(suffix) ?? 0);
  }
  return result;
}

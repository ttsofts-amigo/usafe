// Đánh giá mật khẩu ngay trên máy: yếu, dùng lại, lâu chưa đổi.
import { itemType, passwordChangedAt, VaultItem } from "./vault";

// Mật khẩu và gốc từ phổ biến nhất (đã gặp trong các vụ lộ dữ liệu), cả tiếng Anh và tiếng Việt.
const COMMON = new Set([
  "password", "passw0rd", "123456", "12345678", "123456789", "1234567890", "qwerty", "qwertyuiop", "abc123", "111111",
  "000000", "123123", "iloveyou", "admin", "welcome", "monkey", "dragon", "letmein", "football", "baseball",
  "sunshine", "princess", "master", "shadow", "superman", "trustno1", "login", "starwars", "whatever", "hello",
  "freedom", "secret", "computer", "internet", "google", "facebook", "samsung", "iphone", "matkhau", "anhyeuem",
  "emyeuanh", "yeuem", "vietnam", "hanoi", "saigon", "hochiminh", "nguyen", "tran", "changeme", "default", "zaq12wsx",
  "1qaz2wsx", "asdfgh", "asdfghjkl", "zxcvbnm", "654321", "666666", "888888", "999999", "112233", "121212",
]);

/** Ước lượng độ mạnh, 0 (rất yếu) đến 4 (rất mạnh). Mật khẩu yếu là dưới 3. */
export function passwordScore(pw: string): number {
  if (!pw) return 0;
  const chars = [...pw];
  const lower = pw.toLowerCase();
  // Gốc chữ khi bỏ số và ký hiệu ở đầu/cuối: "Password123!" -> "password".
  const base = lower.replace(/^[^a-zà-ỹ]+|[^a-zà-ỹ]+$/g, "");
  if (COMMON.has(lower) || COMMON.has(base) || COMMON.has(lower.replace(/[^a-z0-9]/g, ""))) return chars.length >= 16 ? 2 : 0;

  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^A-Za-z0-9]/.test(pw)) pool += 33;

  // Ký tự lặp lại hoặc nối tiếp (aaa, abc, 123, 321) gần như không thêm độ khó.
  let effective = 0;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i].codePointAt(0)!, p = i ? chars[i - 1].codePointAt(0)! : NaN, pp = i > 1 ? chars[i - 2].codePointAt(0)! : NaN;
    const repeat = c === p;
    const run = Math.abs(c - p) === 1 && c - p === p - pp;
    effective += repeat || run ? 0.25 : 1;
  }
  const bits = effective * Math.log2(pool || 1);
  return bits < 28 ? 0 : bits < 36 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
}

export const isWeak = (pw: string) => passwordScore(pw) < 3;

export const OLD_DAYS = 365;

export interface HealthReport {
  weak: string[];
  reused: string[][]; // mỗi nhóm là các mục dùng chung một mật khẩu
  old: string[];
  total: number; // số mục có mật khẩu được xét
}

export function analyzeHealth(entries: { id: string; item: VaultItem }[], now = Date.now()): HealthReport {
  const withPw = entries.filter((e) => e.item.password && (itemType(e.item) === "login" || itemType(e.item) === "wifi"));
  const byPw = new Map<string, string[]>();
  for (const e of withPw) byPw.set(e.item.password, [...(byPw.get(e.item.password) ?? []), e.id]);
  const old = withPw.filter((e) => {
    const t = Date.parse(passwordChangedAt(e.item));
    return Number.isFinite(t) && now - t > OLD_DAYS * 86_400_000;
  });
  return {
    weak: withPw.filter((e) => isWeak(e.item.password)).map((e) => e.id),
    reused: [...byPw.values()].filter((ids) => ids.length > 1),
    old: old.map((e) => e.id),
    total: withPw.length,
  };
}

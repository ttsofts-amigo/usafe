// Nhập mật khẩu từ file CSV xuất ra bởi trình quản lý khác hoặc trình duyệt:
// LastPass, Chrome/Edge, Bitwarden, 1Password, Safari, Firefox, và file CSV có cột url/username/password.
import { hostOf } from "./match";
import { CardInfo, nowIso, VaultItem, WifiInfo } from "./vault";

/** Tách CSV theo RFC 4180: dấu phẩy, ngoặc kép (""), xuống dòng trong ô, CRLF, BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, i = 0;
  const s = text.replace(/^﻿/, "");
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i += 2; continue; }
      if (c === '"') { quoted = false; i++; continue; }
      cell += c; i++; continue;
    }
    if (c === '"') { quoted = true; i++; continue; }
    if (c === ",") { row.push(cell); cell = ""; i++; continue; }
    if (c === "\r" || c === "\n") {
      row.push(cell); cell = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
      i += c === "\r" && s[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    cell += c; i++;
  }
  row.push(cell);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

export type CsvFormat = "lastpass" | "bitwarden" | "chrome" | "1password" | "firefox" | "generic";

export interface CsvImport {
  format: CsvFormat;
  items: VaultItem[];
  skippedRows: number; // dòng không có gì để nhập
}

const COLS = {
  title: ["name", "title"],
  url: ["url", "login_uri", "website", "web site", "login url"],
  username: ["username", "login_username", "login", "user name", "email"],
  password: ["password", "login_password"],
  notes: ["notes", "note", "extra", "comments"],
  totp: ["totp", "login_totp", "otpauth", "otp"],
  type: ["type"],
};

/** Ghi chú kiểu "Khoá:Giá trị" từng dòng của LastPass (thẻ, Wi-Fi...). */
function lastPassFields(extra: string): Record<string, string> | null {
  if (!/^NoteType:/m.test(extra)) return null;
  const o: Record<string, string> = {};
  for (const line of extra.split(/\r?\n/)) {
    const m = /^([^:]+):(.*)$/.exec(line);
    if (m) o[m[1].trim().toLowerCase()] = m[2].trim();
  }
  return o;
}

const twoDigits = (s: string) => s.replace(/\D/g, "").slice(-2).padStart(2, "0");

function expiry(f: Record<string, string>): string {
  // LastPass: "Expiration Date:January,2027"; nơi khác: "01/27".
  const raw = f["expiration date"] ?? f["expiry"] ?? "";
  const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const m = /^([A-Za-z]+),\s*(\d{4})$/.exec(raw);
  if (m) {
    const mi = months.indexOf(m[1].toLowerCase());
    if (mi >= 0) return `${String(mi + 1).padStart(2, "0")}/${m[2].slice(-2)}`;
  }
  const n = /^(\d{1,2})\D+(\d{2,4})$/.exec(raw);
  return n ? `${n[1].padStart(2, "0")}/${twoDigits(n[2])}` : raw;
}

export function importCsv(text: string, now = nowIso()): CsvImport {
  const rows = parseCsv(text);
  if (rows.length < 2) return { format: "generic", items: [], skippedRows: 0 };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const has = (n: string) => header.includes(n);
  const format: CsvFormat = has("grouping") && has("extra") ? "lastpass"
    : has("login_uri") ? "bitwarden"
      : has("httprealm") ? "firefox"
        : has("otpauth") ? "1password"
          : has("name") && has("url") && has("password") ? "chrome" : "generic";
  const col = (k: keyof typeof COLS) => {
    for (const n of COLS[k]) {
      const i = header.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const idx = Object.fromEntries(Object.keys(COLS).map((k) => [k, col(k as keyof typeof COLS)])) as Record<keyof typeof COLS, number>;
  if (idx.password < 0 && idx.notes < 0) throw new Error("csv-unknown");

  const items: VaultItem[] = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const get = (k: keyof typeof COLS) => (idx[k] >= 0 ? (r[idx[k]] ?? "").trim() : "");
    const rawUrl = get("url");
    const host = hostOf(rawUrl);
    const urls = host && !/^https?:\/\/sn\/?$/i.test(rawUrl) ? [/^[a-z]+:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`] : [];
    let notes = idx.notes >= 0 ? (r[idx.notes] ?? "") : "";
    const base: VaultItem = {
      title: get("title") || (host ?? "").replace(/^www\./, ""),
      username: get("username"), password: idx.password >= 0 ? (r[idx.password] ?? "") : "",
      urls, notes, createdAt: now, updatedAt: now,
    };
    const totp = get("totp");
    if (totp) base.totp = totp;

    // Ghi chú bảo mật: LastPass dùng địa chỉ "http://sn", Bitwarden dùng type=note.
    const isNote = (format === "lastpass" && /^https?:\/\/sn\/?$/i.test(rawUrl)) || (format === "bitwarden" && get("type") === "note");
    if (isNote) {
      const f = format === "lastpass" ? lastPassFields(notes) : null;
      const kind = f?.notetype?.toLowerCase();
      if (kind === "credit card") {
        const card: CardInfo = { holder: f!["name on card"] ?? "", number: (f!["number"] ?? "").replace(/\s/g, ""), expiry: expiry(f!), cvv: f!["security code"] ?? "" };
        notes = f!["notes"] ?? "";
        items.push({ ...base, type: "card", username: "", password: "", urls: [], notes, card });
        continue;
      }
      if (kind === "wi-fi password" || kind === "wifi password") {
        const wifi: WifiInfo = { ssid: f!["ssid"] ?? "", security: f!["connection type"] ?? "" };
        items.push({ ...base, type: "wifi", username: "", password: f!["password"] ?? "", urls: [], notes: f!["notes"] ?? "", wifi });
        continue;
      }
      if (!base.title && !notes) { skipped++; continue; }
      items.push({ ...base, type: "note", username: "", password: "", urls: [] });
      continue;
    }
    if (!base.password && !base.username && !urls.length) { skipped++; continue; }
    if (!base.title && !urls.length) base.title = base.username || "?";
    items.push(base);
  }
  return { format, items, skippedRows: skipped };
}

/** Khoá để nhận ra mục trùng: cùng loại, cùng tên miền đầu tiên, cùng tên đăng nhập và mật khẩu (hoặc cùng tên + nội dung với ghi chú/thẻ). */
export function dedupeKey(it: VaultItem): string {
  const host = (it.urls.map(hostOf).find(Boolean) ?? "").replace(/^www\./, "");
  const type = it.type ?? "login";
  if (type === "login") return ["login", host, it.username.toLowerCase(), it.password].join("\u0000");
  if (type === "card") return ["card", it.card?.number ?? "", it.title].join("\u0000");
  if (type === "wifi") return ["wifi", it.wifi?.ssid ?? "", it.password].join("\u0000");
  return ["note", it.title, it.notes].join("\u0000");
}

/** Bỏ các mục đã có trong kho hoặc lặp lại trong chính file nhập. */
export function newOnly(existing: VaultItem[], incoming: VaultItem[]): { add: VaultItem[]; duplicates: number } {
  const seen = new Set(existing.map(dedupeKey));
  const add: VaultItem[] = [];
  for (const it of incoming) {
    const k = dedupeKey(it);
    if (seen.has(k)) continue;
    seen.add(k);
    add.push(it);
  }
  return { add, duplicates: incoming.length - add.length };
}

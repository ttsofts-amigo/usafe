// Máy chủ đồng bộ uSafe: phần lõi dùng chung cho Node (node.js) và Cloudflare Workers (worker.js).
//
// Máy chủ KHÔNG BAO GIỜ thấy mật khẩu chính, khoá kho hay nội dung mục.
// Nó chỉ giữ: tên tài khoản, tham số Argon2id + salt, khoá kho đã bọc (wrappedKey),
// bản mã từng mục, và mã băm SHA-256 của "khoá đăng nhập" (authKey).
// authKey = HKDF-SHA256(khoá chính, "usafe:v1:auth") do máy khách tính; từ nó không suy ra được khoá chính.
//
// Không dùng thư viện ngoài: chỉ Web Crypto (có sẵn trong Node 22 và Workers) và SQLite.

/**
 * Cách nói chuyện với cơ sở dữ liệu (SQLite), do từng bản chạy cung cấp.
 * @typedef {{ sql: string, params?: unknown[] }} Stmt
 * @typedef {{ rows: any[], changes: number }} StmtResult
 * @typedef {{ batch(stmts: Stmt[]): Promise<StmtResult[]> }} Db  batch chạy tất cả trong MỘT giao dịch.
 * @typedef {{ signupCode?: string, openSignup?: boolean, maxAccountBytes?: number, allowedOrigins?: string[], now?: () => number }} Options
 *   openSignup: ai cũng tạo được tài khoản (máy chủ dùng chung). maxAccountBytes: dung lượng tối đa mỗi tài khoản.
 */

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS accounts (
     id TEXT PRIMARY KEY, auth_hash TEXT NOT NULL, kdf TEXT NOT NULL, wrapped_key TEXT NOT NULL,
     key_version INTEGER NOT NULL DEFAULT 1, seq INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS items (
     account TEXT NOT NULL, id TEXT NOT NULL, data TEXT, deleted INTEGER NOT NULL DEFAULT 0,
     rev INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (account, id))`,
  `CREATE INDEX IF NOT EXISTS items_by_rev ON items (account, rev)`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash TEXT PRIMARY KEY, account TEXT NOT NULL, device TEXT NOT NULL,
     created_at TEXT NOT NULL, last_used INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_by_account ON sessions (account)`,
  `CREATE TABLE IF NOT EXISTS attempts (k TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL)`,
];

// ---------- Giới hạn ----------
const KDF_LIMITS = { minMemoryKiB: 19456, maxMemoryKiB: 262144, minIterations: 2, maxIterations: 20 };
const MAX_BODY = 2_000_000; // byte
const MAX_ITEM_DATA = 65_536; // ký tự base64 cho một mục
const MAX_CHANGES = 500; // số thay đổi mỗi lần gửi
// D1 cho phép tối đa 100 tham số mỗi câu lệnh: câu "IN (?, ?, …)" phải chia thành nhiều phần.
const IN_CHUNK = 90;
const chunks = (arr, n = IN_CHUNK) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
const MAX_ITEMS = 20_000; // số mục mỗi tài khoản (kể cả mục đã xoá)
const PAGE = 1000; // số mục trả về mỗi lần tải
const SESSION_DAYS = 90; // phiên đăng nhập hết hạn nếu 90 ngày không dùng
const WINDOW_MS = 15 * 60_000;
const MAX_FAILS_ACCOUNT = 10; // sai mật khẩu quá 10 lần / 15 phút thì tạm khoá tài khoản
const MAX_FAILS_IP = 50;
const MAX_SIGNUPS_IP = 5; // máy chủ mở: mỗi địa chỉ IP tạo tối đa 5 tài khoản / 15 phút
export const OPEN_ACCOUNT_BYTES = 20_000_000; // máy chủ mở: mặc định 20 MB mỗi tài khoản

const ACCOUNT_RE = /^[a-z0-9._@+-]{3,64}$/;
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

class HttpError extends Error {
  /** @param {number} status @param {string} message tiếng Việt @param {string} [en] tiếng Anh */
  constructor(status, message, en = message) { super(message); this.status = status; this.en = en; }
}

/** Trả lời bằng tiếng Việt nếu ngôn ngữ ưu tiên của máy gọi là tiếng Việt, hoặc khi máy gọi không nói ngôn ngữ nào. */
function wantsVietnamese(req) {
  const h = req.headers.get("accept-language");
  if (!h || !h.trim()) return true;
  const first = h.split(",")[0].trim().toLowerCase();
  return first === "*" || first.startsWith("vi");
}

// ---------- Tiện ích mã hoá ----------
const enc = new TextEncoder();
const b64 = (bytes) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const randomB64 = (n) => b64(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (bytes) => b64(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));

/** So sánh hai chuỗi base64 (mã băm) không để lộ thời gian. */
function sameHash(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Kiểm tra chuỗi base64 và độ dài sau khi giải mã. */
function checkB64(v, name, { exact, max } = {}) {
  if (typeof v !== "string" || !B64_RE.test(v) || v.length % 4 !== 0) throw new HttpError(400, `${name} không hợp lệ.`, `Invalid ${name}.`);
  if (max !== undefined && v.length > max) throw new HttpError(413, `${name} quá lớn.`, `${name} is too large.`);
  if (exact !== undefined) {
    let len;
    try { len = unb64(v).length; } catch { throw new HttpError(400, `${name} không hợp lệ.`, `Invalid ${name}.`); }
    if (len !== exact) throw new HttpError(400, `${name} phải dài ${exact} byte.`, `${name} must be ${exact} bytes long.`);
  }
  return v;
}

function checkAccount(v) {
  const a = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!ACCOUNT_RE.test(a)) throw new HttpError(400, "Tên tài khoản dài 3 đến 64 ký tự, chỉ gồm chữ thường không dấu, số và . _ @ + -",
    "Account names are 3 to 64 characters: lowercase letters a-z, digits and . _ @ + -");
  return a;
}

function checkKdf(k) {
  const ok = k && typeof k === "object" && k.name === "argon2id" && k.parallelism === 1 &&
    Number.isInteger(k.memoryKiB) && k.memoryKiB >= KDF_LIMITS.minMemoryKiB && k.memoryKiB <= KDF_LIMITS.maxMemoryKiB &&
    Number.isInteger(k.iterations) && k.iterations >= KDF_LIMITS.minIterations && k.iterations <= KDF_LIMITS.maxIterations;
  if (!ok) throw new HttpError(400, "Tham số Argon2id không hợp lệ.", "Invalid Argon2id parameters.");
  checkB64(k.salt, "Salt", { exact: 16 });
  return { name: "argon2id", memoryKiB: k.memoryKiB, iterations: k.iterations, parallelism: 1, salt: k.salt };
}

const checkWrappedKey = (v) => checkB64(v, "wrappedKey", { exact: 12 + 32 + 16 });
const checkAuthKey = (v, name = "authKey") => checkB64(v, name, { exact: 32 });
const checkDevice = (v) => (typeof v === "string" ? v.trim().slice(0, 60) : "") || "Thiết bị";

// ---------- Máy chủ ----------

/**
 * Tạo hàm xử lý yêu cầu HTTP.
 * @param {() => Promise<Db>} getDb
 * @param {Options} [opts]
 * @returns {(req: Request, clientIp?: string) => Promise<Response>}
 */
export function createApp(getDb, opts = {}) {
  const now = opts.now ?? (() => Date.now());
  const iso = () => new Date(now()).toISOString().replace(/\.\d{3}Z$/, "Z");
  let ready = null;

  async function db() {
    const d = await getDb();
    if (!ready) ready = d.batch(SCHEMA.map((sql) => ({ sql }))).catch((e) => { ready = null; throw e; });
    await ready;
    return d;
  }

  async function one(d, sql, params = []) {
    const [r] = await d.batch([{ sql, params }]);
    return r.rows[0];
  }

  // Bí mật riêng của máy chủ, tạo một lần, dùng để tạo salt giả cho tài khoản không tồn tại.
  async function serverSecret(d) {
    const [, r] = await d.batch([
      { sql: `INSERT OR IGNORE INTO meta (k, v) VALUES ('secret', ?)`, params: [randomB64(32)] },
      { sql: `SELECT v FROM meta WHERE k = 'secret'` },
    ]);
    return r.rows[0].v;
  }

  // ----- Chống dò mật khẩu -----
  async function checkAttempts(d, keys) {
    const t = now();
    for (const [k, max] of keys) {
      const row = await one(d, `SELECT count, window_start FROM attempts WHERE k = ?`, [k]);
      if (row && t - row.window_start < WINDOW_MS && row.count >= max)
        throw new HttpError(429, "Thử sai quá nhiều lần. Đợi 15 phút rồi thử lại.", "Too many failed attempts. Wait 15 minutes and try again.");
    }
  }
  async function recordFailure(d, keys) {
    const t = now();
    await d.batch(keys.map(([k]) => ({
      sql: `INSERT INTO attempts (k, count, window_start) VALUES (?, 1, ?)
            ON CONFLICT(k) DO UPDATE SET
              count = CASE WHEN ? - attempts.window_start >= ? THEN 1 ELSE attempts.count + 1 END,
              window_start = CASE WHEN ? - attempts.window_start >= ? THEN ? ELSE attempts.window_start END`,
      params: [k, t, t, WINDOW_MS, t, WINDOW_MS, t],
    })));
  }

  // ----- Phiên đăng nhập -----
  async function newSession(account, device) {
    const token = randomB64(32);
    const t = now();
    return {
      token,
      stmt: {
        sql: `INSERT INTO sessions (token_hash, account, device, created_at, last_used, expires_at) VALUES (?, ?, ?, ?, ?, ?)`,
        params: [await sha256(enc.encode(token)), account, device, iso(), t, t + SESSION_DAYS * 86_400_000],
      },
    };
  }

  async function requireSession(d, req) {
    const m = /^Bearer ([A-Za-z0-9+/=]{20,100})$/.exec(req.headers.get("authorization") ?? "");
    if (!m) throw new HttpError(401, "Cần đăng nhập.", "Please sign in.");
    const hash = await sha256(enc.encode(m[1]));
    const s = await one(d, `SELECT account, expires_at, last_used FROM sessions WHERE token_hash = ?`, [hash]);
    const t = now();
    if (!s || s.expires_at <= t) throw new HttpError(401, "Phiên đăng nhập đã hết hạn. Đăng nhập lại.", "Your session has expired. Sign in again.");
    if (t - s.last_used > 3_600_000) {
      await d.batch([{ sql: `UPDATE sessions SET last_used = ?, expires_at = ? WHERE token_hash = ?`,
        params: [t, t + SESSION_DAYS * 86_400_000, hash] }]);
    }
    return { account: s.account, tokenHash: hash };
  }

  async function verifyAuthKey(d, account, authKey, ip) {
    const keys = [[`acct:${account}`, MAX_FAILS_ACCOUNT], [`ip:${ip}`, MAX_FAILS_IP]];
    await checkAttempts(d, keys);
    const row = await one(d, `SELECT * FROM accounts WHERE id = ?`, [account]);
    const hash = await sha256(unb64(authKey));
    if (!row || !sameHash(hash, row.auth_hash)) {
      await recordFailure(d, keys);
      throw new HttpError(401, "Sai tên tài khoản hoặc mật khẩu chính.", "Wrong account name or master password.");
    }
    await d.batch([{ sql: `DELETE FROM attempts WHERE k = ?`, params: [`acct:${account}`] }]);
    return row;
  }

  const header = (row) => ({ kdf: JSON.parse(row.kdf), wrappedKey: row.wrapped_key, keyVersion: row.key_version });

  // ----- Các đường dẫn -----
  const routes = {
    "GET /v1/health": async () => ({ ok: true, service: "usafe-sync", version: 1,
      signup: opts.signupCode ? "code" : opts.openSignup ? "open" : "owner" }),

    // Trả về tham số Argon2id để máy khách sinh khoá. Tài khoản không tồn tại vẫn nhận salt giả
    // (cố định theo tên), để không ai dò được tên nào đã có.
    "POST /v1/prelogin": async ({ body }) => {
      const account = checkAccount(body.account);
      const d = await db();
      const row = await one(d, `SELECT kdf FROM accounts WHERE id = ?`, [account]);
      if (row) return { kdf: JSON.parse(row.kdf) };
      const key = await crypto.subtle.importKey("raw", unb64(await serverSecret(d)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`salt:${account}`)));
      return { kdf: { name: "argon2id", memoryKiB: 32768, iterations: 4, parallelism: 1, salt: b64(mac.slice(0, 16)) } };
    },

    "POST /v1/register": async ({ body, ip }) => {
      const account = checkAccount(body.account);
      const kdf = checkKdf(body.kdf);
      const wrappedKey = checkWrappedKey(body.wrappedKey);
      const authKey = checkAuthKey(body.authKey);
      const d = await db();
      const ipKey = [[`signup-ip:${ip}`, 20]];
      await checkAttempts(d, ipKey);
      const madeKey = [[`signup-made:${ip}`, MAX_SIGNUPS_IP]];
      if (opts.openSignup) await checkAttempts(d, madeKey);
      if (opts.signupCode) {
        const ok = sameHash(await sha256(enc.encode(String(body.signupCode ?? ""))), await sha256(enc.encode(opts.signupCode)));
        if (!ok) { await recordFailure(d, ipKey); throw new HttpError(403, "Mã đăng ký không đúng.", "Wrong sign-up code."); }
      } else if (!opts.openSignup) {
        const { n } = await one(d, `SELECT COUNT(*) AS n FROM accounts`);
        if (n > 0) throw new HttpError(403, "Máy chủ này đã có chủ. Muốn thêm tài khoản, hãy đặt USAFE_SIGNUP_CODE.",
          "This server already has an owner. To add accounts, set USAFE_SIGNUP_CODE.");
      }
      const session = await newSession(account, checkDevice(body.device));
      try {
        await d.batch([
          { sql: `INSERT INTO accounts (id, auth_hash, kdf, wrapped_key, created_at) VALUES (?, ?, ?, ?, ?)`,
            params: [account, await sha256(unb64(authKey)), JSON.stringify(kdf), wrappedKey, iso()] },
          session.stmt,
        ]);
      } catch (e) {
        if (/UNIQUE|constraint/i.test(String(e?.message ?? e))) throw new HttpError(409, "Tên tài khoản này đã có người dùng.", "This account name is already taken.");
        throw e;
      }
      if (opts.openSignup) await recordFailure(d, madeKey);
      return { token: session.token, kdf, wrappedKey, keyVersion: 1 };
    },

    "POST /v1/login": async ({ body, ip }) => {
      const account = checkAccount(body.account);
      const authKey = checkAuthKey(body.authKey);
      const d = await db();
      const row = await verifyAuthKey(d, account, authKey, ip);
      const session = await newSession(account, checkDevice(body.device));
      await d.batch([session.stmt]);
      return { token: session.token, ...header(row) };
    },

    "POST /v1/logout": async ({ req }) => {
      const d = await db();
      const s = await requireSession(d, req);
      await d.batch([{ sql: `DELETE FROM sessions WHERE token_hash = ?`, params: [s.tokenHash] }]);
      return { ok: true };
    },

    // Tải các mục thay đổi sau mốc `since`.
    "GET /v1/sync": async ({ req, url }) => {
      const since = Number(url.searchParams.get("since") ?? "0");
      if (!Number.isInteger(since) || since < 0) throw new HttpError(400, "Tham số since không hợp lệ.", "Invalid since parameter.");
      const d = await db();
      const s = await requireSession(d, req);
      const [acct, items] = await d.batch([
        { sql: `SELECT seq, key_version FROM accounts WHERE id = ?`, params: [s.account] },
        { sql: `SELECT id, data, deleted, rev FROM items WHERE account = ? AND rev > ? ORDER BY rev, id LIMIT ?`,
          params: [s.account, since, PAGE + 1] },
      ]);
      const a = acct.rows[0];
      if (!a) throw new HttpError(401, "Tài khoản không còn tồn tại.", "The account no longer exists.");
      let rows = items.rows;
      let seq = a.seq;
      let more = false;
      if (rows.length > PAGE) {
        // Cắt ở ranh giới một lần gửi, để không bỏ sót mục cùng số rev.
        more = true;
        const lastRev = rows[PAGE - 1].rev;
        rows = rows.slice(0, PAGE).filter((r) => r.rev !== lastRev || rows[PAGE].rev !== lastRev);
        if (!rows.length) throw new HttpError(500, "Trang dữ liệu quá lớn.", "The data page is too large.");
        seq = rows[rows.length - 1].rev;
      }
      return {
        seq, more, keyVersion: a.key_version,
        items: rows.map((r) => ({ id: r.id, data: r.deleted ? null : r.data, deleted: !!r.deleted, rev: r.rev })),
      };
    },

    // Gửi thay đổi. Mỗi thay đổi kèm baseRev (bản máy khách đã thấy lần cuối).
    // Nếu trên máy chủ mục đã đổi sau baseRev thì từ chối mục đó (xung đột), máy khách gộp rồi gửi lại.
    "POST /v1/push": async ({ req, body }) => {
      const d = await db();
      const s = await requireSession(d, req);
      const changes = body.changes;
      if (!Array.isArray(changes) || changes.length > MAX_CHANGES) throw new HttpError(400, `Mỗi lần gửi tối đa ${MAX_CHANGES} thay đổi.`, `At most ${MAX_CHANGES} changes per request.`);
      const seen = new Set();
      const clean = changes.map((c) => {
        if (!c || typeof c.id !== "string" || !ID_RE.test(c.id) || seen.has(c.id)) throw new HttpError(400, "Mã mục không hợp lệ.", "Invalid entry ID.");
        seen.add(c.id);
        if (!Number.isInteger(c.baseRev) || c.baseRev < 0) throw new HttpError(400, "baseRev không hợp lệ.", "Invalid baseRev.");
        const data = c.data === null ? null : checkB64(c.data, "Dữ liệu mục", { max: MAX_ITEM_DATA });
        if (data !== null && data.length < 40) throw new HttpError(400, "Dữ liệu mục không hợp lệ.", "Invalid entry data.");
        return { id: c.id, data, baseRev: c.baseRev };
      });
      if (!clean.length) {
        const a = await one(d, `SELECT seq FROM accounts WHERE id = ?`, [s.account]);
        return { seq: a.seq, results: [] };
      }
      const { n } = await one(d, `SELECT COUNT(*) AS n FROM items WHERE account = ?`, [s.account]);
      if (n + clean.length > MAX_ITEMS) throw new HttpError(413, "Kho đã đạt số mục tối đa.", "The vault has reached the maximum number of entries.");
      if (opts.maxAccountBytes) {
        const [all, ...replaced] = await d.batch([
          { sql: `SELECT COALESCE(SUM(LENGTH(data)), 0) AS b FROM items WHERE account = ?`, params: [s.account] },
          ...chunks(clean.map((c) => c.id)).map((ids) => ({
            sql: `SELECT COALESCE(SUM(LENGTH(data)), 0) AS b FROM items WHERE account = ? AND id IN (${ids.map(() => "?").join(",")})`,
            params: [s.account, ...ids],
          })),
        ]);
        const old = replaced.reduce((sum, r) => sum + r.rows[0].b, 0);
        const after = all.rows[0].b - old + clean.reduce((sum, c) => sum + (c.data?.length ?? 0), 0);
        if (after > opts.maxAccountBytes) throw new HttpError(413, "Kho đã đạt dung lượng tối đa trên máy chủ này.", "The vault has reached the storage limit on this server.");
      }

      const t = iso();
      const out = await d.batch([
        { sql: `UPDATE accounts SET seq = seq + 1 WHERE id = ?`, params: [s.account] },
        ...clean.map((c) => ({
          sql: `INSERT INTO items (account, id, data, deleted, rev, updated_at)
                VALUES (?, ?, ?, ?, (SELECT seq FROM accounts WHERE id = ?), ?)
                ON CONFLICT(account, id) DO UPDATE SET
                  data = excluded.data, deleted = excluded.deleted, rev = excluded.rev, updated_at = excluded.updated_at
                WHERE items.rev = ?`,
          params: [s.account, c.id, c.data, c.data === null ? 1 : 0, s.account, t, c.baseRev],
        })),
        { sql: `SELECT seq FROM accounts WHERE id = ?`, params: [s.account] },
      ]);
      const seq = out[out.length - 1].rows[0].seq;
      const rejected = clean.filter((_, i) => out[i + 1].changes === 0);
      const current = new Map();
      if (rejected.length) {
        const found = await d.batch(chunks(rejected.map((c) => c.id)).map((ids) => ({
          sql: `SELECT id, data, deleted, rev FROM items WHERE account = ? AND id IN (${ids.map(() => "?").join(",")})`,
          params: [s.account, ...ids],
        })));
        for (const row of found.flatMap((r) => r.rows)) current.set(row.id, { data: row.deleted ? null : row.data, deleted: !!row.deleted, rev: row.rev });
      }
      return {
        seq,
        results: clean.map((c, i) => out[i + 1].changes > 0
          ? { id: c.id, ok: true, rev: seq }
          : { id: c.id, ok: false, current: current.get(c.id) ?? null }),
      };
    },

    // Danh sách thiết bị đang đăng nhập.
    "GET /v1/account": async ({ req }) => {
      const d = await db();
      const s = await requireSession(d, req);
      const [a, sessions, count] = await d.batch([
        { sql: `SELECT key_version, created_at FROM accounts WHERE id = ?`, params: [s.account] },
        { sql: `SELECT token_hash, device, created_at, last_used FROM sessions WHERE account = ? AND expires_at > ? ORDER BY last_used DESC`,
          params: [s.account, now()] },
        { sql: `SELECT COUNT(*) AS n FROM items WHERE account = ? AND deleted = 0`, params: [s.account] },
      ]);
      return {
        account: s.account, keyVersion: a.rows[0].key_version, createdAt: a.rows[0].created_at, items: count.rows[0].n,
        devices: sessions.rows.map((r) => ({ device: r.device, createdAt: r.created_at,
          lastUsed: new Date(r.last_used).toISOString(), current: r.token_hash === s.tokenHash })),
      };
    },

    // Đăng xuất mọi thiết bị khác (ví dụ khi mất máy).
    "POST /v1/account/logout-others": async ({ req }) => {
      const d = await db();
      const s = await requireSession(d, req);
      await d.batch([{ sql: `DELETE FROM sessions WHERE account = ? AND token_hash <> ?`, params: [s.account, s.tokenHash] }]);
      return { ok: true };
    },

    // Đổi mật khẩu chính: thay salt, wrappedKey và authKey. Khoá kho không đổi nên các mục giữ nguyên.
    // Mọi phiên đăng nhập cũ bị huỷ; các thiết bị khác phải đăng nhập lại bằng mật khẩu mới.
    "POST /v1/account/password": async ({ req, body, ip }) => {
      const d = await db();
      const s = await requireSession(d, req);
      const authKey = checkAuthKey(body.authKey);
      const newAuthKey = checkAuthKey(body.newAuthKey, "newAuthKey");
      const kdf = checkKdf(body.kdf);
      const wrappedKey = checkWrappedKey(body.wrappedKey);
      await verifyAuthKey(d, s.account, authKey, ip);
      const session = await newSession(s.account, checkDevice(body.device));
      await d.batch([
        { sql: `UPDATE accounts SET auth_hash = ?, kdf = ?, wrapped_key = ?, key_version = key_version + 1 WHERE id = ?`,
          params: [await sha256(unb64(newAuthKey)), JSON.stringify(kdf), wrappedKey, s.account] },
        { sql: `DELETE FROM sessions WHERE account = ?`, params: [s.account] },
        session.stmt,
      ]);
      const row = await one(d, `SELECT * FROM accounts WHERE id = ?`, [s.account]);
      return { token: session.token, ...header(row) };
    },

    // Xoá hẳn tài khoản và mọi dữ liệu trên máy chủ (dữ liệu trên thiết bị không bị đụng tới).
    "POST /v1/account/delete": async ({ req, body, ip }) => {
      const d = await db();
      const s = await requireSession(d, req);
      await verifyAuthKey(d, s.account, checkAuthKey(body.authKey), ip);
      await d.batch([
        { sql: `DELETE FROM items WHERE account = ?`, params: [s.account] },
        { sql: `DELETE FROM sessions WHERE account = ?`, params: [s.account] },
        { sql: `DELETE FROM accounts WHERE id = ?`, params: [s.account] },
      ]);
      return { ok: true };
    },
  };

  // ----- CORS: cho phép extension Chrome (và nguồn được cấu hình) gọi máy chủ -----
  function corsHeaders(req) {
    const origin = req.headers.get("origin");
    if (!origin) return {};
    const allowed = /^chrome-extension:\/\/[a-p]{32}$/.test(origin) || (opts.allowedOrigins ?? []).includes(origin);
    if (!allowed) return {};
    return {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-max-age": "86400",
      vary: "Origin",
    };
  }

  function json(status, data, extra = {}) {
    return new Response(JSON.stringify(data), {
      status,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        ...extra,
      },
    });
  }

  return async function handle(req, clientIp = "unknown") {
    const cors = corsHeaders(req);
    try {
      const url = new URL(req.url);
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
      const route = routes[`${req.method} ${url.pathname}`];
      if (!route) throw new HttpError(404, "Không có đường dẫn này.", "Not found.");
      let body = {};
      if (req.method === "POST") {
        const len = Number(req.headers.get("content-length") ?? "0");
        if (len > MAX_BODY) throw new HttpError(413, "Dữ liệu gửi lên quá lớn.", "The request is too large.");
        const text = await req.text();
        if (text.length > MAX_BODY) throw new HttpError(413, "Dữ liệu gửi lên quá lớn.", "The request is too large.");
        try { body = text ? JSON.parse(text) : {}; } catch { throw new HttpError(400, "Dữ liệu không phải JSON.", "The request is not JSON."); }
        if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Dữ liệu không hợp lệ.", "Invalid request.");
      }
      return json(200, await route({ req, url, body, ip: clientIp }), cors);
    } catch (e) {
      const vi = wantsVietnamese(req);
      if (e instanceof HttpError) return json(e.status, { error: vi ? e.message : e.en }, cors);
      console.error(e);
      return json(500, { error: vi ? "Máy chủ gặp lỗi." : "Server error." }, cors);
    }
  };
}

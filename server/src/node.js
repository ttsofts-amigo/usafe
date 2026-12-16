// Chạy máy chủ đồng bộ uSafe bằng Node.js (máy riêng, máy chủ thuê, Docker).
// Cần Node 22.13 trở lên (có sẵn SQLite qua node:sqlite). Không cần cài thư viện nào.
//
//   node src/node.js
//
// Biến môi trường:
//   PORT               cổng lắng nghe (mặc định 8787)
//   HOST               địa chỉ lắng nghe (mặc định 127.0.0.1; đặt 0.0.0.0 khi chạy trong Docker)
//   USAFE_DB           đường dẫn file SQLite (mặc định ./data/usafe.sqlite)
//   USAFE_SIGNUP_CODE  mã cần nhập khi tạo tài khoản. Không đặt thì chỉ tạo được MỘT tài khoản (của bạn).
//   USAFE_OPEN_SIGNUP  đặt 1 để ai cũng tạo được tài khoản (máy chủ dùng chung; mỗi tài khoản tối đa 20 MB).
//   USAFE_MAX_ACCOUNT_BYTES  dung lượng tối đa mỗi tài khoản (byte).
//   USAFE_TRUST_PROXY  đặt 1 nếu chạy sau reverse proxy (Caddy, nginx) để lấy IP thật từ X-Forwarded-For.
//
// Luôn đặt máy chủ sau HTTPS khi dùng qua mạng (xem server/README.md).
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createApp, OPEN_ACCOUNT_BYTES } from "./app.js";

/** Bọc node:sqlite thành giao diện `batch` dùng chung (mỗi batch là một giao dịch). */
export function sqliteDb(path) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  const returnsRows = (sql) => /^\s*(SELECT|PRAGMA)\b/i.test(sql) || /\bRETURNING\b/i.test(sql);
  return {
    async batch(stmts) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const out = stmts.map(({ sql, params = [] }) => {
          const st = db.prepare(sql);
          if (returnsRows(sql)) return { rows: st.all(...params), changes: 0 };
          const r = st.run(...params);
          return { rows: [], changes: Number(r.changes) };
        });
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    close: () => db.close(),
  };
}

/** Chuyển yêu cầu của node:http thành Request chuẩn web, và ngược lại cho Response. */
export function nodeHandler(handle, { trustProxy = false } = {}) {
  return async (req, res) => {
    try {
      const chunks = [];
      let size = 0;
      for await (const c of req) {
        size += c.length;
        if (size > 2_100_000) { res.writeHead(413).end(); req.destroy(); return; }
        chunks.push(c);
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
      const body = req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS" ? undefined : Buffer.concat(chunks);
      const request = new Request(`http://${req.headers.host ?? "localhost"}${req.url}`, { method: req.method, headers, body });
      const fwd = trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() : "";
      const response = await handle(request, fwd || req.socket.remoteAddress || "unknown");
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  };
}

// Chạy trực tiếp: node src/node.js
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? "127.0.0.1";
  const dbPath = process.env.USAFE_DB ?? "./data/usafe.sqlite";
  const db = sqliteDb(dbPath);
  const app = createApp(async () => db, {
    signupCode: process.env.USAFE_SIGNUP_CODE || undefined,
    openSignup: process.env.USAFE_OPEN_SIGNUP === "1",
    maxAccountBytes: Number(process.env.USAFE_MAX_ACCOUNT_BYTES) || (process.env.USAFE_OPEN_SIGNUP === "1" ? OPEN_ACCOUNT_BYTES : undefined),
    allowedOrigins: (process.env.USAFE_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  });
  createServer(nodeHandler(app, { trustProxy: process.env.USAFE_TRUST_PROXY === "1" }))
    .listen(port, host, () => console.log(`Máy chủ đồng bộ uSafe đang chạy ở http://${host}:${port} (dữ liệu: ${dbPath})`));
}

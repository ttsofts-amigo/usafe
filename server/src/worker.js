// Chạy máy chủ đồng bộ uSafe trên Cloudflare Workers, dữ liệu trong Cloudflare D1 (SQLite).
// Cấu hình ở wrangler.toml; hướng dẫn ở server/README.md.
import { createApp } from "./app.js";

/** Bọc D1 thành giao diện `batch` dùng chung. D1 chạy cả batch trong một giao dịch. */
function d1Db(d1) {
  return {
    async batch(stmts) {
      const res = await d1.batch(stmts.map(({ sql, params = [] }) => d1.prepare(sql).bind(...params)));
      return res.map((r) => ({ rows: r.results ?? [], changes: Number(r.meta?.changes ?? 0) }));
    },
  };
}

let app;

export default {
  async fetch(request, env) {
    if (!env.DB) return new Response("Chưa gắn cơ sở dữ liệu D1 (binding DB) trong wrangler.toml", { status: 500 });
    app ??= createApp(async () => d1Db(env.DB), {
      signupCode: env.USAFE_SIGNUP_CODE || undefined,
      allowedOrigins: String(env.USAFE_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    });
    return app(request, request.headers.get("cf-connecting-ip") ?? "unknown");
  },
};

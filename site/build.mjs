// Gói mọi file trong public/ vào một Worker (dist/worker.js), kèm định tuyến và header bảo mật.
// Chạy: node build.mjs (npm run deploy tự chạy trước khi đưa lên).
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { extname, join, relative } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
};
const files = {};
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else {
      const type = TYPES[extname(name)];
      if (!type) throw new Error(`Không biết kiểu file: ${p}`);
      files["/" + relative("public", p).split("\\").join("/")] = { type, body: readFileSync(p).toString("base64") };
    }
  }
})("public");

const worker = `// File tạo tự động bởi build.mjs. Đừng sửa tay: sửa trong public/ rồi build lại.
const FILES = ${JSON.stringify(files)};
const SECURITY = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "strict-transport-security": "max-age=31536000",
};
const cache = new Map();
function bytes(path) {
  if (!cache.has(path)) cache.set(path, Uint8Array.from(atob(FILES[path].body), (c) => c.charCodeAt(0)));
  return cache.get(path);
}
function serve(path, status = 200) {
  const f = FILES[path];
  const headers = { ...SECURITY, "content-type": f.type,
    "cache-control": path.startsWith("/fonts/") ? "public, max-age=31536000, immutable" : "public, max-age=300" };
  return new Response(bytes(path), { status, headers });
}
export default {
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method !== "GET" && req.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
    let p = decodeURIComponent(url.pathname);
    // Địa chỉ gọn: /privacy và /en/ (giữ dấu / cuối cho /en/ vì trang dùng đường dẫn tương đối với gốc).
    if (p.length > 1 && p.endsWith("/") && FILES[p.slice(0, -1) + "/index.html"] && p !== "/en/") return Response.redirect(url.origin + p.slice(0, -1) + url.search, 301);
    if (p === "/en") return Response.redirect(url.origin + "/en/" + url.search, 301);
    if (p.endsWith(".html") && p !== "/404.html") {
      let clean = p.replace(/(^|\\/)index\\.html$/, "$1").replace(/\\.html$/, "") || "/";
      if (clean.length > 1 && clean.endsWith("/") && clean !== "/en/") clean = clean.slice(0, -1);
      return Response.redirect(url.origin + clean + url.search, 301);
    }
    const candidate = FILES[p] ? p : FILES[p.replace(/\\/?$/, "/index.html")] ? p.replace(/\\/?$/, "/index.html") : null;
    if (candidate) return serve(candidate);
    return serve("/404.html", 404);
  },
};
`;
mkdirSync("dist", { recursive: true });
writeFileSync("dist/worker.js", worker);
console.log(`Đã gói ${Object.keys(files).length} file vào dist/worker.js (${(worker.length / 1024).toFixed(0)} KB)`);

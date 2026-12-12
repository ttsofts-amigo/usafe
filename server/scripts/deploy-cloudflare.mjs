// Đưa máy chủ đồng bộ uSafe lên Cloudflare Workers bằng một lệnh: npm run deploy:cloudflare
// Lệnh này: đăng nhập Cloudflare (mở trình duyệt nếu chưa đăng nhập), tạo cơ sở dữ liệu D1 tên "usafe"
// nếu chưa có, ghi database_id vào wrangler.toml, rồi đưa Worker "usafe-sync" lên.
// Gói miễn phí của Cloudflare là đủ; lệnh không bật gói trả phí nào.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const tomlPath = new URL("../wrangler.toml", import.meta.url);
const PLACEHOLDER = "DAN-DATABASE-ID-VAO-DAY";
const ID_RE = /database_id["'\s:=]+["']?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

function wrangler(args, { capture = false } = {}) {
  const r = spawnSync("npx", ["--yes", "wrangler@4", ...args], {
    cwd: root, shell: process.platform === "win32", encoding: "utf8",
    stdio: capture ? ["inherit", "pipe", "pipe"] : "inherit",
  });
  if (capture) process.stdout.write(r.stdout ?? "");
  return { ok: r.status === 0, out: `${r.stdout ?? ""}\n${r.stderr ?? ""}` };
}

function stop(msg) {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

console.log("1/3 Kiểm tra đăng nhập Cloudflare…");
if (!wrangler(["whoami"], { capture: true }).out.match(/associated with the email|Account ID/i)) {
  if (!wrangler(["login"]).ok) stop("Chưa đăng nhập được Cloudflare.");
}

let toml = readFileSync(tomlPath, "utf8");
if (toml.includes(PLACEHOLDER)) {
  console.log("2/3 Tạo cơ sở dữ liệu D1 tên \"usafe\"…");
  let id = wrangler(["d1", "create", "usafe"], { capture: true }).out.match(ID_RE)?.[1];
  if (!id) {
    // Có thể đã tạo từ lần chạy trước: tìm trong danh sách.
    const list = wrangler(["d1", "list", "--json"], { capture: true }).out;
    try {
      id = JSON.parse(list.slice(list.indexOf("["), list.lastIndexOf("]") + 1)).find((d) => d.name === "usafe")?.uuid;
    } catch { /* bỏ qua, báo lỗi bên dưới */ }
  }
  if (!id) stop("Không lấy được database_id. Chạy `npx wrangler d1 list`, rồi dán id của \"usafe\" vào wrangler.toml.");
  toml = toml.replace(PLACEHOLDER, id);
  writeFileSync(tomlPath, toml);
  console.log(`   Đã ghi database_id ${id} vào wrangler.toml`);
} else {
  console.log("2/3 wrangler.toml đã có database_id, bỏ qua bước tạo D1.");
}

console.log("3/3 Đưa Worker \"usafe-sync\" lên…");
const dep = wrangler(["deploy"], { capture: true });
if (!dep.ok) stop("Đưa lên chưa được. Xem lỗi ở trên.");
const url = dep.out.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i)?.[0];
console.log(`\n✓ Xong. Địa chỉ máy chủ: ${url ?? "(xem dòng workers.dev ở trên)"}`);
if (url) console.log(`  Kiểm tra: mở ${url}/v1/health, phải thấy {"ok":true,...}`);
console.log("  Tiếp theo: tạo tài khoản đồng bộ ngay (Cài đặt > Đồng bộ trong extension), vì máy chủ chỉ nhận một tài khoản đầu tiên.");

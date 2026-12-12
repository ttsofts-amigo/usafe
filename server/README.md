# Máy chủ đồng bộ uSafe

Máy chủ nhỏ, viết bằng JavaScript thuần, **không cần cài thư viện nào**. Nó chỉ giữ dữ liệu đã mã hoá; cách hoạt động và giới hạn ở `../docs/DONG-BO.md`.

Cùng một mã chạy được hai cách:

| | Cách 1: Cloudflare Workers + D1 (khuyên dùng) | Cách 2: Tự chạy bằng Node.js hoặc Docker |
|---|---|---|
| Chi phí | Gói miễn phí của Cloudflare dư cho một người dùng | Tiền máy chủ thuê, hoặc miễn phí nếu chạy trên máy ở nhà |
| HTTPS | Có sẵn (`https://usafe-sync.<tên>.workers.dev`) | Tự lo (Caddy, Cloudflare Tunnel, Tailscale…) |
| Bảo trì | Không có máy để cập nhật | Bạn tự cập nhật máy, sao lưu file SQLite |
| Dữ liệu nằm ở | Cloudflare (chỉ bản mã) | Máy của bạn |

## Chạy thử trên máy (không cần tài khoản gì)

Cần Node.js 22.13 trở lên.

```
cd server
npm start          # http://127.0.0.1:8787, dữ liệu ở server/data/usafe.sqlite
npm test           # 10 bài test
```

Trong extension: Cài đặt > Đồng bộ giữa các thiết bị > địa chỉ máy chủ `http://localhost:8787`.
(`http://` chỉ được chấp nhận với `localhost`; máy chủ thật phải là `https://`.)

## Cách 1: Cloudflare Workers + D1

Cần tài khoản Cloudflare (gói miễn phí được) và Node.js.

```
cd server
npx wrangler login                 # mở trình duyệt để đăng nhập Cloudflare
npx wrangler d1 create usafe       # tạo cơ sở dữ liệu, in ra database_id
```

1. Mở `wrangler.toml`, dán `database_id` vừa in ra vào chỗ `DAN-DATABASE-ID-VAO-DAY`.
2. (Tuỳ chọn) Cho phép thêm tài khoản khác ngoài bạn: `npx wrangler secret put USAFE_SIGNUP_CODE`. Không đặt thì máy chủ chỉ nhận một tài khoản.
3. Đưa lên: `npx wrangler deploy`. Lệnh in ra địa chỉ dạng `https://usafe-sync.<tên>.workers.dev`.
4. Kiểm tra: mở `https://usafe-sync.<tên>.workers.dev/v1/health`, phải thấy `{"ok":true,...}`.

Bảng dữ liệu được tạo tự động ở lần gọi đầu. Muốn dùng tên miền riêng (vd `sync.amigostudio.app`), thêm Custom Domain cho Worker trong trang quản lý Cloudflare.

Chạy thử bản Workers trên máy: `npx wrangler dev` (dùng D1 giả lập trên máy).

## Cách 2: Node.js hoặc Docker

```
cd server
docker build -t usafe-sync .
docker run -d --name usafe-sync -p 127.0.0.1:8787:8787 -v usafe-data:/data --restart unless-stopped usafe-sync
```

Không dùng Docker: `HOST=127.0.0.1 PORT=8787 USAFE_DB=/duong/dan/usafe.sqlite npm start`.

Biến môi trường:

| Biến | Ý nghĩa |
|---|---|
| `PORT`, `HOST` | Cổng và địa chỉ lắng nghe (mặc định `127.0.0.1:8787`) |
| `USAFE_DB` | File SQLite (mặc định `./data/usafe.sqlite`) |
| `USAFE_SIGNUP_CODE` | Mã để tạo thêm tài khoản; không đặt thì chỉ một tài khoản |
| `USAFE_TRUST_PROXY=1` | Đặt khi chạy sau Caddy/nginx, để lấy đúng IP cho việc chống dò mật khẩu |

**Bắt buộc có HTTPS** khi dùng qua mạng. Ví dụ với Caddy (tự xin chứng chỉ): `sync.ten-mien.com { reverse_proxy 127.0.0.1:8787 }`.

Sao lưu: chép file SQLite (`usafe.sqlite`) định kỳ. File chỉ chứa bản mã, nhưng vẫn nên giữ kín.

## Cấu trúc

- `src/app.js`: toàn bộ logic (đường dẫn API, kiểm tra dữ liệu, chống dò mật khẩu). Đọc file này là hiểu máy chủ làm gì.
- `src/node.js`: chạy bằng Node (SQLite có sẵn trong Node).
- `src/worker.js`: chạy trên Cloudflare Workers với D1.
- `test/server.test.js`: bài test (`npm test`).

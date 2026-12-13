# Trang giới thiệu uSafe

https://usafe.amigostudio.app: trang giới thiệu (tiếng Việt ở `/`, tiếng Anh ở `/en/`) và chính sách quyền riêng tư (`/privacy`, cả hai thứ tiếng). Store dùng địa chỉ `/privacy`.

- `public/`: toàn bộ nội dung trang (HTML, CSS, font Be Vietnam Pro lưu sẵn, không tải từ Google).
- `build.mjs`: gói mọi file trong `public/` vào `dist/worker.js`, kèm định tuyến và header bảo mật.
- `screenshots/`: ảnh chụp các trang để xem thiết kế.

## Sửa và đưa lên
```
cd site
npm test          # build rồi kiểm tra định tuyến
npm run deploy    # build rồi đưa Worker "usafe-site" lên, gắn với usafe.amigostudio.app
```
Cần Node.js 22 và đăng nhập Cloudflare (`npx wrangler login`) bằng tài khoản có tên miền amigostudio.app. Gói miễn phí là đủ.

Trang không dùng công cụ thống kê nào; header CSP chặn mọi script ngoài. Nếu Cloudflare Web Analytics đang bật tự chèn cho amigostudio.app, script đó bị chặn và báo lỗi trên console; tắt tự chèn cho `usafe.amigostudio.app` trong Cloudflare (Analytics & Logs > Web Analytics) để hết lỗi.

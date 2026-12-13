# Logo uSafe

Ổ khoá trắng trên ô vuông bo góc màu xanh. Hình ổ khoá giữ đúng tỉ lệ của icon đang dùng trong extension (`chrome-extension/scripts/make-icons.py`); chữ "uSafe" dùng Be Vietnam Pro ExtraBold, đã chuyển thành nét vẽ nên mở ở đâu cũng giống nhau, không cần cài font.

Xem nhanh mọi phiên bản: `usafe-logo-sheet.png`.

| File | Dùng khi |
|---|---|
| `usafe-logo.svg`, `usafe-logo-1580.png` | Logo ngang trên nền sáng (trang web, tài liệu) |
| `usafe-logo-white.svg`, `usafe-logo-white-1580.png` | Logo ngang trên nền tối |
| `usafe-logo-mono-ink.svg` | Một màu, khi in ấn hoặc không dùng được màu xanh |
| `usafe-icon.svg`, `usafe-icon-1024.png`, `usafe-icon-512.png` | Icon ứng dụng, ảnh đại diện |
| `usafe-icon-dark.svg` | Icon trên nền mực |
| `usafe-lock-blue.svg`, `usafe-lock-white.svg` | Chỉ ổ khoá, không nền, để đặt lên nền có sẵn |

Màu: xanh uSafe `#2f6fde`, mực `#13233f`, trắng `#ffffff`.

Chừa khoảng trống quanh logo ít nhất bằng một nửa chiều cao icon. Ở cỡ dưới 24 px, dùng icon thay cho logo ngang.

Sửa hình: chỉnh `make-logo.py` rồi chạy `python3 make-logo.py` (cần `pip install fonttools brotli`). Font Be Vietnam Pro theo giấy phép SIL Open Font License (`site/public/fonts/OFL.txt`).

# Đưa extension uSafe lên Chrome Web Store

Thư mục này có mọi thứ cần điền khi đăng extension:

- `noi-dung-store.md`: mô tả, mục đích duy nhất, giải thích từng quyền, khai báo dữ liệu, cách phân phối.
- Chính sách quyền riêng tư (tiếng Việt và tiếng Anh) đã đăng tại https://usafe.amigostudio.app/privacy, mã nguồn trong `site/`. Store bắt buộc có đường link này vì extension xử lý mật khẩu.
- `images/vi/` và `images/en/`: mỗi ngôn ngữ 3 ảnh chụp màn hình 1280×800 và ảnh quảng bá nhỏ 440×280. Icon 128×128 nằm ở `chrome-extension/public/icons/128.png`.

Extension có tiếng Việt và tiếng Anh, tự theo ngôn ngữ của Chrome. Trên Store, điền trang giới thiệu cho cả hai ngôn ngữ (xem mục "Hai ngôn ngữ" trong `noi-dung-store.md`).

## Các bước

1. **Tạo gói zip.** Trong `chrome-extension`: `npm install && npm run build`, rồi nén **nội dung** thư mục `dist/` (manifest.json phải nằm ở gốc file zip, không nằm trong thư mục con).
2. **Đăng ký nhà phát triển** tại https://chrome.google.com/webstore/devconsole bằng tài khoản Google sẽ sở hữu extension. Phí đăng ký 5 USD, trả một lần. Cần xác minh email liên hệ; email này hiện công khai trên trang extension.
3. Ô Privacy policy dùng `https://usafe.amigostudio.app/privacy` (đã đăng).
4. Trong Developer Dashboard bấm **New item**, tải file zip lên.
5. Điền tab **Store listing** cho từng ngôn ngữ (English và Vietnamese), rồi tab **Privacy** và **Distribution**, theo `noi-dung-store.md`.
6. Bấm **Submit for review**. Thời gian duyệt thường vài ngày; extension xử lý mật khẩu có thể bị xem kỹ hơn.

## Khi ra bản mới

Tăng `version` trong `chrome-extension/public/manifest.json` (Store không nhận lại số phiên bản cũ), build, nén `dist/`, rồi trong Dashboard chọn extension > **Package** > **Upload new package** > **Submit for review**.

## Lưu ý

- Sau khi lên Store, extension có ID cố định khác với bản "Load unpacked". Máy chủ đồng bộ nhận mọi ID extension Chrome hợp lệ, nên không cần sửa gì ở máy chủ.
- Kho mật khẩu trong bản "Load unpacked" không tự chuyển sang bản cài từ Store. Trước khi chuyển, xuất file kho ở bản cũ rồi nhập vào bản mới, hoặc đăng nhập đồng bộ ở bản mới.

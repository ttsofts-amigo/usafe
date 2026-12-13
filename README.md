# uSafe (v0.2: thêm đồng bộ)

Trình quản lý mật khẩu cá nhân gồm 3 phần:

- `chrome-extension/`: extension Chrome (TypeScript), giao diện tiếng Việt và tiếng Anh theo ngôn ngữ của Chrome. Có 43 bài test tự động; đã chạy thử trên Chromium. Hồ sơ đăng Chrome Web Store ở `chrome-web-store/`.
- `ios/`: app iPhone (Swift, SwiftUI) kèm phần AutoFill để điền mật khẩu trong Safari và app khác. Tiếng Việt và tiếng Anh. Build và test tự động trên máy macOS của GitHub Actions; chưa chạy thử trên iPhone thật. Hồ sơ đăng App Store ở `app-store/`.
- `site/`: trang giới thiệu và chính sách quyền riêng tư tại https://usafe.amigostudio.app (tiếng Việt và tiếng Anh).
- `server/`: máy chủ đồng bộ (JavaScript, không cần thư viện ngoài). Chạy trên Cloudflare Workers + D1 hoặc trên máy riêng (Node.js/Docker). Cách cài ở `server/README.md`.

## Bản này có gì

- Mật khẩu được lưu ngay trên từng thiết bị, được mã hoá bằng mật khẩu chính. Không bật đồng bộ thì không gửi dữ liệu đi đâu.
- Đồng bộ (tuỳ chọn): các máy cùng một tài khoản tự gửi và nhận thay đổi qua máy chủ của bạn. Mọi thứ được mã hoá trên máy trước khi gửi, máy chủ không đọc được mục nào và không biết mật khẩu chính. Sửa cùng một mục ở hai nơi thì giữ bản mới hơn, bản kia được lưu lại thành mục "bản xung đột". Chi tiết và giới hạn ở `docs/DONG-BO.md`.
- Thêm, sửa, xoá, tìm kiếm mục đăng nhập; tạo mật khẩu ngẫu nhiên; sao chép (iPhone tự xoá khỏi bộ nhớ tạm sau 60 giây).
- Extension: điền tên đăng nhập và mật khẩu vào trang đang mở khi bạn bấm **Điền**, chỉ khi tên miền khớp với mục đã lưu. Tự khoá sau 15 phút (đổi được) và khi máy khoá màn hình.
- iPhone: mở bằng Face ID, tự khoá khi rời app, gợi ý mật khẩu ngay trên bàn phím qua AutoFill.
- Chuyển kho giữa iPhone và Chrome bằng file xuất ra (vẫn được mã hoá). Nhập file sẽ **thay** kho hiện có, chưa gộp.

Chưa có: passkey, Android. Đây là các bước tiếp theo.

## Mã hoá (tóm tắt)

Mật khẩu chính → Argon2id (32 MiB, 4 vòng) → khoá chính. Khoá chính chỉ dùng để mở khoá kho ngẫu nhiên 32 byte; từng mục được mã hoá riêng bằng AES-256-GCM. Hai phần dùng chung một định dạng file, chi tiết ở `docs/DINH-DANG-VAULT.md`. Không tự viết thuật toán mã hoá: extension dùng WebCrypto + hash-wasm, iPhone dùng CryptoKit + swift-sodium (libsodium).

**Quên mật khẩu chính thì không có cách nào lấy lại dữ liệu**, kể cả khi bật đồng bộ, vì máy chủ cũng không mở được. Nên xuất file sao lưu thường xuyên.

## Chạy thử

- Extension: xem `chrome-extension/README.md`.
- iPhone: xem `ios/README.md`.
- Máy chủ đồng bộ: xem `server/README.md`.

`test-vectors/` chứa dữ liệu mẫu tạo bằng libsodium thật, để kiểm tra rằng cả hai phần giải mã ra cùng kết quả.

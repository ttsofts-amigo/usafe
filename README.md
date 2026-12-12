# Kho mật khẩu (bản đầu, v0.1)

Trình quản lý mật khẩu cá nhân gồm 2 phần:

- `chrome-extension/`: extension Chrome (TypeScript). Đã chạy 26 bài test tự động; chưa thử trong Chrome thật.
- `ios/`: app iPhone (Swift, SwiftUI) kèm phần AutoFill để điền mật khẩu trong Safari và app khác. **Chưa được build hay chạy thử**, vì cần máy Mac có Xcode.

## Bản này có gì

- Kho mật khẩu nằm ngay trên từng thiết bị, được mã hoá bằng mật khẩu chính. Không có máy chủ, không gửi dữ liệu đi đâu.
- Thêm, sửa, xoá, tìm kiếm mục đăng nhập; tạo mật khẩu ngẫu nhiên; sao chép (iPhone tự xoá khỏi bộ nhớ tạm sau 60 giây).
- Extension: điền tên đăng nhập và mật khẩu vào trang đang mở khi bạn bấm **Điền**, chỉ khi tên miền khớp với mục đã lưu. Tự khoá sau 15 phút (đổi được) và khi máy khoá màn hình.
- iPhone: mở bằng Face ID, tự khoá khi rời app, gợi ý mật khẩu ngay trên bàn phím qua AutoFill.
- Chuyển kho giữa iPhone và Chrome bằng file xuất ra (vẫn được mã hoá). Nhập file sẽ **thay** kho hiện có, chưa gộp.

Chưa có: passkey, đồng bộ tự động, Android, gộp hai kho. Đây là các bước tiếp theo.

## Mã hoá (tóm tắt)

Mật khẩu chính → Argon2id (32 MiB, 4 vòng) → khoá chính. Khoá chính chỉ dùng để mở khoá kho ngẫu nhiên 32 byte; từng mục được mã hoá riêng bằng AES-256-GCM. Hai phần dùng chung một định dạng file, chi tiết ở `docs/DINH-DANG-VAULT.md`. Không tự viết thuật toán mã hoá: extension dùng WebCrypto + hash-wasm, iPhone dùng CryptoKit + swift-sodium (libsodium).

**Quên mật khẩu chính thì không có cách nào lấy lại dữ liệu.** Nên xuất file sao lưu thường xuyên.

## Chạy thử

- Extension: xem `chrome-extension/README.md`.
- iPhone: xem `ios/README.md`.

`test-vectors/` chứa dữ liệu mẫu tạo bằng libsodium thật, để kiểm tra rằng cả hai phần giải mã ra cùng kết quả.

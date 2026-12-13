# Tham khảo LastPass để phát triển uSafe

Ngày 13/12/2026. Tài liệu so sánh tính năng của LastPass với uSafe hiện tại, rút bài học từ sự cố của LastPass, và đề xuất thứ tự làm. Chỉ tham khảo chức năng, không sao chép giao diện hay thương hiệu.

## 1. LastPass có gì

| Nhóm | Tính năng |
|---|---|
| Cốt lõi | Kho mã hoá AES-256, tự điền, **tự hỏi lưu khi đăng nhập/đổi mật khẩu**, tạo mật khẩu, đồng bộ mọi thiết bị |
| Loại mục | Mật khẩu, ghi chú bảo mật, thẻ thanh toán, địa chỉ, tài khoản ngân hàng, giấy tờ… (điền form tự động) |
| An toàn | **Bảng điều khiển bảo mật** (điểm an toàn, mật khẩu yếu, trùng, cũ), **theo dõi rò rỉ trên dark web** theo email, MFA cho tài khoản |
| Đăng nhập mới | **Passkey** lưu trong kho, tự điền passkey (từ 8/2025) |
| Chia sẻ | Chia sẻ một mục (gói miễn phí: 1–1), thư mục chia sẻ (gói trả phí) |
| Dự phòng | **Truy cập khẩn cấp** cho người thân, khôi phục tài khoản bằng sinh trắc học trên điện thoại |
| Chuyển đổi | Nhập từ trình duyệt và trình quản lý khác (CSV) |
| Doanh nghiệp | Quản trị, chính sách, SSO (ngoài phạm vi uSafe) |

## 2. Bài học từ sự cố LastPass 2022

Kẻ tấn công lấy được bản sao kho của khách hàng. Ba điểm yếu được chỉ ra:

1. **Không mã hoá hết**: địa chỉ trang (URL) lưu dạng rõ, đủ để suy ra người dùng dùng dịch vụ gì.
2. **Hàm sinh khoá cũ**: PBKDF2, một số tài khoản cũ còn để số vòng rất thấp, dễ dò mật khẩu chính.
3. Mật khẩu chính yếu bị dò ra, về sau bị dùng để trộm tiền mã hoá.

**uSafe đã tránh được cả ba:** mã hoá toàn bộ mục (cả tên, URL, ghi chú; máy chủ chỉ thấy mã mục và dữ liệu đã mã hoá), dùng Argon2id thay PBKDF2, bắt buộc mật khẩu chính tối thiểu 10 ký tự. Khi thêm tính năng mới phải giữ nguyên tắc này: **không thêm dữ liệu rõ nào lên máy chủ**, kể cả "chỉ là tên miền" hay "chỉ là thời gian".

## 3. uSafe hiện có và còn thiếu

| Tính năng | uSafe | Ghi chú |
|---|---|---|
| Kho mã hoá, mở bằng mật khẩu chính | ✅ | Argon2id + AES-256-GCM |
| Tự điền | ✅ | Chrome: bấm Điền; iPhone: Tự động điền của iOS |
| Tạo mật khẩu | ✅ | |
| Đồng bộ | ✅ | máy chủ riêng của người dùng |
| Face ID / Touch ID | ✅ | iPhone |
| Tự khoá | ✅ | |
| Xuất/nhập file kho uSafe | ✅ | |
| **Tự hỏi lưu khi đăng nhập** | ❌ | phải thêm tay |
| **Nhập từ LastPass/Chrome/Bitwarden (CSV)** | ❌ | rào cản lớn nhất khi chuyển sang uSafe |
| **Kiểm tra mật khẩu yếu/trùng/cũ** | ❌ | |
| **Kiểm tra mật khẩu đã bị lộ** | ❌ | |
| Lịch sử mật khẩu của mục | ❌ | |
| Mã 2FA (TOTP) | ❌ | LastPass để ở app Authenticator riêng |
| Thẻ, ghi chú bảo mật, địa chỉ, Wi-Fi | ❌ | |
| Passkey | ❌ | |
| Chia sẻ | ❌ | |
| Truy cập khẩn cấp / khôi phục | ❌ | quên mật khẩu chính là mất |

## 4. Đề xuất thứ tự làm

### Bước 0 (bắt buộc trước khi thêm trường mới): giữ trường lạ khi lưu
Hiện cả extension lẫn app iPhone chỉ biết 7 trường của một mục (`title, username, password, urls, notes, createdAt, updatedAt`). Bản iPhone bỏ mất trường lạ khi đọc rồi lưu lại. Nếu bản mới thêm `history` hay `totp` mà một máy còn bản cũ sửa mục đó rồi đồng bộ, **dữ liệu mới sẽ mất**. Cần sửa cả hai bên để giữ nguyên trường không biết, phát hành bản đó trước, rồi mới thêm trường.

### Đợt 1: giúp người dùng chuyển sang và dùng an toàn (nhỏ, làm hoàn toàn trên máy)

| # | Tính năng | Ở đâu | Công sức |
|---|---|---|---|
| 1 | **Nhập CSV từ LastPass, Chrome, Bitwarden, 1Password, Safari** (nhận diện cột tự động, xem trước, gộp chứ không ghi đè) | Chrome + iPhone | nhỏ |
| 2 | **Sức khoẻ mật khẩu**: yếu, dùng lại ở nhiều trang, lâu chưa đổi; bấm vào để sửa | Chrome + iPhone | nhỏ |
| 3 | **Lịch sử mật khẩu**: giữ 5 mật khẩu cũ của mỗi mục, xem và chép lại được | Chrome + iPhone | nhỏ |
| 4 | **Kiểm tra mật khẩu đã bị lộ** qua Have I Been Pwned theo cách k-anonymity: chỉ gửi 5 ký tự đầu của mã băm SHA-1, mật khẩu không rời máy. Mặc định tắt, người dùng tự bật | Chrome + iPhone | nhỏ–vừa |

### Đợt 2: đỡ thao tác hằng ngày (vừa)

| # | Tính năng | Ghi chú |
|---|---|---|
| 5 | **Tự hỏi lưu/cập nhật mật khẩu khi đăng nhập** trên Chrome | Cần content script chạy trên mọi trang (quyền "đọc và thay đổi dữ liệu trên mọi trang"). Chrome Web Store duyệt kỹ hơn, phải sửa trang privacy. Trên iPhone, iOS 18 cho phép app lưu mật khẩu mới qua Tự động điền. |
| 6 | **Mã 2FA (TOTP)** trong mục, hiện mã 6 số và chép/điền cùng mật khẩu | Tiện, nhưng gộp mật khẩu và mã 2FA một chỗ thì hai lớp xác thực không còn tách biệt. Nên để tuỳ chọn và nói rõ. |
| 7 | **Loại mục**: ghi chú bảo mật, thẻ thanh toán, Wi-Fi | Thẻ thanh toán ẩn số khi hiện, chỉ điền khi người dùng bấm |
| 8 | Tên miền tương đương (vd `google.com` = `youtube.com` khi đăng nhập), "không hỏi lưu cho trang này" | nhỏ |

### Đợt 3: lớn, cần thiết kế cẩn thận

| # | Tính năng | Vì sao lớn |
|---|---|---|
| 9 | **Passkey** | iPhone: iOS 17+ cho app làm nơi lưu passkey qua cùng phần Tự động điền, khả thi. Chrome: phải chặn WebAuthn trong trang, phức tạp và dễ lỗi. |
| 10 | **Bộ khôi phục** (Recovery Kit): một khoá khôi phục in ra giấy, mở được kho khi quên mật khẩu chính | Không cần máy chủ. Khác LastPass ở chỗ không giao quyền cho ai, nhưng phải hướng dẫn cất giữ cẩn thận. |
| 11 | **Chia sẻ mục** giữa các tài khoản trên cùng máy chủ | Mỗi tài khoản cần cặp khoá công khai, máy chủ thêm API, xử lý thu hồi chia sẻ |
| 12 | **Truy cập khẩn cấp** | Cần chia sẻ khoá có hẹn giờ, máy chủ phải chạy được việc định kỳ |

### Không nên làm
- **Theo dõi email trên dark web** như LastPass: phải gửi email người dùng cho dịch vụ trả phí, trái với hướng "không gửi dữ liệu cho nhà phát triển". Kiểm tra mật khẩu bị lộ (mục 4) đạt phần lớn lợi ích mà không lộ gì.
- Tính năng doanh nghiệp (quản trị, SSO).

## 5. Đề xuất bắt đầu

**Bước 0 + Đợt 1** (giữ trường lạ, nhập CSV, sức khoẻ mật khẩu, lịch sử mật khẩu, kiểm tra bị lộ). Đều làm được trên máy, không đụng máy chủ, không cần thêm quyền Chrome, và có test tự động cho cả hai bên.

## Nguồn
- [LastPass: danh sách tính năng](https://lastpass.com/features)
- [LastPass: Security Dashboard](https://www.lastpass.com/features/security-dashboard)
- [LastPass: Security Dashboard và dark web monitoring cho mọi khách hàng (2023)](https://lastpass.com/company/newsroom/press-release/lastpass-security-dashboard-dwm-all-customers)
- [LastPass hỗ trợ passkey (2025)](https://blog.lastpass.com/posts/lastpass-now-supports-passkeys)
- [Help Net Security: LastPass now supports passkeys](https://www.helpnetsecurity.com/2025/08/20/lastpass-passkeys/)
- [Proton: bài học từ sự cố LastPass](https://proton.me/blog/lessons-from-lastpass)
- [Security.org: đánh giá LastPass 2026](https://www.security.org/password-manager/lastpass/)
- [Cybernews: đánh giá LastPass 2026](https://cybernews.com/password-managers/lastpass-review/)

## Trạng thái (13/12/2026)

- Đợt 0, 1, 2: **đã làm xong** trên extension Chrome (0.3.0) và app iOS (chờ phát hành 1.1.0).
  - Riêng "hỏi lưu khi đăng nhập" chỉ có trên Chrome; trên iPhone, iOS tự hỏi lưu qua AutoFill của hệ thống, app bên thứ ba chưa làm được việc này.
- Đợt 3 (chia sẻ, truy cập khẩn cấp, passkey): chưa làm.

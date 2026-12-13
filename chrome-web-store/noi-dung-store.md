# Nội dung điền vào Chrome Web Store

Dán từng phần vào đúng ô trong trang quản lý nhà phát triển (Developer Dashboard). Ảnh nằm trong thư mục `images/`.

## Tab "Store listing"

**Tên** (lấy từ manifest): `uSafe`

**Tóm tắt** (lấy từ manifest, tối đa 132 ký tự):
> Trình quản lý mật khẩu cá nhân: mã hoá trên máy, điền mật khẩu khi bạn bấm.

**Mô tả** (tiếng Việt):

```
uSafe là trình quản lý mật khẩu cá nhân. Mật khẩu được mã hoá ngay trên máy bạn trước khi lưu, và chỉ mở được bằng mật khẩu chính của bạn.

Bạn làm được gì
• Lưu tên đăng nhập, mật khẩu, địa chỉ trang và ghi chú cho từng tài khoản.
• Tìm nhanh, sao chép tên đăng nhập hoặc mật khẩu.
• Tạo mật khẩu ngẫu nhiên: chọn độ dài, loại ký tự, bỏ ký tự dễ nhầm.
• Điền vào trang đăng nhập khi bạn bấm "Điền". uSafe chỉ điền khi tên miền của trang khớp với mục đã lưu, và không tự đọc trang web nào.
• Tự khoá sau một khoảng thời gian không dùng (mặc định 15 phút) và khi máy khoá màn hình.
• Xuất và nhập file kho (vẫn được mã hoá) để sao lưu hoặc chuyển sang app uSafe trên iPhone.
• Đồng bộ giữa Chrome và iPhone (tuỳ chọn) qua máy chủ đồng bộ do chính bạn dựng. Mọi mục được mã hoá trên máy trước khi gửi; máy chủ không đọc được nội dung và không biết mật khẩu chính.

Mã hoá
Mật khẩu chính → Argon2id → khoá chính, dùng để mở khoá kho. Từng mục được mã hoá riêng bằng AES-256-GCM. uSafe dùng WebCrypto của trình duyệt và thư viện hash-wasm, không tự viết thuật toán mã hoá.

Quan trọng
Quên mật khẩu chính thì không ai lấy lại được dữ liệu, kể cả nhà phát triển. Hãy xuất file sao lưu thường xuyên.

Không quảng cáo, không theo dõi, không gửi dữ liệu cho nhà phát triển.
```

**Mô tả** (tiếng Anh, nếu thêm ngôn ngữ English):

```
uSafe is a personal password manager. Your passwords are encrypted on your device before they are stored, and only your master password can unlock them.

What you can do
• Save usernames, passwords, site addresses and notes for each account.
• Search quickly and copy a username or password.
• Generate random passwords: choose the length and character sets, skip look-alike characters.
• Fill a login page when you click "Fill". uSafe fills only when the page's domain matches the saved entry, and never reads web pages on its own.
• Lock automatically after a period of inactivity (15 minutes by default) and when your computer locks.
• Export and import the vault file (still encrypted) for backup or to move it to the uSafe iPhone app.
• Optional sync between Chrome and iPhone through a sync server you run yourself. Every entry is encrypted on your device before it is sent; the server cannot read it and never learns your master password.

Encryption
Master password → Argon2id → master key, which unlocks the vault. Each entry is encrypted separately with AES-256-GCM, using the browser's WebCrypto and the hash-wasm library.

Important
If you forget your master password, nobody can recover your data, including the developer. Export a backup regularly.

No ads, no tracking, no data sent to the developer.
```

**Danh mục (Category):** Tools (hoặc Privacy & Security nếu có).

**Ngôn ngữ (Language):** Vietnamese.

**Ảnh:**
- Icon cửa hàng 128×128: `chrome-extension/public/icons/128.png`
- Ảnh chụp màn hình 1280×800: `images/screenshot-1-danh-sach.png`, `images/screenshot-2-tao-mat-khau.png`, `images/screenshot-3-dong-bo.png`
- Ảnh quảng bá nhỏ 440×280: `images/promo-440x280.png`

Dữ liệu trong ảnh là dữ liệu mẫu, không phải tài khoản thật.

## Tab "Privacy"

**Single purpose (mục đích duy nhất):**
> Lưu mật khẩu của người dùng trong một kho được mã hoá trên máy, và điền chúng vào trang đăng nhập khi người dùng yêu cầu.

**Giải thích quyền (Permission justification):**

| Quyền | Giải thích để dán |
|---|---|
| `storage` | Lưu kho mật khẩu đã mã hoá và cài đặt trong chrome.storage.local; giữ khoá kho trong chrome.storage.session (chỉ trong bộ nhớ) khi kho đang mở. |
| `activeTab` | Đọc địa chỉ của tab đang mở khi người dùng mở popup, để gợi ý các mục có tên miền khớp và cho phép điền vào đúng trang đó. |
| `scripting` | Khi người dùng bấm "Điền", chèn một đoạn mã đóng gói sẵn trong extension vào tab hiện tại để điền tên đăng nhập và mật khẩu. Không chạy trên trang nào khác và không chạy tự động. |
| `alarms` | Hẹn giờ tự khoá kho sau thời gian không dùng, và đồng bộ định kỳ 5 phút một lần khi người dùng đã bật đồng bộ. |
| `idle` | Khoá kho ngay khi máy tính chuyển sang trạng thái khoá màn hình. |
| `clipboardWrite` | Sao chép tên đăng nhập hoặc mật khẩu vào bộ nhớ tạm khi người dùng bấm nút sao chép. |

**Host permission:** không xin quyền truy cập trang web nào.

**Remote code (mã từ xa):** chọn **No, I am not using remote code**. Mọi mã JavaScript và WebAssembly (hash-wasm) đều nằm trong gói extension. Đồng bộ chỉ gửi và nhận dữ liệu JSON đã mã hoá.

**Data usage (khai báo dữ liệu):**
- Đánh dấu **Authentication information**: extension lưu mật khẩu người dùng nhập vào, ở dạng đã mã hoá. Nếu bật đồng bộ, dữ liệu đã mã hoá được gửi tới máy chủ do chính người dùng chọn và vận hành, không gửi cho nhà phát triển.
- Không đánh dấu các mục còn lại (lịch sử duyệt web, vị trí, tài chính, sức khoẻ, liên lạc, nội dung trang web, hoạt động người dùng…).
- Đánh dấu cả ba cam kết:
  - I do not sell or transfer user data to third parties, outside of the approved use cases
  - I do not use or transfer user data for purposes that are unrelated to my item's single purpose
  - I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** địa chỉ nơi bạn đăng file `chinh-sach-quyen-rieng-tu.html` (xem README trong thư mục này).

## Tab "Distribution"

- **Payments:** Free.
- **Visibility:** chọn **Unlisted** nếu chỉ muốn ai có đường link mới cài được, hoặc **Public** nếu muốn hiện khi tìm kiếm.
- **Regions:** All regions (hoặc chỉ Việt Nam).

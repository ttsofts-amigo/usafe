# Nội dung điền vào Chrome Web Store

Dán từng phần vào đúng ô trong trang quản lý nhà phát triển (Developer Dashboard). Ảnh nằm trong `images/vi/` (tiếng Việt) và `images/en/` (tiếng Anh).

## Hai ngôn ngữ

Extension có sẵn tiếng Việt và tiếng Anh (`chrome-extension/public/_locales/vi` và `en`). Giao diện tự theo ngôn ngữ của Chrome: Chrome tiếng Việt thì hiện tiếng Việt, mọi ngôn ngữ khác hiện tiếng Anh. Ngôn ngữ mặc định trong manifest là tiếng Anh.

Trên Store, mỗi ngôn ngữ có trang giới thiệu riêng. Ở tab **Store listing**, ô chọn ngôn ngữ ở đầu trang cho phép chuyển giữa **English** và **Vietnamese**: điền mô tả và tải ảnh cho từng ngôn ngữ. Người dùng sẽ thấy trang theo ngôn ngữ của họ.

## Tab "Store listing"

**Tên** (lấy từ manifest, giống nhau ở hai ngôn ngữ): `uSafe`

**Tóm tắt** (Store tự lấy từ `_locales`, không cần gõ):
- Tiếng Việt: Trình quản lý mật khẩu cá nhân: mã hoá trên máy, điền mật khẩu khi bạn bấm.
- English: Personal password manager: encrypted on your device, fills passwords when you click.

**Mô tả** (Vietnamese):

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

**Mô tả** (English):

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

**Official URL / Homepage URL:** `https://usafe.amigostudio.app` (bản tiếng Anh: `https://usafe.amigostudio.app/en/`).

**Support URL:** `https://usafe.amigostudio.app`

**Danh mục (Category):** Tools (hoặc Privacy & Security nếu có).

**Ảnh:**
- Icon cửa hàng 128×128 (dùng chung): `chrome-extension/public/icons/128.png`
- Vietnamese, ảnh chụp 1280×800: `images/vi/screenshot-1-danh-sach.png`, `images/vi/screenshot-2-tao-mat-khau.png`, `images/vi/screenshot-3-dong-bo.png`; ảnh quảng bá 440×280: `images/vi/promo-440x280.png`
- English, ảnh chụp 1280×800: `images/en/screenshot-1-vault.png`, `images/en/screenshot-2-generator.png`, `images/en/screenshot-3-sync.png`; ảnh quảng bá 440×280: `images/en/promo-440x280.png`

Dữ liệu trong ảnh là dữ liệu mẫu, không phải tài khoản thật.

## Tab "Privacy"

Tab Privacy chỉ có một bản, không chia theo ngôn ngữ. Người duyệt của Google đọc tiếng Anh, nên dán bản tiếng Anh dưới đây.

**Single purpose:**
> Store the user's passwords in a vault that is encrypted on their device, and fill them into login pages when the user asks.

**Permission justification:**

| Quyền | Dán vào ô (English) | Nghĩa |
|---|---|---|
| `storage` | Stores the encrypted password vault and settings in chrome.storage.local, and keeps the vault key in chrome.storage.session (memory only) while the vault is unlocked. | Lưu kho đã mã hoá và cài đặt; giữ khoá kho trong bộ nhớ khi kho đang mở. |
| `activeTab` | Reads the address of the active tab when the user opens the popup, to suggest entries whose domain matches and to fill that page. | Đọc địa chỉ tab đang mở để gợi ý mục khớp tên miền. |
| `scripting` | When the user clicks "Fill", injects a script bundled with the extension into the active tab to fill the username and password. It never runs on other pages or automatically. | Khi bấm Điền, chèn đoạn mã có sẵn trong extension vào tab hiện tại. |
| `alarms` | Schedules auto-lock after inactivity, and a sync every 5 minutes when the user has turned on sync. | Hẹn giờ tự khoá và đồng bộ định kỳ. |
| `idle` | Locks the vault as soon as the computer's screen is locked. | Khoá kho khi máy khoá màn hình. |
| `clipboardWrite` | Copies a username or password to the clipboard when the user clicks a copy button. | Sao chép khi người dùng bấm nút chép. |

**Host permission:** không xin quyền truy cập trang web nào.

**Remote code:** chọn **No, I am not using remote code**. Nếu được hỏi lý do, dán: *All JavaScript and WebAssembly (hash-wasm) is bundled in the package. Sync only sends and receives encrypted JSON data.*

**Data usage (khai báo dữ liệu):**
- Đánh dấu **Authentication information**: extension lưu mật khẩu người dùng nhập vào, ở dạng đã mã hoá. Nếu bật đồng bộ, dữ liệu đã mã hoá được gửi tới máy chủ do chính người dùng chọn và vận hành, không gửi cho nhà phát triển.
- Không đánh dấu các mục còn lại (lịch sử duyệt web, vị trí, tài chính, sức khoẻ, liên lạc, nội dung trang web, hoạt động người dùng…).
- Đánh dấu cả ba cam kết:
  - I do not sell or transfer user data to third parties, outside of the approved use cases
  - I do not use or transfer user data for purposes that are unrelated to my item's single purpose
  - I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** `https://usafe.amigostudio.app/privacy` (tiếng Việt và tiếng Anh trên cùng một trang; mã nguồn ở `site/public/privacy/index.html`).

## Tab "Distribution"

- **Payments:** Free.
- **Visibility:** chọn **Unlisted** nếu chỉ muốn ai có đường link mới cài được, hoặc **Public** nếu muốn hiện khi tìm kiếm.
- **Regions:** All regions.

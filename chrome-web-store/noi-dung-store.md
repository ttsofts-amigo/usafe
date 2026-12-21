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
• Lưu tên đăng nhập, mật khẩu, địa chỉ trang và ghi chú cho từng tài khoản; thêm ghi chú bảo mật, thẻ thanh toán và mật khẩu Wi-Fi.
• Hỏi lưu khi bạn đăng nhập hoặc đổi mật khẩu trên một trang (tắt được, hoặc chọn "Không bao giờ cho trang này").
• Mã 2FA (TOTP): lưu khoá xác thực hai lớp, uSafe tạo mã 6 số và chép sẵn sau khi điền.
• Nhập từ LastPass, Chrome, Safari, Bitwarden, 1Password, Firefox (file CSV).
• Sức khoẻ mật khẩu: tìm mật khẩu yếu, dùng lại, lâu chưa đổi; kiểm tra mật khẩu đã bị lộ (Have I Been Pwned, chỉ gửi 5 ký tự đầu của mã băm).
• Giữ 5 mật khẩu cũ gần nhất của mỗi mục.
• Tìm nhanh, sao chép tên đăng nhập hoặc mật khẩu.
• Tạo mật khẩu ngẫu nhiên: chọn độ dài, loại ký tự, bỏ ký tự dễ nhầm.
• Gợi ý điền ngay trên trang: bấm vào ô đăng nhập là thấy danh sách tài khoản đã lưu cho trang đó, chọn một cái là điền (cả mã 2FA). Hoặc mở uSafe và bấm vào tài khoản của trang đang xem. uSafe chỉ điền khi tên miền của trang khớp với mục đã lưu. Để hỏi lưu và gợi ý điền, uSafe chỉ đọc các ô tên đăng nhập, mật khẩu và mã 2FA, không đọc nội dung khác của trang.
• Mở khoá một lần là dùng luôn. Muốn chặt hơn: chọn khoá khi tắt trình duyệt, hoặc sau vài phút không dùng và khi máy khoá màn hình.
• Xuất và nhập file kho (vẫn được mã hoá) để sao lưu hoặc chuyển sang app uSafe trên iPhone.
• Lần đầu mở, chọn: chỉ dùng trên máy này (không cần tài khoản), tạo tài khoản bằng email, hoặc đăng nhập tài khoản đã có.
• Đồng bộ giữa Chrome, Edge và iPhone (tuỳ chọn) bằng tài khoản email; thêm iPhone bằng mã QR. Mọi mục được mã hoá trên máy trước khi gửi; máy chủ không đọc được nội dung và không biết mật khẩu chính. Muốn thì vẫn tự dựng máy chủ riêng.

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
• Save usernames, passwords, site addresses and notes for each account, plus secure notes, payment cards and Wi-Fi passwords.
• Offers to save when you sign in or change a password on a site (can be turned off, or set to "Never for this site").
• 2FA codes (TOTP): store two-factor keys; uSafe generates the 6-digit code and copies it after filling.
• Import from LastPass, Chrome, Safari, Bitwarden, 1Password and Firefox (CSV files).
• Password health: find weak, reused and old passwords; check for breached passwords (Have I Been Pwned, sending only the first 5 characters of a hash).
• Keeps the 5 most recent previous passwords of each entry.
• Search quickly and copy a username or password.
• Generate random passwords: choose the length and character sets, skip look-alike characters.
• Fill a login page when you click "Fill". uSafe fills only when the page's domain matches the saved entry. To offer to save passwords, it reads only the username and password fields when you submit a form, never the page content.
• Unlock once and keep using it. For more protection, lock when the browser closes, or after some minutes of inactivity and when your computer locks.
• Export and import the vault file (still encrypted) for backup or to move it to the uSafe iPhone app.
• On first launch, choose: use on this device only (no account), create an account with your email, or sign in to an existing one.
• Optional sync between Chrome, Edge and iPhone with an email account; add your iPhone with a QR code. Every entry is encrypted on your device before it is sent; the server cannot read it and never learns your master password. You can still run your own server.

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
> Store the user's passwords in a vault that is encrypted on their device, fill them into login pages when the user asks, and offer to save new or changed passwords when the user signs in.

**Permission justification:**

| Quyền | Dán vào ô (English) | Nghĩa |
|---|---|---|
| `storage` | Stores the encrypted password vault and settings in chrome.storage.local, and keeps the vault key in chrome.storage.session (memory only) while the vault is unlocked. | Lưu kho đã mã hoá và cài đặt; giữ khoá kho trong bộ nhớ khi kho đang mở. |
| `activeTab` | Reads the address of the active tab when the user opens the popup, to suggest entries whose domain matches and to fill that page. | Đọc địa chỉ tab đang mở để gợi ý mục khớp tên miền. |
| `scripting` | When the user clicks "Fill", injects a script bundled with the extension into the active tab to fill the username and password (or payment card fields). | Khi bấm Điền, chèn đoạn mã có sẵn trong extension vào tab hiện tại. |
| `alarms` | Schedules auto-lock after inactivity, and a sync every 5 minutes when the user has turned on sync. | Hẹn giờ tự khoá và đồng bộ định kỳ. |
| `idle` | Locks the vault as soon as the computer's screen is locked. | Khoá kho khi máy khoá màn hình. |
| `clipboardWrite` | Copies a username or password to the clipboard when the user clicks a copy button. | Sao chép khi người dùng bấm nút chép. |

**Host permission** (`https://*/*`, `http://*/*`), dán vào ô:
> A content script bundled with the extension runs on web pages so uSafe can offer to save a password when the user submits a login form, as password managers do. It does not read page content: it reads only the username and password fields at the moment of submission and sends them to the extension's background worker, which keeps them in chrome.storage.session for at most 3 minutes until the user chooses Save or dismisses. Nothing is sent over the network. The user can turn this off or exclude sites in Settings. Host access is also needed to fill login and payment forms inside the page's frames.

Nghĩa: cần quyền trên mọi trang để hỏi lưu mật khẩu khi đăng nhập (đọc ô tên đăng nhập/mật khẩu lúc gửi form, giữ tạm tối đa 3 phút, không gửi đi đâu) và để điền form trong khung trang. Có thể tắt trong Cài đặt.

**Kết nối mạng ngoài máy chủ đồng bộ:** chỉ `https://api.pwnedpasswords.com/range/<5 ký tự>` khi người dùng bấm "Kiểm tra ngay" trong phần Sức khoẻ mật khẩu.

Lưu ý: vì bản 0.3.0 thêm quyền trên mọi trang, Chrome sẽ tạm tắt extension ở máy người dùng cũ cho đến khi họ đồng ý quyền mới, và Google có thể duyệt lâu hơn.

**Remote code:** chọn **No, I am not using remote code**. Nếu được hỏi lý do, dán: *All JavaScript and WebAssembly (hash-wasm) is bundled in the package. Sync only sends and receives encrypted JSON data; the optional breach check only downloads a list of hash suffixes from api.pwnedpasswords.com.*

**Data usage (khai báo dữ liệu):**
- Đánh dấu **Personally identifiable information**: tên đăng nhập (thường là email) và tên chủ thẻ người dùng lưu trong kho.
- Đánh dấu **Financial and payment information**: từ 0.3.0 người dùng lưu được số thẻ thanh toán.
- Đánh dấu **Authentication information**: mật khẩu, mã 2FA mà người dùng lưu.
- Cả ba đều được mã hoá trên máy. Nếu người dùng tạo tài khoản, email của tài khoản và kho đã mã hoá được gửi tới máy chủ đồng bộ của uSafe (hoặc máy chủ người dùng tự dựng). Nhà phát triển không đọc được nội dung kho.
- Từ 0.4.x: email tài khoản đồng bộ thuộc **Personally identifiable information** (đã đánh dấu ở trên).
- Không đánh dấu các mục còn lại (sức khoẻ, liên lạc cá nhân, vị trí, lịch sử duyệt web, hoạt động người dùng, nội dung trang web).
- Đánh dấu cả ba cam kết:
  - I do not sell or transfer user data to third parties, outside of the approved use cases
  - I do not use or transfer user data for purposes that are unrelated to my item's single purpose
  - I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** `https://usafe.amigostudio.app/privacy` (tiếng Việt và tiếng Anh trên cùng một trang; mã nguồn ở `site/public/privacy/index.html`).

## Tab "Distribution"

- **Payments:** Free.
- **Visibility:** chọn **Unlisted** nếu chỉ muốn ai có đường link mới cài được, hoặc **Public** nếu muốn hiện khi tìm kiếm.
- **Regions:** All regions.

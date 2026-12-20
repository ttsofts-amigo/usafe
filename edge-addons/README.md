# Đưa uSafe lên Microsoft Edge Add-ons

Extension cho Edge được nộp ở **Microsoft Partner Center**, mục Microsoft Edge. Edge dùng cùng nền Chromium nên **dùng nguyên gói zip của Chrome** (cùng phiên bản, hiện là 0.3.0), không cần build riêng.

## 1. Đăng ký (một lần, miễn phí)

1. Vào https://partner.microsoft.com/dashboard/microsoftedge/overview, đăng nhập bằng tài khoản Microsoft (Outlook/Hotmail hoặc tài khoản công ty).
2. Bấm **Register** (Đăng ký làm nhà phát triển Microsoft Edge). Chọn loại tài khoản **Individual** (cá nhân) nếu không đăng dưới tên công ty.
3. Điền tên hiển thị nhà phát triển (ví dụ `Amigo Studio`), email liên hệ, quốc gia. Không mất phí.
4. Microsoft có thể gửi email xác minh; bấm link trong email.

## 2. Tạo extension mới

Trong Partner Center > **Microsoft Edge** > **Extensions** > **Create new extension**, kéo file `usafe-extension-0.3.0.zip` vào. Partner Center tự đọc tên, phiên bản và quyền từ manifest.

## 3. Availability (Phân phối)

- **Visibility:** `Public` (ai cũng tìm thấy) hoặc `Hidden` (chỉ ai có link).
- **Markets:** chọn tất cả (Select all).

## 4. Properties (Thuộc tính)

- **Category:** `Productivity`.
- **Privacy policy:** chọn **Yes** cho câu hỏi extension có xử lý thông tin cá nhân, rồi điền `https://usafe.amigostudio.app/privacy`.
- **Website URL:** `https://usafe.amigostudio.app`
- **Support contact details:** `https://usafe.amigostudio.app` hoặc email hỗ trợ của bạn.
- **Mature content:** No.

## 5. Store listings (cho từng ngôn ngữ)

Bấm **Add a language**, thêm **English** và **Vietnamese** rồi điền từng ngôn ngữ:

| Ô | Nội dung |
|---|---|
| Description | dán mô tả bên dưới (tối thiểu 250 ký tự) |
| Extension Store logo (bắt buộc, 300×300) | `edge-addons/images/logo-300x300.png` (dùng chung) |
| Small promotional tile (440×280, tuỳ chọn) | `chrome-web-store/images/<vi hoặc en>/promo-440x280.png` |
| Screenshots (1280×800, tuỳ chọn, tối đa 10) | 3 ảnh trong `chrome-web-store/images/vi/` hoặc `images/en/` |
| Short description | Tiếng Việt: `Trình quản lý mật khẩu cá nhân: mã hoá trên máy, điền mật khẩu khi bạn bấm.` English: `Personal password manager: encrypted on your device, fills passwords when you click.` |
| Search terms (tối đa 7) | `password manager`, `password`, `2FA`, `TOTP`, `autofill`, `encryption`, `vault` |

**Mô tả (Vietnamese):**

```
uSafe là trình quản lý mật khẩu cá nhân. Mật khẩu được mã hoá ngay trên máy bạn trước khi lưu, và chỉ mở được bằng mật khẩu chính của bạn.

Bạn làm được gì
• Lưu tên đăng nhập, mật khẩu, địa chỉ trang và ghi chú cho từng tài khoản; thêm ghi chú bảo mật, thẻ thanh toán và mật khẩu Wi-Fi.
• Hỏi lưu khi bạn đăng nhập hoặc đổi mật khẩu trên một trang (tắt được, hoặc chọn "Không bao giờ cho trang này").
• Mã 2FA (TOTP): lưu khoá xác thực hai lớp, uSafe tạo mã 6 số và chép sẵn sau khi điền.
• Nhập từ LastPass, Edge, Chrome, Safari, Bitwarden, 1Password, Firefox (file CSV).
• Sức khoẻ mật khẩu: tìm mật khẩu yếu, dùng lại, lâu chưa đổi; kiểm tra mật khẩu đã bị lộ (Have I Been Pwned, chỉ gửi 5 ký tự đầu của mã băm).
• Giữ 5 mật khẩu cũ gần nhất của mỗi mục.
• Tìm nhanh, sao chép tên đăng nhập hoặc mật khẩu.
• Tạo mật khẩu ngẫu nhiên: chọn độ dài, loại ký tự, bỏ ký tự dễ nhầm.
• Điền vào trang đăng nhập khi bạn bấm "Điền". uSafe chỉ điền khi tên miền của trang khớp với mục đã lưu. Để hỏi lưu mật khẩu, uSafe chỉ đọc ô tên đăng nhập và mật khẩu lúc bạn gửi form, không đọc nội dung trang.
• Mở khoá một lần là dùng luôn, như LastPass. Muốn chặt hơn: chọn khoá khi tắt trình duyệt, hoặc sau vài phút không dùng và khi máy khoá màn hình.
• Xuất và nhập file kho (vẫn được mã hoá) để sao lưu hoặc chuyển sang app uSafe trên iPhone.
• Đồng bộ giữa trình duyệt (Edge, Chrome) và iPhone (tuỳ chọn) qua máy chủ đồng bộ do chính bạn dựng. Mọi mục được mã hoá trên máy trước khi gửi; máy chủ không đọc được nội dung và không biết mật khẩu chính.

Mã hoá
Mật khẩu chính → Argon2id → khoá chính, dùng để mở khoá kho. Từng mục được mã hoá riêng bằng AES-256-GCM. uSafe dùng WebCrypto của trình duyệt và thư viện hash-wasm, không tự viết thuật toán mã hoá.

Quan trọng
Quên mật khẩu chính thì không ai lấy lại được dữ liệu, kể cả nhà phát triển. Hãy xuất file sao lưu thường xuyên.

Không quảng cáo, không theo dõi, không gửi dữ liệu cho nhà phát triển.
```

**Description (English):**

```
uSafe is a personal password manager. Your passwords are encrypted on your device before they are stored, and only your master password can unlock them.

What you can do
• Save usernames, passwords, site addresses and notes for each account, plus secure notes, payment cards and Wi-Fi passwords.
• Offers to save when you sign in or change a password on a site (can be turned off, or set to "Never for this site").
• 2FA codes (TOTP): store two-factor keys; uSafe generates the 6-digit code and copies it after filling.
• Import from LastPass, Edge, Chrome, Safari, Bitwarden, 1Password and Firefox (CSV files).
• Password health: find weak, reused and old passwords; check for breached passwords (Have I Been Pwned, sending only the first 5 characters of a hash).
• Keeps the 5 most recent previous passwords of each entry.
• Search quickly and copy a username or password.
• Generate random passwords: choose the length and character sets, skip look-alike characters.
• Fill a login page when you click "Fill". uSafe fills only when the page's domain matches the saved entry. To offer to save passwords, it reads only the username and password fields when you submit a form, never the page content.
• Unlock once and keep using it, like LastPass. For more protection, lock when the browser closes, or after some minutes of inactivity and when your computer locks.
• Export and import the vault file (still encrypted) for backup or to move it to the uSafe iPhone app.
• Optional sync between your browser (Edge, Chrome) and iPhone through a sync server you run yourself. Every entry is encrypted on your device before it is sent; the server cannot read it and never learns your master password.

Encryption
Master password → Argon2id → master key, which unlocks the vault. Each entry is encrypted separately with AES-256-GCM, using the browser's WebCrypto and the hash-wasm library.

Important
If you forget your master password, nobody can recover your data, including the developer. Export a backup regularly.

No ads, no tracking, no data sent to the developer.
```

## 6. Submit

Trong ô **Notes for certification** (người duyệt của Microsoft đọc tiếng Anh), dán:

```
uSafe is a local-first password manager. No account is needed to test it.

How to test:
1. Click the uSafe toolbar icon, choose a master password (at least 10 characters), tick the confirmation box and click "Create vault".
2. Add an item with a site address (e.g. github.com), username and password, or use the dice button to generate one.
3. Open that site's login page, open uSafe and click "Fill".
4. Sign in on any site with a username and password: uSafe shows a small prompt in the top-right corner offering to save the login. Click "Save".
5. Settings (right-click the icon > Extension options) contains auto-lock, password health, CSV import and export/import of the encrypted vault file.

Sync is optional and requires a self-hosted sync server; it is not needed for review.

Permissions:
- storage: encrypted vault and settings (local), vault key in session storage while unlocked.
- activeTab, scripting: fill the current tab only when the user clicks "Fill".
- Host access (https://*/*, http://*/*): a bundled content script reads only the username and password fields when the user submits a login form, so uSafe can offer to save it. Nothing is sent over the network; the pending login is kept in memory for at most 3 minutes. The user can turn this off or exclude sites in Settings.
- alarms, idle: auto-lock after inactivity and when the screen locks; periodic sync when enabled.
- clipboardWrite: copy a username, password or 2FA code when the user clicks copy.

All code is bundled in the package; no remote code is loaded. The only network requests are to the user's own sync server (optional) and, when the user clicks "Check now", to api.pwnedpasswords.com with a 5-character hash prefix (k-anonymity).
```

Bấm **Publish**. Microsoft duyệt thường trong vòng 7 ngày làm việc. Kết quả gửi về email; trạng thái xem ở trang **Extensions** trong Partner Center.

## Khi ra bản mới

Tăng `version` trong `chrome-extension/public/manifest.json`, build lại, rồi trong Partner Center mở uSafe > **Package** > **Replace** > tải zip mới > **Publish**. Có thể nộp cùng gói zip với Chrome Web Store.

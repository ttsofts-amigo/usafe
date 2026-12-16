# Extension Chrome "uSafe"

## Cần có
- Node.js 20 trở lên và Chrome 116 trở lên.

## Build và cài
```
cd chrome-extension
npm install
npm run build
```
Lệnh build tạo thư mục `dist/`. Sau đó:
1. Mở Chrome, vào `chrome://extensions`.
2. Bật **Developer mode** (góc trên bên phải).
3. Bấm **Load unpacked** và chọn thư mục `chrome-extension/dist`.
4. Ghim biểu tượng "uSafe" lên thanh công cụ.

Không muốn cài Node.js: nếu bạn có file `usafe-extension-dist.zip` (bản build sẵn, không nằm trong kho GitHub này), giải nén vào một thư mục rồi chọn thư mục đó ở bước 3.

## Ngôn ngữ
Giao diện có tiếng Việt và tiếng Anh, tự theo ngôn ngữ của Chrome (Chrome tiếng Việt thì hiện tiếng Việt, còn lại hiện tiếng Anh). Toàn bộ chữ nằm trong `src/i18n.ts`; tên và mô tả extension nằm trong `public/_locales/`. Thêm một câu mới thì thêm vào cả hai bản, TypeScript báo lỗi nếu thiếu.

## Dùng
- Lần đầu: đặt mật khẩu chính (ít nhất 10 ký tự).
- Thêm mục: tên, địa chỉ trang (vd `github.com`), tên đăng nhập, mật khẩu (có nút tạo ngẫu nhiên).
- Trên trang đăng nhập: mở extension, mục khớp tên miền hiện ở mục "Cho <trang>", bấm **Điền**. Mục có mã 2FA thì mã được chép sẵn sau khi điền.
- Đăng nhập trên một trang mới (hoặc đổi mật khẩu): uSafe hiện khung nhỏ góc phải hỏi **Lưu**/**Cập nhật**. Nếu kho đang khoá, biểu tượng có dấu chấm; mở popup, mở khoá rồi lưu.
- Thêm mục loại ghi chú bảo mật, thẻ thanh toán (nút ↧ điền vào form thanh toán), Wi-Fi.
- Cài đặt (chuột phải biểu tượng > Options): thời gian tự khoá, hỏi lưu mật khẩu và danh sách trang không hỏi, sức khoẻ mật khẩu và kiểm tra bị lộ, nhập CSV từ trình quản lý khác, xuất/nhập file kho, đổi mật khẩu chính, xoá kho, đồng bộ.

## Đồng bộ giữa các thiết bị
Cần một máy chủ đồng bộ đang chạy (xem `server/README.md`).
- Máy đầu tiên: Cài đặt > **Đồng bộ giữa các thiết bị** > nhập địa chỉ máy chủ, tên tài khoản, mật khẩu chính của kho > **Tạo tài khoản từ kho này**.
- Máy khác (Chrome hoặc iPhone): **Đăng nhập tài khoản đã có** với cùng địa chỉ, tên tài khoản và mật khẩu chính. Nếu máy đó đã có kho riêng, các mục được gộp vào.
- Extension đồng bộ khi mở popup, sau mỗi lần sửa và 5 phút một lần khi kho đang mở. Dòng trạng thái nằm dưới danh sách.
- Đổi mật khẩu chính khi đang đồng bộ: các máy khác sẽ được hỏi đăng nhập lại bằng mật khẩu mới.
- Khi đang đồng bộ thì không nhập file được (sẽ ghi đè kho chung).

## Kiểm tra
```
npm test          # 76 bài test: mã hoá, so khớp tên miền, điền form và thẻ, popup (hai ngôn ngữ), đồng bộ, hỏi lưu, CSV, TOTP, sức khoẻ
npm run typecheck
```

## Cấu trúc
- `src/core/`: mã hoá, định dạng kho, so khớp tên miền, tạo mật khẩu.
- `src/popup.ts`, `src/options.ts`: giao diện.
- `src/background.ts`: tự khoá, đồng bộ định kỳ.
- `src/core/sync.ts`, `src/syncRunner.ts`, `src/syncSettings.ts`: đồng bộ.
- `src/fill.ts`: đoạn mã chạy trong trang để điền form, chỉ chạy khi bạn bấm Điền.
- `src/capture.ts` (chạy trong trang, cả iframe) và `src/captureBg.ts`: hỏi lưu khi đăng nhập. Bắt cả trang đăng nhập bằng JavaScript (nút là thẻ `<a>`/`<div>`, trang tự xoá ô mật khẩu), form trong shadow DOM, và đăng nhập hai bước (nhớ tạm tên đăng nhập của bước đầu 5 phút). Mật khẩu chờ giữ trong `chrome.storage.session` tối đa 3 phút.
- `src/inline.ts` (chạy trong trang) và `src/inlineBg.ts`: gợi ý điền. Bấm vào ô đăng nhập/mật khẩu/mã 2FA thì hiện danh sách tài khoản của trang (chỉ tên và tên đăng nhập, trong shadow DOM đóng). Mật khẩu chỉ gửi tới trang khi người dùng bấm chọn, sau khi nền kiểm tra lại tên miền.
- `src/fields.ts`: nhận ra ô tên đăng nhập, mật khẩu, mã 2FA.
- `src/core/totp.ts`, `health.ts`, `pwned.ts`, `csv.ts`: mã 2FA, sức khoẻ mật khẩu, kiểm tra bị lộ, nhập CSV.
- `public/manifest.json`: quyền của extension. Từ 0.3.0 có quyền trên mọi trang (`https://*/*`, `http://*/*`) cho tính năng hỏi lưu.

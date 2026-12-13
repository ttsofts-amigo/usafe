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
- Trên trang đăng nhập: mở extension, mục khớp tên miền hiện ở mục "Cho <trang>", bấm **Điền**.
- Cài đặt (chuột phải biểu tượng > Options): thời gian tự khoá, xuất/nhập file kho, đổi mật khẩu chính, xoá kho, đồng bộ.

## Đồng bộ giữa các thiết bị
Cần một máy chủ đồng bộ đang chạy (xem `server/README.md`).
- Máy đầu tiên: Cài đặt > **Đồng bộ giữa các thiết bị** > nhập địa chỉ máy chủ, tên tài khoản, mật khẩu chính của kho > **Tạo tài khoản từ kho này**.
- Máy khác (Chrome hoặc iPhone): **Đăng nhập tài khoản đã có** với cùng địa chỉ, tên tài khoản và mật khẩu chính. Nếu máy đó đã có kho riêng, các mục được gộp vào.
- Extension đồng bộ khi mở popup, sau mỗi lần sửa và 5 phút một lần khi kho đang mở. Dòng trạng thái nằm dưới danh sách.
- Đổi mật khẩu chính khi đang đồng bộ: các máy khác sẽ được hỏi đăng nhập lại bằng mật khẩu mới.
- Khi đang đồng bộ thì không nhập file được (sẽ ghi đè kho chung).

## Kiểm tra
```
npm test          # 43 bài test: mã hoá, so khớp tên miền, điền form, popup (hai ngôn ngữ), đồng bộ
npm run typecheck
```

## Cấu trúc
- `src/core/`: mã hoá, định dạng kho, so khớp tên miền, tạo mật khẩu.
- `src/popup.ts`, `src/options.ts`: giao diện.
- `src/background.ts`: tự khoá, đồng bộ định kỳ.
- `src/core/sync.ts`, `src/syncRunner.ts`, `src/syncSettings.ts`: đồng bộ.
- `src/fill.ts`: đoạn mã chạy trong trang để điền form, chỉ chạy khi bạn bấm Điền.
- `public/manifest.json`: quyền của extension (không xin quyền đọc mọi trang web).

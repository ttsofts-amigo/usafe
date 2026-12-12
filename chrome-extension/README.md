# Extension Chrome "Kho mật khẩu"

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
4. Ghim biểu tượng "Kho mật khẩu" lên thanh công cụ.

Không muốn cài Node.js: nếu bạn có file `kho-mat-khau-extension-dist.zip` (bản build sẵn, không nằm trong kho GitHub này), giải nén vào một thư mục rồi chọn thư mục đó ở bước 3.

## Dùng
- Lần đầu: đặt mật khẩu chính (ít nhất 10 ký tự).
- Thêm mục: tên, địa chỉ trang (vd `github.com`), tên đăng nhập, mật khẩu (có nút tạo ngẫu nhiên).
- Trên trang đăng nhập: mở extension, mục khớp tên miền hiện ở mục "Cho <trang>", bấm **Điền**.
- Cài đặt (chuột phải biểu tượng > Options): thời gian tự khoá, xuất/nhập file kho, đổi mật khẩu chính, xoá kho.

## Kiểm tra
```
npm test          # 26 bài test: mã hoá, so khớp tên miền, điền form, popup
npm run typecheck
```

## Cấu trúc
- `src/core/`: mã hoá, định dạng kho, so khớp tên miền, tạo mật khẩu.
- `src/popup.ts`, `src/options.ts`: giao diện.
- `src/background.ts`: tự khoá.
- `src/fill.ts`: đoạn mã chạy trong trang để điền form, chỉ chạy khi bạn bấm Điền.
- `public/manifest.json`: quyền của extension (không xin quyền đọc mọi trang web).

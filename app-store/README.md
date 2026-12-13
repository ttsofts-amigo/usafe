# Đưa app iPhone uSafe lên App Store

Thư mục này có mọi thứ cần cho App Store Connect:

- `noi-dung-app-store.md`: tên, mô tả, từ khoá (tiếng Việt và tiếng Anh), khai báo quyền riêng tư, phân loại tuổi, mã hoá, ghi chú cho người duyệt.
- Chính sách quyền riêng tư: https://usafe.amigostudio.app/privacy (đã có phần riêng cho iPhone).
- Ảnh màn hình: chạy workflow **iOS screenshots** trong tab Actions của GitHub, tải artifact `app-store-screenshots`. Có tiếng Việt và tiếng Anh, khổ iPhone 6.9" và iPad 13" (app chạy được trên iPad nên App Store bắt buộc có ảnh iPad).

App tự theo ngôn ngữ của máy: máy đặt tiếng Việt thấy tiếng Việt, còn lại tiếng Anh.

Không có máy Mac cũng được: mọi bước build, ký số và tải lên đều chạy trên máy macOS của GitHub Actions.

## Việc bạn cần làm (một lần)

1. **Tham gia Apple Developer Program** tại https://developer.apple.com/programs/enroll (99 USD/năm). Đăng ký cá nhân thì tên người bán trên App Store là tên của bạn; đăng ký tổ chức (Amigo Studio) cần số D-U-N-S.
2. **Lấy Team ID**: developer.apple.com > Account > Membership details (10 ký tự).
3. **Tạo khoá API App Store Connect**: App Store Connect > Users and Access > Integrations > App Store Connect API > Team Keys > dấu +. Đặt tên "GitHub CI", quyền **Admin** (cần để Xcode tự tạo chứng chỉ phân phối). Tải file `AuthKey_XXXXXXXXXX.p8` về (chỉ tải được một lần). Ghi lại **Key ID** và **Issuer ID** ở đầu trang.
4. **Thêm 4 secret vào repo GitHub**: Settings > Secrets and variables > Actions > New repository secret:

   | Tên | Giá trị |
   |---|---|
   | `APPLE_TEAM_ID` | Team ID |
   | `ASC_KEY_ID` | Key ID |
   | `ASC_ISSUER_ID` | Issuer ID |
   | `ASC_KEY_P8` | mở file .p8 bằng Notepad, dán toàn bộ nội dung (kể cả dòng BEGIN/END) |

5. **Tạo app trong App Store Connect**: Apps > dấu + > New App.
   - Platform: iOS. Name: xem `noi-dung-app-store.md`. Primary language: Vietnamese (hoặc English).
   - Bundle ID: `app.amigostudio.usafe`. Nếu danh sách chưa có, chạy workflow **iOS release** một lần trước (bước "Archive" tự đăng ký bundle ID, App Group `group.app.amigostudio.usafe` và AutoFill), hoặc tạo tay ở developer.apple.com > Identifiers.
   - SKU: `usafe-ios`. User access: Full access.

## Tải bản build lên

GitHub > Actions > **iOS release** > Run workflow. Ô "version" để trống thì dùng `MARKETING_VERSION` trong `ios/Config.xcconfig` (hiện là 0.1.0; nên điền `1.0.0` cho bản đầu tiên lên Store). Số build tự tăng theo số lần chạy.

Khoảng 15–30 phút sau, bản build hiện trong App Store Connect > TestFlight. Lần đầu sẽ có câu hỏi về mã hoá (xem mục "Mã hoá" trong `noi-dung-app-store.md`).

## Gửi duyệt

1. **TestFlight** (nên làm trước): thêm chính bạn vào Internal Testing, cài app TestFlight trên iPhone và dùng thử, nhất là Tự động điền và đồng bộ.
2. Trong trang app, mục phiên bản iOS: điền mô tả, từ khoá, ảnh màn hình cho từng ngôn ngữ, chọn bản build.
3. **App Privacy**: điền theo mục "Quyền riêng tư" trong `noi-dung-app-store.md`.
4. **App Review Information**: dán ghi chú cho người duyệt. Xem kỹ phần tài khoản đồng bộ để người duyệt thử được chức năng xoá tài khoản.
5. **Add for Review** > **Submit**. Lần duyệt đầu thường 1–3 ngày.

## Khi ra bản mới

Chạy lại **iOS release** với số phiên bản mới (vd `1.0.1`), rồi tạo phiên bản mới trong App Store Connect và chọn bản build đó.

## Lưu ý

- Bản build Release không có chế độ minh hoạ dùng để chụp ảnh (chỉ có trong bản Debug).
- Nếu Xcode báo lỗi provisioning ở bước Archive, xem chú thích lỗi trong trang kết quả của workflow; lỗi hay gặp nhất là khoá API không có quyền Admin.

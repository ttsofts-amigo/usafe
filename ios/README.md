# App iPhone "uSafe"

> App được build và test tự động trên máy macOS của GitHub Actions (workflow `iOS`) mỗi khi `ios/` thay đổi: build cho máy ảo iPhone và chạy test của VaultCore. Chưa được chạy thử trên iPhone thật.
>
> Có tiếng Việt và tiếng Anh, tự theo ngôn ngữ của máy. Bản dịch nằm trong `Shared/<ngôn ngữ>.lproj` và `VaultCore/Sources/VaultCore/Resources`; chạy `python3 tools/check_strings.py` để kiểm tra không sót câu nào.
>
> Đưa lên App Store: xem `app-store/README.md` ở thư mục gốc repo.

## Cần có
- Máy Mac có Xcode 15 trở lên (iOS 17). Máy Windows không build được app iOS.
- Tài khoản Apple ID. Chạy trên iPhone thật với AutoFill cần App Groups; tài khoản Apple Developer trả phí là chắc chắn nhất.

## Cấu hình
1. Mở `Config.xcconfig`, điền:
   - `DEVELOPMENT_TEAM`: Team ID của bạn (developer.apple.com > Membership).
   - `BUNDLE_PREFIX`: đã đặt là `app.amigostudio` (bundle ID `app.amigostudio.usafe`).
2. Mở `USafe.xcodeproj` bằng Xcode. Xcode tự tải thư viện swift-sodium.
3. Trong tab **Signing & Capabilities** của cả hai target (USafe và AutoFill), kiểm tra **App Groups** có `group.<BUNDLE_PREFIX>.usafe` (dấu tích), và **AutoFill Credential Provider** ở target app. Nếu Xcode báo lỗi signing, bấm "Try Again" hoặc tạo App Group trong mục đó.
4. Chọn iPhone và bấm Run.

Nếu file project không mở được: cài XcodeGen (`brew install xcodegen`) rồi chạy `xcodegen generate` trong thư mục `ios`.

## Bật AutoFill
iOS 18 trở lên: Cài đặt > Cài đặt chung > Tự động điền & mật khẩu > bật **uSafe**. iOS 17: Cài đặt > Mật khẩu > Tuỳ chọn mật khẩu > bật **uSafe**. Sau đó bàn phím sẽ gợi ý mật khẩu khớp với trang/app.

## Chuyển kho từ Chrome sang iPhone
Trong extension: Cài đặt > Xuất file. Gửi file sang iPhone (AirDrop, Files), rồi trong app chọn **Nhập file** ở màn hình đầu hoặc trong Cài đặt. Nhập sẽ thay kho hiện có.

Cách dễ hơn là bật đồng bộ (bên dưới).

## Đồng bộ giữa các thiết bị
Logic gộp giống hệt bản Chrome và có test trong VaultCore (`SyncTests.swift`), nhưng chưa chạy thử với máy chủ thật trên iPhone.
- iPhone mới: ở màn hình đầu chọn **Đăng nhập tài khoản đồng bộ…**, nhập địa chỉ máy chủ, tên tài khoản và mật khẩu chính của tài khoản. Kho được tải về.
- iPhone đã có kho: Cài đặt > **Đồng bộ giữa các thiết bị**, tạo tài khoản từ kho này hoặc đăng nhập tài khoản đã có (các mục được gộp vào).
- App đồng bộ khi mở khoá, sau mỗi lần sửa, khi quay lại app và khi kéo danh sách xuống.
- Máy chủ phải dùng `https://` (iOS chặn `http://`, trừ khi bạn tự thêm ngoại lệ để thử trên máy Mac).
- Trạng thái đồng bộ (`sync.json`) nằm cạnh file kho trong App Group, không chứa mật khẩu chính hay khoá kho.

## Kiểm tra phần lõi mã hoá
```
cd ios/VaultCore
swift test
```
Bài test so kết quả với dữ liệu mẫu tạo bằng libsodium, giống phía extension. `SyncTests.swift` kiểm tra phần gộp khi đồng bộ. Cả hai chạy tự động trên GitHub Actions.

## Ảnh màn hình App Store
`tools/screenshots.sh` (trên Mac) hoặc workflow **iOS screenshots** chụp 5 màn hình bằng kho minh hoạ, tiếng Việt và tiếng Anh, khổ iPhone 6.9" và iPad 13". Kho minh hoạ chỉ có trong bản Debug, mở bằng biến môi trường `USAFE_DEMO` (xem `USafe/Demo.swift`).

## Cấu trúc
- `VaultCore/`: thư viện Swift chứa mã hoá và định dạng kho (dùng chung app + AutoFill).
- `USafe/`: giao diện app.
- `AutoFill/`: phần mở rộng AutoFill.
- `Shared/`: lưu file kho và trạng thái đồng bộ trong App Group, khoá Face ID trong Keychain, bộ nhớ tạm.
- `VaultCore/Sources/VaultCore/Sync.swift`: gọi máy chủ và gộp dữ liệu; `USafe/SyncSettingsView.swift`: màn hình đồng bộ.

# App iPhone "Kho mật khẩu"

> Bản này **chưa được build hay chạy thử**: môi trường viết mã không có Xcode. Mã đã qua kiểm tra cú pháp, nhưng lần build đầu có thể còn lỗi nhỏ cần sửa.

## Cần có
- Máy Mac có Xcode 15 trở lên (iOS 17). Máy Windows không build được app iOS.
- Tài khoản Apple ID. Chạy trên iPhone thật với AutoFill cần App Groups; tài khoản Apple Developer trả phí là chắc chắn nhất.

## Cấu hình
1. Mở `Config.xcconfig`, điền:
   - `DEVELOPMENT_TEAM`: Team ID của bạn (developer.apple.com > Membership).
   - `BUNDLE_PREFIX`: tiền tố riêng, vd `com.tenban`.
2. Mở `KhoMatKhau.xcodeproj` bằng Xcode. Xcode tự tải thư viện swift-sodium.
3. Trong tab **Signing & Capabilities** của cả hai target (KhoMatKhau và AutoFill), kiểm tra **App Groups** có `group.<BUNDLE_PREFIX>.khomatkhau` (dấu tích), và **AutoFill Credential Provider** ở target app. Nếu Xcode báo lỗi signing, bấm "Try Again" hoặc tạo App Group trong mục đó.
4. Chọn iPhone và bấm Run.

Nếu file project không mở được: cài XcodeGen (`brew install xcodegen`) rồi chạy `xcodegen generate` trong thư mục `ios`.

## Bật AutoFill
Cài đặt > Mật khẩu > Tuỳ chọn mật khẩu (hoặc "Tự động điền mật khẩu") > bật **Kho mật khẩu**. Sau đó bàn phím sẽ gợi ý mật khẩu khớp với trang/app.

## Chuyển kho từ Chrome sang iPhone
Trong extension: Cài đặt > Xuất file. Gửi file sang iPhone (AirDrop, Files), rồi trong app chọn **Nhập file** ở màn hình đầu hoặc trong Cài đặt. Nhập sẽ thay kho hiện có.

## Kiểm tra phần lõi mã hoá
```
cd ios/VaultCore
swift test
```
Bài test so kết quả với dữ liệu mẫu tạo bằng libsodium, giống phía extension.

## Cấu trúc
- `VaultCore/`: thư viện Swift chứa mã hoá và định dạng kho (dùng chung app + AutoFill).
- `KhoMatKhau/`: giao diện app.
- `AutoFill/`: phần mở rộng AutoFill.
- `Shared/`: lưu file kho trong App Group, khoá Face ID trong Keychain, bộ nhớ tạm.

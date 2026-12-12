import Foundation

/// Cấu hình đọc từ Info.plist (giá trị lấy từ Config.xcconfig khi build).
enum AppConfig {
    /// App Group dùng chung giữa app và phần AutoFill, ví dụ "group.com.example.khomatkhau".
    static var appGroup: String {
        (Bundle.main.object(forInfoDictionaryKey: "KMKAppGroup") as? String) ?? ""
    }
}

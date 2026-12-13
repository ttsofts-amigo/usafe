import Foundation
import VaultCore

/// Đọc/ghi file vault (đã mã hoá) trong thư mục App Group, để app và phần AutoFill cùng đọc được.
enum VaultStore {
    enum StoreError: LocalizedError {
        case noAppGroup
        var errorDescription: String? {
            String(localized: "Chưa cấu hình App Group. Xem mục \"Cấu hình\" trong ios/README.md.")
        }
    }

    static func fileURL() throws -> URL {
        guard !AppConfig.appGroup.isEmpty,
              let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: AppConfig.appGroup)
        else { throw StoreError.noAppGroup }
        return dir.appendingPathComponent("vault.pmvault.json")
    }

    static func load() throws -> VaultFile? {
        let url = try fileURL()
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        return try Vault.parse(Data(contentsOf: url))
    }

    /// Ghi nguyên tử (không bao giờ để lại file ghi dở) và bật bảo vệ dữ liệu của iOS.
    static func save(_ file: VaultFile) throws {
        try Vault.encode(file).write(to: try fileURL(), options: [.atomic, .completeFileProtection])
    }

    static func remove() throws {
        let url = try fileURL()
        if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
    }
}

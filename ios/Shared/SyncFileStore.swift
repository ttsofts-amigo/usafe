import Foundation
import VaultCore

/// Giữ kho và trạng thái đồng bộ (sync.json) trong thư mục App Group.
/// Mọi lần đọc-sửa-ghi đều đi qua actor này, nên một lượt đồng bộ chạy nền không ghi đè lên mục bạn vừa sửa.
actor SyncFileStore: SyncStore {
    static let shared = SyncFileStore()

    static func stateURL() throws -> URL {
        try VaultStore.fileURL().deletingLastPathComponent().appendingPathComponent("sync.json")
    }

    static func loadState() throws -> SyncState {
        let url = try stateURL()
        guard FileManager.default.fileExists(atPath: url.path) else { return SyncState() }
        return (try? JSONDecoder().decode(SyncState.self, from: Data(contentsOf: url))) ?? SyncState()
    }

    static func saveState(_ state: SyncState) throws {
        try JSONEncoder().encode(state).write(to: try stateURL(), options: [.atomic, .completeFileProtection])
    }

    static func removeState() throws {
        let url = try stateURL()
        if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
    }

    func transact<T: Sendable>(_ body: @Sendable (inout VaultFile?, inout SyncState) throws -> T) async throws -> T {
        var file = try VaultStore.load()
        var state = try Self.loadState()
        let oldFile = file
        let oldState = state
        let result = try body(&file, &state)
        // Ghi kho trước, trạng thái sau: nếu app tắt giữa chừng, lần sau chỉ gửi lại vài mục, không mất gì.
        if file != oldFile {
            if let file { try VaultStore.save(file) } else { try VaultStore.remove() }
        }
        if state != oldState { try Self.saveState(state) }
        return result
    }
}

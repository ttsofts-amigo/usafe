import CryptoKit
import Foundation
import XCTest
@testable import VaultCore

/// Kiểm tra phần gộp khi đồng bộ (không cần máy chủ). Cùng tình huống với chrome-extension/tests/sync.test.ts.
final class SyncTests: XCTestCase {
    struct AuthVector: Decodable { let password, authKey: String; let vault: VaultFile }

    func testAuthKeyMatchesVector() throws {
        let url = Bundle.module.url(forResource: "vectors", withExtension: "json")!
        let v = try JSONDecoder().decode(AuthVector.self, from: Data(contentsOf: url))
        let master = try Crypto.deriveMasterKey(password: v.password, params: v.vault.kdf)
        XCTAssertEqual(Sync.authKey(masterKey: master), v.authKey)
    }

    func testNormalizeServer() throws {
        XCTAssertEqual(try SyncAPI.normalize("https://a.example/sync/ "), "https://a.example/sync")
        XCTAssertEqual(try SyncAPI.normalize("http://localhost:8787"), "http://localhost:8787")
        XCTAssertThrowsError(try SyncAPI.normalize("http://a.example"))
    }

    // Kho nhỏ, tham số Argon2id nhỏ cho nhanh.
    func makeVault() throws -> (VaultFile, SymmetricKey) {
        var kdf = KdfParams.makeDefault()
        kdf.memoryKiB = 19456
        kdf.iterations = 2
        return try Vault.create(masterPassword: "mật khẩu dài", kdf: kdf)
    }

    func item(_ title: String, password: String, at: String) -> VaultItem {
        VaultItem(title: title, username: "andy", password: password, urls: ["\(title).com"], notes: "", createdAt: at, updatedAt: at)
    }

    func testRemoteChangeAppliedWhenLocalUnchanged() throws {
        let (file, key) = try makeVault()
        let remote = try Vault.encrypt(item("github", password: "a", at: "2026-12-12T10:00:00Z"), id: "A", key: key)
        let m = try Sync.merge(file, key: key, state: SyncState(), remote: [RemoteItem(id: "A", data: remote.data, deleted: false, rev: 1)])
        XCTAssertTrue(m.changed)
        XCTAssertEqual(m.file.items, [remote])
        XCTAssertEqual(m.state.synced["A"], SyncedRecord(rev: 1, data: remote.data))
        XCTAssertTrue(Sync.pending(m.file, state: m.state).isEmpty)
    }

    func testBothEditedKeepsNewerAndCopy() throws {
        let (start, key) = try makeVault()
        var file = start
        let base = try Vault.encrypt(item("github", password: "gốc", at: "2026-12-12T09:00:00Z"), id: "A", key: key)
        file.items = [try Vault.encrypt(item("github", password: "máy này", at: "2026-12-12T10:00:00Z"), id: "A", key: key)]
        var state = SyncState()
        state.synced["A"] = SyncedRecord(rev: 1, data: base.data)
        let remote = try Vault.encrypt(item("github", password: "máy khác", at: "2026-12-12T11:00:00Z"), id: "A", key: key)
        let m = try Sync.merge(file, key: key, state: state, remote: [RemoteItem(id: "A", data: remote.data, deleted: false, rev: 2)])
        XCTAssertEqual(m.conflicts, 1)
        let entries = try Vault.decryptAll(m.file, key: key)
        XCTAssertEqual(entries.first { $0.id == "A" }?.item.password, "máy khác")
        let copy = entries.first { $0.id != "A" }
        XCTAssertEqual(copy?.item.password, "máy này")
        // Tên bản sao phụ thuộc ngôn ngữ máy: "github (bản xung đột …)" hoặc "github (conflict copy …)".
        XCTAssertTrue(copy?.item.title.hasPrefix("github (") ?? false)
        // Chỉ bản sao mới cần gửi lên
        XCTAssertEqual(Sync.pending(m.file, state: m.state).map(\.id), [copy!.id])
    }

    func testLocalDeleteLosesToRemoteEdit() throws {
        let (file, key) = try makeVault()
        let base = try Vault.encrypt(item("github", password: "gốc", at: "2026-12-12T09:00:00Z"), id: "A", key: key)
        var state = SyncState()
        state.synced["A"] = SyncedRecord(rev: 1, data: base.data) // máy này đã xoá A (file rỗng)
        let remote = try Vault.encrypt(item("github", password: "sửa", at: "2026-12-12T11:00:00Z"), id: "A", key: key)
        let m = try Sync.merge(file, key: key, state: state, remote: [RemoteItem(id: "A", data: remote.data, deleted: false, rev: 2)])
        XCTAssertEqual(m.file.items, [remote])
    }

    func testRemoteDeleteLosesToLocalEdit() throws {
        let (start, key) = try makeVault()
        var file = start
        let base = try Vault.encrypt(item("github", password: "gốc", at: "2026-12-12T09:00:00Z"), id: "A", key: key)
        let edited = try Vault.encrypt(item("github", password: "sửa", at: "2026-12-12T11:00:00Z"), id: "A", key: key)
        file.items = [edited]
        var state = SyncState()
        state.synced["A"] = SyncedRecord(rev: 1, data: base.data)
        let m = try Sync.merge(file, key: key, state: state, remote: [RemoteItem(id: "A", data: nil, deleted: true, rev: 2)])
        XCTAssertEqual(m.file.items, [edited])
        XCTAssertEqual(Sync.pending(m.file, state: m.state), [Change(id: "A", data: edited.data, baseRev: 2)])
    }

    func testUndecryptableRemoteStops() throws {
        let (file, key) = try makeVault()
        let other = try Vault.encrypt(item("x", password: "y", at: "2026-12-12T09:00:00Z"), id: "B", key: key)
        // Bản mã của B gắn với mã mục B, đặt sang A thì không giải mã được.
        XCTAssertThrowsError(try Sync.merge(file, key: key, state: SyncState(), remote: [RemoteItem(id: "A", data: other.data, deleted: false, rev: 1)]))
    }

    func testDeletionPendingAsNull() throws {
        let (file, key) = try makeVault()
        let base = try Vault.encrypt(item("github", password: "gốc", at: "2026-12-12T09:00:00Z"), id: "A", key: key)
        var state = SyncState()
        state.synced["A"] = SyncedRecord(rev: 3, data: base.data)
        let changes = Sync.pending(file, state: state)
        XCTAssertEqual(changes, [Change(id: "A", data: nil, baseRev: 3)])
        let json = String(data: try JSONEncoder().encode(changes[0]), encoding: .utf8)!
        XCTAssertTrue(json.contains("\"data\":null"))
    }
}

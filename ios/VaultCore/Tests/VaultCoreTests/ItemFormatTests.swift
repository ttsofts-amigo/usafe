import CryptoKit
import Foundation
import XCTest
@testable import VaultCore

/// Định dạng mục: trường mới, giữ trường lạ, lịch sử mật khẩu. Cùng tình huống với chrome-extension/tests/features.test.ts.
final class ItemFormatTests: XCTestCase {
    func json(_ item: VaultItem) throws -> [String: Any] {
        try JSONSerialization.jsonObject(with: JSONEncoder().encode(item)) as! [String: Any]
    }

    func testLoginItemLooksLikeOldFormat() throws {
        let keys = Set(try json(VaultItem(title: "GitHub", username: "minh", password: "pw")).keys)
        XCTAssertEqual(keys, ["title", "username", "password", "urls", "notes", "createdAt", "updatedAt"])
    }

    func testUnknownFieldsSurviveEditAndReencrypt() throws {
        let future = #"{"type":"passport","title":"Hộ chiếu","username":"","password":"","urls":[],"notes":"","createdAt":"a","updatedAt":"b","passkeys":[{"id":"x","n":1}],"futureFlag":true,"ratio":0.5}"#
        var item = try JSONDecoder().decode(VaultItem.self, from: Data(future.utf8))
        XCTAssertEqual(item.type, .login)
        XCTAssertEqual(item.extra["type"], .string("passport"))
        item.notes = "sửa ở bản cũ"
        let key = SymmetricKey(size: .bits256)
        let back = try Vault.decrypt(try Vault.encrypt(item, id: "A", key: key), key: key)
        XCTAssertEqual(back.notes, "sửa ở bản cũ")
        let out = try json(back)
        XCTAssertEqual(out["type"] as? String, "passport")
        XCTAssertEqual(out["futureFlag"] as? Bool, true)
        XCTAssertEqual(out["ratio"] as? Double, 0.5)
        XCTAssertEqual((out["passkeys"] as? [[String: Any]])?.first?["n"] as? Int, 1)
    }

    func testNewFieldsRoundTrip() throws {
        let src = #"{"type":"card","title":"Visa","username":"","password":"","urls":[],"notes":"","createdAt":"","updatedAt":"","totp":"JBSWY3DPEHPK3PXP","card":{"holder":"A","number":"4111","expiry":"01/30","cvv":"123"},"history":[{"password":"old","changedAt":"x"}]}"#
        let item = try JSONDecoder().decode(VaultItem.self, from: Data(src.utf8))
        XCTAssertEqual(item.type, .card)
        XCTAssertEqual(item.card?.number, "4111")
        XCTAssertEqual(item.history, [PasswordHistoryEntry(password: "old", changedAt: "x")])
        XCTAssertTrue(item.extra.isEmpty)
        XCTAssertEqual(try JSONDecoder().decode(VaultItem.self, from: JSONEncoder().encode(item)), item)
    }

    func testContentKeyIgnoresTimes() {
        let a = VaultItem(title: "x", createdAt: "1", updatedAt: "1")
        var b = a
        b.updatedAt = "2"
        XCTAssertEqual(a.contentKey, b.contentKey)
        b.totp = "JBSWY3DPEHPK3PXP"
        XCTAssertNotEqual(a.contentKey, b.contentKey)
    }

    func testPasswordHistory() {
        var cur = VaultItem(title: "GitHub", password: "pw-1")
        for i in 2...8 {
            var next = cur
            next.password = "pw-\(i)"
            cur = VaultItem.withPasswordHistory(before: cur, after: next, now: "t\(i)")
        }
        XCTAssertEqual(cur.history.map(\.password), ["pw-7", "pw-6", "pw-5", "pw-4", "pw-3"])
        var back = cur
        back.password = "pw-6"
        XCTAssertEqual(VaultItem.withPasswordHistory(before: cur, after: back).history.map(\.password), ["pw-8", "pw-7", "pw-5", "pw-4", "pw-3"])
        var same = cur
        same.notes = "x"
        XCTAssertEqual(VaultItem.withPasswordHistory(before: cur, after: same).history, cur.history)
    }
}

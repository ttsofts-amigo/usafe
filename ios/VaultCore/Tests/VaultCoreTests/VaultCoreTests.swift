import CryptoKit
import Foundation
import XCTest
@testable import VaultCore

/// Kiểm tra chéo với bộ test vector (tạo bằng libsodium + pyca/cryptography, cũng dùng cho bản Chrome).
final class VaultCoreTests: XCTestCase {
    struct Vectors: Decodable {
        struct Small: Decodable { let password, salt: String; let memoryKiB, iterations: Int; let key: String }
        struct Plain: Decodable { let id: String; let item: VaultItem }
        let password, masterKey, vaultKey: String
        let vault: VaultFile
        let items: [Plain]
        let kdfSmall: Small
    }

    lazy var v: Vectors = {
        let url = Bundle.module.url(forResource: "vectors", withExtension: "json")!
        return try! JSONDecoder().decode(Vectors.self, from: Data(contentsOf: url))
    }()

    func b64(_ k: SymmetricKey) -> String { k.withUnsafeBytes { Data($0).base64EncodedString() } }

    func testArgon2idMatchesLibsodiumVector() throws {
        let k = try Crypto.argon2id(password: Array(v.kdfSmall.password.utf8), salt: Array(v.kdfSmall.salt.utf8),
                                    memoryKiB: v.kdfSmall.memoryKiB, iterations: v.kdfSmall.iterations)
        XCTAssertEqual(b64(k), v.kdfSmall.key)
    }

    func testMasterKeyFromVietnamesePassword() throws {
        XCTAssertEqual(b64(try Crypto.deriveMasterKey(password: v.password, params: v.vault.kdf)), v.masterKey)
        let nfd = v.password.decomposedStringWithCanonicalMapping
        XCTAssertEqual(b64(try Crypto.deriveMasterKey(password: nfd, params: v.vault.kdf)), v.masterKey)
    }

    func testOpenSharedVault() throws {
        let file = try Vault.parse(try JSONEncoder().encode(v.vault))
        let key = try Vault.unlock(file, masterPassword: v.password)
        XCTAssertEqual(b64(key), v.vaultKey)
        let entries = try Vault.decryptAll(file, key: key)
        XCTAssertEqual(entries.map(\.id), v.items.map(\.id))
        XCTAssertEqual(entries.map(\.item), v.items.map(\.item))
    }

    func testWrongPassword() {
        XCTAssertThrowsError(try Vault.unlock(v.vault, masterPassword: "sai")) {
            XCTAssertEqual($0 as? VaultError, .wrongPasswordOrCorrupted)
        }
    }

    func fastKdf() -> KdfParams {
        var k = KdfParams.makeDefault(); k.memoryKiB = 19456; k.iterations = 2; return k
    }

    func testCreateEditDeleteRoundTrip() throws {
        var (file, key) = try Vault.create(masterPassword: "mật khẩu dài 123", kdf: fastKdf())
        key = try Vault.unlock(file, masterPassword: "mật khẩu dài 123")
        let item = VaultItem(title: "Ngân hàng", username: "andy", password: "p@ss", urls: ["https://bank.example"])
        file = try Vault.upsert(file, id: "ID-1", item: item, key: key)
        file = try Vault.upsert(file, id: "ID-2", item: item, key: key)
        file = Vault.delete(file, id: "ID-2")
        let reread = try Vault.parse(try Vault.encode(file))
        let key2 = try Vault.unlock(reread, masterPassword: "mật khẩu dài 123")
        XCTAssertEqual(try Vault.decryptAll(reread, key: key2).map(\.item), [item])
    }

    func testSwappedCiphertextIsRejected() throws {
        let (created, key) = try Vault.create(masterPassword: "x x x x x x", kdf: fastKdf())
        let file = try Vault.upsert(created, id: "A", item: VaultItem(title: "a"), key: key)
        let moved = EncryptedItem(id: "B", data: file.items[0].data)
        XCTAssertThrowsError(try Vault.decrypt(moved, key: key))
    }

    func testChangeMasterPassword() throws {
        let (created, key) = try Vault.create(masterPassword: "cũ cũ cũ cũ", kdf: fastKdf())
        let file = try Vault.upsert(created, id: "A", item: VaultItem(title: "a"), key: key)
        let changed = try Vault.changeMasterPassword(file, old: "cũ cũ cũ cũ", new: "mới mới mới")
        XCTAssertThrowsError(try Vault.unlock(changed, masterPassword: "cũ cũ cũ cũ"))
        let k = try Vault.unlock(changed, masterPassword: "mới mới mới")
        XCTAssertEqual(try Vault.decryptAll(changed, key: k).first?.item.title, "a")
    }

    func testRejectsBadFiles() throws {
        XCTAssertThrowsError(try Vault.parse(Data("{\"format\":\"khác\"}".utf8)))
        var bad = v.vault
        bad.kdf.memoryKiB = 8
        XCTAssertThrowsError(try Vault.parse(try JSONEncoder().encode(bad)))
        bad = v.vault
        bad.items = [EncryptedItem(id: "../x", data: "")]
        XCTAssertThrowsError(try Vault.parse(try JSONEncoder().encode(bad)))
    }

    func testDomainMatching() {
        XCTAssertTrue(DomainMatch.matches(requestHost: "github.com", savedURLs: ["github.com"]))
        XCTAssertTrue(DomainMatch.matches(requestHost: "gist.github.com", savedURLs: ["https://github.com/login"]))
        XCTAssertTrue(DomainMatch.matches(requestHost: "example.com", savedURLs: ["https://www.example.com"]))
        XCTAssertFalse(DomainMatch.matches(requestHost: "github.com.evil.io", savedURLs: ["github.com"]))
        XCTAssertFalse(DomainMatch.matches(requestHost: "evilgithub.com", savedURLs: ["github.com"]))
        XCTAssertNil(DomainMatch.host(of: "javascript:alert(1)"))
    }

    func testGenerator() {
        var o = GeneratorOptions(); o.length = 16
        for _ in 0..<200 {
            let p = PasswordGenerator.generate(o)!
            XCTAssertEqual(p.count, 16)
            XCTAssertNotNil(p.rangeOfCharacter(from: .lowercaseLetters))
            XCTAssertNotNil(p.rangeOfCharacter(from: .uppercaseLetters))
            XCTAssertNotNil(p.rangeOfCharacter(from: .decimalDigits))
            XCTAssertFalse(p.contains { "Il1O0o".contains($0) })
        }
        var none = GeneratorOptions(); none.lower = false; none.upper = false; none.digits = false; none.symbols = false
        XCTAssertNil(PasswordGenerator.generate(none))
    }
}

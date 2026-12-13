import CryptoKit
import Foundation

/// Một mục trong kho (đã giải mã).
public struct VaultItem: Codable, Equatable, Sendable {
    public var title: String
    public var username: String
    public var password: String
    public var urls: [String]
    public var notes: String
    public var createdAt: String
    public var updatedAt: String

    public init(title: String = "", username: String = "", password: String = "", urls: [String] = [],
                notes: String = "", createdAt: String = Vault.nowISO(), updatedAt: String = Vault.nowISO()) {
        self.title = title; self.username = username; self.password = password
        self.urls = urls; self.notes = notes; self.createdAt = createdAt; self.updatedAt = updatedAt
    }

    // Đọc mềm dẻo: trường thiếu thì để trống, giống bản Chrome.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        username = (try? c.decode(String.self, forKey: .username)) ?? ""
        password = (try? c.decode(String.self, forKey: .password)) ?? ""
        urls = (try? c.decode([String].self, forKey: .urls)) ?? []
        notes = (try? c.decode(String.self, forKey: .notes)) ?? ""
        createdAt = (try? c.decode(String.self, forKey: .createdAt)) ?? ""
        updatedAt = (try? c.decode(String.self, forKey: .updatedAt)) ?? ""
    }
}

public struct EncryptedItem: Codable, Equatable, Sendable {
    public var id: String
    public var data: String // base64(nonce || bản mã || tag)
}

/// File vault v1, giống hệt định dạng của extension Chrome (xem docs/DINH-DANG-VAULT.md).
public struct VaultFile: Codable, Equatable, Sendable {
    public var format: String
    public var version: Int
    public var kdf: KdfParams
    public var wrappedKey: String
    public var items: [EncryptedItem]
    public var updatedAt: String
}

/// Mục đã giải mã kèm mã định danh.
public struct Entry: Identifiable, Equatable, Sendable {
    public var id: String
    public var item: VaultItem
    public init(id: String, item: VaultItem) { self.id = id; self.item = item }
}

public enum Vault {
    static let wrapAAD = "pmvault:v1:vault-key"
    static func itemAAD(_ id: String) -> String { "pmvault:v1:item:\(id)" }

    public static func nowISO() -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f.string(from: Date())
    }

    public static func isValidID(_ id: String) -> Bool {
        !id.isEmpty && id.count <= 64 && id.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }
    }

    /// Tạo kho mới. Trả về file (để lưu) và khoá vault (giữ trong bộ nhớ khi đang mở).
    public static func create(masterPassword: String, kdf: KdfParams = .makeDefault()) throws -> (VaultFile, SymmetricKey) {
        let masterKey = try Crypto.deriveMasterKey(password: masterPassword, params: kdf)
        let vaultKeyBytes = Crypto.randomBytes(32)
        let wrapped = try Crypto.seal(Data(vaultKeyBytes), key: masterKey, aad: wrapAAD)
        let file = VaultFile(format: "pmvault", version: 1, kdf: kdf, wrappedKey: wrapped.base64EncodedString(),
                             items: [], updatedAt: nowISO())
        return (file, SymmetricKey(data: vaultKeyBytes))
    }

    /// Đọc và kiểm tra file (file có thể đến từ ngoài, ví dụ do bạn nhập vào).
    public static func parse(_ data: Data) throws -> VaultFile {
        guard let file = try? JSONDecoder().decode(VaultFile.self, from: data), file.format == "pmvault" else {
            throw VaultError.invalidFile(String(localized: "Đây không phải file vault.", bundle: .module))
        }
        guard file.version == 1 else { throw VaultError.invalidFile(String(localized: "Phiên bản vault không được hỗ trợ.", bundle: .module)) }
        try file.kdf.validate()
        var seen = Set<String>()
        for item in file.items {
            guard isValidID(item.id), !seen.contains(item.id) else { throw VaultError.invalidFile(String(localized: "File vault có mục không hợp lệ.", bundle: .module)) }
            seen.insert(item.id)
        }
        return file
    }

    public static func encode(_ file: VaultFile) throws -> Data {
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        return try enc.encode(file)
    }

    /// Mở kho bằng master password. Sai mật khẩu → VaultError.wrongPasswordOrCorrupted.
    public static func unlock(_ file: VaultFile, masterPassword: String) throws -> SymmetricKey {
        let masterKey = try Crypto.deriveMasterKey(password: masterPassword, params: file.kdf)
        return try unwrap(file.wrappedKey, masterKey: masterKey)
    }

    /// Mở khoá kho từ khoá chính đã có (dùng khi đồng bộ).
    public static func unwrap(_ wrappedKey: String, masterKey: SymmetricKey) throws -> SymmetricKey {
        guard let wrapped = Data(base64Encoded: wrappedKey) else { throw VaultError.wrongPasswordOrCorrupted }
        let raw = try Crypto.open(wrapped, key: masterKey, aad: wrapAAD)
        guard raw.count == 32 else { throw VaultError.wrongPasswordOrCorrupted }
        return SymmetricKey(data: raw)
    }

    /// Bọc khoá kho bằng khoá chính.
    public static func wrap(_ vaultKey: SymmetricKey, masterKey: SymmetricKey) throws -> String {
        let raw = vaultKey.withUnsafeBytes { Data($0) }
        return try Crypto.seal(raw, key: masterKey, aad: wrapAAD).base64EncodedString()
    }

    public static func encrypt(_ item: VaultItem, id: String, key: SymmetricKey) throws -> EncryptedItem {
        guard isValidID(id) else { throw VaultError.invalidFile(String(localized: "Mã mục không hợp lệ.", bundle: .module)) }
        let json = try JSONEncoder().encode(item)
        let sealed = try Crypto.seal(json, key: key, aad: itemAAD(id))
        return EncryptedItem(id: id, data: sealed.base64EncodedString())
    }

    public static func decrypt(_ enc: EncryptedItem, key: SymmetricKey) throws -> VaultItem {
        guard let data = Data(base64Encoded: enc.data) else { throw VaultError.wrongPasswordOrCorrupted }
        let plain = try Crypto.open(data, key: key, aad: itemAAD(enc.id))
        guard let item = try? JSONDecoder().decode(VaultItem.self, from: plain) else {
            throw VaultError.invalidFile(String(localized: "Một mục trong kho bị hỏng.", bundle: .module))
        }
        return item
    }

    public static func decryptAll(_ file: VaultFile, key: SymmetricKey) throws -> [Entry] {
        try file.items.map { Entry(id: $0.id, item: try decrypt($0, key: key)) }
    }

    /// Thêm mới hoặc ghi đè một mục; trả về file mới.
    public static func upsert(_ file: VaultFile, id: String, item: VaultItem, key: SymmetricKey) throws -> VaultFile {
        var next = file
        next.items.removeAll { $0.id == id }
        next.items.append(try encrypt(item, id: id, key: key))
        next.updatedAt = nowISO()
        return next
    }

    public static func delete(_ file: VaultFile, id: String) -> VaultFile {
        var next = file
        next.items.removeAll { $0.id == id }
        next.updatedAt = nowISO()
        return next
    }

    /// Đổi master password: kiểm tra mật khẩu cũ, salt mới, bọc lại khoá vault. Các mục giữ nguyên.
    public static func changeMasterPassword(_ file: VaultFile, old: String, new: String) throws -> VaultFile {
        let vaultKey = try unlock(file, masterPassword: old)
        var kdf = file.kdf
        kdf.salt = Data(Crypto.randomBytes(16)).base64EncodedString()
        let masterKey = try Crypto.deriveMasterKey(password: new, params: kdf)
        let raw = vaultKey.withUnsafeBytes { Data($0) }
        var next = file
        next.kdf = kdf
        next.wrappedKey = try Crypto.seal(raw, key: masterKey, aad: wrapAAD).base64EncodedString()
        next.updatedAt = nowISO()
        return next
    }

    public static func newID() -> String { UUID().uuidString }
}

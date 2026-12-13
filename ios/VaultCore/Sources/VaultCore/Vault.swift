import CryptoKit
import Foundation

/// Giá trị JSON bất kỳ, để giữ nguyên các trường do bản mới hơn thêm vào.
public enum JSONValue: Codable, Equatable, Sendable {
    case null, bool(Bool), int(Int64), double(Double), string(String), array([JSONValue]), object([String: JSONValue])

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Int64.self) { self = .int(v) }
        else if let v = try? c.decode(Double.self) { self = .double(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let v): try c.encode(v)
        case .int(let v): try c.encode(v)
        case .double(let v): try c.encode(v)
        case .string(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        }
    }
}

public enum ItemKind: String, Codable, CaseIterable, Sendable { case login, note, card, wifi }

/// Mật khẩu cũ của một mục, mới nhất trước.
public struct PasswordHistoryEntry: Codable, Equatable, Sendable {
    public var password: String
    public var changedAt: String
    public init(password: String, changedAt: String) { self.password = password; self.changedAt = changedAt }
}

/// Thẻ thanh toán. expiry dạng "MM/YY".
public struct CardInfo: Codable, Equatable, Sendable {
    public var holder = "", number = "", expiry = "", cvv = ""
    public init(holder: String = "", number: String = "", expiry: String = "", cvv: String = "") {
        self.holder = holder; self.number = number; self.expiry = expiry; self.cvv = cvv
    }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        holder = (try? c.decode(String.self, forKey: .holder)) ?? ""
        number = (try? c.decode(String.self, forKey: .number)) ?? ""
        expiry = (try? c.decode(String.self, forKey: .expiry)) ?? ""
        cvv = (try? c.decode(String.self, forKey: .cvv)) ?? ""
    }
}

public struct WifiInfo: Codable, Equatable, Sendable {
    public var ssid = "", security = ""
    public init(ssid: String = "", security: String = "") { self.ssid = ssid; self.security = security }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        ssid = (try? c.decode(String.self, forKey: .ssid)) ?? ""
        security = (try? c.decode(String.self, forKey: .security)) ?? ""
    }
}

/// Một mục trong kho (đã giải mã). Cùng định dạng JSON với bản Chrome (xem docs/DINH-DANG-VAULT.md).
public struct VaultItem: Codable, Equatable, Sendable {
    public static let historyLimit = 5

    public var type: ItemKind = .login
    public var title: String
    public var username: String
    public var password: String
    public var urls: [String]
    public var notes: String
    public var createdAt: String
    public var updatedAt: String
    /// Khoá 2FA: URI otpauth:// hoặc chuỗi base32. Rỗng = không có.
    public var totp = ""
    public var history: [PasswordHistoryEntry] = []
    public var card: CardInfo?
    public var wifi: WifiInfo?
    /// Trường do bản mới hơn thêm mà bản này chưa biết: giữ nguyên khi lưu để không làm mất dữ liệu.
    public var extra: [String: JSONValue] = [:]

    public init(type: ItemKind = .login, title: String = "", username: String = "", password: String = "", urls: [String] = [],
                notes: String = "", createdAt: String = Vault.nowISO(), updatedAt: String = Vault.nowISO(),
                totp: String = "", history: [PasswordHistoryEntry] = [], card: CardInfo? = nil, wifi: WifiInfo? = nil) {
        self.type = type; self.title = title; self.username = username; self.password = password
        self.urls = urls; self.notes = notes; self.createdAt = createdAt; self.updatedAt = updatedAt
        self.totp = totp; self.history = history; self.card = card; self.wifi = wifi
    }

    struct Key: CodingKey {
        var stringValue: String
        var intValue: Int? { nil }
        init(_ s: String) { stringValue = s }
        init?(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { nil }
    }
    static let known: Set<String> = ["type", "title", "username", "password", "urls", "notes", "createdAt", "updatedAt",
                                     "totp", "history", "card", "wifi"]

    // Đọc mềm dẻo: trường thiếu thì để trống; trường lạ giữ trong `extra`. Giống bản Chrome.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Key.self)
        func str(_ k: String) -> String { (try? c.decode(String.self, forKey: Key(k))) ?? "" }
        title = str("title"); username = str("username"); password = str("password"); notes = str("notes")
        createdAt = str("createdAt"); updatedAt = str("updatedAt"); totp = str("totp")
        urls = (try? c.decode([String].self, forKey: Key("urls"))) ?? []
        history = (try? c.decode([PasswordHistoryEntry].self, forKey: Key("history"))) ?? []
        card = try? c.decode(CardInfo.self, forKey: Key("card"))
        wifi = try? c.decode(WifiInfo.self, forKey: Key("wifi"))
        let rawType = str("type")
        if rawType.isEmpty { type = .login }
        else if let k = ItemKind(rawValue: rawType) { type = k }
        else { type = .login; extra["type"] = .string(rawType) } // loại mới chưa biết: giữ nguyên
        for k in c.allKeys where !Self.known.contains(k.stringValue) {
            extra[k.stringValue] = (try? c.decode(JSONValue.self, forKey: k)) ?? .null
        }
    }

    /// Ghi ra: trường tuỳ chọn rỗng thì bỏ, nên mục đăng nhập trông y như bản cũ.
    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Key.self)
        for (k, v) in extra { try c.encode(v, forKey: Key(k)) }
        if type != .login { try c.encode(type.rawValue, forKey: Key("type")) }
        try c.encode(title, forKey: Key("title"))
        try c.encode(username, forKey: Key("username"))
        try c.encode(password, forKey: Key("password"))
        try c.encode(urls, forKey: Key("urls"))
        try c.encode(notes, forKey: Key("notes"))
        try c.encode(createdAt, forKey: Key("createdAt"))
        try c.encode(updatedAt, forKey: Key("updatedAt"))
        if !totp.isEmpty { try c.encode(totp, forKey: Key("totp")) }
        if !history.isEmpty { try c.encode(history, forKey: Key("history")) }
        if let card { try c.encode(card, forKey: Key("card")) }
        if let wifi { try c.encode(wifi, forKey: Key("wifi")) }
    }

    /// Chuỗi so sánh nội dung (bỏ qua thời gian), thứ tự khoá cố định.
    public var contentKey: String {
        var copy = self
        copy.createdAt = ""; copy.updatedAt = ""
        let enc = JSONEncoder()
        enc.outputFormatting = [.sortedKeys]
        return (try? String(decoding: enc.encode(copy), as: UTF8.self)) ?? ""
    }

    /// Lần đổi mật khẩu gần nhất.
    public var passwordChangedAt: String { history.first?.changedAt ?? (createdAt.isEmpty ? updatedAt : createdAt) }

    /// Khi sửa mục: nếu mật khẩu đổi thì đưa mật khẩu cũ vào lịch sử (giữ tối đa historyLimit).
    public static func withPasswordHistory(before: VaultItem?, after: VaultItem, now: String = Vault.nowISO()) -> VaultItem {
        guard let before, !before.password.isEmpty, before.password != after.password else { return after }
        var seen = Set<String>()
        var out = after
        let base = after.history.isEmpty ? before.history : after.history
        out.history = ([PasswordHistoryEntry(password: before.password, changedAt: now)] + base)
            .filter { $0.password != after.password && seen.insert($0.password).inserted }
            .prefix(historyLimit).map { $0 }
        return out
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

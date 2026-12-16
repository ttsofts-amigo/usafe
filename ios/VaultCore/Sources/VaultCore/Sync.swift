import CryptoKit
import Foundation

// Đồng bộ kho qua máy chủ uSafe (thư mục server/). Cùng cách làm với extension Chrome
// (chrome-extension/src/core/sync.ts) và mô tả ở docs/DONG-BO.md.
// Máy chủ chỉ nhận bản mã; mọi việc gộp làm trên máy, sau khi giải mã.

// MARK: - Trạng thái

public struct SyncConfig: Codable, Equatable, Sendable {
    public var server: String
    public var account: String
    public var token: String
    public var device: String
}

/// Bản mã của một mục ở lần đồng bộ gần nhất (data = nil nghĩa là đã xoá).
public struct SyncedRecord: Codable, Equatable, Sendable {
    public var rev: Int
    public var data: String?
}

public struct SyncState: Codable, Equatable, Sendable {
    public var config: SyncConfig?
    public var lastSeq: Int
    public var synced: [String: SyncedRecord]
    public var lastSyncAt: String?
    public var lastError: String?
    public var needsLogin: Bool

    public init(config: SyncConfig? = nil) {
        self.config = config; lastSeq = 0; synced = [:]; lastSyncAt = nil; lastError = nil; needsLogin = false
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        config = try c.decodeIfPresent(SyncConfig.self, forKey: .config)
        lastSeq = try c.decodeIfPresent(Int.self, forKey: .lastSeq) ?? 0
        synced = try c.decodeIfPresent([String: SyncedRecord].self, forKey: .synced) ?? [:]
        lastSyncAt = try c.decodeIfPresent(String.self, forKey: .lastSyncAt)
        lastError = try c.decodeIfPresent(String.self, forKey: .lastError)
        needsLogin = try c.decodeIfPresent(Bool.self, forKey: .needsLogin) ?? false
    }
}

public enum SyncError: LocalizedError, Equatable {
    case message(String)
    /// Máy chủ không nhận phiên đăng nhập nữa (đổi mật khẩu ở máy khác, bị đăng xuất…).
    case needsLogin(String)
    /// Tên tài khoản (email) đã có người dùng: đăng nhập thay vì tạo mới.
    case accountTaken(String)
    /// Sai tên tài khoản hoặc mật khẩu khi đăng nhập.
    case wrongCredentials(String)
    /// Mật khẩu không mở được kho trên máy này (khi tạo tài khoản từ kho).
    case wrongLocalPassword

    public var errorDescription: String? {
        switch self {
        case .message(let m), .needsLogin(let m), .accountTaken(let m), .wrongCredentials(let m): return m
        case .wrongLocalPassword: return String(localized: "Sai master password.", bundle: .module)
        }
    }
}

/// Máy chủ đồng bộ dùng chung của uSafe. Người tự dựng máy chủ vẫn nhập được địa chỉ khác.
public enum SyncDefaults {
    public static let server = "https://usafe-sync.ttsofts.workers.dev"

    /// Đọc liên kết kết nối từ mã QR: usafe://connect?server=…&account=…
    public static func parseConnectLink(_ url: URL) -> (server: String, account: String)? {
        guard url.scheme?.lowercased() == "usafe", url.host?.lowercased() == "connect",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems else { return nil }
        let server = items.first { $0.name == "server" }?.value ?? ""
        let account = items.first { $0.name == "account" }?.value ?? ""
        guard !account.isEmpty, account.count <= 64, (try? SyncAPI.normalize(server.isEmpty ? Self.server : server)) != nil else { return nil }
        return (server.isEmpty ? Self.server : server, account)
    }
}

// MARK: - Dữ liệu trao đổi với máy chủ

public struct RemoteItem: Codable, Equatable, Sendable {
    public var id: String
    public var data: String?
    public var deleted: Bool
    public var rev: Int
    public init(id: String, data: String?, deleted: Bool, rev: Int) { self.id = id; self.data = data; self.deleted = deleted; self.rev = rev }
}

public struct Change: Codable, Equatable, Sendable {
    public var id: String
    public var data: String?
    public var baseRev: Int

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(data, forKey: .data) // ghi null rõ ràng khi xoá
        try c.encode(baseRev, forKey: .baseRev)
    }
}

public struct AccountHeader: Codable, Sendable {
    public var token: String
    public var kdf: KdfParams
    public var wrappedKey: String
    public var keyVersion: Int
}

public struct DeviceInfo: Codable, Identifiable, Sendable {
    public var device: String
    public var createdAt: String
    public var lastUsed: String
    public var current: Bool
    public var id: String { device + createdAt }
}

public struct AccountInfo: Codable, Sendable {
    public var account: String
    public var items: Int
    public var devices: [DeviceInfo]
}

struct PullResponse: Codable { var seq: Int; var more: Bool; var keyVersion: Int; var items: [RemoteItem] }
struct CurrentItem: Codable { var data: String?; var deleted: Bool; var rev: Int }
struct PushResult: Codable { var id: String; var ok: Bool; var rev: Int?; var current: CurrentItem? }
struct PushResponse: Codable { var seq: Int; var results: [PushResult] }
struct ErrorResponse: Codable { var error: String }
struct Empty: Codable {}

// MARK: - Gọi máy chủ

public struct SyncAPI: Sendable {
    public let server: String
    public var token: String?
    let session: URLSession

    public init(server: String, token: String? = nil, session: URLSession = .shared) {
        self.server = server; self.token = token; self.session = session
    }

    /// Địa chỉ máy chủ phải là https (http chỉ chấp nhận với localhost, để thử).
    public static func normalize(_ input: String) throws -> String {
        guard var c = URLComponents(string: input.trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = c.scheme?.lowercased(), let host = c.host?.lowercased(), !host.isEmpty,
              c.user == nil, c.password == nil, c.query == nil, c.fragment == nil
        else { throw SyncError.message(String(localized: "Địa chỉ máy chủ không hợp lệ.", bundle: .module)) }
        let local = host == "localhost" || host == "127.0.0.1"
        guard scheme == "https" || (scheme == "http" && local) else {
            throw SyncError.message(String(localized: "Máy chủ phải dùng https:// (http chỉ dùng được với localhost).", bundle: .module))
        }
        while c.path.hasSuffix("/") { c.path.removeLast() }
        guard let s = c.string else { throw SyncError.message(String(localized: "Địa chỉ máy chủ không hợp lệ.", bundle: .module)) }
        return s
    }

    func call<B: Encodable, T: Decodable>(_ method: String, _ path: String, _ body: B?) async throws -> T {
        guard let url = URL(string: server + path) else { throw SyncError.message(String(localized: "Địa chỉ máy chủ không hợp lệ.", bundle: .module)) }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpShouldHandleCookies = false
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body { req.httpBody = try JSONEncoder().encode(body) }
        let result: (Data, URLResponse)
        do {
            result = try await session.data(for: req)
        } catch {
            throw SyncError.message(String(localized: "Không kết nối được máy chủ đồng bộ.", bundle: .module))
        }
        let (data, response) = result
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let message = (try? JSONDecoder().decode(ErrorResponse.self, from: data))?.error
        if status == 401 && token != nil { throw SyncError.needsLogin(message ?? String(localized: "Cần đăng nhập lại.", bundle: .module)) }
        if status == 401 { throw SyncError.wrongCredentials(message ?? String(localized: "Máy chủ trả lỗi \(status).", bundle: .module)) }
        if status == 409 { throw SyncError.accountTaken(message ?? String(localized: "Máy chủ trả lỗi \(status).", bundle: .module)) }
        guard (200..<300).contains(status) else { throw SyncError.message(message ?? String(localized: "Máy chủ trả lỗi \(status).", bundle: .module)) }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw SyncError.message(String(localized: "Máy chủ gửi dữ liệu không hợp lệ.", bundle: .module))
        }
    }

    struct PreloginResponse: Codable { var kdf: KdfParams }
    struct AccountBody: Codable { var account: String }
    struct RegisterBody: Codable { var account: String; var kdf: KdfParams; var wrappedKey: String; var authKey: String; var device: String; var signupCode: String? }
    struct LoginBody: Codable { var account: String; var authKey: String; var device: String }
    struct PushBody: Codable { var changes: [Change] }
    struct DeleteBody: Codable { var authKey: String }
    struct PasswordBody: Codable { var authKey: String; var newAuthKey: String; var kdf: KdfParams; var wrappedKey: String; var device: String }

    func prelogin(_ account: String) async throws -> KdfParams {
        let r: PreloginResponse = try await call("POST", "/v1/prelogin", AccountBody(account: account))
        return r.kdf
    }
    func register(_ b: RegisterBody) async throws -> AccountHeader { try await call("POST", "/v1/register", b) }
    func login(_ b: LoginBody) async throws -> AccountHeader { try await call("POST", "/v1/login", b) }
    func pull(since: Int) async throws -> PullResponse { try await call("GET", "/v1/sync?since=\(since)", Empty?.none) }
    func push(_ changes: [Change]) async throws -> PushResponse { try await call("POST", "/v1/push", PushBody(changes: changes)) }
    func changePassword(_ b: PasswordBody) async throws -> AccountHeader { try await call("POST", "/v1/account/password", b) }
    public func account() async throws -> AccountInfo { try await call("GET", "/v1/account", Empty?.none) }
    public func logoutOthers() async throws { let _: Empty = try await call("POST", "/v1/account/logout-others", Empty()) }
    public func logout() async throws { let _: Empty = try await call("POST", "/v1/logout", Empty()) }
    func deleteAccount(authKey: String) async throws { let _: Empty = try await call("POST", "/v1/account/delete", DeleteBody(authKey: authKey)) }
}

// MARK: - Nơi lưu kho và trạng thái đồng bộ

/// Đọc - sửa - ghi kho và trạng thái đồng bộ trong một bước, không xen với lần ghi khác.
/// App cài đặt bằng một actor ghi file trong App Group (Shared/SyncFileStore.swift).
public protocol SyncStore: Sendable {
    func transact<T: Sendable>(_ body: @Sendable (inout VaultFile?, inout SyncState) throws -> T) async throws -> T
}

public struct SyncSummary: Sendable {
    public var pulled = 0
    public var pushed = 0
    public var conflicts = 0
    public var changed = false
}

// MARK: - Logic đồng bộ

public enum Sync {
    static let authInfo = Data("usafe:v1:auth".utf8)

    /// Khoá đăng nhập = HKDF-SHA256(khoá chính, salt rỗng, info "usafe:v1:auth"). Máy chủ chỉ thấy khoá này.
    public static func authKey(masterKey: SymmetricKey) -> String {
        let k = HKDF<SHA256>.deriveKey(inputKeyMaterial: masterKey, salt: Data(), info: authInfo, outputByteCount: 32)
        return k.withUnsafeBytes { Data($0) }.base64EncodedString()
    }

    public static func same(_ a: SymmetricKey, _ b: SymmetricKey) -> Bool {
        a.withUnsafeBytes { x in b.withUnsafeBytes { y in Data(x) == Data(y) } }
    }

    /// Tạo tài khoản từ kho đang có trên máy. Master password của kho thành mật khẩu tài khoản.
    public static func createAccount(api: SyncAPI, file: VaultFile, password: String, account: String,
                                     device: String, signupCode: String?) async throws -> SyncState {
        let master = try Crypto.deriveMasterKey(password: password, params: file.kdf)
        do { _ = try Vault.unwrap(file.wrappedKey, masterKey: master) } catch { throw SyncError.wrongLocalPassword }
        let header = try await api.register(.init(account: account, kdf: file.kdf, wrappedKey: file.wrappedKey,
                                                  authKey: authKey(masterKey: master), device: device,
                                                  signupCode: (signupCode?.isEmpty ?? true) ? nil : signupCode))
        return SyncState(config: SyncConfig(server: api.server, account: normalizeAccount(account), token: header.token, device: device))
    }

    /// Đăng nhập tài khoản đã có. Nếu máy đã có kho riêng, các mục được mã hoá lại bằng khoá của tài khoản để gộp lên.
    /// Từ đó kho trên máy mở bằng master password của tài khoản.
    public static func login(api: SyncAPI, password: String, account: String, device: String,
                             local: (file: VaultFile, key: SymmetricKey)?) async throws -> (VaultFile, SymmetricKey, SyncState) {
        let kdf = try await api.prelogin(account)
        try kdf.validate()
        let master = try Crypto.deriveMasterKey(password: password, params: kdf)
        let header = try await api.login(.init(account: account, authKey: authKey(masterKey: master), device: device))
        try header.kdf.validate()
        let key = try Vault.unwrap(header.wrappedKey, masterKey: master)
        var items: [EncryptedItem] = []
        if let local {
            if same(local.key, key) {
                items = local.file.items
            } else {
                for e in local.file.items { items.append(try Vault.encrypt(try Vault.decrypt(e, key: local.key), id: e.id, key: key)) }
            }
        }
        let file = VaultFile(format: "pmvault", version: 1, kdf: header.kdf, wrappedKey: header.wrappedKey, items: items, updatedAt: Vault.nowISO())
        let state = SyncState(config: SyncConfig(server: api.server, account: normalizeAccount(account), token: header.token, device: device))
        return (file, key, state)
    }

    /// Đổi master password khi đang đồng bộ: đổi trên máy chủ trước, rồi mới đổi trên máy.
    public static func changePassword(api: SyncAPI, file: VaultFile, state: SyncState, old: String, new: String) async throws -> (VaultFile, SyncState) {
        guard let cfg = state.config else { throw SyncError.message(String(localized: "Chưa kết nối đồng bộ.", bundle: .module)) }
        let oldMaster = try Crypto.deriveMasterKey(password: old, params: file.kdf)
        let key: SymmetricKey
        do { key = try Vault.unwrap(file.wrappedKey, masterKey: oldMaster) } catch { throw SyncError.message(String(localized: "Sai mật khẩu hiện tại.", bundle: .module)) }
        var kdf = file.kdf
        kdf.salt = Data(Crypto.randomBytes(16)).base64EncodedString()
        let newMaster = try Crypto.deriveMasterKey(password: new, params: kdf)
        let wrapped = try Vault.wrap(key, masterKey: newMaster)
        let header = try await api.changePassword(.init(authKey: authKey(masterKey: oldMaster), newAuthKey: authKey(masterKey: newMaster),
                                                        kdf: kdf, wrappedKey: wrapped, device: cfg.device))
        var next = file
        next.kdf = kdf
        next.wrappedKey = wrapped
        next.updatedAt = Vault.nowISO()
        var st = state
        st.config?.token = header.token
        st.needsLogin = false
        return (next, st)
    }

    /// Xoá hẳn tài khoản và mọi dữ liệu trên máy chủ. Kho trên máy không bị đụng tới.
    /// Cần master password của tài khoản (cũng là của kho, vì kho đang đồng bộ với tài khoản này).
    public static func deleteAccount(api: SyncAPI, file: VaultFile, password: String) async throws {
        let master = try Crypto.deriveMasterKey(password: password, params: file.kdf)
        do { _ = try Vault.unwrap(file.wrappedKey, masterKey: master) } catch {
            throw SyncError.message(String(localized: "Sai master password.", bundle: .module))
        }
        try await api.deleteAccount(authKey: authKey(masterKey: master))
    }

    static func normalizeAccount(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }

    static func sameContent(_ a: VaultItem, _ b: VaultItem) -> Bool {
        a.contentKey == b.contentKey
    }

    /// Gộp các mục tải từ máy chủ vào kho trên máy (xem docs/DONG-BO.md, mục "Đồng bộ và gộp").
    public static func merge(_ file: VaultFile, key: SymmetricKey, state: SyncState, remote: [RemoteItem]) throws
        -> (file: VaultFile, state: SyncState, changed: Bool, conflicts: Int) {
        var order = file.items.map(\.id)
        var items = Dictionary(uniqueKeysWithValues: file.items.map { ($0.id, $0.data) })
        var st = state
        var changed = false
        var conflicts = 0

        func set(_ id: String, _ data: String?) {
            if items[id] == data { return }
            if let data {
                if items[id] == nil { order.append(id) }
                items[id] = data
            } else {
                items[id] = nil
                order.removeAll { $0 == id }
            }
            changed = true
        }

        for r in remote {
            guard Vault.isValidID(r.id) else { throw SyncError.message(String(localized: "Máy chủ gửi dữ liệu không hợp lệ.", bundle: .module)) }
            let remoteData = r.deleted ? nil : r.data
            var remoteItem: VaultItem?
            if let remoteData {
                do { remoteItem = try Vault.decrypt(EncryptedItem(id: r.id, data: remoteData), key: key) } catch {
                    throw SyncError.message(String(localized: "Dữ liệu trên máy chủ không mở được bằng khoá kho này. Đã dừng đồng bộ để giữ an toàn cho kho.", bundle: .module))
                }
            }
            let localData = items[r.id]
            let baseData = st.synced[r.id]?.data
            st.synced[r.id] = SyncedRecord(rev: r.rev, data: remoteData)

            if localData == baseData || localData == remoteData { set(r.id, remoteData); continue }
            if remoteData == baseData { continue } // máy chủ trả lại đúng bản đã có: giữ bản mới sửa trên máy
            guard let remoteItem else { continue } // máy chủ xoá, máy này sửa: giữ bản sửa
            guard let localData else { set(r.id, remoteData); continue } // máy này xoá, máy khác sửa: lấy bản sửa
            let localItem = try Vault.decrypt(EncryptedItem(id: r.id, data: localData), key: key)
            if sameContent(localItem, remoteItem) { set(r.id, remoteData); continue }
            conflicts += 1
            let localWins = localItem.updatedAt > remoteItem.updatedAt
            var loser = localWins ? remoteItem : localItem
            if !localWins { set(r.id, remoteData) }
            let day = String(Vault.nowISO().prefix(10))
            let base = loser.title.isEmpty ? (loser.urls.first ?? String(localized: "Mục", bundle: .module)) : loser.title
            loser.title = String(localized: "\(base) (bản xung đột \(day))", bundle: .module)
            loser.createdAt = Vault.nowISO()
            let copy = try Vault.encrypt(loser, id: Vault.newID(), key: key)
            set(copy.id, copy.data)
        }

        var next = file
        if changed {
            next.items = order.compactMap { id in items[id].map { EncryptedItem(id: id, data: $0) } }
            next.updatedAt = Vault.nowISO()
        }
        return (next, st, changed, conflicts)
    }

    /// Thay đổi trên máy chưa gửi lên: so kho hiện tại với bản đã đồng bộ lần trước.
    public static func pending(_ file: VaultFile, state: SyncState) -> [Change] {
        var out: [Change] = []
        var local = Set<String>()
        for e in file.items {
            local.insert(e.id)
            let s = state.synced[e.id]
            if s == nil || s?.data != e.data { out.append(Change(id: e.id, data: e.data, baseRev: s?.rev ?? 0)) }
        }
        for (id, s) in state.synced where !local.contains(id) && s.data != nil {
            out.append(Change(id: id, data: nil, baseRev: s.rev))
        }
        return out
    }

    /// Một lượt đồng bộ: tải về, gộp, gửi lên, gộp phần bị từ chối, lặp tối đa 5 vòng.
    public static func run(store: SyncStore, key: SymmetricKey, session: URLSession = .shared) async throws -> SyncSummary {
        let cfg = try await store.transact { _, s in s.config }
        guard let cfg else { throw SyncError.message(String(localized: "Chưa kết nối đồng bộ.", bundle: .module)) }
        let api = SyncAPI(server: cfg.server, token: cfg.token, session: session)
        var summary = SyncSummary()

        func apply(_ remote: [RemoteItem], seq: Int?) async throws {
            let (changed, conflicts) = try await store.transact { file, state -> (Bool, Int) in
                guard let f = file, state.config?.token == cfg.token else {
                    throw SyncError.message(String(localized: "Kho hoặc tài khoản vừa thay đổi. Thử đồng bộ lại.", bundle: .module))
                }
                var m = try merge(f, key: key, state: state, remote: remote)
                if let seq { m.state.lastSeq = max(m.state.lastSeq, seq) }
                file = m.file
                state = m.state
                return (m.changed, m.conflicts)
            }
            summary.changed = summary.changed || changed
            summary.conflicts += conflicts
        }

        do {
            for _ in 0..<5 {
                while true {
                    let since = try await store.transact { _, s in s.lastSeq }
                    let res = try await api.pull(since: since)
                    summary.pulled += res.items.count
                    try await apply(res.items, seq: res.seq)
                    if !res.more { break }
                }
                let changes = try await store.transact { f, s in f.map { pending($0, state: s) } ?? [] }
                if changes.isEmpty { break }
                for start in stride(from: 0, to: changes.count, by: 500) {
                    let batch = Array(changes[start..<min(start + 500, changes.count)])
                    let before = try await store.transact { _, s in s.lastSeq }
                    let res = try await api.push(batch)
                    let rejected = try await store.transact { _, state -> [RemoteItem] in
                        var rejected: [RemoteItem] = []
                        for r in res.results {
                            guard let c = batch.first(where: { $0.id == r.id }) else { continue }
                            if r.ok, let rev = r.rev { state.synced[c.id] = SyncedRecord(rev: rev, data: c.data) }
                            else if let cur = r.current { rejected.append(RemoteItem(id: c.id, data: cur.data, deleted: cur.deleted, rev: cur.rev)) }
                        }
                        if res.seq == before + 1 && state.lastSeq == before { state.lastSeq = res.seq }
                        return rejected
                    }
                    summary.pushed += batch.count - rejected.count
                    if !rejected.isEmpty { try await apply(rejected, seq: nil) }
                }
            }
            try await store.transact { _, s in
                s.lastSyncAt = Vault.nowISO()
                s.lastError = nil
                s.needsLogin = false
            }
            return summary
        } catch {
            let message = error.localizedDescription
            var needsLogin = false
            if case SyncError.needsLogin = error { needsLogin = true }
            let flag = needsLogin
            _ = try? await store.transact { _, s in
                guard s.config?.token == cfg.token else { return }
                s.lastError = message
                if flag { s.needsLogin = true }
            }
            throw error
        }
    }
}

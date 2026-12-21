import AuthenticationServices
import CryptoKit
import Foundation
import Observation
import VaultCore

/// Trạng thái của app: chưa có kho, đang khoá, hay đang mở.
@MainActor
@Observable
final class AppModel {
    enum Screen { case loading, setup, locked, unlocked }

    var screen: Screen = .loading
    var entries: [Entry] = []
    var busy = false
    var errorMessage: String?

    private(set) var file: VaultFile?
    private var key: SymmetricKey?

    // Đồng bộ
    private(set) var syncState = SyncState()
    private(set) var syncing = false
    var syncNotice: String?
    private let store = SyncFileStore.shared
    var syncConnected: Bool { syncState.config != nil }
    /// Liên kết kết nối vừa mở từ mã QR (usafe://connect?…), chờ hiện màn hình kết nối.
    var pendingConnect: PendingConnect?

    static let minMasterLength = 10

    init() {
        if Demo.isOn { openDemo(); return }
        reload()
    }

    /// Kho minh hoạ trong bộ nhớ để chụp ảnh màn hình (xem Demo.swift).
    private func openDemo() {
        if Demo.is("locked") { screen = .locked; return }
        key = Demo.key
        entries = Demo.entries().sorted { $0.item.title.localizedStandardCompare($1.item.title) == .orderedAscending }
        screen = .unlocked
    }

    func reload() {
        do {
            file = try VaultStore.load()
            syncState = (try? SyncFileStore.loadState()) ?? SyncState()
            screen = file == nil ? .setup : .locked
        } catch {
            errorMessage = error.localizedDescription
            screen = .setup
        }
    }

    var biometricsEnabled: Bool { BiometricKeyStore.isEnabled }

    // MARK: Tạo, mở, khoá

    func create(password: String) async {
        await run {
            let (newFile, newKey) = try await Task.detached { try Vault.create(masterPassword: password) }.value
            try VaultStore.save(newFile)
            BiometricKeyStore.remove()
            self.file = newFile
            self.open(with: newKey, entries: [])
        }
    }

    func unlock(password: String) async {
        guard let file else { return }
        await run {
            let k = try await Task.detached { try Vault.unlock(file, masterPassword: password) }.value
            self.open(with: k, entries: try Vault.decryptAll(file, key: k))
        }
        Task { await syncNow() }
    }

    func unlockWithBiometrics() async {
        guard let file else { return }
        await run {
            let k = try await BiometricKeyStore.load(reason: String(localized: "Mở kho mật khẩu"))
            do {
                self.open(with: k, entries: try Vault.decryptAll(file, key: k))
            } catch {
                BiometricKeyStore.remove() // khoá cũ không còn đúng với kho này
                throw error
            }
        }
        Task { await syncNow() }
    }

    private func open(with k: SymmetricKey, entries list: [Entry]) {
        key = k
        entries = list.sorted { $0.item.title.localizedStandardCompare($1.item.title) == .orderedAscending }
        screen = .unlocked
        syncAutoFillSuggestions()
    }

    func lock() {
        key = nil
        entries = []
        if file != nil { screen = .locked }
    }

    // MARK: Sửa dữ liệu

    func save(id: String?, item: VaultItem) async -> Bool {
        guard let key else { return false }
        var it = item
        it.updatedAt = Vault.nowISO()
        let before = id.flatMap { id in entries.first { $0.id == id }?.item }
        it = VaultItem.withPasswordHistory(before: before, after: it, now: it.updatedAt)
        let itemID = id ?? Vault.newID()
        let finalItem = it
        let ok = await run { try await self.commit { try Vault.upsert($0, id: itemID, item: finalItem, key: key) } }
        if ok { Task { await syncNow() } }
        return ok
    }

    /// Thêm nhiều mục một lần (nhập CSV). Trả về số mục đã thêm, nil nếu lỗi.
    func importItems(_ items: [VaultItem]) async -> Int? {
        guard let key else { return nil }
        let incoming = CsvImport.newOnly(existing: entries.map(\.item), incoming: items).add
        guard !incoming.isEmpty else { return 0 }
        let ok = await run {
            try await self.commit { file in
                var next = file
                for it in incoming { next = try Vault.upsert(next, id: Vault.newID(), item: it, key: key) }
                return next
            }
        }
        if ok { Task { await syncNow() } }
        return ok ? incoming.count : nil
    }

    func delete(id: String) async {
        if await run({ try await self.commit { Vault.delete($0, id: id) } }) { Task { await syncNow() } }
    }

    /// Sửa kho qua SyncFileStore: luôn sửa trên bản mới nhất trong file, kể cả khi vừa đồng bộ xong.
    private func commit(_ op: @escaping @Sendable (VaultFile) throws -> VaultFile) async throws {
        guard let key else { return }
        let next = try await store.transact { f, _ -> VaultFile in
            guard let cur = f else { throw SyncError.message(String(localized: "Không tìm thấy kho trên máy.")) }
            let n = try op(cur)
            f = n
            return n
        }
        file = next
        open(with: key, entries: try Vault.decryptAll(next, key: key))
    }

    func setBiometrics(_ on: Bool) async {
        await run {
            if on, let key = self.key { try BiometricKeyStore.save(key) } else { BiometricKeyStore.remove() }
        }
    }

    /// Đổi master password. Khi đang đồng bộ thì đổi trên máy chủ trước, máy khác sẽ được hỏi đăng nhập lại.
    func changePassword(old: String, new: String) async -> Bool {
        guard let file else { return false }
        return await run {
            let next: VaultFile
            if let cfg = self.syncState.config {
                guard !self.syncState.needsLogin else {
                    throw SyncError.message(String(localized: "Đăng nhập lại đồng bộ trong Cài đặt trước khi đổi master password."))
                }
                let api = SyncAPI(server: cfg.server, token: cfg.token)
                let (changed, st) = try await Sync.changePassword(api: api, file: file, state: self.syncState, old: old, new: new)
                next = changed
                self.syncState = try await self.store.transact { f, s -> SyncState in
                    f?.kdf = changed.kdf
                    f?.wrappedKey = changed.wrappedKey
                    f?.updatedAt = changed.updatedAt
                    s.config?.token = st.config?.token ?? ""
                    s.needsLogin = false
                    s.lastError = nil
                    return s
                }
            } else {
                next = try await Task.detached { try Vault.changeMasterPassword(file, old: old, new: new) }.value
                try await self.store.transact { f, _ in
                    f?.kdf = next.kdf
                    f?.wrappedKey = next.wrappedKey
                    f?.updatedAt = next.updatedAt
                }
            }
            self.file = (try? VaultStore.load()) ?? next // khoá vault không đổi nên Face ID vẫn dùng được
        }
    }

    // MARK: Xuất / nhập

    func exportData() -> Data? {
        guard let file else { return nil }
        return try? Vault.encode(file)
    }

    /// Nhập file vault (ví dụ xuất từ extension Chrome). Thay toàn bộ kho hiện tại.
    func importVault(data: Data, password: String) async -> Bool {
        await run {
            guard !self.syncConnected else {
                throw SyncError.message(String(localized: "Đang bật đồng bộ nên không nhập được (sẽ ghi đè kho chung). Ngắt đồng bộ trước, hoặc thêm mục ở máy khác."))
            }
            let incoming = try Vault.parse(data)
            let k = try await Task.detached { try Vault.unlock(incoming, masterPassword: password) }.value
            let list = try Vault.decryptAll(incoming, key: k)
            try VaultStore.save(incoming)
            BiometricKeyStore.remove()
            self.file = incoming
            self.open(with: k, entries: list)
        }
    }

    func deleteVault() async {
        await run {
            if let cfg = self.syncState.config {
                try? await SyncAPI(server: cfg.server, token: cfg.token).logout() // chỉ đăng xuất máy này, dữ liệu trên máy chủ còn nguyên
            }
            try VaultStore.remove()
            try SyncFileStore.removeState()
            self.syncState = SyncState()
            BiometricKeyStore.remove()
            try? await ASCredentialIdentityStore.shared.removeAllCredentialIdentities()
            self.file = nil
            self.key = nil
            self.entries = []
            self.screen = .setup
        }
    }

    // MARK: Đồng bộ

    /// Một lượt đồng bộ. Chạy sau khi mở khoá, sau mỗi lần sửa, khi kéo danh sách xuống và khi mở lại app.
    func syncNow(showErrors: Bool = false) async {
        guard let key, syncState.config != nil, !syncState.needsLogin, !syncing else { return }
        syncing = true
        defer { syncing = false }
        do {
            let summary = try await Sync.run(store: store, key: key)
            if summary.conflicts > 0 {
                syncNotice = String(localized: "Có \(summary.conflicts) mục bị sửa ở hai nơi cùng lúc. Bản cũ hơn được giữ lại thành mục có chữ \"bản xung đột\".")
            }
        } catch {
            if showErrors { errorMessage = error.localizedDescription }
        }
        await refreshFromStore()
    }

    /// Đọc lại kho và trạng thái từ file sau khi đồng bộ.
    private func refreshFromStore() async {
        guard let pair = try? await store.transact({ f, s in (f, s) }) else { return }
        let (f, s) = pair
        syncState = s
        guard let f else { return }
        let changed = f != file
        file = f
        if changed, let key, screen == .unlocked, let list = try? Vault.decryptAll(f, key: key) {
            open(with: key, entries: list)
        }
    }

    private func device(_ name: String) -> String {
        let t = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? "iPhone" : String(t.prefix(60))
    }

    /// Bật đồng bộ bằng email + master password, kiểu "một nút":
    /// - iPhone chưa có kho: đăng nhập và tải kho về.
    /// - Có kho: tạo tài khoản từ kho này; email đã có tài khoản, hoặc mật khẩu là của tài khoản (khác kho này),
    ///   thì đăng nhập và gộp kho vào.
    func enableSync(server: String, account: String, password: String, deviceName: String, signupCode: String) async -> Bool {
        let srv = server.trimmingCharacters(in: .whitespaces).isEmpty ? SyncDefaults.server : server
        guard let file else { return await loginSync(server: srv, account: account, password: password, deviceName: deviceName) }
        busy = true
        errorMessage = nil
        do {
            let api = SyncAPI(server: try SyncAPI.normalize(srv))
            let st = try await Sync.createAccount(api: api, file: file, password: password, account: account,
                                                  device: device(deviceName), signupCode: signupCode)
            try await store.transact { _, s in s = st }
            syncState = st
            busy = false
            await syncNow(showErrors: true)
            return true
        } catch SyncError.accountTaken, SyncError.wrongLocalPassword {
            busy = false
            return await loginSync(server: srv, account: account, password: password, deviceName: deviceName)
        } catch {
            busy = false
            errorMessage = error.localizedDescription
            return false
        }
    }

    /// Màn hình đầu, "Tạo tài khoản": tạo kho, tạo tài khoản trên máy chủ mặc định và bật đồng bộ trong một bước.
    /// Kho chỉ được lưu khi tạo tài khoản thành công, để lỗi thì người dùng làm lại từ đầu.
    func createWithAccount(email: String, password: String) async -> Bool {
        let ok = await run {
            let (newFile, newKey) = try await Task.detached { try Vault.create(masterPassword: password) }.value
            let api = SyncAPI(server: try SyncAPI.normalize(SyncDefaults.server))
            let st: SyncState
            do {
                st = try await Sync.createAccount(api: api, file: newFile, password: password, account: email,
                                                  device: self.device("iPhone"), signupCode: nil)
            } catch SyncError.accountTaken {
                throw SyncError.message(String(localized: "Email này đã có tài khoản uSafe. Nếu là của bạn, chọn \"Đã có tài khoản\"."))
            }
            try await self.store.transact { f, s in
                f = newFile
                s = st
            }
            BiometricKeyStore.remove()
            self.file = newFile
            self.syncState = st
            self.open(with: newKey, entries: [])
        }
        if ok { await syncNow(showErrors: true) }
        return ok
    }

    /// Mở liên kết kết nối (quét mã QR hiện trong uSafe trên Chrome).
    func handle(url: URL) {
        guard let link = SyncDefaults.parseConnectLink(url) else { return }
        pendingConnect = PendingConnect(server: link.server, account: link.account)
    }

    /// Tạo tài khoản đồng bộ từ kho đang có trên iPhone.
    func createSyncAccount(server: String, account: String, password: String, deviceName: String, signupCode: String) async -> Bool {
        guard let file else { return false }
        let ok = await run {
            let api = SyncAPI(server: try SyncAPI.normalize(server))
            let st = try await Sync.createAccount(api: api, file: file, password: password, account: account,
                                                  device: self.device(deviceName), signupCode: signupCode)
            try await self.store.transact { _, s in s = st }
            self.syncState = st
        }
        if ok { await syncNow(showErrors: true) }
        return ok
    }

    /// Đăng nhập tài khoản đã có. Dùng cho iPhone mới (chưa có kho), cho iPhone đã có kho riêng (gộp lại),
    /// và để đăng nhập lại khi master password đã đổi ở máy khác.
    func loginSync(server: String, account: String, password: String, deviceName: String) async -> Bool {
        let local: (file: VaultFile, key: SymmetricKey)? = {
            if let file, let key { return (file, key) } else { return nil }
        }()
        let old = syncState
        let ok = await run {
            if self.file != nil && local == nil { throw SyncError.message(String(localized: "Mở khoá kho trên iPhone trước.")) }
            let api = SyncAPI(server: try SyncAPI.normalize(server))
            let (nf, nk, st) = try await Sync.login(api: api, password: password, account: account,
                                                    device: self.device(deviceName), local: local)
            let sameKey = local.map { Sync.same($0.key, nk) } ?? false
            var next = st
            if sameKey, let cfg = old.config, cfg.server == st.config?.server, cfg.account == st.config?.account {
                // Đăng nhập lại cùng tài khoản: giữ phần đã đồng bộ để khỏi tải lại và khỏi sinh bản xung đột.
                next = old
                next.config = st.config
                next.needsLogin = false
                next.lastError = nil
            }
            let saved = next
            try await self.store.transact { f, s in
                f = nf
                s = saved
            }
            if !sameKey { BiometricKeyStore.remove() } // khoá kho đã đổi sang khoá của tài khoản
            self.file = nf
            self.syncState = saved
            self.open(with: nk, entries: try Vault.decryptAll(nf, key: nk))
        }
        if ok { await syncNow(showErrors: true) }
        return ok
    }

    /// Ngắt đồng bộ trên iPhone này. Kho trên máy và dữ liệu trên máy chủ giữ nguyên.
    func disconnectSync() async {
        let cfg = syncState.config
        await run {
            if let cfg { try? await SyncAPI(server: cfg.server, token: cfg.token).logout() }
            try await self.store.transact { _, s in s = SyncState() }
            self.syncState = SyncState()
        }
    }

    /// Xoá tài khoản đồng bộ trên máy chủ (theo yêu cầu của App Store: tạo được tài khoản thì phải xoá được trong app).
    /// Kho trên iPhone vẫn giữ nguyên; máy khác sẽ được báo cần đăng nhập lại.
    func deleteSyncAccount(password: String) async -> Bool {
        guard let file, let cfg = syncState.config else { return false }
        return await run {
            try await Sync.deleteAccount(api: SyncAPI(server: cfg.server, token: cfg.token), file: file, password: password)
            try await self.store.transact { _, s in s = SyncState() }
            self.syncState = SyncState()
        }
    }

    func syncAccountInfo() async -> AccountInfo? {
        guard let cfg = syncState.config else { return nil }
        var info: AccountInfo?
        await run { info = try await SyncAPI(server: cfg.server, token: cfg.token).account() }
        return info
    }

    func logoutOtherDevices() async -> Bool {
        guard let cfg = syncState.config else { return false }
        return await run { try await SyncAPI(server: cfg.server, token: cfg.token).logoutOthers() }
    }

    // MARK: Gợi ý trên bàn phím

    /// Báo cho iOS tên đăng nhập + tên miền (không có mật khẩu) để hiện gợi ý trên bàn phím.
    private func syncAutoFillSuggestions() {
        let identities = entries.flatMap { e -> [ASPasswordCredentialIdentity] in
            guard e.item.type == .login, !e.item.username.isEmpty else { return [] }
            let hosts = Set(e.item.urls.compactMap(DomainMatch.host(of:)))
            return hosts.map {
                ASPasswordCredentialIdentity(serviceIdentifier: ASCredentialServiceIdentifier(identifier: $0, type: .domain),
                                             user: e.item.username, recordIdentifier: e.id)
            }
        }
        Task {
            let store = ASCredentialIdentityStore.shared
            guard await store.state().isEnabled else { return } // chưa bật trong Cài đặt thì thôi
            try? await store.replaceCredentialIdentities(identities)
        }
    }

    // MARK: Tiện ích

    @discardableResult
    private func run(_ work: @MainActor () async throws -> Void) async -> Bool {
        busy = true
        errorMessage = nil
        defer { busy = false }
        do {
            try await work()
            return true
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }
}

struct PendingConnect: Identifiable, Equatable {
    var id: String { "\(server)|\(account)" }
    let server: String
    let account: String
}

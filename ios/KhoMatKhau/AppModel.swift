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

    static let minMasterLength = 10

    init() { reload() }

    func reload() {
        do {
            file = try VaultStore.load()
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
    }

    func unlockWithBiometrics() async {
        guard let file else { return }
        await run {
            let k = try await BiometricKeyStore.load(reason: "Mở kho mật khẩu")
            do {
                self.open(with: k, entries: try Vault.decryptAll(file, key: k))
            } catch {
                BiometricKeyStore.remove() // khoá cũ không còn đúng với kho này
                throw error
            }
        }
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
        guard let file, let key else { return false }
        return await run {
            var it = item
            it.updatedAt = Vault.nowISO()
            let next = try Vault.upsert(file, id: id ?? Vault.newID(), item: it, key: key)
            try self.commit(next)
        }
    }

    func delete(id: String) async {
        guard let file else { return }
        await run { try self.commit(Vault.delete(file, id: id)) }
    }

    private func commit(_ next: VaultFile) throws {
        guard let key else { return }
        try VaultStore.save(next)
        file = next
        open(with: key, entries: try Vault.decryptAll(next, key: key))
    }

    func setBiometrics(_ on: Bool) async {
        await run {
            if on, let key = self.key { try BiometricKeyStore.save(key) } else { BiometricKeyStore.remove() }
        }
    }

    func changePassword(old: String, new: String) async -> Bool {
        guard let file else { return false }
        return await run {
            let next = try await Task.detached { try Vault.changeMasterPassword(file, old: old, new: new) }.value
            try VaultStore.save(next)
            self.file = next // khoá vault không đổi nên Face ID vẫn dùng được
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
            try VaultStore.remove()
            BiometricKeyStore.remove()
            ASCredentialIdentityStore.shared.removeAllCredentialIdentities(nil)
            self.file = nil
            self.key = nil
            self.entries = []
            self.screen = .setup
        }
    }

    // MARK: Gợi ý trên bàn phím

    /// Báo cho iOS tên đăng nhập + tên miền (không có mật khẩu) để hiện gợi ý trên bàn phím.
    private func syncAutoFillSuggestions() {
        let identities = entries.flatMap { e -> [ASPasswordCredentialIdentity] in
            guard !e.item.username.isEmpty else { return [] }
            let hosts = Set(e.item.urls.compactMap(DomainMatch.host(of:)))
            return hosts.map {
                ASPasswordCredentialIdentity(serviceIdentifier: ASCredentialServiceIdentifier(identifier: $0, type: .domain),
                                             user: e.item.username, recordIdentifier: e.id)
            }
        }
        ASCredentialIdentityStore.shared.getState { state in
            guard state.isEnabled else { return } // chưa bật trong Cài đặt thì thôi
            ASCredentialIdentityStore.shared.replaceCredentialIdentities(with: identities, completion: nil)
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

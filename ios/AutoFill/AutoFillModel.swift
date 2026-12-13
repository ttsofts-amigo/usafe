import CryptoKit
import Foundation
import Observation
import VaultCore

@MainActor
@Observable
final class AutoFillModel {
    enum Mode: Equatable { case pick, specific(String), configured }

    var mode: Mode = .pick
    var requestHosts: [String] = []
    var entries: [Entry]?
    var busy = false
    var errorMessage: String?

    var onPick: (Entry) -> Void = { _ in }
    var onCancel: () -> Void = {}
    var onNotFound: () -> Void = {}
    var onConfigured: () -> Void = {}

    private var file: VaultFile?

    var biometricsEnabled: Bool { BiometricKeyStore.isEnabled }

    /// Mục khớp tên miền đang hỏi.
    var suggested: [Entry] {
        (entries ?? []).filter { e in requestHosts.contains { DomainMatch.matches(requestHost: $0, savedURLs: e.item.urls) } }
    }

    func start() async {
        do {
            file = try VaultStore.load()
        } catch {
            errorMessage = error.localizedDescription
            return
        }
        if file == nil { errorMessage = String(localized: "Chưa có kho. Mở app uSafe để tạo kho trước."); return }
        if mode != .configured, biometricsEnabled { await unlockWithBiometrics() }
    }

    func unlockWithBiometrics() async {
        guard let file else { return }
        await run {
            let key = try await BiometricKeyStore.load(reason: String(localized: "Điền mật khẩu"))
            try self.opened(file: file, key: key)
        }
    }

    func unlock(password: String) async {
        guard let file else { return }
        await run {
            let key = try await Task.detached { try Vault.unlock(file, masterPassword: password) }.value
            try self.opened(file: file, key: key)
        }
    }

    private func opened(file: VaultFile, key: SymmetricKey) throws {
        let list = try Vault.decryptAll(file, key: key)
            .filter { $0.item.type == .login } // chỉ mục đăng nhập mới điền vào ô mật khẩu
            .sorted { $0.item.title.localizedStandardCompare($1.item.title) == .orderedAscending }
        if case .specific(let id) = mode {
            if let e = list.first(where: { $0.id == id }) { onPick(e) } else { onNotFound() }
            return
        }
        entries = list
    }

    private func run(_ work: @MainActor () async throws -> Void) async {
        busy = true
        errorMessage = nil
        defer { busy = false }
        do { try await work() } catch { errorMessage = error.localizedDescription }
    }
}

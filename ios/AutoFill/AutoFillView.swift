import SwiftUI
import VaultCore

struct AutoFillView: View {
    @Bindable var model: AutoFillModel
    @State private var password = ""
    @State private var query = ""

    var body: some View {
        NavigationStack {
            content
                .navigationTitle("uSafe")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    if model.mode != .configured {
                        ToolbarItem(placement: .cancellationAction) { Button(String(localized: "Huỷ")) { model.onCancel() } }
                    }
                }
        }
        .task { await model.start() }
    }

    @ViewBuilder private var content: some View {
        if model.mode == .configured {
            VStack(spacing: 16) {
                Image(systemName: "checkmark.circle.fill").font(.system(size: 56)).foregroundStyle(.green)
                Text(String(localized: "Đã bật uSafe cho Tự động điền.")).multilineTextAlignment(.center)
                Button(String(localized: "Xong")) { model.onConfigured() }.buttonStyle(.borderedProminent)
            }
            .padding()
        } else if let entries = model.entries {
            list(entries)
        } else {
            unlockForm
        }
    }

    private var unlockForm: some View {
        Form {
            Section {
                SecureField("Master password", text: $password)
                    .onSubmit { Task { await model.unlock(password: password) } }
                Button {
                    Task { await model.unlock(password: password) }
                } label: {
                    if model.busy { ProgressView() } else { Text(String(localized: "Mở khoá")).bold() }
                }
                .disabled(model.busy || password.isEmpty)
            }
            if let msg = model.errorMessage { Text(msg).foregroundStyle(.red).font(.callout) }
            if model.biometricsEnabled {
                Button(String(localized: "Mở bằng \(BiometricKeyStore.biometryName)")) { Task { await model.unlockWithBiometrics() } }
            }
        }
    }

    private func list(_ all: [Entry]) -> some View {
        let words = query.lowercased().split(separator: " ")
        let filtered = words.isEmpty ? all : all.filter { e in
            let hay = "\(e.item.title) \(e.item.username) \(e.item.urls.joined(separator: " "))".lowercased()
            return words.allSatisfy { hay.contains($0) }
        }
        return List {
            if query.isEmpty, !model.suggested.isEmpty {
                Section(model.requestHosts.first.map { String(localized: "Gợi ý cho \($0)") } ?? String(localized: "Gợi ý cho trang này")) {
                    ForEach(model.suggested) { row($0) }
                }
            }
            Section(String(localized: "Tất cả")) { ForEach(filtered) { row($0) } }
        }
        .searchable(text: $query, prompt: String(localized: "Tìm"))
    }

    private func row(_ e: Entry) -> some View {
        Button { model.onPick(e) } label: {
            VStack(alignment: .leading) {
                Text(e.item.title.isEmpty ? String(localized: "(không tên)") : e.item.title).foregroundStyle(.primary)
                HStack(spacing: 4) {
                    Text(e.item.username)
                    if TotpSpec.parse(e.item.totp) != nil { Image(systemName: "lock.rotation").accessibilityLabel(String(localized: "Có mã 2FA")) }
                }
                .font(.caption).foregroundStyle(.secondary)
            }
        }
    }
}

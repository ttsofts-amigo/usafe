import SwiftUI
import VaultCore

struct ItemDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let id: String
    @State private var reveal = false
    @State private var editing = false
    @State private var confirmDelete = false
    @State private var copied: String?

    private var entry: Entry? { model.entries.first { $0.id == id } }

    var body: some View {
        if let e = entry {
            List {
                fields(e.item)
                if e.item.type == .login, !e.item.urls.isEmpty {
                    Section(String(localized: "Trang web")) { ForEach(e.item.urls, id: \.self) { Text($0) } }
                }
                if !e.item.notes.isEmpty {
                    Section(e.item.type == .note ? String(localized: "Nội dung") : String(localized: "Ghi chú")) {
                        Text(e.item.notes).textSelection(.enabled)
                        if e.item.type == .note {
                            copyButton(String(localized: "Chép nội dung"), e.item.notes, label: String(localized: "nội dung"))
                        }
                    }
                }
                if !e.item.history.isEmpty { history(e.item.history) }
                Section {
                    Button(String(localized: "Xoá mục"), role: .destructive) { confirmDelete = true }
                }
                if let copied { Text(copied).foregroundStyle(.secondary).font(.caption) }
            }
            .navigationTitle(e.item.title)
            .toolbar { Button(String(localized: "Sửa")) { editing = true } }
            .sheet(isPresented: $editing) { ItemEditView(id: e.id, original: e.item) }
            .confirmationDialog(String(localized: "Xoá \"\(e.item.title)\"? Không lấy lại được."), isPresented: $confirmDelete, titleVisibility: .visible) {
                Button(String(localized: "Xoá"), role: .destructive) { Task { await model.delete(id: e.id); dismiss() } }
            }
        } else {
            ContentUnavailableView(String(localized: "Không còn mục này"), systemImage: "questionmark")
        }
    }

    private var dots: String { String(repeating: "•", count: 10) }

    @ViewBuilder private func fields(_ item: VaultItem) -> some View {
        switch item.type {
        case .login:
            Section {
                row(String(localized: "Tên đăng nhập"), item.username, secret: false)
                row(String(localized: "Mật khẩu"), reveal ? item.password : dots, secret: true, copyValue: item.password)
                Toggle(String(localized: "Hiện mật khẩu"), isOn: $reveal)
                if let spec = TotpSpec.parse(item.totp) {
                    TotpCodeView(spec: spec) { copy($0, label: String(localized: "mã 2FA")) }
                }
            }
        case .card:
            let c = item.card ?? CardInfo()
            Section {
                if !c.holder.isEmpty { row(String(localized: "Tên trên thẻ"), c.holder, secret: false) }
                row(String(localized: "Số thẻ"), reveal ? c.number : item.subtitle, secret: true, copyValue: c.number.filter(\.isNumber))
                if !c.expiry.isEmpty { row(String(localized: "Hết hạn (MM/YY)"), c.expiry, secret: false) }
                if !c.cvv.isEmpty { row("CVV", reveal ? c.cvv : "•••", secret: true, copyValue: c.cvv) }
                Toggle(String(localized: "Hiện số thẻ"), isOn: $reveal)
            }
        case .wifi:
            Section {
                row(String(localized: "Tên mạng (SSID)"), item.wifi?.ssid ?? "", secret: false)
                row(String(localized: "Mật khẩu"), reveal ? item.password : dots, secret: true, copyValue: item.password)
                if let sec = item.wifi?.security, !sec.isEmpty { LabeledContent(String(localized: "Bảo mật"), value: sec) }
                Toggle(String(localized: "Hiện mật khẩu"), isOn: $reveal)
            }
        case .note:
            EmptyView()
        }
    }

    private func history(_ list: [PasswordHistoryEntry]) -> some View {
        Section {
            DisclosureGroup(String(localized: "Mật khẩu cũ (\(list.count))")) {
                ForEach(Array(list.enumerated()), id: \.offset) { _, h in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(reveal ? h.password : dots).font(.body.monospaced()).textSelection(.enabled)
                            Text(String(localized: "Đổi ngày \(Self.shortDate(h.changedAt))")).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button { copy(h.password, label: String(localized: "mật khẩu cũ")) } label: { Image(systemName: "doc.on.doc") }
                            .buttonStyle(.borderless)
                    }
                }
            }
        }
    }

    static func shortDate(_ iso: String) -> String {
        guard let d = ISO8601DateFormatter().date(from: iso) else { return iso }
        return d.formatted(date: .abbreviated, time: .omitted)
    }

    private func copy(_ value: String, label: String) {
        Clipboard.copySecret(value)
        copied = String(localized: "Đã chép \(label), tự xoá sau 60 giây.")
    }

    private func copyButton(_ title: String, _ value: String, label: String) -> some View {
        Button(title) { copy(value, label: label) }
    }

    private func row(_ label: String, _ value: String, secret: Bool, copyValue: String? = nil) -> some View {
        HStack {
            VStack(alignment: .leading) {
                Text(label).font(.caption).foregroundStyle(.secondary)
                Text(value).font(secret ? .body.monospaced() : .body).textSelection(.enabled)
            }
            Spacer()
            Button {
                copy(copyValue ?? value, label: label.lowercased())
            } label: { Image(systemName: "doc.on.doc") }
            .buttonStyle(.borderless)
            .accessibilityLabel(String(localized: "Chép \(label.lowercased())"))
        }
    }
}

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
                Section {
                    row(String(localized: "Tên đăng nhập"), e.item.username, secret: false)
                    row(String(localized: "Mật khẩu"), reveal ? e.item.password : String(repeating: "•", count: 10), secret: true, copyValue: e.item.password)
                    Toggle(String(localized: "Hiện mật khẩu"), isOn: $reveal)
                }
                if !e.item.urls.isEmpty {
                    Section(String(localized: "Trang web")) { ForEach(e.item.urls, id: \.self) { Text($0) } }
                }
                if !e.item.notes.isEmpty {
                    Section(String(localized: "Ghi chú")) { Text(e.item.notes) }
                }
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

    private func row(_ label: String, _ value: String, secret: Bool, copyValue: String? = nil) -> some View {
        HStack {
            VStack(alignment: .leading) {
                Text(label).font(.caption).foregroundStyle(.secondary)
                Text(value).font(secret ? .body.monospaced() : .body).textSelection(.enabled)
            }
            Spacer()
            Button {
                Clipboard.copySecret(copyValue ?? value)
                copied = String(localized: "Đã chép \(label.lowercased()), tự xoá sau 60 giây.")
            } label: { Image(systemName: "doc.on.doc") }
            .buttonStyle(.borderless)
            .accessibilityLabel(String(localized: "Chép \(label.lowercased())"))
        }
    }
}

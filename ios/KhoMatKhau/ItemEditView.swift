import SwiftUI
import VaultCore

struct ItemEditView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let id: String?
    @State var item: VaultItem
    @State private var urlsText: String
    @State private var reveal = false
    @State private var showGenerator = false
    @State private var localError: String?

    init(id: String?, original: VaultItem) {
        self.id = id
        _item = State(initialValue: original)
        _urlsText = State(initialValue: original.urls.joined(separator: "\n"))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Tên (ví dụ: GitHub)", text: $item.title)
                    TextField("Tên đăng nhập", text: $item.username)
                        .textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
                    HStack {
                        Group {
                            if reveal { TextField("Mật khẩu", text: $item.password) } else { SecureField("Mật khẩu", text: $item.password) }
                        }
                        .font(.body.monospaced()).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button { reveal.toggle() } label: { Image(systemName: reveal ? "eye.slash" : "eye") }.buttonStyle(.borderless)
                        Button { showGenerator = true } label: { Image(systemName: "dice") }.buttonStyle(.borderless)
                            .accessibilityLabel("Tạo mật khẩu")
                    }
                }
                Section("Địa chỉ trang (mỗi dòng một địa chỉ)") {
                    TextField("github.com", text: $urlsText, axis: .vertical)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                }
                Section("Ghi chú") { TextField("", text: $item.notes, axis: .vertical).lineLimit(3...8) }
                ErrorText(message: localError ?? model.errorMessage)
            }
            .navigationTitle(id == nil ? "Thêm mục" : "Sửa mục")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Huỷ") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Lưu") { Task { await save() } }.disabled(model.busy) }
            }
            .sheet(isPresented: $showGenerator) {
                GeneratorView { item.password = $0; reveal = true }
            }
        }
    }

    private func save() async {
        localError = nil
        let urls = urlsText.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        if let bad = urls.first(where: { DomainMatch.host(of: $0) == nil }) { localError = "Địa chỉ không hợp lệ: \(bad)"; return }
        if item.title.trimmingCharacters(in: .whitespaces).isEmpty && urls.isEmpty { localError = "Cần có tên hoặc địa chỉ trang."; return }
        var it = item
        it.title = it.title.trimmingCharacters(in: .whitespaces)
        it.urls = urls
        if await model.save(id: id, item: it) { dismiss() }
    }
}

struct GeneratorView: View {
    @Environment(\.dismiss) private var dismiss
    let onUse: (String) -> Void
    @State private var options = GeneratorOptions()
    @State private var value = PasswordGenerator.generate() ?? ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(value.isEmpty ? "Chọn ít nhất một loại ký tự" : value).font(.title3.monospaced()).textSelection(.enabled)
                    Button("Tạo lại", action: regenerate)
                }
                Section {
                    Stepper("Độ dài: \(options.length)", value: $options.length, in: 8...64)
                    Toggle("Chữ thường a-z", isOn: $options.lower)
                    Toggle("Chữ hoa A-Z", isOn: $options.upper)
                    Toggle("Chữ số 0-9", isOn: $options.digits)
                    Toggle("Ký hiệu !@#", isOn: $options.symbols)
                    Toggle("Bỏ ký tự dễ nhầm (I, l, 1, O, 0)", isOn: $options.avoidAmbiguous)
                }
            }
            .onChange(of: options) { regenerate() }
            .navigationTitle("Tạo mật khẩu")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Huỷ") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Dùng") { onUse(value); dismiss() }.disabled(value.isEmpty)
                }
            }
        }
    }

    private func regenerate() { value = PasswordGenerator.generate(options) ?? "" }
}

import SwiftUI
import VaultCore

struct ItemEditView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let id: String?
    @State var item: VaultItem
    @State private var urlsText: String
    @State private var reveal = false
    @State private var showGenerator = Demo.is("generator")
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
                    TextField(String(localized: "Tên (ví dụ: GitHub)"), text: $item.title)
                    TextField(String(localized: "Tên đăng nhập"), text: $item.username)
                        .textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
                    HStack {
                        Group {
                            if reveal { TextField(String(localized: "Mật khẩu"), text: $item.password) } else { SecureField(String(localized: "Mật khẩu"), text: $item.password) }
                        }
                        .font(.body.monospaced()).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button { reveal.toggle() } label: { Image(systemName: reveal ? "eye.slash" : "eye") }.buttonStyle(.borderless)
                        Button { showGenerator = true } label: { Image(systemName: "dice") }.buttonStyle(.borderless)
                            .accessibilityLabel(String(localized: "Tạo mật khẩu"))
                    }
                }
                Section(String(localized: "Địa chỉ trang (mỗi dòng một địa chỉ)")) {
                    TextField("github.com", text: $urlsText, axis: .vertical)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                }
                Section(String(localized: "Ghi chú")) { TextField("", text: $item.notes, axis: .vertical).lineLimit(3...8) }
                ErrorText(message: localError ?? model.errorMessage)
            }
            .navigationTitle(id == nil ? String(localized: "Thêm mục") : String(localized: "Sửa mục"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(String(localized: "Huỷ")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(String(localized: "Lưu")) { Task { await save() } }.disabled(model.busy) }
            }
            .sheet(isPresented: $showGenerator) {
                GeneratorView { item.password = $0; reveal = true }
            }
        }
    }

    private func save() async {
        localError = nil
        let urls = urlsText.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        if let bad = urls.first(where: { DomainMatch.host(of: $0) == nil }) { localError = String(localized: "Địa chỉ không hợp lệ: \(bad)"); return }
        if item.title.trimmingCharacters(in: .whitespaces).isEmpty && urls.isEmpty { localError = String(localized: "Cần có tên hoặc địa chỉ trang."); return }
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
                    Text(value.isEmpty ? String(localized: "Chọn ít nhất một loại ký tự") : value).font(.title3.monospaced()).textSelection(.enabled)
                    Button(String(localized: "Tạo lại"), action: regenerate)
                }
                Section {
                    Stepper(String(localized: "Độ dài: \(options.length)"), value: $options.length, in: 8...64)
                    Toggle(String(localized: "Chữ thường a-z"), isOn: $options.lower)
                    Toggle(String(localized: "Chữ hoa A-Z"), isOn: $options.upper)
                    Toggle(String(localized: "Chữ số 0-9"), isOn: $options.digits)
                    Toggle(String(localized: "Ký hiệu !@#"), isOn: $options.symbols)
                    Toggle(String(localized: "Bỏ ký tự dễ nhầm (I, l, 1, O, 0)"), isOn: $options.avoidAmbiguous)
                }
            }
            .onChange(of: options) { regenerate() }
            .navigationTitle(String(localized: "Tạo mật khẩu"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(String(localized: "Huỷ")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(String(localized: "Dùng")) { onUse(value); dismiss() }.disabled(value.isEmpty)
                }
            }
        }
    }

    private func regenerate() { value = PasswordGenerator.generate(options) ?? "" }
}

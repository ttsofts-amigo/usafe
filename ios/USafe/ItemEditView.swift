import SwiftUI
import VaultCore

struct ItemEditView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let id: String?
    @State var item: VaultItem
    @State private var urlsText: String
    @State private var card: CardInfo
    @State private var wifi: WifiInfo
    @State private var reveal = false
    @State private var showGenerator = Demo.is("generator")
    @State private var localError: String?

    init(id: String?, original: VaultItem) {
        self.id = id
        _item = State(initialValue: original)
        _urlsText = State(initialValue: original.urls.joined(separator: "\n"))
        _card = State(initialValue: original.card ?? CardInfo())
        _wifi = State(initialValue: original.wifi ?? WifiInfo())
    }

    var body: some View {
        NavigationStack {
            Form {
                if id == nil {
                    Picker(String(localized: "Loại"), selection: $item.type) {
                        ForEach(ItemKind.allCases, id: \.self) { Label($0.label, systemImage: $0.symbol).tag($0) }
                    }
                }
                Section {
                    TextField(titlePlaceholder, text: $item.title)
                    switch item.type {
                    case .login:
                        TextField(String(localized: "Tên đăng nhập"), text: $item.username)
                            .textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
                        passwordField
                    case .wifi:
                        TextField(String(localized: "Tên mạng (SSID)"), text: $wifi.ssid)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                        passwordField
                        TextField(String(localized: "Bảo mật (ví dụ WPA2)"), text: $wifi.security)
                            .textInputAutocapitalization(.characters).autocorrectionDisabled()
                    case .card:
                        TextField(String(localized: "Tên trên thẻ"), text: $card.holder)
                            .textContentType(.name).textInputAutocapitalization(.characters).autocorrectionDisabled()
                        TextField(String(localized: "Số thẻ"), text: $card.number)
                            .textContentType(.creditCardNumber).keyboardType(.numberPad).font(.body.monospaced())
                        HStack {
                            TextField(String(localized: "Hết hạn (MM/YY)"), text: $card.expiry).keyboardType(.numbersAndPunctuation)
                            SecureField("CVV", text: $card.cvv).keyboardType(.numberPad)
                        }
                    case .note:
                        EmptyView()
                    }
                }
                if item.type == .login {
                    Section(String(localized: "Địa chỉ trang (mỗi dòng một địa chỉ)")) {
                        TextField("github.com", text: $urlsText, axis: .vertical)
                            .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    }
                    Section {
                        TextField(String(localized: "Khoá 2FA (otpauth:// hoặc mã base32)"), text: $item.totp, axis: .vertical)
                            .textInputAutocapitalization(.never).autocorrectionDisabled().font(.body.monospaced())
                    } header: {
                        Text(String(localized: "Mã 2FA"))
                    } footer: {
                        Text(String(localized: "Khi trang web cho bật xác thực hai lớp, chọn \"nhập khoá thủ công\" rồi dán khoá vào đây. uSafe sẽ tạo mã 6 số."))
                    }
                }
                Section(item.type == .note ? String(localized: "Nội dung") : String(localized: "Ghi chú")) {
                    TextField("", text: $item.notes, axis: .vertical).lineLimit(item.type == .note ? 6...20 : 3...8)
                }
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

    private var titlePlaceholder: String {
        switch item.type {
        case .login: String(localized: "Tên (ví dụ: GitHub)")
        case .note: String(localized: "Tiêu đề")
        case .card: String(localized: "Tên thẻ (ví dụ: Visa Vietcombank)")
        case .wifi: String(localized: "Tên (ví dụ: Wi-Fi nhà)")
        }
    }

    private var passwordField: some View {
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

    private func save() async {
        localError = nil
        var it = item
        it.title = it.title.trimmingCharacters(in: .whitespaces)
        it.totp = it.totp.trimmingCharacters(in: .whitespacesAndNewlines)
        switch it.type {
        case .login:
            let urls = urlsText.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            if let bad = urls.first(where: { DomainMatch.host(of: $0) == nil }) { localError = String(localized: "Địa chỉ không hợp lệ: \(bad)"); return }
            if it.title.isEmpty && urls.isEmpty { localError = String(localized: "Cần có tên hoặc địa chỉ trang."); return }
            if !it.totp.isEmpty && TotpSpec.parse(it.totp) == nil { localError = String(localized: "Khoá 2FA không hợp lệ."); return }
            it.urls = urls
            it.card = nil; it.wifi = nil
        case .card:
            var c = card
            c.number = c.number.filter { !$0.isWhitespace }
            if it.title.isEmpty && c.number.isEmpty { localError = String(localized: "Cần có tên hoặc số thẻ."); return }
            if it.title.isEmpty { it.title = String(localized: "Thẻ \(String(c.number.suffix(4)))") }
            it.card = c; it.wifi = nil; it.username = ""; it.password = ""; it.urls = []; it.totp = ""
        case .wifi:
            if it.title.isEmpty && wifi.ssid.isEmpty { localError = String(localized: "Cần có tên hoặc tên mạng."); return }
            if it.title.isEmpty { it.title = wifi.ssid }
            it.wifi = wifi; it.card = nil; it.username = ""; it.urls = []; it.totp = ""
        case .note:
            if it.title.isEmpty { localError = String(localized: "Cần có tiêu đề."); return }
            it.card = nil; it.wifi = nil; it.username = ""; it.password = ""; it.urls = []; it.totp = ""
        }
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

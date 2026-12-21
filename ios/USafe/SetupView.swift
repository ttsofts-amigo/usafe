import SwiftUI
import UniformTypeIdentifiers

/// Lần đầu mở app: ba lựa chọn — chỉ dùng trên máy, tạo tài khoản để đồng bộ, hoặc đăng nhập tài khoản đã có.
struct SetupView: View {
    @Environment(AppModel.self) private var model
    @State private var showImporter = false
    @State private var importData: Data?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    NavigationLink { NewVaultForm(withAccount: false) } label: {
                        ChoiceRow(icon: "iphone", title: String(localized: "Chỉ dùng trên máy này"),
                                  detail: String(localized: "Không cần tài khoản. Đặt master password là dùng được ngay."))
                    }
                    NavigationLink { NewVaultForm(withAccount: true) } label: {
                        ChoiceRow(icon: "icloud", title: String(localized: "Tạo tài khoản"),
                                  detail: String(localized: "Lưu trữ và đồng bộ trên Chrome, Edge, iPhone."))
                    }
                    NavigationLink { SignInForm() } label: {
                        ChoiceRow(icon: "key", title: String(localized: "Đã có tài khoản"),
                                  detail: String(localized: "Đăng nhập để lấy kho từ thiết bị khác."))
                    }
                } header: {
                    Text(String(localized: "Bạn muốn bắt đầu thế nào?"))
                }
                Section {
                    Button(String(localized: "Nhập từ file…")) { showImporter = true }
                }
            }
            .navigationTitle(String(localized: "Chào mừng đến với uSafe"))
            .fileImporter(isPresented: $showImporter, allowedContentTypes: [.json, .data]) { result in
                importData = readPicked(result)
            }
            .sheet(isPresented: Binding(get: { importData != nil }, set: { if !$0 { importData = nil } })) {
                ImportPasswordSheet(data: importData ?? Data())
            }
        }
    }
}

private struct ChoiceRow: View {
    let icon: String
    let title: String
    let detail: String
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: icon).font(.title2).foregroundStyle(.tint).frame(width: 30)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.headline)
                Text(detail).font(.subheadline).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 4)
    }
}

/// Tạo kho mới. withAccount: đồng thời tạo tài khoản và bật đồng bộ trong một bước.
private struct NewVaultForm: View {
    @Environment(AppModel.self) private var model
    let withAccount: Bool
    @State private var email = ""
    @State private var password = ""
    @State private var confirm = ""
    @State private var understood = false
    @State private var localError: String?

    var body: some View {
        Form {
            Section {
                Text(withAccount
                     ? String(localized: "Một tài khoản để dùng cùng kho trên Chrome, Edge và iPhone. Kho được mã hoá trên máy bằng master password; máy chủ không đọc được và không khôi phục được mật khẩu này. Nên dài ít nhất \(AppModel.minMasterLength) ký tự.")
                     : String(localized: "Master password dùng để mở khoá mọi thứ. Nên dài ít nhất \(AppModel.minMasterLength) ký tự, ví dụ một câu ngắn bạn nhớ được."))
                    .foregroundStyle(.secondary)
                if withAccount {
                    TextField(String(localized: "Email"), text: $email)
                        .keyboardType(.emailAddress).textContentType(.username)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                }
                SecureField("Master password", text: $password).textContentType(.newPassword)
                SecureField(String(localized: "Nhập lại"), text: $confirm).textContentType(.newPassword)
                Toggle(String(localized: "Tôi hiểu: quên master password thì không ai lấy lại được dữ liệu."), isOn: $understood)
            }
            ErrorText(message: localError ?? model.errorMessage)
            Section {
                Button {
                    Task { await create() }
                } label: {
                    if model.busy { ProgressView() } else { Text(withAccount ? String(localized: "Tạo tài khoản") : String(localized: "Tạo kho")).bold() }
                }
                .disabled(model.busy)
            }
        }
        .navigationTitle(withAccount ? String(localized: "Tạo tài khoản uSafe") : String(localized: "Tạo kho mật khẩu"))
        .onAppear { model.errorMessage = nil }
    }

    private func create() async {
        localError = nil
        let mail = email.trimmingCharacters(in: .whitespaces)
        if withAccount, mail.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#, options: .regularExpression) == nil {
            localError = String(localized: "Nhập email hợp lệ."); return
        }
        guard password.count >= AppModel.minMasterLength else {
            localError = String(localized: "Master password cần ít nhất \(AppModel.minMasterLength) ký tự."); return
        }
        guard password == confirm else { localError = String(localized: "Hai lần nhập không giống nhau."); return }
        guard understood else { localError = String(localized: "Bạn cần bật ô xác nhận ở trên."); return }
        if withAccount {
            _ = await model.createWithAccount(email: mail, password: password)
        } else {
            await model.create(password: password)
        }
    }
}

/// iPhone mới: đăng nhập tài khoản đã có để tải kho về.
private struct SignInForm: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        Form {
            Section {
                Text(String(localized: "Dùng tài khoản đồng bộ đã tạo ở máy khác (Chrome hoặc iPhone khác). Kho sẽ được tải về và mở bằng master password của tài khoản."))
                    .font(.callout).foregroundStyle(.secondary)
            }
            Section { SyncLoginForm(mode: .login) }
            ErrorText(message: model.errorMessage)
        }
        .navigationTitle(String(localized: "Đăng nhập tài khoản uSafe"))
        .onAppear { model.errorMessage = nil }
    }
}

/// Đọc file người dùng chọn từ app Tệp.
func readPicked(_ result: Result<URL, Error>) -> Data? {
    guard case .success(let url) = result else { return nil }
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    return try? Data(contentsOf: url)
}

/// Hỏi master password của file đang nhập.
struct ImportPasswordSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let data: Data
    @State private var password = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(String(localized: "Nhập sẽ thay toàn bộ kho trên iPhone bằng nội dung file.")).foregroundStyle(.secondary)
                    SecureField(String(localized: "Master password của file"), text: $password)
                }
                ErrorText(message: model.errorMessage)
                Button {
                    Task { if await model.importVault(data: data, password: password) { dismiss() } }
                } label: {
                    if model.busy { ProgressView() } else { Text(String(localized: "Nhập")).bold() }
                }
                .disabled(model.busy || password.isEmpty)
            }
            .navigationTitle(String(localized: "Nhập file vault"))
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(String(localized: "Huỷ")) { dismiss() } } }
        }
    }
}

import SwiftUI
import UniformTypeIdentifiers

/// Lần đầu mở app: tạo kho mới, hoặc nhập file vault đã xuất từ extension Chrome.
struct SetupView: View {
    @Environment(AppModel.self) private var model
    @State private var password = ""
    @State private var confirm = ""
    @State private var understood = false
    @State private var localError: String?
    @State private var showImporter = false
    @State private var importData: Data?
    @State private var syncLogin = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(String(localized: "Master password dùng để mở khoá mọi thứ. Nên dài ít nhất \(AppModel.minMasterLength) ký tự, ví dụ một câu ngắn bạn nhớ được."))
                        .foregroundStyle(.secondary)
                    SecureField("Master password", text: $password).textContentType(.newPassword)
                    SecureField(String(localized: "Nhập lại"), text: $confirm).textContentType(.newPassword)
                    Toggle(String(localized: "Tôi hiểu: quên master password thì không ai lấy lại được dữ liệu."), isOn: $understood)
                }
                ErrorText(message: localError ?? model.errorMessage)
                Section {
                    Button {
                        Task { await create() }
                    } label: {
                        if model.busy { ProgressView() } else { Text(String(localized: "Tạo kho")).bold() }
                    }
                    .disabled(model.busy)
                    Button(String(localized: "Nhập từ file…")) { showImporter = true }
                    Button(String(localized: "Đăng nhập tài khoản đồng bộ…")) { syncLogin = true }
                } footer: {
                    Text(String(localized: "Đã dùng uSafe đồng bộ ở máy khác? Chọn đăng nhập để tải kho về, không cần tạo kho mới."))
                }
            }
            .navigationTitle(String(localized: "Tạo kho mật khẩu"))
            .fileImporter(isPresented: $showImporter, allowedContentTypes: [.json, .data]) { result in
                importData = readPicked(result)
            }
            .sheet(isPresented: Binding(get: { importData != nil }, set: { if !$0 { importData = nil } })) {
                ImportPasswordSheet(data: importData ?? Data())
            }
            .sheet(isPresented: $syncLogin) { SyncLoginSheet() }
        }
    }

    private func create() async {
        localError = nil
        guard password.count >= AppModel.minMasterLength else {
            localError = String(localized: "Master password cần ít nhất \(AppModel.minMasterLength) ký tự."); return
        }
        guard password == confirm else { localError = String(localized: "Hai lần nhập không giống nhau."); return }
        guard understood else { localError = String(localized: "Bạn cần bật ô xác nhận ở trên."); return }
        await model.create(password: password)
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

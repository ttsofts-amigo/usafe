import SwiftUI
import UniformTypeIdentifiers

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var biometrics = false
    @State private var exporting = false
    @State private var importing = false
    @State private var importData: Data?
    @State private var importingCsv = false
    @State private var csvData: Data?
    @State private var confirmDelete = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle(String(localized: "Mở khoá bằng \(BiometricKeyStore.biometryName)"), isOn: $biometrics)
                        .disabled(!BiometricKeyStore.isAvailable)
                        .onChange(of: biometrics) { _, on in
                            guard on != model.biometricsEnabled else { return }
                            Task { await model.setBiometrics(on); biometrics = model.biometricsEnabled }
                        }
                } footer: {
                    Text(String(localized: "Khoá được giữ trong Keychain của máy này, chỉ lấy ra sau khi \(BiometricKeyStore.biometryName) thành công."))
                }

                Section {
                    NavigationLink {
                        SyncSettingsView()
                    } label: {
                        LabeledContent(String(localized: "Đồng bộ giữa các thiết bị"), value: model.syncConnected ? String(localized: "Đang bật") : String(localized: "Tắt"))
                    }
                }

                Section {
                    NavigationLink(String(localized: "Sức khoẻ mật khẩu")) { HealthView() }
                    Button(String(localized: "Nhập từ CSV…")) { importingCsv = true }
                } footer: {
                    Text(String(localized: "Nhập file CSV xuất từ LastPass, Chrome, Safari, Bitwarden, 1Password hoặc Firefox. Mục đã có sẽ được bỏ qua."))
                }

                Section(String(localized: "Tự động điền")) {
                    Text(String(localized: "Để điền mật khẩu trong Safari, Chrome và các app: mở Cài đặt > Cài đặt chung > Tự động điền & mật khẩu (iOS 18 trở lên) hoặc Cài đặt > Mật khẩu > Tuỳ chọn mật khẩu (iOS 17), rồi bật uSafe."))
                        .font(.callout)
                }

                Section {
                    Button(String(localized: "Xuất file vault")) { exporting = true }
                    Button(String(localized: "Nhập file vault…")) { importing = true }.disabled(model.syncConnected)
                } header: {
                    Text(String(localized: "Sao lưu và chuyển máy"))
                } footer: {
                    Text(model.syncConnected
                         ? String(localized: "File xuất ra vẫn được mã hoá bằng master password. Khi đang đồng bộ thì không nhập file được, vì sẽ ghi đè kho chung.")
                         : String(localized: "File xuất ra vẫn được mã hoá bằng master password. Nhập file sẽ thay toàn bộ kho hiện tại."))
                }

                Section { NavigationLink(String(localized: "Đổi master password")) { ChangePasswordView() } }

                Section { Button(String(localized: "Xoá kho trên iPhone"), role: .destructive) { confirmDelete = true } }
                ErrorText(message: model.errorMessage)
            }
            .navigationTitle(String(localized: "Cài đặt"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(String(localized: "Xong")) { dismiss() } } }
            .onAppear { biometrics = model.biometricsEnabled }
            .fileExporter(isPresented: $exporting, document: VaultDocument(data: model.exportData() ?? Data()),
                          contentType: .json, defaultFilename: "usafe.pmvault.json") { _ in }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.json, .data]) { importData = readPicked($0) }
            .sheet(isPresented: Binding(get: { importData != nil }, set: { if !$0 { importData = nil } })) {
                ImportPasswordSheet(data: importData ?? Data())
            }
            .background {
                // fileImporter thứ hai phải gắn vào view khác, nếu không SwiftUI chỉ giữ một cái.
                Color.clear
                    .fileImporter(isPresented: $importingCsv, allowedContentTypes: [.commaSeparatedText, .plainText, .data]) { csvData = readPicked($0) }
                    .sheet(isPresented: Binding(get: { csvData != nil }, set: { if !$0 { csvData = nil } })) {
                        CsvImportView(data: csvData ?? Data())
                    }
            }
            .confirmationDialog(String(localized: "Xoá vĩnh viễn kho trên iPhone? Nếu đang đồng bộ, dữ liệu trên máy chủ và máy khác vẫn còn. Nếu không, chỉ lấy lại được từ file đã xuất."),
                                isPresented: $confirmDelete, titleVisibility: .visible) {
                Button(String(localized: "Xoá kho"), role: .destructive) { Task { await model.deleteVault(); dismiss() } }
            }
        }
    }
}

struct ChangePasswordView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var old = ""
    @State private var new = ""
    @State private var confirm = ""
    @State private var localError: String?

    var body: some View {
        Form {
            SecureField(String(localized: "Mật khẩu hiện tại"), text: $old).textContentType(.password)
            SecureField(String(localized: "Mật khẩu mới"), text: $new).textContentType(.newPassword)
            SecureField(String(localized: "Nhập lại mật khẩu mới"), text: $confirm).textContentType(.newPassword)
            Text(model.syncConnected
                 ? String(localized: "Mật khẩu mới được đổi trên máy chủ trước. Các máy khác sẽ được hỏi đăng nhập lại bằng mật khẩu mới. File đã xuất trước đây vẫn mở bằng mật khẩu cũ.")
                 : String(localized: "File đã xuất trước đây vẫn mở bằng mật khẩu cũ. Nếu dùng cả extension Chrome, hãy xuất file mới và nhập lại vào Chrome."))
                .font(.caption).foregroundStyle(.secondary)
            ErrorText(message: localError ?? model.errorMessage)
            Button {
                Task {
                    localError = nil
                    guard new.count >= AppModel.minMasterLength else { localError = String(localized: "Mật khẩu mới cần ít nhất \(AppModel.minMasterLength) ký tự."); return }
                    guard new == confirm else { localError = String(localized: "Hai lần nhập không giống nhau."); return }
                    if await model.changePassword(old: old, new: new) { dismiss() }
                }
            } label: {
                if model.busy { ProgressView() } else { Text(String(localized: "Đổi")).bold() }
            }
            .disabled(model.busy)
        }
        .navigationTitle(String(localized: "Đổi master password"))
    }
}

/// Bọc dữ liệu vault để dùng với hộp thoại lưu file của iOS.
struct VaultDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    var data: Data
    init(data: Data) { self.data = data }
    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}

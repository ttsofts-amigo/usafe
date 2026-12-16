import SwiftUI
import VaultCore

/// Cài đặt đồng bộ: kết nối máy chủ, xem thiết bị, ngắt đồng bộ.
struct SyncSettingsView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Form {
            if let cfg = model.syncState.config {
                ConnectedSection(config: cfg)
                if model.syncState.needsLogin {
                    Section {
                        Text(String(localized: "Máy chủ không nhận phiên đăng nhập của iPhone này nữa (có thể master password đã đổi ở máy khác). Đăng nhập lại bằng master password hiện tại của tài khoản."))
                            .font(.callout)
                        SyncLoginForm(mode: .relogin, server: cfg.server, account: cfg.account, device: cfg.device)
                    }
                }
            } else {
                Section {
                    Text(String(localized: "Kho được mã hoá trên iPhone trước khi gửi đi. Máy chủ chỉ giữ dữ liệu đã mã hoá, không biết master password và không đọc được mục nào."))
                        .font(.callout).foregroundStyle(.secondary)
                }
                Section {
                    SyncLoginForm(mode: .enable)
                } header: {
                    Text(String(localized: "Tài khoản uSafe"))
                } footer: {
                    Text(String(localized: "Chưa có tài khoản: uSafe tạo tài khoản từ kho này, master password của kho là mật khẩu tài khoản. Đã có tài khoản (trên Chrome hay máy khác): nhập master password của tài khoản, uSafe đăng nhập và gộp kho này vào."))
                }
            }
            ErrorText(message: model.errorMessage)
        }
        .navigationTitle(String(localized: "Đồng bộ"))
    }
}

private struct ConnectedSection: View {
    @Environment(AppModel.self) private var model
    let config: SyncConfig
    @State private var info: AccountInfo?
    @State private var confirmDisconnect = false
    @State private var done: String?

    var body: some View {
        Section {
            LabeledContent(String(localized: "Máy chủ"), value: config.server)
            LabeledContent(String(localized: "Tài khoản"), value: config.account)
            LabeledContent(String(localized: "Tên iPhone này"), value: config.device)
            SyncStatusText()
            Button {
                Task { await model.syncNow(showErrors: true) }
            } label: {
                if model.syncing { ProgressView() } else { Text(String(localized: "Đồng bộ ngay")) }
            }
            .disabled(model.syncing || model.syncState.needsLogin)
        } header: {
            Text(String(localized: "Đang đồng bộ"))
        }

        Section {
            Button(String(localized: "Xem thiết bị đang đăng nhập")) { Task { info = await model.syncAccountInfo() } }
            if let info {
                ForEach(info.devices) { d in
                    VStack(alignment: .leading) {
                        Text(d.current ? String(localized: "\(d.device) (máy này)") : d.device)
                        Text(String(localized: "Dùng lần cuối: \(String(d.lastUsed.prefix(10)))")).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            Button(String(localized: "Đăng xuất mọi máy khác")) {
                Task {
                    if await model.logoutOtherDevices() {
                        done = String(localized: "Đã đăng xuất các máy khác.")
                        info = await model.syncAccountInfo()
                    }
                }
            }
            if let done { Text(done).font(.callout).foregroundStyle(.secondary) }
        } header: {
            Text(String(localized: "Thiết bị"))
        } footer: {
            Text(String(localized: "Mất máy: đăng xuất mọi máy khác rồi đổi master password, để máy đó không tải được dữ liệu mới."))
        }

        Section {
            Button(String(localized: "Ngắt đồng bộ trên iPhone này"), role: .destructive) { confirmDisconnect = true }
                .confirmationDialog(String(localized: "Ngắt đồng bộ? Kho trên iPhone và dữ liệu trên máy chủ vẫn giữ nguyên."),
                                    isPresented: $confirmDisconnect, titleVisibility: .visible) {
                    Button(String(localized: "Ngắt đồng bộ"), role: .destructive) { Task { await model.disconnectSync() } }
                }
            NavigationLink(String(localized: "Xoá tài khoản đồng bộ…")) { DeleteAccountView(account: config.account) }
                .foregroundStyle(.red)
        }
    }
}

/// Xoá hẳn tài khoản đồng bộ và dữ liệu trên máy chủ.
struct DeleteAccountView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let account: String
    @State private var password = ""
    @State private var confirm = false

    var body: some View {
        Form {
            Section {
                Text(String(localized: "Tài khoản \(account) và toàn bộ dữ liệu đã mã hoá của nó trên máy chủ sẽ bị xoá vĩnh viễn. Kho trên iPhone này vẫn giữ nguyên. Các máy khác đang dùng tài khoản sẽ ngừng đồng bộ."))
                SecureField(String(localized: "Master password của tài khoản"), text: $password).textContentType(.password)
            }
            ErrorText(message: model.errorMessage)
            Button(role: .destructive) { confirm = true } label: {
                if model.busy { ProgressView() } else { Text(String(localized: "Xoá tài khoản")).bold() }
            }
            .disabled(model.busy || password.isEmpty)
            .confirmationDialog(String(localized: "Xoá vĩnh viễn tài khoản \(account)? Không lấy lại được."),
                                isPresented: $confirm, titleVisibility: .visible) {
                Button(String(localized: "Xoá tài khoản"), role: .destructive) {
                    Task { if await model.deleteSyncAccount(password: password) { dismiss() } }
                }
            }
        }
        .navigationTitle(String(localized: "Xoá tài khoản đồng bộ"))
    }
}

/// Dòng trạng thái đồng bộ ngắn, dùng ở Cài đặt và dưới danh sách.
struct SyncStatusText: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let s = model.syncState
        if s.config == nil {
            EmptyView()
        } else if s.needsLogin {
            Text(String(localized: "Cần đăng nhập lại đồng bộ trong Cài đặt.")).font(.caption).foregroundStyle(.red)
        } else if let err = s.lastError {
            Text(String(localized: "Chưa đồng bộ được: \(err)")).font(.caption).foregroundStyle(.red)
        } else if model.syncing {
            Text(String(localized: "Đang đồng bộ…")).font(.caption).foregroundStyle(.secondary)
        } else if let at = s.lastSyncAt, let date = ISO8601DateFormatter.withFraction.date(from: at) ?? ISO8601DateFormatter().date(from: at) {
            Text(String(localized: "Đồng bộ lần cuối \(date.formatted(.relative(presentation: .named)))")).font(.caption).foregroundStyle(.secondary)
        } else {
            Text(String(localized: "Chưa đồng bộ lần nào.")).font(.caption).foregroundStyle(.secondary)
        }
    }
}

extension ISO8601DateFormatter {
    static let withFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
}

/// Ô nhập dùng chung cho: bật đồng bộ (tạo hoặc đăng nhập), đăng nhập (iPhone mới chưa có kho), đăng nhập lại.
struct SyncLoginForm: View {
    enum Mode { case enable, login, relogin }
    @Environment(AppModel.self) private var model
    let mode: Mode
    @State var server = ""
    @State var account = ""
    @State var device = "iPhone"
    @State private var password = ""
    @State private var signupCode = ""
    @State private var localError: String?
    var onDone: (() -> Void)?

    init(mode: Mode, server: String = "", account: String = "", device: String = "iPhone", onDone: (() -> Void)? = nil) {
        self.mode = mode
        _server = State(initialValue: server)
        _account = State(initialValue: account)
        _device = State(initialValue: device)
        self.onDone = onDone
    }

    var body: some View {
        if mode != .relogin {
            TextField(String(localized: "Email"), text: $account)
                .keyboardType(.emailAddress).textContentType(.username)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
        }
        SecureField(String(localized: "Master password"), text: $password)
            .textContentType(.password)
        if mode != .relogin {
            DisclosureGroup(String(localized: "Dùng máy chủ khác (tự dựng)")) {
                TextField(SyncDefaults.server, text: $server)
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField(String(localized: "Tên iPhone này (để nhận ra trong danh sách thiết bị)"), text: $device)
                if mode == .enable {
                    TextField(String(localized: "Mã đăng ký (nếu máy chủ có đặt)"), text: $signupCode)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                }
            }
        }
        ErrorText(message: localError)
        Button {
            Task { await submit() }
        } label: {
            if model.busy { ProgressView() } else { Text(title).bold() }
        }
        .disabled(model.busy || password.isEmpty)
    }

    private var title: String {
        switch mode {
        case .enable: String(localized: "Bật đồng bộ")
        case .login: String(localized: "Đăng nhập")
        case .relogin: String(localized: "Đăng nhập lại")
        }
    }

    private func submit() async {
        localError = nil
        let srv = server.trimmingCharacters(in: .whitespaces).isEmpty ? SyncDefaults.server : server
        guard account.trimmingCharacters(in: .whitespaces).count >= 3 else { localError = String(localized: "Nhập email."); return }
        let ok: Bool
        switch mode {
        case .enable:
            ok = await model.enableSync(server: srv, account: account, password: password, deviceName: device, signupCode: signupCode)
        case .login, .relogin:
            ok = await model.loginSync(server: srv, account: account, password: password, deviceName: device)
        }
        if ok {
            password = ""
            onDone?()
        }
    }
}

/// Mở từ mã QR trên Chrome: email và máy chủ đã điền sẵn, chỉ cần master password.
struct ConnectSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let link: PendingConnect

    var body: some View {
        NavigationStack {
            Form {
                if model.syncConnected {
                    Section {
                        Text(String(localized: "iPhone này đã đồng bộ với tài khoản \(model.syncState.config?.account ?? ""). Muốn đổi tài khoản, ngắt đồng bộ trong Cài đặt trước."))
                    }
                } else if model.screen == .locked {
                    Section {
                        Text(String(localized: "Mở khoá uSafe trước, rồi quét lại mã QR."))
                    }
                } else {
                    Section {
                        Text(model.file == nil
                             ? String(localized: "Nhập master password của tài khoản \(link.account) để tải kho về iPhone.")
                             : String(localized: "Nhập master password của tài khoản \(link.account). Các mục đang có trên iPhone sẽ được gộp vào tài khoản."))
                            .font(.callout)
                    }
                    Section {
                        SyncLoginForm(mode: model.file == nil ? .login : .enable, server: link.server, account: link.account) { dismiss() }
                    }
                    ErrorText(message: model.errorMessage)
                }
            }
            .navigationTitle(String(localized: "Kết nối tài khoản"))
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(String(localized: "Đóng")) { dismiss() } } }
        }
    }
}

/// Trên iPhone mới: đăng nhập tài khoản đồng bộ thay vì tạo kho mới.
struct SyncLoginSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(String(localized: "Dùng tài khoản đồng bộ đã tạo ở máy khác (Chrome hoặc iPhone khác). Kho sẽ được tải về và mở bằng master password của tài khoản."))
                        .font(.callout).foregroundStyle(.secondary)
                }
                Section { SyncLoginForm(mode: .login) { dismiss() } }
                ErrorText(message: model.errorMessage)
            }
            .navigationTitle(String(localized: "Đăng nhập đồng bộ"))
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(String(localized: "Huỷ")) { dismiss() } } }
        }
    }
}

import AuthenticationServices
import SwiftUI
import VaultCore

/// Phần AutoFill: iOS gọi lớp này khi bạn chạm vào ô mật khẩu trong Safari, Chrome hay một app.
/// Bản đầu chỉ cấp mật khẩu; passkey để giai đoạn 2.
final class CredentialProviderViewController: ASCredentialProviderViewController {
    private let model = AutoFillModel()

    override func viewDidLoad() {
        super.viewDidLoad()
        model.onPick = { [weak self] entry in
            // Trang thường hỏi mã 2FA ngay sau mật khẩu: chép sẵn mã để chỉ việc dán.
            if let spec = TotpSpec.parse(entry.item.totp) { Clipboard.copySecret(spec.code()) }
            self?.extensionContext.completeRequest(
                withSelectedCredential: ASPasswordCredential(user: entry.item.username, password: entry.item.password),
                completionHandler: nil)
        }
        model.onCancel = { [weak self] in
            self?.extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain,
                                                                    code: ASExtensionError.userCanceled.rawValue))
        }
        model.onNotFound = { [weak self] in
            self?.extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain,
                                                                    code: ASExtensionError.credentialIdentityNotFound.rawValue))
        }
        model.onConfigured = { [weak self] in self?.extensionContext.completeExtensionConfigurationRequest() }

        let host = UIHostingController(rootView: AutoFillView(model: model))
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
    }

    /// Bạn chạm "Mật khẩu" trên bàn phím: hiện danh sách, ưu tiên mục khớp tên miền.
    override func prepareCredentialList(for serviceIdentifiers: [ASCredentialServiceIdentifier]) {
        model.requestHosts = serviceIdentifiers.compactMap(Self.host(of:))
        model.mode = .pick
    }

    /// iOS muốn điền thẳng không hiện giao diện: bản đầu luôn cần mở khoá nên báo "cần tương tác".
    override func provideCredentialWithoutUserInteraction(for credentialIdentity: ASPasswordCredentialIdentity) {
        extensionContext.cancelRequest(withError: NSError(domain: ASExtensionErrorDomain,
                                                          code: ASExtensionError.userInteractionRequired.rawValue))
    }

    /// Bạn chọn một gợi ý trên bàn phím: mở khoá rồi điền đúng mục đó.
    override func prepareInterfaceToProvideCredential(for credentialIdentity: ASPasswordCredentialIdentity) {
        model.requestHosts = Self.host(of: credentialIdentity.serviceIdentifier).map { [$0] } ?? []
        model.mode = .specific(credentialIdentity.recordIdentifier ?? "")
    }

    /// Bạn vừa bật uSafe trong Cài đặt.
    override func prepareInterfaceForExtensionConfiguration() {
        model.mode = .configured
    }

    private static func host(of id: ASCredentialServiceIdentifier) -> String? {
        id.type == .domain ? id.identifier.lowercased() : DomainMatch.host(of: id.identifier)
    }
}

import SwiftUI
import VaultCore

/// Tên, biểu tượng và dòng phụ cho từng loại mục.
extension ItemKind {
    var label: String {
        switch self {
        case .login: String(localized: "Mục đăng nhập")
        case .note: String(localized: "Ghi chú bảo mật")
        case .card: String(localized: "Thẻ thanh toán")
        case .wifi: String(localized: "Wi-Fi")
        }
    }

    var symbol: String {
        switch self {
        case .login: "key"
        case .note: "note.text"
        case .card: "creditcard"
        case .wifi: "wifi"
        }
    }
}

extension VaultItem {
    /// Dòng phụ trong danh sách: không bao giờ lộ bí mật.
    var subtitle: String {
        switch type {
        case .login: username
        case .note: String(notes.prefix(60)).replacingOccurrences(of: "\n", with: " ")
        case .card: card.map { c in
            let last4 = String(c.number.filter(\.isNumber).suffix(4))
            return [last4.isEmpty ? "" : "•••• \(last4)", c.expiry].filter { !$0.isEmpty }.joined(separator: " · ")
        } ?? ""
        case .wifi: wifi?.ssid ?? ""
        }
    }

    var searchText: String {
        [title, username, urls.joined(separator: " "), notes, wifi?.ssid ?? "", card?.holder ?? ""].joined(separator: " ").lowercased()
    }
}

/// Mã 2FA đang chạy, tự đổi theo thời gian.
struct TotpCodeView: View {
    let spec: TotpSpec
    var onCopy: (String) -> Void

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { ctx in
            let t = ctx.date.timeIntervalSince1970
            let code = spec.code(at: t)
            let left = spec.remaining(at: t)
            HStack {
                VStack(alignment: .leading) {
                    Text(String(localized: "Mã 2FA")).font(.caption).foregroundStyle(.secondary)
                    Text(Self.grouped(code)).font(.title3.monospacedDigit().weight(.semibold))
                        .foregroundStyle(left <= 5 ? .red : .primary)
                }
                Spacer()
                Text(String(localized: "\(left) giây")).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                Button { onCopy(code) } label: { Image(systemName: "doc.on.doc") }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(String(localized: "Chép mã 2FA"))
            }
        }
    }

    static func grouped(_ code: String) -> String {
        code.count == 6 ? "\(code.prefix(3)) \(code.suffix(3))" : code
    }
}

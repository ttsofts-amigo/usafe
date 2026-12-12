import UIKit
import UniformTypeIdentifiers

enum Clipboard {
    /// Chép chỉ trên máy này (không qua Handoff sang máy khác) và tự xoá sau 60 giây.
    static func copySecret(_ text: String) {
        UIPasteboard.general.setItems(
            [[UTType.plainText.identifier: text]],
            options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(60)])
    }
}

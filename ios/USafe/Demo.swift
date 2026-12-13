import CryptoKit
import Foundation
import VaultCore

/// Chế độ minh hoạ để chụp ảnh màn hình App Store, chỉ có trong bản Debug.
/// Mở app với biến môi trường USAFE_DEMO = list | detail | generator | settings | locked
/// (qua simctl: SIMCTL_CHILD_USAFE_DEMO=list xcrun simctl launch …).
/// Kho minh hoạ chỉ nằm trong bộ nhớ, không ghi gì xuống máy.
enum Demo {
    #if DEBUG
    static let scene: String? = ProcessInfo.processInfo.environment["USAFE_DEMO"]
    #else
    static let scene: String? = nil
    #endif

    static var isOn: Bool { scene != nil }
    static func `is`(_ name: String) -> Bool { scene == name }

    static let key = SymmetricKey(size: .bits256)

    /// Mục minh hoạ, đổi theo ngôn ngữ máy.
    static func entries() -> [Entry] {
        let vi = Locale.preferredLanguages.first?.hasPrefix("vi") ?? false
        func e(_ id: String, _ title: String, _ user: String, _ url: String, _ notes: String = "") -> Entry {
            Entry(id: id, item: VaultItem(title: title, username: user, password: "q7#Vt2!mXr9$Lp4w",
                                          urls: ["https://\(url)"], notes: notes))
        }
        var github = e("1", "GitHub", "minh.dev", "github.com", vi ? "Bật xác thực hai lớp." : "Two-factor authentication is on.")
        github.item.totp = "JBSWY3DPEHPK3PXP"
        let card = Entry(id: "9", item: VaultItem(type: .card, title: "Visa", card: CardInfo(holder: "MINH NGUYEN", number: "4111111111111111", expiry: "08/29", cvv: "123")))
        let wifi = Entry(id: "10", item: VaultItem(type: .wifi, title: vi ? "Wi-Fi nhà" : "Home Wi-Fi", password: "q7#Vt2!mXr9$Lp4w", wifi: WifiInfo(ssid: "Minh-Home-5G", security: "WPA3")))
        return [
            github, card, wifi,
            e("2", vi ? "Ngân hàng" : "Bank", "minh.nguyen", "bank.example.com"),
            e("3", "Gmail", "minh.nguyen@gmail.com", "accounts.google.com"),
            e("4", "Netflix", "minh.nguyen@gmail.com", "netflix.com"),
            e("5", "Shopee", "minhnguyen", "shopee.vn"),
            e("6", "Spotify", "minh.nguyen@gmail.com", "spotify.com"),
            e("7", "Figma", "minh@studio.example", "figma.com"),
            e("8", "Cloudflare", "minh@studio.example", "dash.cloudflare.com"),
        ]
    }
}

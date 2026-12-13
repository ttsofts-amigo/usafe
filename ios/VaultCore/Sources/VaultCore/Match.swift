import Foundation

/// So khớp tên miền, cùng quy tắc với extension Chrome (src/core/match.ts).
public enum DomainMatch {
    /// Lấy hostname từ địa chỉ người dùng gõ ("github.com", "https://a.b.com/login"...).
    public static func host(of raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty else { return nil }
        let withScheme = s.range(of: "^[a-zA-Z][a-zA-Z0-9+.-]*://", options: .regularExpression) != nil ? s : "https://\(s)"
        guard let comps = URLComponents(string: withScheme), let scheme = comps.scheme?.lowercased(),
              scheme == "https" || scheme == "http", var host = comps.host?.lowercased(), !host.isEmpty
        else { return nil }
        if host.hasSuffix(".") { host.removeLast() }
        return host
    }

    static func stripWWW(_ h: String) -> String { h.hasPrefix("www.") ? String(h.dropFirst(4)) : h }

    /// Tên miền mà iOS hỏi (ví dụ "accounts.google.com") có khớp một địa chỉ đã lưu không.
    public static func matches(requestHost: String, savedURLs: [String]) -> Bool {
        let page = stripWWW(requestHost.lowercased())
        guard !page.isEmpty else { return false }
        return savedURLs.contains { raw in
            guard let h = host(of: raw) else { return false }
            let saved = stripWWW(h)
            return sameSite(page, saved) || equivalentSites(page, saved)
        }
    }

    static func sameSite(_ page: String, _ saved: String) -> Bool { page == saved || page.hasSuffix("." + saved) }

    /// Nhóm tên miền dùng chung một tài khoản (cùng công ty, cùng trang đăng nhập). Giống extension Chrome.
    /// Chỉ gồm các trường hợp chắc chắn, vì điền nhầm mật khẩu sang trang khác là rủi ro.
    public static let equivalentDomains: [[String]] = [
        ["google.com", "youtube.com", "gmail.com", "google.com.vn"],
        ["apple.com", "icloud.com"],
        ["microsoft.com", "live.com", "outlook.com", "office.com", "microsoftonline.com", "xbox.com", "skype.com"],
        ["facebook.com", "messenger.com"],
        ["amazon.com", "aws.amazon.com", "primevideo.com"],
    ]

    /// Hai tên miền có thuộc cùng một nhóm tương đương không (tính cả tên miền con).
    public static func equivalentSites(_ pageHost: String, _ savedHost: String) -> Bool {
        func group(_ h: String) -> Int? { equivalentDomains.firstIndex { $0.contains { sameSite(h, $0) } } }
        guard let a = group(pageHost) else { return false }
        return a == group(savedHost)
    }
}

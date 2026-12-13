import CryptoKit
import Foundation

/// Kiểm tra mật khẩu đã bị lộ qua dịch vụ Pwned Passwords của Have I Been Pwned.
/// Cách k-anonymity: chỉ gửi 5 ký tự đầu của mã băm SHA-1; so khớp làm trên máy. Mật khẩu không rời máy.
public enum PwnedCheck {
    public static let api = "https://api.pwnedpasswords.com/range/"

    public static func sha1Hex(_ text: String) -> String {
        Insecure.SHA1.hash(data: Data(text.utf8)).map { String(format: "%02X", $0) }.joined()
    }

    /// Hàm tải: nhận URL và trả về nội dung. Mặc định dùng URLSession không cookie, có Add-Padding.
    public typealias Fetcher = @Sendable (URL) async throws -> String

    public static let urlSessionFetcher: Fetcher = { url in
        var req = URLRequest(url: url)
        req.setValue("true", forHTTPHeaderField: "Add-Padding")
        req.httpShouldHandleCookies = false
        let config = URLSessionConfiguration.ephemeral
        let (data, res) = try await URLSession(configuration: config).data(for: req)
        if let http = res as? HTTPURLResponse, http.statusCode != 200 {
            throw URLError(.badServerResponse)
        }
        return String(decoding: data, as: UTF8.self)
    }

    /// Số lần mỗi mật khẩu xuất hiện trong các vụ lộ (0 = chưa thấy).
    public static func counts(_ passwords: [String], fetch: Fetcher = urlSessionFetcher) async throws -> [String: Int] {
        var byPrefix: [String: [(pw: String, suffix: String)]] = [:]
        var order: [String] = []
        for pw in Set(passwords.filter { !$0.isEmpty }) {
            let h = sha1Hex(pw)
            let prefix = String(h.prefix(5))
            if byPrefix[prefix] == nil { order.append(prefix) }
            byPrefix[prefix, default: []].append((pw, String(h.dropFirst(5))))
        }
        var result: [String: Int] = [:]
        for prefix in order {
            guard let url = URL(string: api + prefix) else { continue }
            let body = try await fetch(url)
            var found: [String: Int] = [:]
            for line in body.split(whereSeparator: \.isNewline) {
                let parts = line.trimmingCharacters(in: .whitespaces).split(separator: ":")
                if parts.count == 2, let n = Int(parts[1]) { found[parts[0].uppercased()] = n }
            }
            for (pw, suffix) in byPrefix[prefix] ?? [] { result[pw] = found[suffix] ?? 0 }
        }
        return result
    }
}

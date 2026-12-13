import Foundation

/// Đánh giá mật khẩu ngay trên máy: yếu, dùng lại, lâu chưa đổi. Cùng quy tắc với extension Chrome (src/core/health.ts).
public enum PasswordHealth {
    static let common: Set<String> = [
        "password", "passw0rd", "123456", "12345678", "123456789", "1234567890", "qwerty", "qwertyuiop", "abc123", "111111",
        "000000", "123123", "iloveyou", "admin", "welcome", "monkey", "dragon", "letmein", "football", "baseball",
        "sunshine", "princess", "master", "shadow", "superman", "trustno1", "login", "starwars", "whatever", "hello",
        "freedom", "secret", "computer", "internet", "google", "facebook", "samsung", "iphone", "matkhau", "anhyeuem",
        "emyeuanh", "yeuem", "vietnam", "hanoi", "saigon", "hochiminh", "nguyen", "tran", "changeme", "default", "zaq12wsx",
        "1qaz2wsx", "asdfgh", "asdfghjkl", "zxcvbnm", "654321", "666666", "888888", "999999", "112233", "121212",
    ]
    public static let oldDays = 365

    /// Ước lượng độ mạnh, 0 (rất yếu) đến 4 (rất mạnh). Mật khẩu yếu là dưới 3.
    public static func score(_ pw: String) -> Int {
        if pw.isEmpty { return 0 }
        let scalars = Array(pw.unicodeScalars)
        let lower = pw.lowercased()
        let base = lower.replacingOccurrences(of: "^[^a-zà-ỹ]+|[^a-zà-ỹ]+$", with: "", options: .regularExpression)
        let alnum = lower.replacingOccurrences(of: "[^a-z0-9]", with: "", options: .regularExpression)
        if common.contains(lower) || common.contains(base) || common.contains(alnum) {
            return scalars.count >= 16 ? 2 : 0
        }
        var pool = 0
        if pw.range(of: "[a-z]", options: .regularExpression) != nil { pool += 26 }
        if pw.range(of: "[A-Z]", options: .regularExpression) != nil { pool += 26 }
        if pw.range(of: "[0-9]", options: .regularExpression) != nil { pool += 10 }
        if pw.range(of: "[^A-Za-z0-9]", options: .regularExpression) != nil { pool += 33 }

        // Ký tự lặp lại hoặc nối tiếp (aaa, abc, 123, 321) gần như không thêm độ khó.
        var effective = 0.0
        for i in scalars.indices {
            let c = Int(scalars[i].value)
            let p = i > 0 ? Int(scalars[i - 1].value) : nil
            let pp = i > 1 ? Int(scalars[i - 2].value) : nil
            let repeatChar = p == c
            var run = false
            if let p, abs(c - p) == 1 { run = pp.map { c - p == p - $0 } ?? false }
            effective += repeatChar || run ? 0.25 : 1
        }
        let bits = effective * log2(Double(max(pool, 1)))
        return bits < 28 ? 0 : bits < 36 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4
    }

    public static func isWeak(_ pw: String) -> Bool { score(pw) < 3 }

    public struct Report: Equatable, Sendable {
        public var weak: [String] = []
        public var reused: [[String]] = []
        public var old: [String] = []
        public var total = 0
        public var issueCount: Int { Set(weak + reused.flatMap { $0 } + old).count }
    }

    static func date(_ iso: String) -> Date? {
        let f = ISO8601DateFormatter()
        if let d = f.date(from: iso) { return d }
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: iso)
    }

    public static func analyze(_ entries: [Entry], now: Date = Date()) -> Report {
        let withPw = entries.filter { !$0.item.password.isEmpty && ($0.item.type == .login || $0.item.type == .wifi) }
        var order: [String] = []
        var byPw: [String: [String]] = [:]
        for e in withPw {
            if byPw[e.item.password] == nil { order.append(e.item.password) }
            byPw[e.item.password, default: []].append(e.id)
        }
        let old = withPw.filter { e in
            guard let d = date(e.item.passwordChangedAt) else { return false }
            return now.timeIntervalSince(d) > Double(oldDays) * 86_400
        }
        return Report(weak: withPw.filter { isWeak($0.item.password) }.map(\.id),
                      reused: order.compactMap { byPw[$0] }.filter { $0.count > 1 },
                      old: old.map(\.id), total: withPw.count)
    }
}

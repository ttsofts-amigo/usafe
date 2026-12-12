import Foundation

/// Tạo mật khẩu ngẫu nhiên, cùng quy tắc với bản Chrome.
public struct GeneratorOptions: Equatable, Sendable {
    public var length = 20
    public var lower = true
    public var upper = true
    public var digits = true
    public var symbols = true
    public var avoidAmbiguous = true
    public init() {}
}

public enum PasswordGenerator {
    static let sets: [(KeyPath<GeneratorOptions, Bool>, String)] = [
        (\.lower, "abcdefghijklmnopqrstuvwxyz"),
        (\.upper, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
        (\.digits, "0123456789"),
        (\.symbols, "!@#$%^&*()-_=+[]{};:,.?/"),
    ]
    static let ambiguous = Set("Il1O0o")

    /// Trả về nil nếu không chọn loại ký tự nào.
    public static func generate(_ o: GeneratorOptions = GeneratorOptions()) -> String? {
        var rng = SystemRandomNumberGenerator() // dùng nguồn ngẫu nhiên an toàn của hệ điều hành
        let groups: [[Character]] = sets.compactMap { kp, chars in
            guard o[keyPath: kp] else { return nil }
            return Array(chars.filter { !(o.avoidAmbiguous && ambiguous.contains($0)) })
        }
        guard !groups.isEmpty else { return nil }
        let length = max(min(o.length, 128), max(groups.count, 8))
        let all = groups.flatMap { $0 }
        var out = groups.map { $0.randomElement(using: &rng)! } // mỗi loại ít nhất một ký tự
        while out.count < length { out.append(all.randomElement(using: &rng)!) }
        out.shuffle(using: &rng)
        return String(out)
    }
}

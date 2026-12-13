import CryptoKit
import Foundation

/// Mã 2FA dùng một lần theo thời gian (TOTP, RFC 6238). Cùng quy tắc với extension Chrome (src/core/totp.ts).
public struct TotpSpec: Equatable, Sendable {
    public enum Algorithm: String, Sendable { case sha1, sha256, sha512 }
    public var secret: Data
    public var digits = 6
    public var period = 30
    public var algorithm = Algorithm.sha1

    public init(secret: Data, digits: Int = 6, period: Int = 30, algorithm: Algorithm = .sha1) {
        self.secret = secret; self.digits = digits; self.period = period; self.algorithm = algorithm
    }

    /// Giải mã base32 (RFC 4648), bỏ khoảng trắng, gạch ngang và dấu =; sai ký tự thì trả nil.
    public static func base32Decode(_ input: String) -> Data? {
        let alphabet = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")
        let s = input.uppercased().filter { !$0.isWhitespace && $0 != "=" && $0 != "-" }
        guard !s.isEmpty else { return nil }
        var out = Data(), bits = 0, value: UInt32 = 0
        for ch in s {
            guard let idx = alphabet.firstIndex(of: ch) else { return nil }
            value = (value << 5) | UInt32(idx)
            bits += 5
            if bits >= 8 {
                out.append(UInt8((value >> UInt32(bits - 8)) & 0xff))
                bits -= 8
            }
        }
        return out
    }

    /// Đọc khoá 2FA: URI otpauth://totp/...?secret=... hoặc chuỗi base32 trơn. Không hợp lệ thì trả nil.
    public static func parse(_ raw: String) -> TotpSpec? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty else { return nil }
        var secret = s, digits = 6, period = 30, algorithm = Algorithm.sha1
        if s.lowercased().hasPrefix("otpauth://") {
            guard let comps = URLComponents(string: s), comps.host?.lowercased() == "totp" else { return nil }
            let q = { (name: String) in comps.queryItems?.first { $0.name.lowercased() == name }?.value }
            secret = q("secret") ?? ""
            if let d = q("digits") { guard let v = Int(d) else { return nil }; digits = v }
            if let p = q("period") { guard let v = Int(p) else { return nil }; period = v }
            switch (q("algorithm") ?? "SHA1").uppercased().replacingOccurrences(of: "-", with: "") {
            case "SHA1": algorithm = .sha1
            case "SHA256": algorithm = .sha256
            case "SHA512": algorithm = .sha512
            default: return nil
            }
        }
        guard let key = base32Decode(secret), key.count >= 10, (6...8).contains(digits), (10...120).contains(period) else { return nil }
        return TotpSpec(secret: key, digits: digits, period: period, algorithm: algorithm)
    }

    /// Mã tại thời điểm `unixSeconds`.
    public func code(at unixSeconds: TimeInterval = Date().timeIntervalSince1970) -> String {
        var counter = UInt64(max(0, floor(unixSeconds / Double(period)))).bigEndian
        let msg = withUnsafeBytes(of: &counter) { Data($0) }
        let key = SymmetricKey(data: secret)
        let mac: [UInt8]
        switch algorithm {
        case .sha1: mac = Array(HMAC<Insecure.SHA1>.authenticationCode(for: msg, using: key))
        case .sha256: mac = Array(HMAC<SHA256>.authenticationCode(for: msg, using: key))
        case .sha512: mac = Array(HMAC<SHA512>.authenticationCode(for: msg, using: key))
        }
        let off = Int(mac[mac.count - 1] & 0x0f)
        let bin = (UInt32(mac[off] & 0x7f) << 24) | (UInt32(mac[off + 1]) << 16) | (UInt32(mac[off + 2]) << 8) | UInt32(mac[off + 3])
        var mod: UInt32 = 1
        for _ in 0..<digits { mod *= 10 }
        let n = String(bin % mod)
        return String(repeating: "0", count: max(0, digits - n.count)) + n
    }

    /// Số giây còn lại trước khi mã đổi.
    public func remaining(at unixSeconds: TimeInterval = Date().timeIntervalSince1970) -> Int {
        period - Int(floor(unixSeconds)) % period
    }
}

import Foundation

/// Nhập mật khẩu từ file CSV của trình quản lý khác hoặc trình duyệt: LastPass, Chrome/Edge, Bitwarden,
/// 1Password, Safari, Firefox, và file CSV có cột url/username/password. Cùng quy tắc với extension Chrome (src/core/csv.ts).
public enum CsvImport {
    public enum Format: String, Sendable { case lastpass, bitwarden, chrome, onePassword = "1password", firefox, generic }
    public enum ImportError: Error, Equatable { case unknownColumns }

    public struct Result: Sendable {
        public var format: Format
        public var items: [VaultItem]
        public var skippedRows: Int
    }

    /// Tách CSV theo RFC 4180: dấu phẩy, ngoặc kép (""), xuống dòng trong ô, CRLF, BOM.
    public static func parse(_ text: String) -> [[String]] {
        var rows: [[String]] = [], row: [String] = [], cell = "", quoted = false
        var chars = Array(text.unicodeScalars)
        if chars.first == "\u{FEFF}" { chars.removeFirst() }
        var i = 0
        func endRow() {
            row.append(cell); cell = ""
            if row.contains(where: { !$0.isEmpty }) { rows.append(row) }
            row = []
        }
        while i < chars.count {
            let c = chars[i]
            if quoted {
                if c == "\"" && i + 1 < chars.count && chars[i + 1] == "\"" { cell.unicodeScalars.append("\""); i += 2; continue }
                if c == "\"" { quoted = false; i += 1; continue }
                cell.unicodeScalars.append(c); i += 1; continue
            }
            switch c {
            case "\"": quoted = true; i += 1
            case ",": row.append(cell); cell = ""; i += 1
            case "\r", "\n":
                endRow()
                i += (c == "\r" && i + 1 < chars.count && chars[i + 1] == "\n") ? 2 : 1
            default: cell.unicodeScalars.append(c); i += 1
            }
        }
        endRow()
        return rows
    }

    static let columns: [(String, [String])] = [
        ("title", ["name", "title"]),
        ("url", ["url", "login_uri", "website", "web site", "login url"]),
        ("username", ["username", "login_username", "login", "user name", "email"]),
        ("password", ["password", "login_password"]),
        ("notes", ["notes", "note", "extra", "comments"]),
        ("totp", ["totp", "login_totp", "otpauth", "otp"]),
        ("type", ["type"]),
    ]

    /// Ghi chú kiểu "Khoá:Giá trị" từng dòng của LastPass (thẻ, Wi-Fi...).
    static func lastPassFields(_ extra: String) -> [String: String]? {
        guard extra.range(of: "^NoteType:", options: [.regularExpression, .anchorsMatchLines]) != nil else { return nil }
        var o: [String: String] = [:]
        for line in extra.components(separatedBy: .newlines) {
            guard let colon = line.firstIndex(of: ":") else { continue }
            let k = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
            if !k.isEmpty { o[k] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces) }
        }
        return o
    }

    static func expiry(_ f: [String: String]) -> String {
        // LastPass: "January,2027"; nơi khác: "01/27".
        let raw = f["expiration date"] ?? f["expiry"] ?? ""
        let months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
        let parts = raw.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
        if parts.count == 2, let mi = months.firstIndex(of: parts[0].lowercased()), parts[1].count == 4, Int(parts[1]) != nil {
            return String(format: "%02d/%@", mi + 1, String(parts[1].suffix(2)))
        }
        if raw.range(of: "^(\\d{1,2})\\D+(\\d{2,4})$", options: .regularExpression) != nil {
            let nums = raw.split(whereSeparator: { !$0.isNumber }).map(String.init)
            if nums.count == 2 {
                let m = nums[0].count == 1 ? "0" + nums[0] : nums[0]
                return "\(m)/\(nums[1].suffix(2))"
            }
        }
        return raw
    }

    static func isSecureNoteURL(_ s: String) -> Bool {
        s.range(of: "^https?://sn/?$", options: [.regularExpression, .caseInsensitive]) != nil
    }

    public static func importText(_ text: String, now: String = Vault.nowISO()) throws -> Result {
        let rows = parse(text)
        guard rows.count >= 2 else { return Result(format: .generic, items: [], skippedRows: 0) }
        let header = rows[0].map { $0.trimmingCharacters(in: .whitespaces).lowercased() }
        let has = { (n: String) in header.contains(n) }
        let format: Format = has("grouping") && has("extra") ? .lastpass
            : has("login_uri") ? .bitwarden
            : has("httprealm") ? .firefox
            : has("otpauth") ? .onePassword
            : has("name") && has("url") && has("password") ? .chrome : .generic
        var idx: [String: Int] = [:]
        for (k, names) in columns {
            idx[k] = names.lazy.compactMap { header.firstIndex(of: $0) }.first ?? -1
        }
        if idx["password"]! < 0 && idx["notes"]! < 0 { throw ImportError.unknownColumns }

        var items: [VaultItem] = []
        var skipped = 0
        for r in rows.dropFirst() {
            func raw(_ k: String) -> String { let i = idx[k]!; return i >= 0 && i < r.count ? r[i] : "" }
            func get(_ k: String) -> String { raw(k).trimmingCharacters(in: .whitespacesAndNewlines) }
            let rawURL = get("url")
            let host = DomainMatch.host(of: rawURL)
            let hasScheme = rawURL.range(of: "^[a-z]+://", options: [.regularExpression, .caseInsensitive]) != nil
            let urls = host != nil && !isSecureNoteURL(rawURL) ? [hasScheme ? rawURL : "https://\(rawURL)"] : []
            let notes = raw("notes")
            var base = VaultItem(title: get("title").isEmpty ? DomainMatch.stripWWW(host ?? "") : get("title"),
                                 username: get("username"), password: raw("password"), urls: urls, notes: notes,
                                 createdAt: now, updatedAt: now, totp: get("totp"))

            // Ghi chú bảo mật: LastPass dùng địa chỉ "http://sn", Bitwarden dùng type=note.
            let isNote = (format == .lastpass && isSecureNoteURL(rawURL)) || (format == .bitwarden && get("type") == "note")
            if isNote {
                base.username = ""; base.password = ""; base.urls = []
                let f = format == .lastpass ? lastPassFields(notes) : nil
                switch f?["notetype"]?.lowercased() ?? "" {
                case "credit card":
                    let f = f!
                    base.type = .card
                    base.card = CardInfo(holder: f["name on card"] ?? "", number: (f["number"] ?? "").filter { !$0.isWhitespace },
                                         expiry: expiry(f), cvv: f["security code"] ?? "")
                    base.notes = f["notes"] ?? ""
                    items.append(base)
                case "wi-fi password", "wifi password":
                    let f = f!
                    base.type = .wifi
                    base.password = f["password"] ?? ""
                    base.wifi = WifiInfo(ssid: f["ssid"] ?? "", security: f["connection type"] ?? "")
                    base.notes = f["notes"] ?? ""
                    items.append(base)
                default:
                    if base.title.isEmpty && notes.isEmpty { skipped += 1; continue }
                    base.type = .note
                    items.append(base)
                }
                continue
            }
            if base.password.isEmpty && base.username.isEmpty && urls.isEmpty { skipped += 1; continue }
            if base.title.isEmpty && urls.isEmpty { base.title = base.username.isEmpty ? "?" : base.username }
            items.append(base)
        }
        return Result(format: format, items: items, skippedRows: skipped)
    }

    /// Khoá để nhận ra mục trùng: cùng loại, cùng tên miền đầu tiên, cùng tên đăng nhập và mật khẩu.
    public static func dedupeKey(_ it: VaultItem) -> String {
        let host = DomainMatch.stripWWW(it.urls.lazy.compactMap(DomainMatch.host(of:)).first ?? "")
        switch it.type {
        case .login: return ["login", host, it.username.lowercased(), it.password].joined(separator: "\u{0}")
        case .card: return ["card", it.card?.number ?? "", it.title].joined(separator: "\u{0}")
        case .wifi: return ["wifi", it.wifi?.ssid ?? "", it.password].joined(separator: "\u{0}")
        case .note: return ["note", it.title, it.notes].joined(separator: "\u{0}")
        }
    }

    /// Bỏ các mục đã có trong kho hoặc lặp lại trong chính file nhập.
    public static func newOnly(existing: [VaultItem], incoming: [VaultItem]) -> (add: [VaultItem], duplicates: Int) {
        var seen = Set(existing.map(dedupeKey))
        var add: [VaultItem] = []
        for it in incoming where seen.insert(dedupeKey(it)).inserted { add.append(it) }
        return (add, incoming.count - add.count)
    }
}

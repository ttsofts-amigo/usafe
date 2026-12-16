import Foundation
import XCTest
@testable import VaultCore

/// TOTP, sức khoẻ mật khẩu, kiểm tra bị lộ, nhập CSV, tên miền tương đương.
/// Cùng tình huống với chrome-extension/tests/features.test.ts để hai bản cho cùng kết quả.
final class FeatureTests: XCTestCase {
    func item(_ title: String = "GitHub", username: String = "minh", password: String = "pw-1",
              urls: [String] = ["https://github.com"], createdAt: String = "2026-01-01T00:00:00Z", type: ItemKind = .login) -> VaultItem {
        VaultItem(type: type, title: title, username: username, password: password, urls: urls,
                  createdAt: createdAt, updatedAt: createdAt)
    }

    // MARK: TOTP

    func testTotpRfc6238Vectors() {
        let cases: [(String, TotpSpec.Algorithm, TimeInterval, String)] = [
            ("12345678901234567890", .sha1, 59, "94287082"),
            ("12345678901234567890", .sha1, 1111111109, "07081804"),
            ("12345678901234567890", .sha1, 1234567890, "89005924"),
            ("12345678901234567890", .sha1, 20000000000, "65353130"),
            ("12345678901234567890123456789012", .sha256, 59, "46119246"),
            ("1234567890123456789012345678901234567890123456789012345678901234", .sha512, 59, "90693936"),
        ]
        for (secret, alg, t, code) in cases {
            XCTAssertEqual(TotpSpec(secret: Data(secret.utf8), digits: 8, algorithm: alg).code(at: t), code)
        }
    }

    func testTotpParsing() throws {
        XCTAssertEqual(TotpSpec.base32Decode("MZXW6==="), Data("foo".utf8))
        XCTAssertNil(TotpSpec.base32Decode("1!"))
        let spec = try XCTUnwrap(TotpSpec.parse("otpauth://totp/GitHub:minh?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=GitHub&digits=8"))
        XCTAssertEqual(spec.digits, 8)
        XCTAssertEqual(spec.code(at: 59), "94287082")
        XCTAssertEqual(TotpSpec.parse("gezd gnbv gy3t qojq gezd gnbv gy3t qojq")?.digits, 6)
        XCTAssertNil(TotpSpec.parse("otpauth://hotp/x?secret=GEZDGNBVGY3TQOJQ"))
        XCTAssertNil(TotpSpec.parse("không phải khoá"))
        XCTAssertEqual(spec.remaining(at: 59), 1)
    }

    // MARK: Sức khoẻ

    func testPasswordScore() {
        for w in ["123456", "Password123!", "matkhau2024", "aaaaaaaaaaaa", "abcdefgh1234", "qwerty"] {
            XCTAssertTrue(PasswordHealth.isWeak(w), w)
        }
        for s in ["q7#Vt2!mXr9$Lp4w", "correct-horse-battery-staple-42", "X9v!kL2@pQ8#zR"] {
            XCTAssertFalse(PasswordHealth.isWeak(s), s)
        }
        XCTAssertEqual(PasswordHealth.score(""), 0)
    }

    func testHealthReport() {
        let now = ISO8601DateFormatter().date(from: "2027-06-01T00:00:00Z")!
        var note = item("Ghi chú", password: "", type: .note)
        note.notes = "x"
        let r = PasswordHealth.analyze([
            Entry(id: "a", item: item(password: "q7#Vt2!mXr9$Lp4w", createdAt: "2027-05-01T00:00:00Z")),
            Entry(id: "b", item: item(password: "q7#Vt2!mXr9$Lp4w", createdAt: "2027-05-01T00:00:00Z")),
            Entry(id: "c", item: item(password: "123456", createdAt: "2027-05-01T00:00:00Z")),
            Entry(id: "d", item: item(password: "X9v!kL2@pQ8#zR", createdAt: "2025-01-01T00:00:00Z")),
            Entry(id: "e", item: note),
        ], now: now)
        XCTAssertEqual(r, PasswordHealth.Report(weak: ["c"], reused: [["a", "b"]], old: ["d"], total: 4))
    }

    // MARK: Bị lộ

    func testPwnedSendsOnlyPrefix() async throws {
        XCTAssertEqual(PwnedCheck.sha1Hex("password"), "5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8")
        actor Log { var urls: [URL] = []; func add(_ u: URL) { urls.append(u) } }
        let log = Log()
        let r = try await PwnedCheck.counts(["password", "q7#Vt2!mXr9$Lp4w", "password"]) { url in
            await log.add(url)
            return "1E4C9B93F3F0682250B6CF8331B7EE68FD8:9659365\r\nFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF:0\r\n"
        }
        XCTAssertEqual(r["password"], 9659365)
        XCTAssertEqual(r["q7#Vt2!mXr9$Lp4w"], 0)
        let urls = await log.urls
        XCTAssertEqual(urls.count, 2)
        for u in urls { XCTAssertNotNil(u.absoluteString.range(of: "/range/[0-9A-F]{5}$", options: .regularExpression)) }
    }

    // MARK: CSV

    func testCsvParser() {
        XCTAssertEqual(CsvImport.parse("\u{FEFF}a,b\r\n\"x, \"\"y\"\"\",\"dòng 1\ndòng 2\"\r\n"), [["a", "b"], ["x, \"y\"", "dòng 1\ndòng 2"]])
    }

    func testLastPassCsv() throws {
        let csv = [
            "url,username,password,totp,extra,name,grouping,fav",
            "https://github.com/login,minh,pw1,JBSWY3DPEHPK3PXP,ghi chú,GitHub,Dev,0",
            "http://sn,,,,Nội dung bí mật,Ghi chú riêng,,0",
            "\"http://sn\",,,,\"NoteType:Credit Card\nLanguage:en-US\nName on Card:MINH NGUYEN\nType:Visa\nNumber:4111 1111 1111 1111\nSecurity Code:123\nStart Date:,\nExpiration Date:January,2029\nNotes:thẻ chính\",Visa,,0",
            "\"http://sn\",,,,\"NoteType:Wi-Fi Password\nSSID:NhaMinh\nPassword:wifi-pass\nConnection Type:WPA2\nNotes:\",Wi-Fi nhà,,0",
            ",,,,,,,",
        ].joined(separator: "\n")
        let r = try CsvImport.importText(csv, now: "2026-12-13T00:00:00Z")
        XCTAssertEqual(r.format, .lastpass)
        XCTAssertEqual(r.skippedRows, 0)
        XCTAssertEqual(r.items.count, 4)
        let login = r.items[0], note = r.items[1], card = r.items[2], wifi = r.items[3]
        XCTAssertEqual([login.title, login.username, login.password, login.notes, login.totp], ["GitHub", "minh", "pw1", "ghi chú", "JBSWY3DPEHPK3PXP"])
        XCTAssertEqual(login.urls, ["https://github.com/login"])
        XCTAssertEqual([note.type.rawValue, note.title, note.notes], ["note", "Ghi chú riêng", "Nội dung bí mật"])
        XCTAssertEqual(note.urls, [])
        XCTAssertEqual(card.type, .card)
        XCTAssertEqual(card.notes, "thẻ chính")
        XCTAssertEqual(card.card, CardInfo(holder: "MINH NGUYEN", number: "4111111111111111", expiry: "01/29", cvv: "123"))
        XCTAssertEqual(wifi.type, .wifi)
        XCTAssertEqual(wifi.password, "wifi-pass")
        XCTAssertEqual(wifi.wifi, WifiInfo(ssid: "NhaMinh", security: "WPA2"))
    }

    func testOtherCsvFormats() throws {
        let chrome = try CsvImport.importText("name,url,username,password,note\nshopee.vn,https://shopee.vn/,minh,pw,")
        XCTAssertEqual(chrome.format, .chrome)
        XCTAssertEqual(chrome.items.first?.urls, ["https://shopee.vn/"])
        let bw = try CsvImport.importText("folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,Gmail,,,0,https://accounts.google.com,a@gmail.com,pw,otpauth://totp/x?secret=JBSWY3DPEHPK3PXP\n,,note,Mã két,1234,,0,,,,")
        XCTAssertEqual(bw.format, .bitwarden)
        XCTAssertEqual(bw.items[0].username, "a@gmail.com")
        XCTAssertEqual(bw.items[0].totp, "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP")
        XCTAssertEqual([bw.items[1].type.rawValue, bw.items[1].title, bw.items[1].notes], ["note", "Mã két", "1234"])
        let op = try CsvImport.importText("Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\nFigma,figma.com,m@x.com,pw,,false,false,,")
        XCTAssertEqual(op.format, .onePassword)
        XCTAssertEqual(op.items[0].urls, ["https://figma.com"])
        let ff = try CsvImport.importText("\"url\",\"username\",\"password\",\"httpRealm\",\"formActionOrigin\",\"guid\",\"timeCreated\",\"timeLastUsed\",\"timePasswordChanged\"\n\"https://netflix.com\",\"m@x.com\",\"pw\",,\"https://netflix.com\",\"{x}\",\"1\",\"1\",\"1\"")
        XCTAssertEqual(ff.format, .firefox)
        XCTAssertEqual(ff.items[0].title, "netflix.com")
        XCTAssertThrowsError(try CsvImport.importText("a,b\n1,2"))
    }

    func testCsvDedupe() {
        let r = CsvImport.newOnly(existing: [item()], incoming: [item(urls: ["https://www.github.com/login"]), item(username: "khac"), item(username: "khac")])
        XCTAssertEqual(r.add.count, 1)
        XCTAssertEqual(r.duplicates, 2)
    }

    // MARK: Tên miền tương đương

    func testEquivalentDomains() {
        XCTAssertTrue(DomainMatch.matches(requestHost: "www.youtube.com", savedURLs: ["https://accounts.google.com"]))
        XCTAssertTrue(DomainMatch.matches(requestHost: "login.live.com", savedURLs: ["outlook.com"]))
        XCTAssertFalse(DomainMatch.matches(requestHost: "evilgoogle.com", savedURLs: ["google.com"]))
        XCTAssertFalse(DomainMatch.matches(requestHost: "google.com.evil.io", savedURLs: ["google.com"]))
        XCTAssertTrue(DomainMatch.equivalentSites("icloud.com", "apple.com"))
        XCTAssertFalse(DomainMatch.equivalentSites("github.com", "gitlab.com"))
    }
}

final class ConnectLinkTests: XCTestCase {
    func testParseConnectLink() {
        let url = URL(string: "usafe://connect?server=https%3A%2F%2Fsync.example.com&account=hai%40x.com")!
        let link = SyncDefaults.parseConnectLink(url)
        XCTAssertEqual(link?.server, "https://sync.example.com")
        XCTAssertEqual(link?.account, "hai@x.com")
        XCTAssertEqual(SyncDefaults.parseConnectLink(URL(string: "usafe://connect?account=a@b.c")!)?.server, SyncDefaults.server)
        XCTAssertNil(SyncDefaults.parseConnectLink(URL(string: "usafe://connect?server=http%3A%2F%2Fevil.com&account=a@b.c")!))
        XCTAssertNil(SyncDefaults.parseConnectLink(URL(string: "usafe://other?account=a@b.c")!))
        XCTAssertNil(SyncDefaults.parseConnectLink(URL(string: "https://connect?account=a@b.c")!))
    }
}

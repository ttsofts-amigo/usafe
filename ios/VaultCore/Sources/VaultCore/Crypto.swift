import CryptoKit
import Foundation
import Security
import Sodium

/// Lỗi khi làm việc với vault. Thông báo bằng tiếng Việt để hiện thẳng lên giao diện.
public enum VaultError: LocalizedError, Equatable {
    case wrongPasswordOrCorrupted
    case invalidFile(String)
    case kdfFailed

    public var errorDescription: String? {
        switch self {
        case .wrongPasswordOrCorrupted: return String(localized: "Không giải mã được: sai mật khẩu hoặc dữ liệu đã bị thay đổi.", bundle: .module)
        case .invalidFile(let why): return why
        case .kdfFailed: return String(localized: "Không sinh được khoá (thiếu bộ nhớ?).", bundle: .module)
        }
    }
}

/// Tham số Argon2id, lưu trong file vault.
public struct KdfParams: Codable, Equatable, Sendable {
    public var name: String
    public var memoryKiB: Int
    public var iterations: Int
    public var parallelism: Int
    public var salt: String // base64, 16 byte

    /// Mặc định: 32 MiB, 4 vòng, 1 luồng. Phải giống bản Chrome (src/core/crypto.ts).
    public static func makeDefault() -> KdfParams {
        KdfParams(name: "argon2id", memoryKiB: 32768, iterations: 4, parallelism: 1,
                  salt: Data(Crypto.randomBytes(16)).base64EncodedString())
    }

    public func validate() throws {
        guard name == "argon2id" else { throw VaultError.invalidFile(String(localized: "Thuật toán sinh khoá không được hỗ trợ.", bundle: .module)) }
        guard parallelism == 1 else { throw VaultError.invalidFile(String(localized: "Tham số parallelism phải bằng 1.", bundle: .module)) }
        guard (19456...262144).contains(memoryKiB) else { throw VaultError.invalidFile(String(localized: "Tham số bộ nhớ của Argon2id không hợp lệ.", bundle: .module)) }
        guard (2...20).contains(iterations) else { throw VaultError.invalidFile(String(localized: "Số vòng của Argon2id không hợp lệ.", bundle: .module)) }
        guard Data(base64Encoded: salt)?.count == 16 else { throw VaultError.invalidFile(String(localized: "Salt phải dài 16 byte.", bundle: .module)) }
    }
}

/// Các hàm mã hoá cấp thấp. Không tự viết thuật toán:
/// Argon2id lấy từ libsodium (swift-sodium), AES-256-GCM lấy từ CryptoKit của Apple.
public enum Crypto {
    static let sodium = Sodium()

    public static func randomBytes(_ count: Int) -> [UInt8] {
        var bytes = [UInt8](repeating: 0, count: count)
        let status = SecRandomCopyBytes(kSecRandomDefault, count, &bytes)
        precondition(status == errSecSuccess, String(localized: "Không lấy được số ngẫu nhiên", bundle: .module))
        return bytes
    }

    /// Master password → khoá chủ 32 byte. Chuẩn hoá NFC để mật khẩu tiếng Việt cho cùng kết quả trên mọi máy.
    public static func deriveMasterKey(password: String, params: KdfParams) throws -> SymmetricKey {
        try params.validate()
        let pw = Array(password.precomposedStringWithCanonicalMapping.utf8)
        return try argon2id(password: pw, salt: Array(Data(base64Encoded: params.salt)!),
                            memoryKiB: params.memoryKiB, iterations: params.iterations)
    }

    /// Argon2id (phiên bản 1.3, 1 luồng) qua crypto_pwhash của libsodium.
    public static func argon2id(password: [UInt8], salt: [UInt8], memoryKiB: Int, iterations: Int) throws -> SymmetricKey {
        guard let out = sodium.pwHash.hash(outputLength: 32, passwd: password, salt: salt,
                                           opsLimit: iterations, memLimit: memoryKiB * 1024, alg: .Argon2ID13)
        else { throw VaultError.kdfFailed }
        return SymmetricKey(data: out)
    }

    /// AES-256-GCM. Kết quả = nonce (12) || bản mã || tag (16), giống bản Chrome.
    public static func seal(_ plaintext: Data, key: SymmetricKey, aad: String) throws -> Data {
        let box = try AES.GCM.seal(plaintext, using: key, nonce: AES.GCM.Nonce(), authenticating: Data(aad.utf8))
        guard let combined = box.combined else { throw VaultError.kdfFailed }
        return combined
    }

    public static func open(_ combined: Data, key: SymmetricKey, aad: String) throws -> Data {
        do {
            let box = try AES.GCM.SealedBox(combined: combined)
            return try AES.GCM.open(box, using: key, authenticating: Data(aad.utf8))
        } catch {
            throw VaultError.wrongPasswordOrCorrupted
        }
    }
}

import CryptoKit
import Foundation
import LocalAuthentication
import Security

/// Giữ một bản sao khoá vault trong Keychain, chỉ lấy ra được sau khi Face ID / Touch ID thành công.
/// Mục Keychain thuộc App Group nên phần AutoFill cũng dùng được.
/// - Chỉ tồn tại trên máy này (không lên iCloud), cần máy có mật mã.
/// - Tự mất hiệu lực khi bạn thêm/xoá khuôn mặt hay vân tay (.biometryCurrentSet).
enum BiometricKeyStore {
    enum KeyError: LocalizedError {
        case status(OSStatus)
        var errorDescription: String? {
            switch self {
            case .status(errSecUserCanceled): return String(localized: "Đã huỷ.")
            case .status(errSecItemNotFound): return String(localized: "Chưa bật mở khoá bằng sinh trắc học, hoặc khuôn mặt/vân tay đã thay đổi.")
            case .status(errSecAuthFailed): return String(localized: "Xác thực không thành công.")
            case .status(let s): return String(localized: "Lỗi Keychain (\(Int(s))).")
            }
        }
    }

    private static let service = "uSafe.vaultKey"

    private static func baseQuery() -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: "vault",
            kSecAttrAccessGroup as String: AppConfig.appGroup,
        ]
    }

    static var biometryName: String {
        let ctx = LAContext()
        _ = ctx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        switch ctx.biometryType {
        case .faceID: return "Face ID"
        case .touchID: return "Touch ID"
        case .opticID: return "Optic ID"
        default: return String(localized: "sinh trắc học")
        }
    }

    static var isAvailable: Bool {
        LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
    }

    /// Có đang lưu khoá không (kiểm tra mà không hiện Face ID).
    static var isEnabled: Bool {
        let ctx = LAContext()
        ctx.interactionNotAllowed = true
        var q = baseQuery()
        q[kSecUseAuthenticationContext as String] = ctx
        q[kSecReturnAttributes as String] = true
        let status = SecItemCopyMatching(q as CFDictionary, nil)
        return status == errSecSuccess || status == errSecInteractionNotAllowed
    }

    static func save(_ key: SymmetricKey) throws {
        remove()
        var cfError: Unmanaged<CFError>?
        guard let access = SecAccessControlCreateWithFlags(
            nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet, &cfError)
        else { throw KeyError.status(errSecParam) }
        var q = baseQuery()
        q[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
        q[kSecAttrAccessControl as String] = access
        let status = SecItemAdd(q as CFDictionary, nil)
        guard status == errSecSuccess else { throw KeyError.status(status) }
    }

    /// Hiện Face ID rồi trả về khoá vault. Chạy ở luồng nền vì hàm Keychain chờ người dùng.
    static func load(reason: String) async throws -> SymmetricKey {
        try await withCheckedThrowingContinuation { cont in
            DispatchQueue.global(qos: .userInitiated).async {
                let ctx = LAContext()
                ctx.localizedReason = reason
                var q = baseQuery()
                q[kSecReturnData as String] = true
                q[kSecMatchLimit as String] = kSecMatchLimitOne
                q[kSecUseAuthenticationContext as String] = ctx
                var out: CFTypeRef?
                let status = SecItemCopyMatching(q as CFDictionary, &out)
                if status == errSecSuccess, let data = out as? Data, data.count == 32 {
                    cont.resume(returning: SymmetricKey(data: data))
                } else {
                    cont.resume(throwing: KeyError.status(status == errSecSuccess ? errSecDecode : status))
                }
            }
        }
    }

    static func remove() {
        SecItemDelete(baseQuery() as CFDictionary)
    }
}

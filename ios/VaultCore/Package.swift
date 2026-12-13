// swift-tools-version:5.9
// Phần lõi mã hoá dùng chung cho app và phần AutoFill.
// Chạy test trên Mac (không cần mở Xcode): cd ios/VaultCore && swift test
import PackageDescription

let package = Package(
    name: "VaultCore",
    defaultLocalization: "en",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "VaultCore", targets: ["VaultCore"])],
    dependencies: [
        // libsodium cho Argon2id, bản Swift do chính tác giả libsodium duy trì.
        .package(url: "https://github.com/jedisct1/swift-sodium.git", from: "0.9.1"),
    ],
    targets: [
        .target(name: "VaultCore", dependencies: [.product(name: "Sodium", package: "swift-sodium")],
                resources: [.process("Resources")]),
        .testTarget(name: "VaultCoreTests", dependencies: ["VaultCore"], resources: [.copy("vectors.json")]),
    ]
)

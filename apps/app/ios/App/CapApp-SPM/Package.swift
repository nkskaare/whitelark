// swift-tools-version: 5.9
import PackageDescription

// DO NOT MODIFY THIS FILE - managed by Capacitor CLI commands
let package = Package(
    name: "CapApp-SPM",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "CapApp-SPM",
            targets: ["CapApp-SPM"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "symlinks/capacitor-ios"),
        .package(name: "CapacitorHaptics", path: "../../../../../node_modules/.pnpm/@capacitor+haptics@9.0.0_@capacitor+core@9.1.1/node_modules/@capacitor/haptics"),
        .package(name: "CapgoCapacitorSecureStorage", path: "../../../../../node_modules/.pnpm/@capgo+capacitor-secure-storage@9.0.3_@capacitor+core@9.1.1/node_modules/@capgo/capacitor-secure-storage")
    ],
    targets: [
        .target(
            name: "CapApp-SPM",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios"),
                .product(name: "CapacitorHaptics", package: "CapacitorHaptics"),
                .product(name: "CapgoCapacitorSecureStorage", package: "CapgoCapacitorSecureStorage")
            ]
        )
    ]
)

// swift-tools-version: 5.9
// ByckrKit: ByckrKit's Swift wrapper over BYCKR's C ABI (ADR 0026), and the
// CByckr module of Byckr.xcframework. scripts/mobile/build-xcframework.mjs
// builds the xcframework beside this file and runs the tests on a simulator.
import PackageDescription

let package = Package(
    name: "ByckrKit",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "ByckrKit", targets: ["ByckrKit"])
    ],
    targets: [
        .binaryTarget(name: "CByckr", path: "Byckr.xcframework"),
        .target(name: "ByckrKit", dependencies: ["CByckr"]),
        .testTarget(name: "ByckrKitTests", dependencies: ["ByckrKit"]),
    ]
)

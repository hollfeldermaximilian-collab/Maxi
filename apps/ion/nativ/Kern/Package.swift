// swift-tools-version: 6.0
import PackageDescription

// Alles, was ohne Apples Oberfläche auskommt: läuft in beiden Apps und lässt sich auf Linux prüfen (`swift test`).
// Apple bringt CryptoKit mit, unter Linux übernimmt swift-crypto mit denselben Namen.
#if os(Linux)
let pakete: [Package.Dependency] = [.package(url: "https://github.com/apple/swift-crypto.git", from: "3.0.0")]
let krypto: [Target.Dependency] = [.product(name: "Crypto", package: "swift-crypto")]
#else
let pakete: [Package.Dependency] = []
let krypto: [Target.Dependency] = []
#endif

let package = Package(
    name: "IonKern",
    platforms: [.macOS(.v15), .iOS(.v18)],
    products: [.library(name: "IonKern", targets: ["IonKern"])],
    dependencies: pakete,
    targets: [
        .target(name: "IonKern", dependencies: krypto),
        .testTarget(name: "IonKernTests", dependencies: ["IonKern"])
    ],
    swiftLanguageModes: [.v5]
)

// swift-tools-version: 6.0
import PackageDescription

// Alles, was ohne Apples Oberfläche auskommt. So lässt es sich auch auf Linux prüfen (`swift test`).

let package = Package(
    name: "LeoKern",
    platforms: [.macOS(.v15)],
    products: [.library(name: "LeoKern", targets: ["LeoKern"])],
    targets: [
        .target(name: "LeoKern"),
        .testTarget(name: "LeoKernTests", dependencies: ["LeoKern"])
    ],
    swiftLanguageModes: [.v5]
)

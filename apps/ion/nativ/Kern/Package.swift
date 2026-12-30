// swift-tools-version: 6.0
import PackageDescription

// Alles, was ohne Apples Oberfläche auskommt. So lässt es sich auch auf Linux prüfen (`swift test`).

let package = Package(
    name: "IonKern",
    platforms: [.macOS(.v15)],
    products: [.library(name: "IonKern", targets: ["IonKern"])],
    targets: [
        .target(name: "IonKern"),
        .testTarget(name: "IonKernTests", dependencies: ["IonKern"])
    ],
    swiftLanguageModes: [.v5]
)

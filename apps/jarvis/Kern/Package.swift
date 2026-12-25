// swift-tools-version: 5.10
import PackageDescription

// Die Logik von Jarvis ohne Apple-Oberfläche: läuft in der App und lässt sich auf Linux testen (`swift test`).
let package = Package(
    name: "JarvisKern",
    defaultLocalization: "de",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "JarvisKern", targets: ["JarvisKern"])],
    targets: [
        .target(name: "JarvisKern"),
        .testTarget(name: "JarvisKernTests", dependencies: ["JarvisKern"])
    ]
)

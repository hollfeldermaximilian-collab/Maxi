// swift-tools-version: 6.0
import PackageDescription

// Alles, was beide Apps mit Apples Bausteinen tun. Die Logik ohne Apple liegt in ../Kern.
// Die Stimme rechnet sherpa-onnx (Apache 2.0), fertig gebaut vom Projekt selbst und über die Prüfsumme festgenagelt.
let sherpa = "https://github.com/k2-fsa/sherpa-onnx/releases/download/xcframework/sherpa-onnx-v2.0.4-"

let package = Package(
    name: "IonGeraet",
    defaultLocalization: "de",
    platforms: [.macOS(.v15), .iOS("26.0")],
    products: [.library(name: "IonGeraet", targets: ["IonGeraet"])],
    dependencies: [.package(path: "../Kern")],
    targets: [
        .binaryTarget(name: "SherpaMac", url: sherpa + "macos-shared-onnxruntime-static.xcframework.zip",
                      checksum: "cbd9bcae9fdb40bae1ed1420ac5d51ee22f1a6c8a472cfe3ed75d41aa9e3a075"),
        .binaryTarget(name: "SherpaIPhone", url: sherpa + "ios-shared-onnxruntime-static.xcframework.zip",
                      checksum: "0b32e79eb69e2bca443ec173a84045e91415293eb772abc64822097f0d5d5c15"),
        .target(name: "IonFang"),
        .target(name: "IonRuf"),
        .target(name: "IonGeraet", dependencies: [
            "IonFang", "IonRuf",
            .product(name: "IonKern", package: "Kern"),
            .target(name: "SherpaMac", condition: .when(platforms: [.macOS])),
            .target(name: "SherpaIPhone", condition: .when(platforms: [.iOS]))
        ])
    ],
    swiftLanguageModes: [.v5]
)

// swift-tools-version: 6.0
import PackageDescription

// Alles, was die Mac-App mit Apples Bausteinen tut. Die Logik ohne Apple liegt in ../Kern.
// Die Stimme rechnet sherpa-onnx (Apache 2.0), fertig gebaut vom Projekt selbst. Das Rahmenwerk liegt im Ordner Rahmen, nicht im Repo.
// Absichtlich keine Adresse: Xcode soll nichts aus dem Netz holen. skripte/bausteine.sh prüft es und legt es dorthin.

let package = Package(
    name: "LeoGeraet",
    defaultLocalization: "de",
    platforms: [.macOS(.v15)],
    products: [.library(name: "LeoGeraet", targets: ["LeoGeraet"])],
    dependencies: [.package(path: "../Kern")],
    targets: [
        .binaryTarget(name: "SherpaMac", path: "Rahmen/mac/sherpa-onnx.xcframework"),
        .target(name: "LeoFang"),
        .target(name: "LeoRuf"),
        .target(name: "LeoGeraet", dependencies: ["LeoFang", "LeoRuf", "SherpaMac", .product(name: "LeoKern", package: "Kern")])
    ],
    swiftLanguageModes: [.v5]
)

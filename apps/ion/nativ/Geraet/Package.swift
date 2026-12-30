// swift-tools-version: 6.0
import PackageDescription

// Alles, was beide Apps mit Apples Bausteinen tun. Die Logik ohne Apple liegt in ../Kern.
// Die Stimme rechnet sherpa-onnx (Apache 2.0), fertig gebaut vom Projekt selbst. Die beiden Rahmenwerke liegen im Ordner Rahmen, nicht im Repo.
// Absichtlich keine Adresse: Xcode soll nichts aus dem Netz holen. skripte/bausteine.sh prüft sie und legt sie dorthin.

let package = Package(
    name: "IonGeraet",
    defaultLocalization: "de",
    platforms: [.macOS(.v15), .iOS("26.0")],
    products: [.library(name: "IonGeraet", targets: ["IonGeraet"])],
    dependencies: [.package(path: "../Kern")],
    targets: [
        .binaryTarget(name: "SherpaMac", path: "Rahmen/mac/sherpa-onnx.xcframework"),
        .binaryTarget(name: "SherpaIPhone", path: "Rahmen/iphone/SherpaOnnxC.xcframework"),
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

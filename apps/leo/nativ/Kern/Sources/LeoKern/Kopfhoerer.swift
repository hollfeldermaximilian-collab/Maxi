import Foundation

/// Akku verbundener Kopfhörer aus der Geräteliste des Macs (`system_profiler SPBluetoothDataType -json`).
public enum Kopfhoerer {
    public struct Eintrag: Equatable, Sendable {
        public let name: String, akku: Int?
        public init(name: String, akku: Int?) { self.name = name; self.akku = akku }
        public var wert: Wert { .aus(["name": .text(name), "akku": akku.map { .zahl(Double($0)) }]) }
    }

    /// Je Gerät zählt die schwächere Seite; die Ladehülle zählt nicht.
    public static func lies(_ w: Wert) -> [Eintrag] {
        w["SPBluetoothDataType"].elemente.flatMap { $0["device_connected"].elemente }.flatMap { g in
            g.felder.compactMap { name, d -> Eintrag? in
                guard let art = d["device_minorType"].alsText, ["Headphones", "Headset", "Earbuds", "Hands-free"].contains(art) || art.contains("Kopfhörer") else { return nil }
                let l = ["device_batteryLevelLeft", "device_batteryLevelRight", "device_batteryLevelMain", "device_batteryLevel"].compactMap { d[$0].alsText.flatMap { Int($0.filter(\.isNumber)) } }.filter { (1...100).contains($0) }
                return Eintrag(name: name, akku: l.min())
            }
        }.sorted { $0.name < $1.name }
    }
}

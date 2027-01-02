import Foundation

/// Sieht am Inhalt eines Ordners, was seit dem letzten Blick fertig dazugekommen ist. Halb geladenes zählt erst, wenn es zweimal gleich groß dalag.
/// Rechnet nur, liest nichts: Der Ordner wird von außen hereingereicht. Zwilling: Windows/Kern/Ordnerblick.cs.
public struct Ordnerblick: Sendable {
    public struct Datei: Sendable, Equatable {
        public let name: String, groesse: Int
        public init(_ name: String, _ groesse: Int) { (self.name, self.groesse) = (name, groesse) }
    }
    private static let halb = [".crdownload", ".part", ".partial", ".download", ".opdownload", ".tmp", ".temp", ".aria2", ".!ut"]
    /// Bekannt: Größe -1. Sonst die Größe beim letzten Blick, solange die Datei noch auf ihren zweiten wartet.
    private var stand: [String: Int]?

    public init() {}

    /// So nennen Browser, was sie gerade erst laden.
    public static func unfertig(_ name: String) -> Bool { halb.contains { name.lowercased().hasSuffix($0) } }
    private static func zaehlt(_ name: String) -> Bool { !unfertig(name) && !name.hasPrefix(".") && !name.hasPrefix("~$") && !["desktop.ini", "thumbs.db"].contains(name.lowercased()) }

    /// Der erste Blick meldet nichts: Was da liegt, ist bekannt. Nur leere Dateien nicht, denn so legt Firefox das Ziel an, bevor es fertig ist.
    public mutating func sieh(_ jetzt: [Datei]) -> [Datei] {
        var neu: [String: Int] = [:], fertig: [Datei] = []
        for d in jetzt where Self.zaehlt(d.name) {
            guard let stand else { neu[d.name] = d.groesse > 0 ? -1 : 0; continue }
            guard let vorher = stand[d.name] else { neu[d.name] = d.groesse; continue }
            if vorher < 0 { neu[d.name] = -1 } else if d.groesse > 0, d.groesse == vorher { neu[d.name] = -1; fertig.append(d) } else { neu[d.name] = d.groesse }
        }
        stand = neu
        return fertig
    }
}

import Foundation

/// Was auf diesem Gerät gerade läuft, soweit es zählt, bevor Leo von selbst etwas sagt. Unbekanntes ist `nil` und nie ein Grund.
public struct Lage: Equatable, Sendable {
    public var vollbild: Bool?, spiel: Bool?, vorfuehrung: Bool?, mikrofon: Bool?, kamera: Bool?
    /// Der Mac läuft auf Akku, der Stromsparmodus ist an. Dann zeichnet die Seite sparsamer.
    public var akku: Bool?, sparsam: Bool?
    public init(vollbild: Bool? = nil, spiel: Bool? = nil, vorfuehrung: Bool? = nil, mikrofon: Bool? = nil, kamera: Bool? = nil) {
        self.vollbild = vollbild; self.spiel = spiel; self.vorfuehrung = vorfuehrung; self.mikrofon = mikrofon; self.kamera = kamera
    }
    /// - Parameters:
    ///   - selbst: Vorn liegt Leo. Sein eigenes großes Fenster ist kein Grund zu schweigen.
    ///   - randlos: macOS zeigt gerade ein Programm im Vollbild oder ohne Menüleiste.
    public static func aus(randlos: Bool, selbst: Bool, mikrofon: Bool?) -> Lage { Lage(vollbild: randlos && !selbst, mikrofon: mikrofon) }

    public var wert: Wert {
        func w(_ b: Bool?) -> Wert { b.map { Wert.ja($0) } ?? .nichts }
        return ["vollbild": w(vollbild), "spiel": w(spiel), "vorfuehrung": w(vorfuehrung), "mikrofon": w(mikrofon), "kamera": w(kamera), "akku": w(akku), "sparsam": w(sparsam)]
    }
}

import Foundation

/// Wo ein Fenster liegt, unabhängig von der Größe des Bildschirms: Anteile des nutzbaren Bereichs, 0 bis 1, gezählt von oben links.
public enum Anordnung {
    public static let arten = ["normal", "gross", "vollbild", "klein"]

    public static func anteil(_ f: CGRect, _ schirm: CGRect) -> CGRect {
        func r(_ v: Double) -> Double { (v * 10_000).rounded() / 10_000 }
        return CGRect(x: r((f.minX - schirm.minX) / schirm.width), y: r((f.minY - schirm.minY) / schirm.height), width: r(f.width / schirm.width), height: r(f.height / schirm.height))
    }
    /// Zurück auf einen Bildschirm, der inzwischen kleiner sein kann: Das Fenster bleibt ganz darin und wird nie winzig.
    public static func rahmen(_ a: CGRect, _ s: CGRect) -> CGRect {
        let b = min(s.width, max(min(200, s.width), a.width * s.width)), h = min(s.height, max(min(120, s.height), a.height * s.height))
        let x = min(s.maxX - b, max(s.minX, s.minX + a.minX * s.width)), y = min(s.maxY - h, max(s.minY, s.minY + a.minY * s.height))
        return CGRect(x: x.rounded(), y: y.rounded(), width: b.rounded(), height: h.rounded())
    }
    /// Der Bildschirm, auf dem das meiste vom Fenster liegt, sonst der nächste.
    public static func schirm(_ f: CGRect, _ schirme: [CGRect]) -> Int {
        func teil(_ s: CGRect) -> Double { let i = f.intersection(s); return i.isNull ? 0 : i.width * i.height }
        func fern(_ s: CGRect) -> Double { hypot(f.midX - s.midX, f.midY - s.midY) }
        var beste = 0
        for i in schirme.indices {
            let (a, b) = (teil(schirme[i]), teil(schirme[beste]))
            if a > b || a == b && fern(schirme[i]) < fern(schirme[beste]) { beste = i }
        }
        return beste
    }
    /// Fehlt der gemerkte Bildschirm, kommt das Fenster auf den letzten, den es noch gibt.
    public static func gibt(_ schirm: Int, _ zahl: Int) -> Int { min(max(0, schirm), max(0, zahl - 1)) }

    /// Was die Seite schickt, auf das Nötige gebracht. Unsinn wirft er, statt zu raten.
    public struct Eintrag: Equatable, Sendable {
        public let programm: String, nr: Int, schirm: Int, wie: String, anteil: CGRect
        public init(_ w: Wert) throws {
            func zahl(_ n: String) throws -> Double {
                guard let z = w[n].alsZahl, z.isFinite, z >= -1, z <= 2 else { throw LeoFehler.fehler("Dieser Fensterplatz ist unlesbar.") }
                return z
            }
            let art = w["wie"].wort ?? "normal"
            guard Anordnung.arten.contains(art), let p = w["programm"].wort, p.count <= 200 else { throw LeoFehler.fehler("Dieser Fensterplatz ist unlesbar.") }
            programm = p
            wie = art
            nr = Int(min(40, max(0, w["nr"].alsZahl ?? 0)))
            schirm = Int(min(15, max(0, w["schirm"].alsZahl ?? 0)))
            anteil = art == "normal" ? CGRect(x: try zahl("x"), y: try zahl("y"), width: try zahl("b"), height: try zahl("h")) : .zero
        }
    }
}

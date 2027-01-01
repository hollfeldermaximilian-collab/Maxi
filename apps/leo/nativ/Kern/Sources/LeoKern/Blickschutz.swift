import Foundation

/// Was Leo nicht ansieht, auch wenn er auf den Bildschirm schauen soll: Passwörter, Geld, private Fenster und was der Nutzer selbst gesperrt hat.
/// Dieselben Regeln wie auf dem PC (`Windows/Kern/Blickschutz.cs`).
public enum Blickschutz {
    public static let privatSatz = "Das ist ein privates Fenster. Da sehe ich nicht hin."
    private static let schloss = NSLock()
    nonisolated(unsafe) private static var liste: [String] = []
    nonisolated(unsafe) private static var privatAuch = false

    /// Vom Nutzer gesperrte Programme, so wie er sie genannt hat.
    public static var eigene: [String] { schloss.withLock { liste } }
    /// Hat der Nutzer private Fenster freigegeben?
    public static var privatErlaubt: Bool {
        get { schloss.withLock { privatAuch } }
        set { schloss.withLock { privatAuch = newValue } }
    }
    public static func setze(_ l: [String]) {
        let sauber = l.map { $0.split(whereSeparator: \.isWhitespace).joined(separator: " ") }.filter { let w = Steuern.woerter($0); return !w.isEmpty && w != ["leo"] && $0.count <= 60 }
        schloss.withLock { liste = Array(sauber.prefix(60)) }
    }
    /// Sperrt ein Programm oder gibt es wieder frei. Falsch, wenn sich dadurch nichts ändert.
    @discardableResult public static func merke(_ name: String, gesperrt: Bool) -> Bool {
        let vor = eigene
        if gesperrt { if !vor.contains(where: { gleich($0, name) }) { setze(vor + [name]) } } else { setze(vor.filter { !gleich($0, name) && !passt($0, kennung: "", programm: name) }) }
        return eigene != vor
    }
    private static func gleich(_ a: String, _ b: String) -> Bool { Steuern.woerter(a).joined() == Steuern.woerter(b).joined() }

    /// „Word“ meint „Microsoft Word“, „whats app“ meint „WhatsApp“, aber „Mail“ nicht „Mailbutler“.
    public static func passt(_ eintrag: String, kennung: String, programm: String) -> Bool {
        let e = Steuern.woerter(eintrag), p = Steuern.woerter(programm)
        guard !e.isEmpty else { return false }
        if !p.isEmpty, p.joined() == e.joined() || (e.count <= p.count && (0...(p.count - e.count)).contains { Array(p[$0..<($0 + e.count)]) == e }) { return true }
        return kennung.split(separator: ".").last.map { $0.lowercased() == e.joined() } ?? false
    }
    /// Der Satz dazu, wenn der Nutzer dieses Programm gesperrt hat.
    public static func eigener(kennung: String, programm: String) -> String? {
        eigene.contains { passt($0, kennung: kennung, programm: programm) } ? "„\(programm.isEmpty ? kennung : programm)“ haben Sie für mich gesperrt." : nil
    }

    /// Warum Leo ein Fenster nicht ansieht, sonst nil. `titel`: alle Titel, unter denen das System das Fenster führt.
    public static func grund(kennung: String, programm: String, titel: [String]) -> String? {
        if Steuern.unsichtbar(kennung: kennung, programm: programm) { return Steuern.gesperrt(kennung: kennung, programm: programm) }
        let tor = Steuern.woerter(programm) == ["tor", "browser"]
        guard tor || Arbeitsstand.istBrowser(kennung) else { return nil }
        if !privatErlaubt, tor || titel.contains(where: Arbeitsstand.istPrivat) { return privatSatz }
        return titel.lazy.compactMap { Steuern.gesperrteSeite(titel: $0, adresse: "") }.first
    }
}

/// Welcher Bildschirm gemeint ist, wenn jemand „der rechte“ oder „der andere“ sagt.
public enum Schirmwahl {
    /// - Parameters:
    ///   - mitten: die Mitte jedes Bildschirms, y nach unten
    ///   - haupt: Stelle des Hauptbildschirms
    ///   - jetzt: Stelle des Bildschirms, auf dem gerade gearbeitet wird
    public static func finde(_ wunsch: String, _ mitten: [(x: Double, y: Double)], haupt: Int, jetzt: Int) -> Int? {
        let w = Steuern.woerter(wunsch).joined(), n = mitten.count
        guard n > 0 else { return nil }
        if w == "haupt" { return haupt }
        if let z = Int(w) { return (1...n).contains(z) ? reihe(mitten)[z - 1] : nil }
        guard n > 1 else { return nil }
        let breit = (mitten.map(\.x).max() ?? 0) - (mitten.map(\.x).min() ?? 0) >= 200, hoch = (mitten.map(\.y).max() ?? 0) - (mitten.map(\.y).min() ?? 0) >= 200
        switch w {
        case "links": return breit ? reihe(mitten).first : nil
        case "rechts": return breit ? reihe(mitten).last : nil
        case "mitte": return breit && n % 2 == 1 ? reihe(mitten)[n / 2] : nil
        case "oben": return hoch ? mitten.indices.min { mitten[$0].y < mitten[$1].y } : nil
        case "unten": return hoch ? mitten.indices.max { mitten[$0].y < mitten[$1].y } : nil
        case "anderer": return n == 2 ? 1 - jetzt : nil
        default: return nil
        }
    }
    private static func reihe(_ m: [(x: Double, y: Double)]) -> [Int] { m.indices.sorted { m[$0].x == m[$1].x ? m[$0].y < m[$1].y : m[$0].x < m[$1].x } }
    /// Warum es den gewünschten nicht gibt.
    public static func fehlt(_ zahl: Int) -> String { zahl < 2 ? "Es ist nur ein Bildschirm angeschlossen." : "So einen Bildschirm finde ich hier nicht. Angeschlossen sind \(zahl)." }
}

import Foundation

/// Was Ion gerade tut, in einer Zeile: für die Live-Aktivität und das schwebende Fenster auf dem iPhone.
/// Entsteht allein aus den Ereignissen der Hülle. Die Seite wird dafür nicht gebraucht, denn im Hintergrund schläft sie oft.
public struct Gespraechsstand: Equatable, Sendable {
    public enum Lage: String, Sendable { case bereit, hoert, denkt, spricht, stumm, zu }
    public private(set) var lage: Lage = .zu
    /// Der letzte Satz, gekürzt. Leer, wenn gerade nichts zu lesen ist.
    public private(set) var satz = ""
    /// Der Satz kam vom Nutzer, nicht von Ion.
    public private(set) var vonIhnen = false
    /// Läuft gerade ein Gespräch, nicht nur das Warten auf „Hey Ion“?
    public var imGespraech: Bool { [.hoert, .denkt, .spricht].contains(lage) }

    private var offen = false, alles = false, stumm = false, spricht = false
    private var seit = Date.distantPast

    public init() {}

    /// Nimmt ein Ereignis auf. Wahr, wenn sich etwas Sichtbares geändert hat.
    @discardableResult
    public mutating func nimm(_ name: String, _ d: Wert, _ jetzt: Date = Date()) -> Bool {
        let vor = (lage, satz, vonIhnen)
        switch name {
        case "ohr.ruf":
            guard !stumm else { break }
            (satz, vonIhnen) = ("", true)
            geh(.hoert, jetzt)
        case "ohr.text":
            guard let t = d["text"].alsText, !t.isEmpty else { break }
            (satz, vonIhnen) = (Self.kurz(t, hinten: true), true)
            geh(d["fertig"].alsJa == true ? .denkt : .hoert, jetzt)
        case "stimme.beginnt":
            spricht = true
            if vonIhnen { (satz, vonIhnen) = ("", false) }
            geh(.spricht, jetzt)
        case "stimme.satz":
            guard let t = d["text"].alsText, !t.isEmpty else { break }
            (satz, vonIhnen) = (Self.kurz(t), false)
        case "stimme.ende":
            spricht = false
            ruhe(jetzt)
        case "ohr.stand":
            offen = d["offen"].alsJa ?? false
            alles = d["alles"].alsJa ?? false
            stumm = d["modus"].alsText == "stumm"
            if spricht { break }
            // Er denkt noch über das eben Gesagte nach. Dass das Ohr solange zugeht, gehört dazu.
            if lage == .denkt, !stumm, jetzt.timeIntervalSince(seit) < 90 { break }
            ruhe(jetzt)
        default: break
        }
        return vor != (lage, satz, vonIhnen)
    }
    /// Ruhe nach einem Gespräch: Der letzte Satz bleibt noch eine Weile stehen, dann verschwindet er.
    public mutating func raeume(_ jetzt: Date = Date()) -> Bool {
        if lage == .denkt, jetzt.timeIntervalSince(seit) > 90 { ruhe(jetzt); return true }
        guard !imGespraech, !satz.isEmpty, jetzt.timeIntervalSince(seit) > 30 else { return false }
        satz = ""
        return true
    }

    private mutating func geh(_ l: Lage, _ jetzt: Date) { lage = l; seit = jetzt }
    private mutating func ruhe(_ jetzt: Date) {
        let l: Lage = stumm ? .stumm : !offen ? .zu : alles ? .hoert : .bereit
        if l != lage { geh(l, jetzt) }
        if stumm { satz = "" }
    }

    /// Höchstens so viel, wie auf den Sperrbildschirm passt. Bei laufender Rede zählt das Ende.
    static func kurz(_ t: String, hinten: Bool = false, _ n: Int = 140) -> String {
        let s = t.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        guard s.count > n else { return s }
        if hinten {
            let e = s.suffix(n - 2)
            return "… " + (e.firstIndex(of: " ").map { String(e[e.index(after: $0)...]) } ?? String(e))
        }
        let a = s.prefix(n - 2)
        return (a.lastIndex(of: " ").map { String(a[..<$0]) } ?? String(a)) + " …"
    }
}

/// Teilstücke einer Datei, wie sie der Browserkern bei Ton verlangt.
public enum Teilstueck {
    /// - Returns: der Bereich, `nil` für die ganze Datei. Unerfüllbares wirft.
    public static func lies(_ kopf: String?, von zahl: Int) throws -> Range<Int>? {
        guard let kopf, let k = kopf.wholeMatch(of: #/\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*/#.ignoresCase()) else { return nil }
        let a = Int(k.1), z = Int(k.2)
        let r: Range<Int>
        switch (a, z) {
        case (let a?, let z?): guard a <= z else { return nil }; r = a..<min(z + 1, max(a, zahl))
        case (let a?, nil): r = a..<max(a, zahl)
        // „bytes=-500“: die letzten 500.
        case (nil, let z?): r = max(0, zahl - z)..<zahl
        case (nil, nil): return nil
        }
        guard !r.isEmpty, r.lowerBound < zahl else { throw IonFehler.nichtDa("So viel ist nicht da.") }
        return r
    }
}

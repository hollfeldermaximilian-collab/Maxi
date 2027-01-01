import Foundation

/// Zum Hochfahren läuft immer dasselbe Lied: „Back in Black“ von AC/DC. L.E.O. wählt dafür die passende Datei auf dem Gerät, gefragt wird niemand.
/// Dasselbe steht in Windows/Kern/Liedwahl.cs.
public enum Liedwahl {
    public static let titel = "Back in Black"
    public static let arten: Set<String> = ["mp3", "m4a", "wav", "aif", "aiff", "flac", "aac"]
    /// Andere Aufnahmen desselben Lieds. Sie kommen nur dran, wenn es keine bessere gibt.
    private static let anders = ["live", "karaoke", "cover", "remix", "instrumental", "tribute", "8bit", "nightcore", "slowed", "backing"]

    static func worte(_ s: String) -> [String] {
        s.lowercased().folding(options: .diacriticInsensitive, locale: nil).split { !$0.isLetter && !$0.isNumber }.map(String.init)
    }
    private static func enthaelt(_ w: [String], _ t: [String]) -> Bool {
        guard w.count >= t.count else { return false }
        return (0...(w.count - t.count)).contains { i in Array(w[i..<(i + t.count)]) == t }
    }

    /// Die beste Datei aus dem, was die Suche fand. `titel` ist der Titel aus der Datei, falls sie einen hat.
    /// Der Ordner allein genügt nicht: Das Album heißt genauso, und „Hells Bells“ liegt auch darin.
    public static func beste(_ funde: [(pfad: String, titel: String?)]) -> String? {
        let ziel = worte(titel)
        func note(_ f: (pfad: String, titel: String?)) -> Int? {
            let u = URL(fileURLWithPath: f.pfad), name = worte(u.deletingPathExtension().lastPathComponent), t = worte(f.titel ?? "")
            guard arten.contains(u.pathExtension.lowercased()), enthaelt(name, ziel) || enthaelt(t, ziel) else { return nil }
            let alles = name + t, ort = worte(f.pfad)
            var n = 0
            if t == ziel || name == ziel { n += 4 }
            if enthaelt(ort, ["ac", "dc"]) || ort.contains("acdc") { n += 3 }
            if alles.contains(where: anders.contains) { n -= 8 }
            return n
        }
        var wahl: (pfad: String, note: Int)?
        for f in funde {
            guard let n = note(f) else { continue }
            guard let w = wahl else { wahl = (f.pfad, n); continue }
            // Bei gleicher Note der kürzere Pfad, damit es jedes Mal dieselbe Datei ist.
            let gleich = f.pfad.count == w.pfad.count ? f.pfad < w.pfad : f.pfad.count < w.pfad.count
            if n > w.note || (n == w.note && gleich) { wahl = (f.pfad, n) }
        }
        return wahl?.pfad
    }
}

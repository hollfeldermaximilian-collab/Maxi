import Foundation

/// Damit die Rede nicht hakt: wann der erste Ton kommt und wie lang die Pausen zwischen den Sätzen werden, wenn das Gerät knapp rechnet. Dieselben Regeln wie auf der Webseite.
public enum Fluss {
    /// Ein Stück der Rede: Sekunden Ton, Sekunden Pause danach und ob es schon gerechnet ist.
    public struct Stueck: Equatable, Sendable {
        public let dauer: Double, pause: Double, fertig: Bool
        public init(dauer: Double, pause: Double, fertig: Bool) { self.dauer = dauer; self.pause = pause; self.fertig = fertig }
        var satz: Bool { Fluss.satz(pause) }
    }

    /// So viel länger darf eine Pause zwischen zwei Sätzen werden, und so lange darf der Beginn höchstens auf sich warten lassen.
    public static let atem = 0.16, warten = 5.0
    /// Endet hier ein Satz? Nur dort lässt sich eine Pause unauffällig dehnen.
    public static func satz(_ pause: Double) -> Bool { pause > 0.155 }
    /// Was zwischen zwei Stücken noch fehlt: Ihre eigenen stillen Ränder zählen mit. Pausen werden mit dem Tempo nur wenig kürzer. Wo keine steht (negativ), bleibt es dabei.
    public static func pause(_ p: Double, tempo: Double) -> Double { p > 0 ? max(0, p * Satzzeichen.mass(tempo) - Satzzeichen.rand) : p }
    /// So lange dauert dieser Text ungefähr. Zum Rechnen kommt fast eine halbe Sekunde Rand, der später abgeschnitten wird.
    public static func dauer(_ text: String, tempo: Double = 1) -> Double { (0.12 + 0.067 * Double(text.utf16.count)) / max(0.1, tempo) }
    public static let rand = 0.45

    /// Rechnet aus, wie lange mit dem ersten dieser Stücke noch zu warten ist und um wie viel jede Pause zwischen zwei Sätzen länger wird, damit danach nichts abreißt.
    /// - Parameters:
    ///   - je: Rechenzeit für eine Sekunde Ton
    ///   - gerechnet: So lange rechnet das Gerät schon am ersten Stück, das noch nicht fertig ist.
    ///   - ab: Sekunden, bis das erste Stück an der Reihe ist
    ///   - nachSatz: Davor endet ein Satz, dessen Pause sich noch dehnen lässt.
    public static func plan(_ l: [Stueck], je: Double, gerechnet: Double = 0, ab: Double = 0, nachSatz: Bool = false) -> (warte: Double, atem: Double) {
        var fertig = -gerechnet, t = ab, n = nachSatz ? 1.0 : 0, erst = true, luecken: [(Double, Double)] = []
        for s in l {
            if !s.fertig {
                let k = je * (s.dauer + rand)
                fertig = erst ? max(k * 0.15, fertig + k) : fertig + k
                erst = false
                luecken.append((fertig - t, n))
            }
            t += s.dauer + s.pause
            if s.satz { n += 1 }
        }
        func warte(_ a: Double) -> Double { luecken.reduce(0) { max($0, $1.0 - $1.1 * a) } }
        var a = 0.0
        while a < atem - 0.001, warte(a) > 0.04 { a += 0.08 }
        return (warte(a), a)
    }

    /// Gleiches Tempo über alle Stücke: Der Taktgeber des Modells streut je Satz um acht Prozent. Aus Buchstaben und Kommas folgt, wie lange ein deutscher Satz dieser Stimmen im Mittel dauert.
    /// Das Ergebnis ist der Faktor, um den das Stück länger werden soll.
    public static func takt(_ text: String, dauer d: Double) -> Double {
        guard d > 0.05 else { return 1 }
        return min(1.15, max(0.88, pow(soll(text) / d, 0.6)))
    }
    /// So lange braucht die Stimme für diesen deutschen Text im Mittel, bei Tempo 1.
    public static func soll(_ text: String) -> Double {
        let z = Array(text.precomposedStringWithCanonicalMapping.unicodeScalars)
        let laute = z.filter { CharacterSet.alphanumerics.contains($0) && !CharacterSet.nonBaseCharacters.contains($0) }.count
        let kommas = z.indices.dropLast().filter { ",;:".unicodeScalars.contains(z[$0]) && CharacterSet.whitespacesAndNewlines.contains(z[$0 + 1]) }.count
        return 0.786 + 0.0656 * Double(laute) + 0.134 * Double(kommas)
    }
    /// Kurze Sätze verschluckt die Stimme sonst: So viele Sekunden mehr Raum bekommen sie.
    public static func raum(_ soll: Double) -> Double { 0.3 * min(1, max(0, (3.2 - soll) / 1.2)) }
}

public extension Klang {
    /// Ein Stück mit der Pause danach. Ohne Satzzeichen ist sie negativ: Dann fällt ein Teil der eigenen Stille am Ende weg, sonst wäre dort ein Loch, wo niemand Luft holt.
    /// `pause` im Ergebnis: so viele Abtastwerte am Ende sind Stille.
    static func naht(_ ton: [Float], pause: Double, rate: Double) -> (ton: [Float], pause: Int) {
        let n = Int((abs(pause) * rate).rounded())
        if pause >= 0 { return (ton + [Float](repeating: 0, count: n), n) }
        var t = Array(ton.dropLast(min(n, ton.count / 2)))
        let blende = min(t.count / 2, Int(rate * 0.006))
        for i in 0..<blende { t[t.count - 1 - i] *= Float(i) / Float(blende) }
        return (t, 0)
    }
}

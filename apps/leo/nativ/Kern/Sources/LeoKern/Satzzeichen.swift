import Foundation

/// Macht Satzzeichen hörbar. Regeln und Werte wie `ruhe()`, `satzzeichen()`, `atme()`, `zuordnen()` und `setze()` in `quelle/stimme/arbeiter.js`.
/// Das Modell liest über ein Komma meist hinweg, über „;,“ nicht, und dem Doppelpunkt hilft ein Punkt dahinter. Also bekommt es diese Zeichen zu lesen, und jede Pause wird danach auf ihr Maß gebracht.
public enum Satzzeichen {
    /// L.E.O.s Grundtempo. Schneller gesprochen werden die Pausen nur wenig kürzer.
    public static let ruhig = 1.12
    public struct Luft: Equatable, Sendable {
        /// Buchstaben und Ziffern vor dem Zeichen; so lange soll es danach still sein, in Sekunden.
        public let davor: Int, pause: Double
        public init(_ davor: Int, _ pause: Double) { self.davor = davor; self.pause = pause }
    }

    public static func mass(_ tempo: Double) -> Double { min(1.3, max(0.8, (ruhig / max(0.1, tempo)).squareRoot())) }
    public static func buchstaben(_ t: String) -> Int { t.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) && !CharacterSet.nonBaseCharacters.contains($0) }.count }

    /// Das Maß jeder Pause in Sekunden, im Stück wie an der Naht: Nach einem langen Satz holt man länger Luft als nach „Guten Tag“.
    /// - Parameter satz: Buchstaben des Satzes, der hier endet
    public static func ruhe(_ k: Character, satz: Int) -> Double {
        switch k {
        case ".", "!", "。", "！": 0.34 + 0.2 * min(1, Double(satz) / 90).squareRoot()
        case "?", "…", "？": 0.39 + 0.2 * min(1, Double(satz) / 90).squareRoot()
        case ":", "：": 0.3
        case ",", "，", "、": 0.18
        default: 0.22
        }
    }

    private static func muster(_ m: String, _ o: NSRegularExpression.Options = []) -> NSRegularExpression {
        do { return try NSRegularExpression(pattern: m, options: o) } catch { preconditionFailure("Muster: \(m)") }
    }
    private static let zeichen = muster(#"([.!?…]+|[,;:])(["“”)\]]*)\s+(?=\S)|\s[–—-]\s+(?=\S)"#)
    private static let klein = muster(#"^[„"“(]?\p{Ll}"#)
    private static let abkuerzung = muster(#"(?<!\p{L})(?:\p{L}|Dr|St|Nr|Prof)$"#)
    private static let einWort = muster(#"^[„"“(]?[^\s,;.:!?]+([,;.:!?])"#)
    private static let anrede = muster(#"^[„"“(]?(?:Sürr|Sir)(?!\p{L})"#)
    private static let ende = muster(#"[.!?…:;]\s"#)
    private static func passt(_ m: NSRegularExpression, _ t: String) -> Bool { m.firstMatch(in: t, range: NSRange(location: 0, length: t.utf16.count)) != nil }

    /// Der Text für das Modell und zu jedem Zeichen darin die Pause. Vor einer Anrede ist fast keine, ein einzelnes Wort zwischen zwei Zeichen, etwa ein Glied einer Aufzählung, bekommt eine kurze.
    public static func lies(_ t: String, tempo: Double = ruhig) -> (text: String, luft: [Luft]) {
        let n = t as NSString, m = mass(tempo)
        var text = "", luft: [Luft] = [], von = 0, anfang = 0
        for f in zeichen.matches(in: t, range: NSRange(location: 0, length: n.length)) {
            let ort = f.range, vor = n.substring(to: ort.location), nach = n.substring(from: ort.location + ort.length), ganz = n.substring(with: ort)
            text += n.substring(with: NSRange(location: von, length: ort.location - von))
            von = ort.location + ort.length
            let k: Character = f.range(at: 1).location == NSNotFound ? "–" : (n.substring(with: f.range(at: 1)).last ?? "–")
            if k == "." || k == "…", passt(klein, nach) { text += ganz; continue }
            if k == ".", passt(abkuerzung, vor) { text += ganz; continue }
            var s = ruhe(k, satz: buchstaben(n.substring(with: NSRange(location: anfang, length: ort.location - anfang)))), ruf = false
            if k == "," {
                let v = vor as NSString
                let ab = ende.matches(in: vor, range: NSRange(location: 0, length: v.length)).last.map { $0.range.location + $0.range.length } ?? 0
                let satz = v.substring(from: ab), reihe = satz.contains(","), glied = satz.components(separatedBy: ", ").last ?? ""
                let allein = einWort.firstMatch(in: nach, range: NSRange(location: 0, length: nach.utf16.count)).map { (nach as NSString).substring(with: $0.range(at: 1)) }
                ruf = passt(anrede, nach) || !reihe && allein.map { ".:!?".contains($0) } ?? false
                let wort = allein != nil || reihe && glied.trimmingCharacters(in: .whitespacesAndNewlines).rangeOfCharacter(from: .whitespacesAndNewlines) == nil
                if ruf { s = 0.04 } else if wort { s = 0.12 }
            }
            if ".!?…".contains(k) { anfang = von }
            luft.append(Luft(buchstaben(vor), s * m))
            let zu = f.range(at: 2).location == NSNotFound ? "" : n.substring(with: f.range(at: 2))
            text += k == "," && !ruf ? ";," + zu + " " : k == ":" ? ":." + zu + " " : ganz
        }
        return (text + n.substring(from: von), luft)
    }

    /// So lang darf Stille ohne Satzzeichen höchstens sein, so viel Spiel bleibt jeder Pause nach beiden Seiten, und so leise muss es sein, wo eine fehlende Satzpause hinkommt. `rand`: Stille vorn und hinten am Stück.
    static let lose = 0.07, spiel = 0.15, leise: Float = 0.03
    public static let rand = 0.1

    /// Bringt jede Pause auf ihr Maß. Am Zeichen wird eine zu kurze länger und eine zu lange kürzer. Stille ohne Zeichen ist ein Verschlusslaut und wird höchstens `lose` lang.
    /// Endet ein Satz ganz ohne Stille, kommt die Pause an die leiseste Stelle in der Nähe, aber nur, wenn dort fast nichts klingt. Ein Komma ohne Stille bleibt, wie es ist: Gemessen träfe die Pause dort jedes zweite Mal mitten in ein Wort.
    /// Gemessen wird in Rahmen von fünf Millisekunden, am Rand nie; Stille zählt ab dreißig.
    public static func atme(_ ton: [Float], rate: Double, luft: [Luft], buchstaben: Int) -> [Float] {
        let f = max(1, Int(rate / 200)), m = ton.count / f, s = Double(f) / rate, ganz = Double(ton.count) / rate, alle = Double(max(1, buchstaben))
        guard m > 42 else { return ton }
        var e = [Float](repeating: 0, count: m), still: [(von: Double, bis: Double)] = [], plan: [(von: Double, bis: Double, soll: Double)] = [], v = -1, lang = 0.0
        for i in 0..<m {
            var q: Float = 0
            for k in i * f..<(i + 1) * f { q += ton[k] * ton[k] }
            e[i] = (q / Float(f)).squareRoot()
        }
        for i in 20..<m - 20 {
            if e[i] < 0.0042 { if v < 0 { v = i } } else if v >= 0 { if i - v >= 6 { still.append((Double(v) * s, Double(i) * s)) }; v = -1 }
        }
        let zu = zuordnen(still, luft, laenge: ganz, buchstaben: buchstaben), da = Set(zu.values)
        for (i, x) in still.enumerated() {
            let d = x.bis - x.von, soll = zu[i].map { luft[$0].pause } ?? 0
            if d >= lose { lang += d }
            plan.append((x.von, x.bis, soll > lose ? max(soll * (1 - spiel), min(soll * (1 + spiel), d)) : min(lose, d)))
        }
        for (k, l) in luft.enumerated() where !da.contains(k) && l.pause >= 0.2 {
            var ort = 0.08 + Double(l.davor) / alle * max(0.1, ganz - lang - rand), g = -1, w = 1e9
            for x in still where x.von < ort && x.bis - x.von >= lose { ort += x.bis - x.von }
            let a = max(21, Int(((ort - 0.22) / s).rounded())), b = min(m - 21, Int(((ort + 0.22) / s).rounded()))
            for i in a..<max(a, b + 1) {
                let laut = (e[i - 1] + e[i] + e[i + 1]) / 3, t = Double(i) * s, wert = Double(laut / leise) + abs(t - ort) * 4
                if laut < leise, wert < w, !still.contains(where: { t > $0.von - 0.06 && t < $0.bis + 0.06 }) { w = wert; g = i }
            }
            if g >= 0 { plan.append((Double(g) * s, Double(g + 1) * s, l.pause)) }
        }
        return setze(ton, rate: rate, plan: plan.sorted { $0.von < $1.von })
    }

    /// Welche Stille gehört zu welchem Zeichen? Verglichen wird, wie viel bis dahin gesprochen ist, mit dem Anteil der Buchstaben davor; die Reihenfolge bleibt. Je kürzer eine Stille, desto genauer muss sie liegen.
    public static func zuordnen(_ still: [(von: Double, bis: Double)], _ luft: [Luft], laenge: Double, buchstaben: Int) -> [Int: Int] {
        let p = still.count, l = luft.count
        var weg = 0.0, ort: [Double] = []
        for x in still { ort.append(x.von - weg - 0.05); if x.bis - x.von >= lose { weg += x.bis - x.von } }
        let rede = max(0.1, laenge - weg - rand), alle = Double(max(1, buchstaben))
        var w = [[Double]](repeating: [Double](repeating: 1e9, count: l + 1), count: p + 1)
        var h = [[Int]](repeating: [Int](repeating: 0, count: l + 1), count: p + 1)
        w[0][0] = 0
        for i in 0...p {
            for k in 0...l {
                let d = i > 0 ? still[i - 1].bis - still[i - 1].von : 0
                func nimm(_ x: Double, _ r: Int) { if x < w[i][k] { w[i][k] = x; h[i][k] = r } }
                if i > 0 { nimm(w[i - 1][k] + (d < lose ? 0.5 * d : 0.1 + d), 1) }
                if k > 0 { nimm(w[i][k - 1] + 0.35, 2) }
                if i > 0, k > 0 {
                    let soll = Double(luft[k - 1].davor) / alle * rede
                    nimm(w[i - 1][k - 1] + abs(ort[i - 1] - soll) + max(0, 0.24 - 2 * d), 3)
                }
            }
        }
        var aus: [Int: Int] = [:], i = p, k = l
        while i + k > 0 {
            switch h[i][k] {
            case 3: i -= 1; k -= 1; aus[i] = k
            case 1: i -= 1
            default: k -= 1
            }
        }
        return aus
    }

    /// Von jeder Stille bleiben die Ränder, in der Mitte kommt Ruhe dazu oder fällt weg; acht Millisekunden Blende, so knackt nichts.
    private static func setze(_ ton: [Float], rate: Double, plan: [(von: Double, bis: Double, soll: Double)]) -> [Float] {
        var aus: [Float] = [], von = 0
        let weich = Int((rate * 0.008).rounded())
        aus.reserveCapacity(ton.count + Int(rate))
        func nimm(bis: Int, blende: Bool) {
            let a = aus.count, n = bis - von, w = min(weich, n)
            aus += ton[von..<bis]
            for i in 0..<w {
                if von > 0 { aus[a + i] *= Float(i) / Float(w) }
                if blende { aus[a + n - 1 - i] *= Float(i) / Float(w) }
            }
        }
        for x in plan {
            let a = Int((x.von * rate).rounded()), b = Int((x.bis * rate).rounded()), z = Int((x.soll * rate).rounded()), halb = min(z, b - a) / 2
            guard abs(z - b + a) >= weich / 2 else { continue }
            nimm(bis: a + halb, blende: true)
            aus += [Float](repeating: 0, count: z - 2 * halb)
            von = b - halb
        }
        guard von > 0 else { return ton }
        nimm(bis: ton.count, blende: false)
        return aus
    }
}

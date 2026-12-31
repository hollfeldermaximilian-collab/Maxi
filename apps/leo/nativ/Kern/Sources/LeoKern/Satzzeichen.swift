import Foundation

/// Macht Satzzeichen hörbar. Regeln und Werte wie `satzzeichen()`, `zuordnen()` und `dehne()` in `quelle/stimme/arbeiter.js`.
/// Das Modell liest über ein Komma meist hinweg, über ein Semikolon nicht. Also bekommt es Semikolons zu lesen, und jede Pause wird danach auf ihr Maß gebracht.
public enum Satzzeichen {
    /// L.E.O.s ruhiges Grundtempo. Schneller gesprochen werden die Pausen nur wenig kürzer.
    public static let ruhig = 0.88
    public struct Luft: Equatable, Sendable {
        /// Buchstaben und Ziffern vor dem Zeichen; so lange soll es danach still sein, in Sekunden.
        public let davor: Int, pause: Double
        public init(_ davor: Int, _ pause: Double) { self.davor = davor; self.pause = pause }
    }

    public static func mass(_ tempo: Double) -> Double { min(1.3, max(0.8, (ruhig / max(0.1, tempo)).squareRoot())) }
    public static func buchstaben(_ t: String) -> Int { t.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) && !CharacterSet.nonBaseCharacters.contains($0) }.count }

    private static func muster(_ m: String, _ o: NSRegularExpression.Options = []) -> NSRegularExpression {
        do { return try NSRegularExpression(pattern: m, options: o) } catch { preconditionFailure("Muster: \(m)") }
    }
    private static let zeichen = muster(#"([.!?…]+|[,;:])(["“”)\]]*)\s+(?=\S)|\s[–—-]\s+(?=\S)"#)
    private static let klein = muster(#"^[„"“(]?\p{Ll}"#)
    private static let abkuerzung = muster(#"(?<!\p{L})(?:\p{L}|Dr|St|Nr|Prof)$"#)
    private static let einWort = muster(#"^[„"“(]?[^\s,;.:!?]+[,;.:!?]"#)
    private static let nebensatz = muster(#"^[„"“(]?(?:dass|ob|weil|wenn|wie|was|wo|wer|als|denn|der|die|das|dem|den|deren|dessen|welche[rnms]?|damit|sodass|obwohl|bevor|nachdem|während)(?!\p{L})"#, .caseInsensitive)
    private static let ende = muster(#"[.!?…:;]\s"#)
    private static func passt(_ m: NSRegularExpression, _ t: String) -> Bool { m.firstMatch(in: t, range: NSRange(location: 0, length: t.utf16.count)) != nil }

    /// Der Text für das Modell und zu jedem Zeichen darin die Pause. Ein einzelnes Wort zwischen zwei Zeichen, eine Anrede oder ein Glied einer Aufzählung, behält sein Komma und eine kurze Pause.
    public static func lies(_ t: String, tempo: Double = ruhig) -> (text: String, luft: [Luft]) {
        let n = t as NSString, m = mass(tempo)
        var text = "", luft: [Luft] = [], von = 0
        for f in zeichen.matches(in: t, range: NSRange(location: 0, length: n.length)) {
            let ort = f.range, vor = n.substring(to: ort.location), nach = n.substring(from: ort.location + ort.length), ganz = n.substring(with: ort)
            text += n.substring(with: NSRange(location: von, length: ort.location - von))
            von = ort.location + ort.length
            let k: Character = f.range(at: 1).location == NSNotFound ? "–" : (n.substring(with: f.range(at: 1)).last ?? "–")
            let punkt = k == "." || k == "…"
            if punkt && passt(klein, nach) || k == "." && passt(abkuerzung, vor) { text += ganz; continue }
            var wort = passt(einWort, nach)
            if !wort && k == "," {
                let v = vor as NSString
                let ab = ende.matches(in: vor, range: NSRange(location: 0, length: v.length)).last.map { $0.range.location + $0.range.length } ?? 0
                let satz = v.substring(from: ab), glied = satz.components(separatedBy: ", ").last ?? ""
                wort = satz.contains(",") && glied.trimmingCharacters(in: .whitespacesAndNewlines).rangeOfCharacter(from: .whitespacesAndNewlines) == nil
            }
            let s: Double
            switch k {
            case ".", "!": s = 0.66
            case "…": s = 0.7
            case "?": s = 0.74
            case ":": s = 0.46
            case ",": s = wort ? 0.17 : passt(nebensatz, nach) ? 0.25 : 0.33
            default: s = 0.38
            }
            luft.append(Luft(buchstaben(vor), s * m))
            text += k == "," && !wort ? ";" + n.substring(with: f.range(at: 2)) + " " : ganz
        }
        return (text + n.substring(from: von), luft)
    }

    /// Atempausen im fertigen Ton, in Abtastwerten. Alles unter 70 Millisekunden ist nur ein Verschlusslaut.
    public static func pausen(_ ton: [Float], rate: Double) -> [Range<Int>] {
        let f = max(1, Int(rate / 200)), m = ton.count / f
        var l: [Range<Int>] = [], von = -1
        for i in stride(from: 20, to: m - 20, by: 1) {
            var q: Float = 0
            for k in i * f..<(i + 1) * f { q += ton[k] * ton[k] }
            if (q / Float(f)).squareRoot() < 0.0042 { if von < 0 { von = i } }
            else if von >= 0 { if i - von >= 14 { l.append(von * f..<i * f) }; von = -1 }
        }
        return l
    }

    /// Welche Stille gehört zu welchem Zeichen? Verglichen wird, wie viel bis dahin gesprochen ist, mit dem Anteil der Buchstaben davor; die Reihenfolge bleibt.
    /// Findet sich zu einem Zeichen keine Stille, bleibt die Stelle, wie sie ist: Eine Pause mitten im Wort klänge schlimmer als keine.
    public static func zuordnen(_ pausen: [(von: Double, bis: Double)], _ luft: [Luft], laenge: Double, buchstaben: Int) -> [Int: Int] {
        let p = pausen.count, l = luft.count
        var still = 0.0, ort: [Double] = []
        for x in pausen { ort.append(x.von - still); still += x.bis - x.von }
        let rede = max(0.1, laenge - still), alle = Double(max(1, buchstaben))
        var w = [[Double]](repeating: [Double](repeating: 1e9, count: l + 1), count: p + 1)
        var h = [[Int]](repeating: [Int](repeating: 0, count: l + 1), count: p + 1)
        w[0][0] = 0
        for i in 0...p {
            for k in 0...l {
                if i > 0 {
                    let a = w[i - 1][k] + 0.1 + pausen[i - 1].bis - pausen[i - 1].von
                    if a < w[i][k] { w[i][k] = a; h[i][k] = 1 }
                }
                if k > 0 {
                    let b = w[i][k - 1] + 0.55
                    if b < w[i][k] { w[i][k] = b; h[i][k] = 2 }
                }
                if i > 0, k > 0 {
                    let soll = Double(luft[k - 1].davor) / alle * rede
                    let c = w[i - 1][k - 1] + abs(ort[i - 1] - soll)
                    if c < w[i][k] { w[i][k] = c; h[i][k] = 3 }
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

    /// Verlängert die Stille an jedem Satzzeichen auf ihr Maß. Der gesprochene Ton bleibt unverändert.
    public static func dehne(_ ton: [Float], rate: Double, luft: [Luft], buchstaben: Int) -> [Float] {
        guard !luft.isEmpty, !ton.isEmpty else { return ton }
        let l = pausen(ton, rate: rate)
        let zeiten = l.map { (von: Double($0.lowerBound) / rate, bis: Double($0.upperBound) / rate) }
        let zu = zuordnen(zeiten, luft, laenge: Double(ton.count) / rate, buchstaben: buchstaben)
        var aus: [Float] = [], von = 0
        let weich = Int(rate * 0.008)
        for i in zu.keys.sorted() {
            guard let k = zu[i] else { continue }
            let fehlt = Int((luft[k].pause * rate).rounded()) - l[i].count
            guard fehlt > 0 else { continue }
            let m = (l[i].lowerBound + l[i].upperBound) / 2
            aus += ton[von..<m]
            for q in 0..<min(weich, m - von) { aus[aus.count - 1 - q] *= Float(q) / Float(weich) }
            aus += [Float](repeating: 0, count: fehlt)
            von = m
        }
        return von == 0 ? ton : aus + ton[von...]
    }
}

import Foundation

/// Welche Stimmen es gibt und wie sie gerechnet werden (`stimme.json`). Jede Stimme ist eine Mischung aus den Stilen, die das Modell mitbringt.
public struct Stimmwahl: Sendable, Equatable {
    public struct Stimme: Sendable, Equatable {
        public let name: String, klang: [Int: Double]
        /// Tonhöhe als Faktor, dazu Dezibel für die Tiefen und die Höhen.
        public let hoehe: Double, waerme: [Double]
    }
    public let stimmen: [Stimme], schritte: Int, tempo: Double

    public init(_ w: Wert) throws {
        stimmen = w["stimmen"].elemente.compactMap { s in
            let k = s["klang"].felder.reduce(into: [Int: Double]()) { a, e in if let n = Int(e.key), let v = e.value.alsZahl, v != 0 { a[n] = v } }
            if k.isEmpty { return nil }
            let warm: [Double] = s["waerme"].elemente.compactMap { $0.alsZahl }.map { min(8, max(-8, $0)) }
            return Stimme(name: s["name"].wort ?? "Ion", klang: k, hoehe: min(1.2, max(0.85, s["hoehe"].alsZahl ?? 1)), waerme: warm.count == 2 ? warm : [])
        }
        guard !stimmen.isEmpty else { throw IonFehler.fehler("In stimme.json steht keine Stimme.") }
        schritte = min(16, max(3, w["rechnen"]["app"]["schritte"].alsGanz ?? w["schritte"].alsGanz ?? 8))
        tempo = min(1.4, max(0.7, w["rechnen"]["app"]["tempo"].alsZahl ?? w["tempo"].alsZahl ?? 1))
    }

    /// Nummer oder Name; Unbekanntes wird zur ersten.
    public func nummer(_ w: Wert) -> Int {
        if let n = w.alsGanz { return stimmen.indices.contains(n) ? n : 0 }
        return w.wort.flatMap { t in stimmen.firstIndex { $0.name.caseInsensitiveCompare(t) == .orderedSame } } ?? 0
    }

    /// Baut aus der Stimmdatei des Modells eine neue, in der Sprecher 0, 1, … genau diese Mischungen sind.
    /// Aufbau: sechs 64-Bit-Zahlen (Anzahl, Zeilen, Breite je Tabelle), dann beide Tabellen als 32-Bit-Kommazahlen.
    public func datei(_ roh: Data) throws -> Data {
        let kaputt = IonFehler.fehler("Die Stimmdatei ist beschädigt.")
        let d = Data(roh)
        guard d.count > 48 else { throw kaputt }
        func ganz(_ i: Int) -> Int {
            var z: UInt64 = 0
            for j in 0..<8 { z |= UInt64(d[8 * i + j]) << UInt64(8 * j) }
            return Int(truncatingIfNeeded: z)
        }
        let k: [Int] = (0..<6).map(ganz)
        guard k.allSatisfy({ (1...4096).contains($0) }), k[0] == k[3] else { throw kaputt }
        let alle: Int = k[0], a: Int = k[1] * k[2], b: Int = k[4] * k[5], zahlen: Int = alle * (a + b)
        guard d.count == 48 + 4 * zahlen else { throw kaputt }
        for s in stimmen { for nr in s.klang.keys where nr < 0 || nr >= alle { throw kaputt } }
        var z = [Float](repeating: 0, count: zahlen)
        d.dropFirst(48).withUnsafeBytes { r in
            for i in 0..<zahlen { z[i] = Float(bitPattern: UInt32(littleEndian: r.loadUnaligned(fromByteOffset: 4 * i, as: UInt32.self))) }
        }
        /// Mischt eine Tabelle: für jede Stimme die gewichtete Summe ihrer Stile.
        func tabelle(_ ab: Int, _ n: Int) -> [Float] {
            var l: [Float] = []
            for s in stimmen {
                var summe = [Double](repeating: 0, count: n)
                for (nr, gewicht) in s.klang { for i in 0..<n { summe[i] += gewicht * Double(z[ab + nr * n + i]) } }
                l += summe.map { Float($0) }
            }
            return l
        }
        var aus = Data()
        let kopf: [Int] = [stimmen.count, k[1], k[2], stimmen.count, k[4], k[5]]
        for v in kopf { withUnsafeBytes(of: Int64(v).littleEndian) { aus.append(contentsOf: $0) } }
        for v in tabelle(0, a) + tabelle(alle * a, b) { withUnsafeBytes(of: v.bitPattern.littleEndian) { aus.append(contentsOf: $0) } }
        return aus
    }
}

public enum Klang {
    /// Der letzte Schliff für gerechnete Sprache: Wärme, gleiche Lautstärke, Stille am Rand weg, Tonhöhe. Dieselben Schritte wie auf der Webseite.
    public static func schliff(_ roh: [Float], rate: Double, hoehe: Double = 1, waerme: [Double] = []) -> [Float] {
        var x = roh
        if waerme.count == 2 { regler(&x, rate, 250, waerme[0], hoch: false); regler(&x, rate, 4500, waerme[1], hoch: true) }
        let breite = max(1, Int(rate / 200)), m = x.count / breite
        guard m > 2 else { return [] }
        var staerke = [Float](repeating: 0, count: m)
        for i in 0..<m {
            var q: Float = 0
            for k in i * breite..<(i + 1) * breite { q += x[k] * x[k] }
            staerke[i] = (q / Float(breite)).squareRoot()
        }
        let laut = staerke.max() ?? 0
        guard laut > 0.0005 else { return [] }
        let rede = staerke.filter { $0 > laut * 0.12 }
        let quadrate = rede.reduce(Float(0)) { $0 + $1 * $1 }
        let mittel = Double((quadrate / Float(max(1, rede.count))).squareRoot())
        let spitze = Double(x.reduce(Float(0)) { max($0, abs($1)) })
        let wunsch = min(3, max(0.6, pow(0.19 / mittel, 0.75)))
        let g = Float(min(wunsch, 0.93 / spitze)), still = 0.0042 / g
        guard var a = staerke.firstIndex(where: { $0 >= still }), var b = staerke.lastIndex(where: { $0 >= still }) else { return [] }
        a = max(0, a - 6) * breite
        b = min(x.count, (b + 14) * breite)
        var aus = hoeher(Array(x[a..<b]), hoehe)
        for i in aus.indices { aus[i] *= g }
        let blende = min(aus.count / 2, Int(rate * 0.006))
        for i in 0..<blende { let k = Float(i) / Float(blende); aus[i] *= k; aus[aus.count - 1 - i] *= k }
        return aus
    }

    /// Sanfter Regler: hebt oder senkt alles unter oder über einer Frequenz um einige Dezibel.
    static func regler(_ x: inout [Float], _ rate: Double, _ f: Double, _ db: Double, hoch: Bool) {
        let gross = pow(10, db / 40), w = 2 * Double.pi * f / rate, c = cos(w), v: Double = hoch ? -1 : 1
        let q = 2 * gross.squareRoot() * sin(w) * 0.5.squareRoot(), p = gross + 1, m = gross - 1
        let n = p + v * m * c + q
        let b0 = gross * (p - v * m * c + q) / n
        let b1 = v * 2 * gross * (m - v * p * c) / n
        let b2 = gross * (p - v * m * c - q) / n
        let a1 = -v * 2 * (m + v * p * c) / n
        let a2 = (p + v * m * c - q) / n
        var s = 0.0, u = 0.0
        for i in x.indices {
            let e = Double(x[i]), y = b0 * e + s
            s = b1 * e - a1 * y + u
            u = b2 * e - a2 * y
            x[i] = Float(y)
        }
    }

    /// Hebt den Ton um den Faktor `hoehe`, indem es schneller abtastet. Das Stück wird dabei um denselben Faktor kürzer;
    /// wer es vorher um `hoehe` langsamer rechnen lässt, bekommt die gewohnte Dauer.
    public static func hoeher(_ t: [Float], _ hoehe: Double) -> [Float] {
        guard abs(hoehe - 1) > 0.002, hoehe > 0.5, hoehe < 2, t.count > 4 else { return t }
        let n = Int(Double(t.count - 1) / hoehe) + 1, letzter = t.count - 1
        var aus = [Float](repeating: 0, count: n)
        for i in 0..<n {
            let ort = Double(i) * hoehe, k = min(letzter, Int(ort)), x = Float(ort - Double(k))
            // Kubisch zwischen vier Nachbarn: weich genug für Sprache bei 44,1 kHz.
            let a = t[max(0, k - 1)], b = t[k], c = t[min(letzter, k + 1)], d = t[min(letzter, k + 2)]
            let c1 = 0.5 * (c - a)
            let c2 = a - 2.5 * b + 2 * c - 0.5 * d
            let c3 = 0.5 * (d - a) + 1.5 * (b - c)
            aus[i] = ((c3 * x + c2) * x + c1) * x + b
        }
        return aus
    }
}

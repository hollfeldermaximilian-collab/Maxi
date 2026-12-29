import Foundation

/// Welche Stimmen es gibt und wie sie gerechnet werden (`stimme.json`). Jede Stimme ist eine Mischung aus den Stilen, die das Modell mitbringt.
public struct Stimmwahl: Sendable, Equatable {
    public struct Stimme: Sendable, Equatable { public let name: String, klang: [Int: Double] }
    public let stimmen: [Stimme], schritte: Int, tempo: Double

    public init(_ w: Wert) throws {
        stimmen = w["stimmen"].elemente.compactMap { s in
            let k = s["klang"].felder.reduce(into: [Int: Double]()) { a, e in if let n = Int(e.key), let v = e.value.alsZahl, v != 0 { a[n] = v } }
            return k.isEmpty ? nil : Stimme(name: s["name"].wort ?? "Ion", klang: k)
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

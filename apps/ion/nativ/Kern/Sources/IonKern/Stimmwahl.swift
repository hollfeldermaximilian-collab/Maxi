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
        let k = (0..<6).map { i in Int(truncatingIfNeeded: (0..<8).reduce(UInt64(0)) { $0 | UInt64(d[i * 8 + $1]) << (8 * UInt64($1)) }) }
        guard k.allSatisfy({ (1...4096).contains($0) }), k[0] == k[3] else { throw kaputt }
        let a = k[1] * k[2], b = k[4] * k[5]
        guard d.count == 48 + 4 * k[0] * (a + b), stimmen.allSatisfy({ $0.klang.keys.allSatisfy { (0..<k[0]).contains($0) } }) else { throw kaputt }
        let z: [Float] = d.dropFirst(48).withUnsafeBytes { r in (0..<k[0] * (a + b)).map { Float(bitPattern: UInt32(littleEndian: r.loadUnaligned(fromByteOffset: $0 * 4, as: UInt32.self))) } }
        func tabelle(_ ab: Int, _ n: Int) -> [Float] {
            stimmen.flatMap { s in (0..<n).map { i in Float(s.klang.reduce(0.0) { $0 + $1.value * Double(z[ab + $1.key * n + i]) }) } }
        }
        var aus = Data()
        for v in [stimmen.count, k[1], k[2], stimmen.count, k[4], k[5]] { withUnsafeBytes(of: Int64(v).littleEndian) { aus.append(contentsOf: $0) } }
        for v in tabelle(0, a) + tabelle(k[0] * a, b) { withUnsafeBytes(of: v.bitPattern.littleEndian) { aus.append(contentsOf: $0) } }
        return aus
    }
}

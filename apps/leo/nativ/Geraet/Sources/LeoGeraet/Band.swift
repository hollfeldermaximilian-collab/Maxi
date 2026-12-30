import AVFoundation
import Synchronization

/// Das Band, von dem Leo spricht: Der Rechner schreibt hinten an, der Tonfaden spielt vorn ab. Ohne Sperren, denn der Tonfaden darf nie warten.
/// Die Stelle überlebt einen Neubau des Motors, etwa wenn Kopfhörer dazukommen.
final class Band: @unchecked Sendable {
    static let rate = 44_100.0
    static let form = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false)!
    /// 95 Sekunden, eine Zweierpotenz.
    private static let groesse = 1 << 22
    /// So viel Gespieltes bleibt stehen, damit man zurückspringen kann.
    private static let nachher = Int(rate) * 2

    private let ton = UnsafeMutablePointer<Float>.allocate(capacity: Band.groesse)
    private let geschrieben = Atomic<Int>(0), gelesen = Atomic<Int>(0), verworfen = Atomic<Int>(0)
    private let ziel = Atomic<UInt32>(Float(1).bitPattern), haelt = Atomic<Bool>(false), laut = Atomic<UInt32>(0)
    /// Gehört dem Tonfaden.
    private var staerke: Float = 1

    init() { ton.initialize(repeating: 0, count: Self.groesse) }
    deinit { ton.deallocate() }

    // MARK: Tonfaden

    func knoten() -> AVAudioSourceNode {
        AVAudioSourceNode(format: Self.form) { [self] _, _, n, liste in
            let l = UnsafeMutableAudioBufferListPointer(liste)
            if let p = l.first?.mData?.assumingMemoryBound(to: Float.self) { spiele(p, Int(n)) }
            return noErr
        }
    }

    func spiele(_ aus: UnsafeMutablePointer<Float>, _ n: Int) {
        var p = gelesen.load(ordering: .acquiring)
        let ende = geschrieben.load(ordering: .acquiring), weg = verworfen.load(ordering: .acquiring)
        let stumm = haelt.load(ordering: .acquiring) || weg > p
        // Steht das Band, bleibt die Stelle unberührt; nur dann darf jemand sie von außen versetzen.
        if stumm, staerke <= 0, weg <= p { aus.update(repeating: 0, count: n); laut.store(0, ordering: .relaxed); return }
        let soll: Float = stumm ? 0 : Float(bitPattern: ziel.load(ordering: .relaxed))
        // Verstummen in 12 ms, absenken in 80 ms: ohne Knacken, aber sofort.
        let schritt = Float(1 / ((stumm ? 0.012 : 0.08) * Self.rate))
        var summe: Float = 0, i = 0
        while i < n {
            if staerke < soll { staerke = min(soll, staerke + schritt) } else if staerke > soll { staerke = max(soll, staerke - schritt) }
            if stumm, staerke <= 0 { break }
            var v: Float = 0
            if p < ende { v = ton[p & (Self.groesse - 1)] * staerke; p += 1 }
            aus[i] = v
            summe += v * v
            i += 1
        }
        while i < n { aus[i] = 0; i += 1 }
        if staerke <= 0, weg > p { p = weg; staerke = Float(bitPattern: ziel.load(ordering: .relaxed)) }
        gelesen.store(p, ordering: .releasing)
        laut.store((summe / Float(max(1, n))).squareRoot().bitPattern, ordering: .relaxed)
    }

    // MARK: Alle anderen

    /// Stelle, die gerade gespielt wird, und Ende des Beschriebenen, in Abtastwerten seit Beginn.
    var stelle: Int { max(gelesen.load(ordering: .acquiring), verworfen.load(ordering: .acquiring)) }
    var ende: Int { geschrieben.load(ordering: .acquiring) }
    /// Sekunden, die noch zu hören sind.
    var vorrat: Double { Double(max(0, ende - stelle)) / Self.rate }
    /// 0 bis 1, wie laut es gerade wirklich ist.
    var pegel: Float { min(1, Float(bitPattern: laut.load(ordering: .relaxed)) * 4) }

    /// Hängt an und liefert den Bereich. nil: gerade kein Platz.
    func schreibe(_ t: [Float]) -> Range<Int>? {
        let e = geschrieben.load(ordering: .relaxed)
        guard e + t.count - gelesen.load(ordering: .acquiring) <= Self.groesse - Self.nachher else { return nil }
        for (i, v) in t.enumerated() { ton[(e + i) & (Self.groesse - 1)] = v }
        geschrieben.store(e + t.count, ordering: .releasing)
        return e..<e + t.count
    }
    /// Alles Offene vergessen. Klingt in Millisekunden aus.
    func verwirf() { verworfen.store(geschrieben.load(ordering: .acquiring), ordering: .releasing); haelt.store(false, ordering: .releasing) }
    func halte(_ an: Bool) { haelt.store(an, ordering: .releasing) }
    func stelleStaerke(_ v: Float) { ziel.store(v.bitPattern, ordering: .relaxed) }

    /// Setzt bei angehaltenem Band auf die leiseste Stelle der letzten halben Sekunde zurück, damit kein halbes Wort beginnt.
    func holeAus(nichtVor grenze: Int) {
        guard haelt.load(ordering: .acquiring) else { return }
        let p = gelesen.load(ordering: .acquiring), breite = Int(Self.rate / 50)
        var beste = p, wenig = Float.infinity, a = p - breite
        while a >= max(grenze, p - Int(Self.rate / 2)) {
            var s: Float = 0
            for i in 0..<breite { let v = ton[(a + i) & (Self.groesse - 1)]; s += v * v }
            if s < wenig { wenig = s; beste = a }
            a -= breite
        }
        gelesen.store(beste, ordering: .releasing)
    }
}

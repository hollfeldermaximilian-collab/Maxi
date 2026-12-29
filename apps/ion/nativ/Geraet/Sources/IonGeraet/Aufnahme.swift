import AVFoundation
import IonKern
import IonRuf

/// Macht aus Gesprochenem Text. Wird auf dem Tonfaden gerufen und muss sofort zurückkehren.
protocol Erkenner: AnyObject, Sendable {
    /// Satz `nr` beginnt; `vorlauf` ist der Ton kurz davor. Läuft noch einer, gilt er mit dem letzten Stand als fertig.
    func beginne(_ nr: Int, _ vorlauf: [Float])
    func nimm(_ ton: [Float])
    /// Der Satz ist zu Ende gesprochen.
    func ende()
    /// Alles Gehörte vergessen, ohne Ergebnis.
    func verwirf()
}

/// Findet „Hey Ion“ im laufenden Ton, ohne Spracherkennung und sparsam genug für den ganzen Tag.
protocol Rufwache: AnyObject {
    /// `nil`: nichts. Sonst wurde das Rufwort eben fertig gesprochen; `false` heißt, am Text gegenprüfen.
    func nimm(_ ton: [Float]) -> Bool?
    func leere()
}

/// Der gemeinsame Baustein aus `quelle/rufwort`.
final class Rufkern: Rufwache {
    private let platz: UnsafeMutableRawPointer
    init?(_ gewichte: URL) {
        guard ion_ruf_da() == 1, let d = try? Data(contentsOf: gewichte), !d.isEmpty else { return nil }
        platz = .allocate(byteCount: Int(ruf_platz()), alignment: 16)
        guard d.withUnsafeBytes({ ruf_laden(platz, $0.bindMemory(to: UInt8.self).baseAddress!, Int32($0.count)) }) == 1 else { return nil }
        // Beim Warten auf den Ruf erkennt nur das Gerät selbst. Darum darf der Baustein auch undeutliche Rufe vorschlagen.
        ruf_zweite_stufe(platz, 1)
    }
    deinit { platz.deallocate() }
    func nimm(_ ton: [Float]) -> Bool? {
        guard !ton.isEmpty else { return nil }
        switch ton.withUnsafeBufferPointer({ ruf_ton(platz, $0.baseAddress!, Int32($0.count)) }) {
        case 1: return true
        case 2: return false
        default: return nil
        }
    }
    func leere() { ruf_leeren(platz) }
}

/// Nimmt den Ton des Mikrofons entgegen, misst ihn und reicht ihn als 16-kHz-Mono weiter, aber nur solange jemand spricht.
/// Was davor war, liegt höchstens zwei Sekunden im Speicher.
final class Aufnahme: @unchecked Sendable {
    static let rate = 16_000.0
    static let form = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false)!

    private let sperre = NSLock()
    private var wandler: AVAudioConverter?
    private var ring = Ringpuffer(anzahl: Int(rate * 2))
    private var pause = Sprechpause()
    private var ruhe = 0.7
    private var _erkenner: (any Erkenner)?
    private var _wache: (any Rufwache)?
    private var _nurRuf = false
    private var fliesst = false
    private var nr = 0
    private var dauer = 0.0
    private var _pegel: Float = 0
    private var _beiRuf: (@Sendable (_ satz: Int, _ sicher: Bool) -> Void)?

    /// 0 bis 1, der wirkliche Pegel.
    var pegel: Float { sperre.withLock { _pegel } }
    var spricht: Bool { sperre.withLock { fliesst } }
    var hatWache: Bool { sperre.withLock { _wache != nil } }
    /// Nummer des laufenden oder zuletzt begonnenen Satzes.
    var satz: Int { sperre.withLock { nr } }
    func setze(wache: (any Rufwache)?, beiRuf: @escaping @Sendable (_ satz: Int, _ sicher: Bool) -> Void) { sperre.withLock { _wache = wache; _beiRuf = beiRuf } }

    var erkenner: (any Erkenner)? {
        get { sperre.withLock { _erkenner } }
        set { let alt: (any Erkenner)? = sperre.withLock { if _erkenner === newValue { return nil }; fliesst = false; defer { _erkenner = newValue }; return _erkenner }; alt?.verwirf() }
    }
    /// Nur auf das Rufwort achten. Mit einer Wache geht bis dahin kein Ton an die Spracherkennung.
    var nurRuf: Bool {
        get { sperre.withLock { _nurRuf } }
        set { sperre.withLock { if newValue, !_nurRuf { _wache?.leere() }; _nurRuf = newValue } }
    }
    /// Stille, nach der ein neuer Satz endet. `geduld` ändert sie nur für den laufenden.
    var grundruhe: Double { get { sperre.withLock { ruhe } } set { sperre.withLock { ruhe = newValue; if !fliesst { pause.ende = newValue } } } }
    func geduld(_ satz: Int, _ sekunden: Double) { sperre.withLock { if fliesst, satz == nr { pause.ende = sekunden } } }

    /// Beim Neubau des Motors: Rate und Rauschen können andere sein.
    func leere() { brich(ergebnis: true) { pause = Sprechpause(ende: ruhe); ring.leere(); wandler = nil; _pegel = 0; _wache?.leere() } }
    /// Alles bisher Gehörte vergessen, ohne Ergebnis.
    func vergiss() { brich(ergebnis: false) { ring.leere(); _wache?.leere() } }
    /// Ab jetzt zählt es: Was jemand schon eine Weile sagt, ist vergessen, die letzte halbe Sekunde bleibt für den Satzanfang.
    func beginneNeu() { brich(ergebnis: false) { ring.behalte(Int(Self.rate / 2)) } }
    /// Der Satz gilt als beendet.
    func schneide() { brich(ergebnis: true) { ring.leere() } }

    private func brich(ergebnis: Bool, _ dazu: () -> Void) {
        let e: (any Erkenner)? = sperre.withLock {
            let lief = fliesst
            fliesst = false
            pause.vonVorn(ende: ruhe)
            dazu()
            return lief || !ergebnis ? _erkenner : nil
        }
        if ergebnis { e?.ende() } else { e?.verwirf() }
    }

    func nimm(_ p: AVAudioPCMBuffer) {
        guard let k = p.floatChannelData, p.frameLength > 0, let ton = wandle(k[0], p.frameLength, p.format.sampleRate), !ton.isEmpty else { return }
        // Das System liefert Zehntelsekunden. In kleinen Stücken sind Anfang und Ende eines Satzes genauer zu finden.
        for i in stride(from: 0, to: ton.count, by: 320) { nimm(Array(ton[i..<min(ton.count, i + 320)])) }
    }

    /// 16-kHz-Mono, auch für Prüfungen aus einer Datei.
    func nimm(_ ton: [Float]) {
        enum Was { case beginne(Int, [Float], ruf: Bool?), weiter, ende, nichts }
        let sek = Double(ton.count) / Self.rate
        let (e, was): ((any Erkenner)?, Was) = sperre.withLock {
            let db = ton.withUnsafeBufferPointer { p in ring.nimm(p); return Sprechpause.pegel(p) }
            _pegel = Float(min(1, max(0, (db + 55) / 45)))
            let m = pause.nimm(db, dauer: sek)
            if _nurRuf, !fliesst, let w = _wache {
                guard let sicher = w.nimm(ton) else { return (nil, .nichts) }
                pause.sprichtNun()
                return (_erkenner, neuerSatz(ruf: sicher))
            }
            switch m {
            case .beginnt where !fliesst: return (_erkenner, neuerSatz(ruf: nil))
            case .endet where fliesst: fliesst = false; pause.ende = ruhe; ring.leere(); return (_erkenner, .ende)
            default:
                guard fliesst else { return (nil, .nichts) }
                dauer += sek
                // Nach fünfzig Sekunden ohne Pause frisch beginnen, sonst wird die Erkennung träge.
                if dauer > 50 { fliesst = false; pause.vonVorn(ende: ruhe); ring.leere(); return (_erkenner, .ende) }
                return (_erkenner, .weiter)
            }
            func neuerSatz(ruf: Bool?) -> Was { fliesst = true; dauer = 0; nr += 1; return .beginne(nr, ring.inhalt, ruf: ruf) }
        }
        switch was {
        case .beginne(let n, let v, let ruf):
            if let ruf { sperre.withLock { _beiRuf }?(n, ruf) }
            e?.beginne(n, v)
        case .weiter: e?.nimm(ton)
        case .ende: e?.nimm(ton); e?.ende()
        case .nichts: break
        }
    }

    /// Nur der erste Kanal: Mit Sprachverarbeitung liefert der Mac mehrere, der erste ist der bereinigte.
    private func wandle(_ k: UnsafeMutablePointer<Float>, _ n: AVAudioFrameCount, _ rate: Double) -> [Float]? {
        if rate == Self.rate { return Array(UnsafeBufferPointer(start: k, count: Int(n))) }
        let w: AVAudioConverter? = sperre.withLock {
            if wandler?.inputFormat.sampleRate != rate, let ein = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false) { wandler = AVAudioConverter(from: ein, to: Self.form) }
            return wandler
        }
        guard let w, let ein = AVAudioPCMBuffer(pcmFormat: w.inputFormat, frameCapacity: n),
              let aus = AVAudioPCMBuffer(pcmFormat: Self.form, frameCapacity: AVAudioFrameCount(Double(n) * Self.rate / rate) + 32) else { return nil }
        ein.frameLength = n
        ein.floatChannelData![0].update(from: k, count: Int(n))
        var gegeben = false, fehler: NSError?
        w.convert(to: aus, error: &fehler) { _, s in
            if gegeben { s.pointee = .noDataNow; return nil }
            gegeben = true
            s.pointee = .haveData
            return ein
        }
        return fehler == nil ? Array(UnsafeBufferPointer(start: aus.floatChannelData![0], count: Int(aus.frameLength))) : nil
    }

    static func puffer(_ ton: [Float], _ form: AVAudioFormat = form) -> AVAudioPCMBuffer? {
        guard !ton.isEmpty, let p = AVAudioPCMBuffer(pcmFormat: form, frameCapacity: AVAudioFrameCount(ton.count)) else { return nil }
        p.frameLength = p.frameCapacity
        ton.withUnsafeBufferPointer { q in p.floatChannelData![0].update(from: q.baseAddress!, count: q.count) }
        return p
    }
}

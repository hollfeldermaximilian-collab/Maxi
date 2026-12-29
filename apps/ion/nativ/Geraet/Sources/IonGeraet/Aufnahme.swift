import AVFoundation
import IonKern

/// Macht aus Gesprochenem Text. Wird auf dem Tonfaden gerufen und muss sofort zurückkehren.
protocol Erkenner: AnyObject, Sendable {
    /// Ein Satz beginnt; `vorlauf` ist der Ton kurz davor.
    func beginne(_ vorlauf: [Float])
    func nimm(_ ton: [Float])
    /// Der Satz ist zu Ende gesprochen.
    func ende()
    /// Alles Gehörte vergessen, ohne Ergebnis.
    func verwirf()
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
    private var fliesst = false
    private var dauer = 0.0
    private var _pegel: Float = 0

    /// 0 bis 1, der wirkliche Pegel.
    var pegel: Float { sperre.withLock { _pegel } }
    var spricht: Bool { sperre.withLock { fliesst } }
    var erkenner: (any Erkenner)? {
        get { sperre.withLock { _erkenner } }
        set { let alt: (any Erkenner)? = sperre.withLock { let a = _erkenner; if fliesst { fliesst = false } else if a === newValue { return nil }; _erkenner = newValue; return a }; alt?.verwirf() }
    }

    func leere() { sperre.withLock { ring.leere(); pause = Sprechpause(ende: ruhe); fliesst = false; _pegel = 0; wandler = nil } }
    /// Stille, nach der ein neuer Satz endet. `geduld` ändert sie nur für den laufenden.
    var grundruhe: Double { get { sperre.withLock { ruhe } } set { sperre.withLock { ruhe = newValue; if !fliesst { pause.ende = newValue } } } }
    func geduld(_ sekunden: Double) { sperre.withLock { if fliesst { pause.ende = sekunden } } }

    /// Der Satz gilt als beendet, etwa weil sich der Text nicht mehr ändert, obwohl es noch laut ist.
    func schneide() { let e: (any Erkenner)? = sperre.withLock { guard fliesst else { return nil }; frisch(); return _erkenner }; e?.ende() }
    /// Der nächste Satz beginnt ohne Rest vom letzten.
    private func frisch() { fliesst = false; pause = Sprechpause(ende: ruhe); ring.leere() }

    func nimm(_ p: AVAudioPCMBuffer) {
        guard let k = p.floatChannelData, p.frameLength > 0, let ton = wandle(k[0], p.frameLength, p.format.sampleRate), !ton.isEmpty else { return }
        nimm(ton)
    }

    /// 16-kHz-Mono, auch für Prüfungen aus einer Datei.
    func nimm(_ ton: [Float]) {
        enum Was { case beginne([Float]), weiter, ende, nichts }
        let sek = Double(ton.count) / Self.rate
        let (e, was): ((any Erkenner)?, Was) = sperre.withLock {
            let db = ton.withUnsafeBufferPointer { p in ring.nimm(p); return Sprechpause.pegel(p) }
            _pegel = Float(min(1, max(0, (db + 55) / 45)))
            switch pause.nimm(db, dauer: sek) {
            case .beginnt where !fliesst: fliesst = true; dauer = 0; return (_erkenner, .beginne(ring.inhalt))
            case .endet where fliesst: fliesst = false; pause.ende = ruhe; ring.leere(); return (_erkenner, .ende)
            default:
                guard fliesst else { return (nil, .nichts) }
                dauer += sek
                // Nach fünfzig Sekunden ohne Pause frisch beginnen, sonst wird die Erkennung träge.
                if dauer > 50 { frisch(); return (_erkenner, .ende) }
                return (_erkenner, .weiter)
            }
        }
        switch was {
        case .beginne(let v): e?.beginne(v)
        case .weiter: e?.nimm(ton)
        case .ende: e?.nimm(ton); e?.ende()
        case .nichts: break
        }
    }

    /// Nur der erste Kanal: Mit Sprachverarbeitung liefert der Mac mehrere, der erste ist der bereinigte.
    private func wandle(_ k: UnsafeMutablePointer<Float>, _ n: AVAudioFrameCount, _ rate: Double) -> [Float]? {
        if rate == Self.rate { return Array(UnsafeBufferPointer(start: k, count: Int(n))) }
        if wandler?.inputFormat.sampleRate != rate {
            guard let ein = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false) else { return nil }
            wandler = AVAudioConverter(from: ein, to: Self.form)
        }
        guard let wandler, let ein = AVAudioPCMBuffer(pcmFormat: wandler.inputFormat, frameCapacity: n),
              let aus = AVAudioPCMBuffer(pcmFormat: Self.form, frameCapacity: AVAudioFrameCount(Double(n) * Self.rate / rate) + 32) else { return nil }
        ein.frameLength = n
        ein.floatChannelData![0].update(from: k, count: Int(n))
        var gegeben = false, fehler: NSError?
        wandler.convert(to: aus, error: &fehler) { _, s in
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

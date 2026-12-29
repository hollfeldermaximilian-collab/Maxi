//  Rufwort.swift: „Hey Ion“ auf dem Gerät erkennen (macOS 13 / iOS 16 und neuer).
//
//  Braucht nur ruf.c, ruf.h und die Datei ruf.bin im Bündel, keine fremde Bibliothek. Dieselbe Rechnung wie im Browser.
//  Einbinden:   Xcode: ruf.c und ruf.h ins Ziel ziehen, im Bridging-Header  #include "ruf.h"
//               ohne Xcode: clang -O3 -ffast-math -c ruf.c -o ruf.o && swiftc -import-objc-header ruf.h … Rufwort.swift ruf.o
//  Benutzen:    let ruf = Rufwort(gewichte: Bundle.main.url(forResource: "ruf", withExtension: "bin")!)!
//               ruf.beiRuf = { r in … }                          // Hauptfaden
//               eingang.installTap(onBus: 0, bufferSize: 2048, format: nil) { p, _ in ruf.hoere(p) }
//               ruf.folge(ab: .rufwort) { p in anfrage.append(p) }    // Ton ab „Hey Ion“ sofort nachliefern, dann laufend weiter
//               ruf.folgeEnde(); ruf.pause = false                    // Satz fertig: wieder auf „Hey Ion“ warten
//  Solange kein Ruf kam, wird nichts weitergegeben, nichts gespeichert und nichts gesendet; der Ring hält nur die letzten acht Sekunden im Speicher.
//  Stummschalten heißt: Tap entfernen, AVAudioEngine anhalten und leeren() rufen. Erst dann ist das Mikrofon frei.

import Foundation
#if canImport(AVFoundation)
import AVFoundation
#endif

/// Rechenkern: 16 kHz, ein Kanal. Nur von einer Schlange aus benutzen.
final class RufKern {
    static let rate = 16_000.0
    private let platz: UnsafeMutableRawPointer
    init?(gewichte: Data) {
        platz = UnsafeMutableRawPointer.allocate(byteCount: Int(ruf_platz()), alignment: 16)
        let ok = gewichte.withUnsafeBytes { ruf_laden(platz, $0.bindMemory(to: UInt8.self).baseAddress, Int32($0.count)) }
        if ok != 1 { return nil }                    // deinit gibt den Speicher frei
    }
    deinit { platz.deallocate() }
    enum Fund { case nichts, ruf, unsicher }
    func ton(_ x: [Float]) -> Fund {
        switch x.withUnsafeBufferPointer({ ruf_ton(platz, $0.baseAddress, Int32($0.count)) }) { case 1: return .ruf; case 2: return .unsicher; default: return .nichts }
    }
    func leeren() { ruf_leeren(platz) }
    var wert: Float { ruf_wert(platz) }
    var pegel: Float { ruf_pegel(platz) }
    var schwelle: Float { get { ruf_schwelle(platz) } set { ruf_schwelle_setzen(platz, newValue) } }
    func zweiteStufe(_ an: Bool) { ruf_zweite_stufe(platz, an ? 1 : 0) }
}

/// Beliebige Abtastrate auf 16 kHz umrechnen, fortlaufend und ohne Naht (gefensterte Sinc-Funktion, wie im Browser).
struct Umrechner {
    let rate: Double
    private let schritt: Double, n: Int, filter: [[Float]]
    private var rest: [Float], ort = 0.0
    init(rate: Double) {
        self.rate = rate; schritt = rate / RufKern.rate; n = Int((8 * max(1, schritt)).rounded(.up)); let n = n, g = min(1, RufKern.rate / rate) * 0.92
        filter = (0..<64).map { p in
            let z: [Double] = (0..<2 * n).map { i in
                let t = Double(i - n + 1) - Double(p) / 64, a = Double.pi * t * g
                return abs(t) < Double(n) ? (abs(a) < 1e-6 ? 1 : sin(a) / a) * (0.5 + 0.5 * cos(Double.pi * t / Double(n))) : 0
            }
            let s = z.reduce(0, +); return z.map { Float($0 / s) }
        }
        rest = [Float](repeating: 0, count: 2 * n)
    }
    mutating func rechne(_ x: [Float]) -> [Float] {
        if rate == RufKern.rate { return x }
        let y = rest + x; var aus = [Float](); aus.reserveCapacity(Int(Double(x.count) / schritt) + 2)
        while Int(ort) + 2 * n <= y.count {
            let i = Int(ort), f = filter[Int((ort - Double(i)) * 64)]; var s: Float = 0
            for k in 0..<2 * n { s += y[i + k] * f[k] }
            aus.append(s); ort += schritt
        }
        let ab = min(y.count, Int(ort)); rest = Array(y[ab...]); ort -= Double(ab); return aus
    }
}

final class Rufwort: @unchecked Sendable {
    struct Ruf: Sendable { let wert: Float; let sicher: Bool }
    enum Ab: Sendable { case rufwort, danach, jetzt }

    /// „Hey Ion“ gehört. `sicher == false` kommt nur mit eingeschalteter zweiter Stufe: erst handeln, wenn bestaetigt(_:sicher:) am erkannten Text ja sagt.
    var beiRuf: (@Sendable (Ruf) -> Void)?
    /// Lautstärke 0…1, etwa zwölfmal je Sekunde, für die Anzeige.
    var beiPegel: (@Sendable (Float) -> Void)?
    /// Zweite Stufe: Auch undeutliche Rufe melden, mit `sicher == false`. Nur einschalten, wenn die Spracherkennung auf dem Gerät läuft
    /// (SFSpeechRecognizer.supportsOnDeviceRecognition und requiresOnDeviceRecognition = true), sonst verließe der Ton das Gerät.
    var zweiteStufe = false { didSet { let an = zweiteStufe; schlange.async { self.kern.zweiteStufe(an) } } }

    private let schlange = DispatchQueue(label: "ion.rufwort", qos: .userInitiated)
    private let kern: RufKern
    private var umrechner: Umrechner?
    private var ring = [Float](repeating: 0, count: 8 * 16_000), geschrieben = 0, gerufenBei = 0
    private var ruht = false, weiter: (@Sendable ([Float]) -> Void)?

    init?(gewichte: URL) {
        guard let d = try? Data(contentsOf: gewichte), let k = RufKern(gewichte: d) else { return nil }
        kern = k
    }

    /// Während eines Gesprächs true: Das Mikrofon läuft weiter, aber „Hey Ion“ wird nicht gemeldet.
    var pause: Bool {
        get { schlange.sync { ruht } }
        set { schlange.async { if self.ruht && !newValue { self.kern.leeren() }; self.ruht = newValue } }
    }
    /// Alles Gehörte vergessen, etwa beim Stummschalten.
    func leeren() {
        schlange.async { self.kern.leeren(); self.umrechner = nil; self.weiter = nil; self.geschrieben = 0; self.gerufenBei = 0; for i in self.ring.indices { self.ring[i] = 0 } }
    }

    /// Ton des Mikrofons, ein Kanal, Skala -1…1, beliebige Abtastrate. Aus dem Tap rufen; gerechnet wird auf einer eigenen Schlange.
    func hoere(_ x: [Float], rate: Double) {
        schlange.async {
            if self.umrechner?.rate != rate { self.umrechner = Umrechner(rate: rate) }
            let y = self.umrechner!.rechne(x); if y.isEmpty { return }
            for v in y { self.ring[self.geschrieben % self.ring.count] = v; self.geschrieben += 1 }
            self.weiter?(y)
            let fund = self.kern.ton(y); self.beiPegel?(self.kern.pegel)
            if fund != .nichts && !self.ruht {
                self.ruht = true; self.gerufenBei = self.geschrieben; let r = Ruf(wert: self.kern.wert, sicher: fund == .ruf), melde = self.beiRuf
                DispatchQueue.main.async { melde?(r) }
            }
        }
    }

    /// Ton weitergeben: erst sofort alles Gemerkte, danach laufend, immer 16 kHz, ein Kanal.
    /// .rufwort beginnt in der Pause vor „Hey Ion“ (für die Gegenprobe am Text, danach ohneRuf(_:) anwenden), .danach direkt hinter dem Rufwort, .jetzt ohne Rückblick.
    func folge(ab: Ab, _ f: @escaping @Sendable ([Float]) -> Void) {
        schlange.async {
            let a = max(0, self.geschrieben - self.ring.count, ab == .jetzt ? self.geschrieben : ab == .danach ? self.gerufenBei - 1920 : self.anfang())
            if a < self.geschrieben { f((a..<self.geschrieben).map { self.ring[$0 % self.ring.count] }) }
            self.weiter = f
        }
    }
    /// Die Pause vor „Hey“, damit kein Rest des Satzes davor in den Text gerät; ohne Pause 1,3 s vor der Meldung.
    private func anfang() -> Int {
        let m = gerufenBei, von = max(0, m - 27_200, geschrieben - ring.count); var laut = [Float](), a = von
        while a + 160 <= m { var s: Float = 0; for i in a..<a + 160 { let v = ring[i % ring.count]; s += v * v }; laut.append((s / 160).squareRoot()); a += 160 }
        let grenze = max(3e-4, 2.2 * (laut.sorted().dropFirst(laut.count / 12).first ?? 0)); var still = 0, r = max(von, m - 20_800)
        for (i, l) in laut.enumerated() where von + (i + 1) * 160 <= m - 12_000 { if l < grenze { still += 1; if still >= 6 { r = von + (i - 5) * 160 } } else { still = 0 } }
        return r
    }
    func folgeEnde() { schlange.async { self.weiter = nil } }

    /// Gegenprobe: Steht das Rufwort auch im Text, den die Spracherkennung auf dem Gerät daraus gemacht hat? Sie kennt den Namen nicht und schreibt oft
    /// „Hey Ian“ oder „Hey und“; das zweite zählt nur nach einem sicheren Ruf. Es hilft, ihr contextualStrings = ["Hey Ion", "Ion"] mitzugeben.
    static func bestaetigt(_ text: String, sicher: Bool) -> Bool { passt(text, eng) || sicher && passt(text, weit) }
    /// „Hey Ion“ am Anfang entfernen, auch verhört.
    static func ohneRuf(_ text: String) -> String {
        for m in [eng, weit] where passt(text, m) { return text.replacingOccurrences(of: m, with: "", options: [.regularExpression, .caseInsensitive]).trimmingCharacters(in: .whitespacesAndNewlines) }
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    private static func passt(_ text: String, _ m: String) -> Bool { text.range(of: m, options: [.regularExpression, .caseInsensitive]) != nil }
    private static let gruss = #"^\s*(?:hey+|hei|hej|hay|hai|he|hi|ey|herr|geh|hallo|ok(?:ay)?)[,.!]?\s*"#, ende = #"(?![\wäöüß])[,.!?:\s]*"#
    private static let eng = gruss + #"(?:ion|i[- ]?on|iion|e+on|a[iy]on|eion|ijon|[jy]o+n|orion|e?ian|iona|jön|[jy]un|yoon|yeon|young|eond|iwan|ivan|i own)"# + ende
    private static let weit = #"^\s*(?:"# + gruss.dropFirst(4) + #"(?:ja und|i and|i und|on|an|ann|un|und|in|ein|ain|eean|eyen|i|yan|y[aei]n|ions)|(?:hey?|hei|hay|ha|ge|ke|ki|fe)-?[ijy]?[aou]n)"# + ende
}

#if canImport(AVFoundation)
extension Rufwort {
    /// Aus dem Tap von AVAudioEngine.inputNode. Bei mehreren Kanälen (Stimmverarbeitung am Mac liefert bis zu neun) zählt der erste.
    func hoere(_ p: AVAudioPCMBuffer) {
        guard let d = p.floatChannelData, p.frameLength > 0 else { return }
        let n = Int(p.frameLength), s = p.stride; hoere((0..<n).map { d[0][$0 * s] }, rate: p.format.sampleRate)
    }
    /// Wie folge(ab:), aber als Puffer für SFSpeechAudioBufferRecognitionRequest.append.
    func folge(ab: Ab, _ f: @escaping @Sendable (AVAudioPCMBuffer) -> Void) {
        folge(ab: ab) { (x: [Float]) in if let p = Rufwort.puffer(x) { f(p) } }
    }
    static func puffer(_ x: [Float]) -> AVAudioPCMBuffer? {
        guard let f = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: RufKern.rate, channels: 1, interleaved: false), let p = AVAudioPCMBuffer(pcmFormat: f, frameCapacity: AVAudioFrameCount(x.count)), let d = p.floatChannelData else { return nil }
        x.withUnsafeBufferPointer { d[0].update(from: $0.baseAddress!, count: x.count) }; p.frameLength = AVAudioFrameCount(x.count); return p
    }
}
#endif

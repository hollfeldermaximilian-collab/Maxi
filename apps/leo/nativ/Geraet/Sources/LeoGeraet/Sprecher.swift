import AVFoundation
import LeoKern
import SherpaOnnxC

/// Rechnet Text in Ton, auf dem Gerät. Modell: Supertonic 3, gerechnet von sherpa-onnx.
final class Sprecher: @unchecked Sendable {
    let wahl: Stimmwahl
    private let werk: OpaquePointer
    let rate: Int

    /// - Parameter ordner: enthält die Dateien des Modells und `stimme.json`
    init(_ ordner: URL) throws {
        wahl = try Stimmwahl(try Wert(json: Data(contentsOf: ordner.appending(path: "stimme.json"))))
        // Die eigenen Mischungen liegen als fertige Stimmdatei neben der Ablage.
        let stile = Dateien.eigene.appending(path: "stimme.bin")
        let neu = try wahl.datei(Data(contentsOf: ordner.appending(path: "voice.bin")))
        if (try? Data(contentsOf: stile)) != neu { try neu.write(to: stile, options: .atomic) }

        var geliehen: [UnsafeMutablePointer<CChar>] = []
        defer { geliehen.forEach { free($0) } }
        func c(_ t: String) -> UnsafePointer<CChar>? { guard let p = strdup(t) else { return nil }; geliehen.append(p); return UnsafePointer(p) }
        func datei(_ n: String) throws -> UnsafePointer<CChar>? {
            let p = ordner.appending(path: n).path(percentEncoded: false)
            guard FileManager.default.fileExists(atPath: p) else { throw LeoFehler.nichtDa("Vom Sprachmodell fehlt \(n).") }
            return c(p)
        }
        var k = SherpaOnnxOfflineTtsConfig()
        k.model.supertonic.duration_predictor = try datei("duration_predictor.int8.onnx")
        k.model.supertonic.text_encoder = try datei("text_encoder.int8.onnx")
        k.model.supertonic.vector_estimator = try datei("vector_estimator.int8.onnx")
        k.model.supertonic.vocoder = try datei("vocoder.int8.onnx")
        k.model.supertonic.tts_json = try datei("tts.json")
        k.model.supertonic.unicode_indexer = try datei("unicode_indexer.bin")
        k.model.supertonic.voice_style = c(stile.path(percentEncoded: false))
        k.model.num_threads = Int32(min(4, max(2, ProcessInfo.processInfo.activeProcessorCount / 2)))
        k.model.provider = c("cpu")
        k.max_num_sentences = 1
        k.silence_scale = 1
        guard let w = SherpaOnnxCreateOfflineTts(&k) else { throw LeoFehler.fehler("Das Sprachmodell ließ sich nicht laden.") }
        werk = w
        rate = Int(SherpaOnnxOfflineTtsSampleRate(w))
        guard Int(SherpaOnnxOfflineTtsNumSpeakers(w)) == wahl.stimmen.count, rate > 0 else { SherpaOnnxDestroyOfflineTts(w); throw LeoFehler.fehler("Das Sprachmodell passt nicht zu stimme.json.") }
    }
    deinit { SherpaOnnxDestroyOfflineTts(werk) }

    /// Rechnet ein Stück. Nur von einem Faden zugleich rufen.
    /// - Parameter angleichen: Weicht das Stück im Tempo deutlich vom Mittel ab, wird es noch einmal gerechnet. Nur verlangen, wenn dafür Zeit ist.
    func rede(_ text: String, stimme: Int, tempo: Double, hoehe: Double, sprache: String, schritte: Int? = nil, angleichen: Bool = false) -> [Float] {
        let art = wahl.stimmen[stimme], ton = hoehe * art.hoehe
        let deutsch = sprache == "de", (gelesen, luft) = deutsch ? Satzzeichen.lies(text, tempo: tempo) : (text, [])
        // Kurze Sätze bekommen etwas mehr Raum, und jedes Satzzeichen auch: So klingen sie deutlicher und natürlicher.
        let dauer = deutsch ? Fluss.soll(gelesen) : max(0.5, Double(text.count) / 15)
        let zeichen = luft.reduce(0.0) { $0 + min(0.2, $1.pause) }
        let mehr = deutsch ? Fluss.raum(dauer) + zeichen : 0.25 * min(1, max(0, 2.4 - dauer))
        let zusatz = Wert.objekt(["lang": .text(sprache)]).json()
        return zusatz.withCString { z in
            var g = SherpaOnnxGenerationConfig()
            g.silence_scale = 1
            g.speed = Float(wahl.tempo * tempo / ton * dauer / (dauer + mehr))
            g.sid = Int32(stimme)
            g.num_steps = Int32(schritte ?? wahl.schritte)
            g.extra = z
            func roh() -> [Float] {
                guard let a = SherpaOnnxOfflineTtsGenerateWithConfig(werk, gelesen, &g, nil, nil) else { return [] }
                defer { SherpaOnnxDestroyOfflineTtsGeneratedAudio(a) }
                guard a.pointee.n > 0, let s = a.pointee.samples else { return [] }
                return Array(UnsafeBufferPointer(start: s, count: Int(a.pointee.n)))
            }
            var x = roh()
            if angleichen, deutsch {
                let f = Fluss.takt(gelesen, dauer: Double(x.count) / Double(rate) * Double(g.speed))
                if abs(f - 1) > 0.04 {
                    g.speed /= Float(f)
                    let neu = roh()
                    if !neu.isEmpty { x = neu }
                }
            }
            let fertig = Klang.schliff(x, rate: Double(rate), hoehe: ton, waerme: art.waerme)
            return deutsch ? Satzzeichen.atme(fertig, rate: Double(rate), luft: luft, buchstaben: Satzzeichen.buchstaben(gelesen)) : fertig
        }
    }
}

/// Ohne Modell und für Sprachen, die es nicht kann: die beste männliche Stimme, die Apple für diese Sprache mitbringt.
@MainActor
final class Apfelstimme {
    private let s = AVSpeechSynthesizer()

    /// Spaßstimmen wie Glocken oder Roboter zählen nicht.
    private static var alle: [AVSpeechSynthesisVoice] { AVSpeechSynthesisVoice.speechVoices().filter { !$0.voiceTraits.contains(.isNoveltyVoice) } }
    static var sprachen: Set<String> { Set(alle.map { Sprachen.kuerzel($0.language) }) }

    static func wahl(_ sprache: String) -> AVSpeechSynthesisVoice? {
        alle.filter { Sprachen.kuerzel($0.language) == sprache }.max { a, b in
            func p(_ v: AVSpeechSynthesisVoice) -> Int { (v.gender == .male ? 10 : 0) + v.quality.rawValue * 2 + (v.language == "de-DE" ? 1 : 0) }
            return p(a) < p(b)
        }
    }

    func rede(_ text: String, tempo: Double, hoehe: Double, sprache: String) async -> [Float] {
        let u = AVSpeechUtterance(string: text)
        u.voice = Self.wahl(sprache)
        u.rate = AVSpeechUtteranceDefaultSpeechRate * Float(tempo)
        u.pitchMultiplier = Float(hoehe)
        let t = Sammler()
        return await withCheckedContinuation { f in
            Self.schreibe(s, u) { p in
                if let p, p.frameLength > 0 { t.nimm(p) } else if let fertig = t.schliesse() { f.resume(returning: Klang.schliff(fertig, rate: Band.rate)) }
            }
        }
    }
    nonisolated private static func schreibe(_ s: AVSpeechSynthesizer, _ u: AVSpeechUtterance, _ f: @escaping @Sendable (AVAudioPCMBuffer?) -> Void) { s.write(u) { f($0 as? AVAudioPCMBuffer) } }

    /// Fügt die Stücke zusammen und bringt sie auf die Rate des Bandes.
    private final class Sammler: @unchecked Sendable {
        private let sperre = NSLock()
        private var ton: [Float] = [], zu = false
        private var wandler: AVAudioConverter?
        func nimm(_ p: AVAudioPCMBuffer) {
            sperre.withLock {
                if wandler?.inputFormat != p.format { wandler = AVAudioConverter(from: p.format, to: Band.form) }
                guard let wandler, let aus = AVAudioPCMBuffer(pcmFormat: Band.form, frameCapacity: AVAudioFrameCount(Double(p.frameLength) * Band.rate / p.format.sampleRate) + 64) else { return }
                var gegeben = false
                var fehler: NSError?
                wandler.convert(to: aus, error: &fehler) { _, s in
                    if gegeben { s.pointee = .noDataNow; return nil }
                    gegeben = true
                    s.pointee = .haveData
                    return p
                }
                if fehler == nil, let k = aus.floatChannelData { ton += UnsafeBufferPointer(start: k[0], count: Int(aus.frameLength)) }
            }
        }
        func schliesse() -> [Float]? { sperre.withLock { if zu { return nil }; zu = true; return ton } }
    }
}

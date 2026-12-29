import AVFoundation
import IonKern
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
            guard FileManager.default.fileExists(atPath: p) else { throw IonFehler.nichtDa("Vom Sprachmodell fehlt \(n).") }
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
        guard let w = SherpaOnnxCreateOfflineTts(&k) else { throw IonFehler.fehler("Das Sprachmodell ließ sich nicht laden.") }
        werk = w
        rate = Int(SherpaOnnxOfflineTtsSampleRate(w))
        guard Int(SherpaOnnxOfflineTtsNumSpeakers(w)) == wahl.stimmen.count, rate > 0 else { SherpaOnnxDestroyOfflineTts(w); throw IonFehler.fehler("Das Sprachmodell passt nicht zu stimme.json.") }
    }
    deinit { SherpaOnnxDestroyOfflineTts(werk) }

    /// Rechnet ein Stück. Nur von einem Faden zugleich rufen.
    func rede(_ text: String, stimme: Int, tempo: Double, sprache: String, schritte: Int? = nil) -> [Float] {
        let zusatz = Wert.objekt(["lang": .text(sprache)]).json()
        return zusatz.withCString { z in
            var g = SherpaOnnxGenerationConfig()
            g.silence_scale = 1
            g.speed = Float(wahl.tempo * tempo)
            g.sid = Int32(stimme)
            g.num_steps = Int32(schritte ?? wahl.schritte)
            g.extra = z
            guard let a = SherpaOnnxOfflineTtsGenerateWithConfig(werk, text, &g, nil, nil) else { return [] }
            defer { SherpaOnnxDestroyOfflineTtsGeneratedAudio(a) }
            guard a.pointee.n > 0, let s = a.pointee.samples else { return [] }
            return Self.zugeschnitten(Array(UnsafeBufferPointer(start: s, count: Int(a.pointee.n))), rate)
        }
    }

    /// Stille am Anfang und Ende gehört nicht zum Satz. Die Pausen bestimmt `Saetze`.
    static func zugeschnitten(_ t: [Float], _ rate: Int) -> [Float] {
        let schwelle: Float = 0.006
        guard let a = t.firstIndex(where: { abs($0) > schwelle }), let e = t.lastIndex(where: { abs($0) > schwelle }) else { return [] }
        let von = max(0, a - rate / 50), bis = min(t.count, e + rate / 14)
        var s = Array(t[von..<bis])
        // Weich beginnen und enden
        let n = min(s.count / 2, rate / 200)
        for i in 0..<n { let k = Float(i) / Float(n); s[i] *= k; s[s.count - 1 - i] *= k }
        return s
    }
}

/// Rückfall ohne Modell: die beste männliche Stimme, die Apple für diese Sprache mitbringt.
@MainActor
final class Apfelstimme {
    private let s = AVSpeechSynthesizer()

    static func wahl(_ sprache: String) -> AVSpeechSynthesisVoice? {
        let l = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix(sprache) }
        return l.max { a, b in
            func p(_ v: AVSpeechSynthesisVoice) -> Int { (v.gender == .male ? 10 : 0) + v.quality.rawValue * 2 + (v.language == "de-DE" ? 1 : 0) }
            return p(a) < p(b)
        } ?? AVSpeechSynthesisVoice(language: sprache)
    }

    func rede(_ text: String, tempo: Double, sprache: String) async -> [Float] {
        let u = AVSpeechUtterance(string: text)
        u.voice = Self.wahl(sprache)
        u.rate = AVSpeechUtteranceDefaultSpeechRate * Float(tempo)
        let t = Sammler()
        return await withCheckedContinuation { f in
            Self.schreibe(s, u) { p in
                if let p, p.frameLength > 0 { t.nimm(p) } else if let fertig = t.schliesse() { f.resume(returning: Sprecher.zugeschnitten(fertig, Int(Band.rate))) }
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

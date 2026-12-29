import AVFoundation
import CoreMedia
import IonKern
import Speech

/// Wählt die beste Erkennung auf diesem Gerät.
enum Erkennung {
    typealias Melder = @Sendable (_ text: String, _ fertig: Bool) -> Void

    /// Wörter, die sonst gern verhört werden.
    static let woerter = ["Hey Ion", "Ion", "Tagesbericht", "Lagebericht", "WhatsApp", "FaceTime", "Spotify", "Outlook", "Gmail", "TikTok", "Instagram"]

    static var erlaubt: Bool { SFSpeechRecognizer.authorizationStatus() == .authorized }
    static func frage() async -> Bool { await withCheckedContinuation { f in SFSpeechRecognizer.requestAuthorization { f.resume(returning: $0 == .authorized) } } }

    /// - Parameter nurHier: nichts darf das Gerät verlassen; geht das nicht, gibt es keine Erkennung.
    static func waehle(_ sprache: String, nurHier: Bool, _ melde: @escaping Melder) async -> (any Erkenner)? {
        if #available(macOS 26, iOS 26, *), let e = await Satzerkenner.baue(sprache, melde) { return e }
        return Alterkenner(sprache, nurHier: nurHier, melde)
    }
}

/// Die ältere Spracherkennung. Rechnet auf dem Gerät, wenn die Sprache dort vorliegt.
final class Alterkenner: Erkenner, @unchecked Sendable {
    private let e: SFSpeechRecognizer
    private let melde: Erkennung.Melder
    private let bote = DispatchQueue(label: "ion.erkenner", qos: .userInitiated)
    private var anfrage: SFSpeechAudioBufferRecognitionRequest?, aufgabe: SFSpeechRecognitionTask?
    private var lauf = 0, text = ""

    init?(_ sprache: String, nurHier: Bool, _ m: @escaping Erkennung.Melder) {
        guard let r = SFSpeechRecognizer(locale: Locale(identifier: sprache)), r.supportsOnDeviceRecognition || !nurHier && r.isAvailable else { return nil }
        e = r
        melde = m
    }

    func beginne(_ v: [Float]) {
        bote.async { [self] in
            weg()
            let r = SFSpeechAudioBufferRecognitionRequest(), n = lauf
            r.shouldReportPartialResults = true
            r.requiresOnDeviceRecognition = e.supportsOnDeviceRecognition
            r.addsPunctuation = true
            r.taskHint = .dictation
            r.contextualStrings = Erkennung.woerter
            anfrage = r
            if let p = Aufnahme.puffer(v) { r.append(p) }
            aufgabe = e.recognitionTask(with: r) { [weak self] ergebnis, fehler in
                let t = ergebnis?.bestTranscription.formattedString, fertig = ergebnis?.isFinal ?? false || fehler != nil
                self?.bote.async { self?.nimm(n, t, fertig) }
            }
        }
    }
    func nimm(_ t: [Float]) { bote.async { [self] in if let anfrage, let p = Aufnahme.puffer(t) { anfrage.append(p) } } }
    func ende() {
        bote.async { [self] in
            guard let anfrage else { return }
            anfrage.endAudio()
            let n = lauf
            // Manchmal bleibt das letzte Ergebnis aus. Dann zählt, was da ist.
            bote.asyncAfter(deadline: .now() + 1.2) { [weak self] in self?.nimm(n, nil, true) }
        }
    }
    func verwirf() { bote.async { [self] in weg() } }

    private func weg() { lauf += 1; text = ""; aufgabe?.cancel(); aufgabe = nil; anfrage = nil }
    private func nimm(_ n: Int, _ t: String?, _ fertig: Bool) {
        guard n == lauf, anfrage != nil else { return }
        if let t, !t.isEmpty { text = t }
        let was = text
        if fertig { lauf += 1; anfrage = nil; aufgabe = nil; text = "" }
        if fertig || t != nil { melde(was, fertig) }
    }
}

/// Apples Erkennung ab macOS 26 und iOS 26: immer auf dem Gerät. Je Satz ein eigener Lauf, der nächste steht schon bereit.
@available(macOS 26, iOS 26, *)
final class Satzerkenner: Erkenner, @unchecked Sendable {
    private struct Lauf: @unchecked Sendable {
        let analyst: SpeechAnalyzer, schreiber: SpeechTranscriber, ein: AsyncStream<AnalyzerInput>.Continuation
    }
    private let sprache: Locale, form: AVAudioFormat, melde: Erkennung.Melder
    private let sperre = NSLock()
    private var jetzt: (nr: Int, lauf: Lauf?, wartet: [[Float]], zu: Bool)?
    private var vorrat: Task<Lauf, Error>?
    private var nr = 0

    /// nil, wenn dieses Gerät oder diese Sprache nicht unterstützt wird.
    static func baue(_ sprache: String, _ melde: @escaping Erkennung.Melder) async -> Satzerkenner? {
        guard SpeechTranscriber.isAvailable, let l = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: sprache)) else { return nil }
        let t = schreiber(l)
        do {
            // Das Sprachpaket kommt einmal von Apple und bleibt dann auf dem Gerät.
            if let r = try await AssetInventory.assetInstallationRequest(supporting: [t]) { try await r.downloadAndInstall() }
        } catch {
            protokoll.error("Sprachpaket: \(error.localizedDescription, privacy: .public)")
            return nil
        }
        guard let f = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [t]) else { return nil }
        let e = Satzerkenner(l, f, melde)
        e.fuelleVorrat()
        return e
    }
    private init(_ l: Locale, _ f: AVAudioFormat, _ m: @escaping Erkennung.Melder) { sprache = l; form = f; melde = m }

    private static func schreiber(_ l: Locale) -> SpeechTranscriber { SpeechTranscriber(locale: l, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults], attributeOptions: []) }

    private static func neu(_ l: Locale, _ f: AVAudioFormat) async throws -> Lauf {
        let t = schreiber(l)
        let a = SpeechAnalyzer(modules: [t], options: .init(priority: .userInitiated, modelRetention: .processLifetime))
        let k = AnalysisContext()
        k.contextualStrings = [.general: Erkennung.woerter]
        try await a.setContext(k)
        try await a.prepareToAnalyze(in: f)
        let (strom, ein) = AsyncStream.makeStream(of: AnalyzerInput.self)
        try await a.start(inputSequence: strom)
        return Lauf(analyst: a, schreiber: t, ein: ein)
    }
    private func fuelleVorrat() { let (l, f) = (sprache, form); sperre.withLock { if vorrat == nil { vorrat = Task { try await Self.neu(l, f) } } } }

    func beginne(_ v: [Float]) {
        let (n, alt, t): (Int, Lauf?, Task<Lauf, Error>?) = sperre.withLock {
            let a = jetzt?.lauf
            nr += 1
            jetzt = (nr, nil, v.isEmpty ? [] : [v], false)
            defer { vorrat = nil }
            return (nr, a, vorrat)
        }
        if let alt { Self.brichAb(alt) }
        let (l, f) = (sprache, form)
        Task {
            do {
                let lauf: Lauf
                if let t { lauf = try await t.value } else { lauf = try await Self.neu(l, f) }
                fuelleVorrat()
                // Alles, was seit Satzbeginn auflief, zuerst; danach geht es direkt weiter.
                let gilt = sperre.withLock { () -> Bool in
                    guard jetzt?.nr == n else { return false }
                    jetzt?.wartet.forEach { gib(lauf, $0) }
                    jetzt?.wartet = []
                    jetzt?.lauf = lauf
                    return true
                }
                guard gilt else { Self.brichAb(lauf); return }
                if sperre.withLock({ jetzt?.nr == n && jetzt?.zu == true }) { schliesse(lauf) }
                try await lies(n, lauf)
            } catch {
                protokoll.error("Erkennung: \(error.localizedDescription, privacy: .public)")
                fertig(n, "")
            }
        }
    }

    private func lies(_ n: Int, _ lauf: Lauf) async throws {
        var fest = "", lose = ""
        for try await r in lauf.schreiber.results {
            let t = String(r.text.characters)
            if r.isFinal { fest += t; lose = "" } else { lose = t }
            guard sperre.withLock({ jetzt?.nr == n }) else { return }
            let ganz = (fest + lose).trimmingCharacters(in: .whitespacesAndNewlines)
            if !ganz.isEmpty { melde(ganz, false) }
        }
        fertig(n, (fest + lose).trimmingCharacters(in: .whitespacesAndNewlines))
    }
    private func fertig(_ n: Int, _ t: String) {
        guard sperre.withLock({ () -> Bool in guard jetzt?.nr == n else { return false }; jetzt = nil; return true }) else { return }
        melde(t, true)
    }

    func nimm(_ t: [Float]) { sperre.withLock { if let l = jetzt?.lauf { gib(l, t) } else { jetzt?.wartet.append(t) } } }
    func ende() { if let l = sperre.withLock({ () -> Lauf? in jetzt?.zu = true; return jetzt?.lauf }) { schliesse(l) } }
    func verwirf() { if let l = sperre.withLock({ () -> Lauf? in defer { jetzt = nil }; return jetzt?.lauf }) { Self.brichAb(l) } }

    private func schliesse(_ l: Lauf) { l.ein.finish(); Task { try? await l.analyst.finalizeAndFinishThroughEndOfInput() } }
    private static func brichAb(_ l: Lauf) { l.ein.finish(); Task { await l.analyst.cancelAndFinishNow() } }

    private func gib(_ l: Lauf, _ t: [Float]) { if let p = puffer(t) { l.ein.yield(AnalyzerInput(buffer: p)) } }
    /// In das Format, das die Erkennung wünscht: meist 16 kHz mit ganzen Zahlen.
    private func puffer(_ t: [Float]) -> AVAudioPCMBuffer? {
        guard let p = Aufnahme.puffer(t) else { return nil }
        if form == Aufnahme.form { return p }
        if form.commonFormat == .pcmFormatInt16, form.sampleRate == Aufnahme.rate, form.channelCount == 1, let aus = AVAudioPCMBuffer(pcmFormat: form, frameCapacity: p.frameLength), let k = aus.int16ChannelData?[0] {
            aus.frameLength = p.frameLength
            for (i, v) in t.enumerated() { k[i] = Int16(max(-1, min(1, v)) * 32_767) }
            return aus
        }
        guard let w = AVAudioConverter(from: Aufnahme.form, to: form), let aus = AVAudioPCMBuffer(pcmFormat: form, frameCapacity: AVAudioFrameCount(Double(t.count) * form.sampleRate / Aufnahme.rate) + 64) else { return nil }
        var gegeben = false
        var fehler: NSError?
        w.convert(to: aus, error: &fehler) { _, s in
            if gegeben { s.pointee = .endOfStream; return nil }
            gegeben = true
            s.pointee = .haveData
            return p
        }
        return fehler == nil && aus.frameLength > 0 ? aus : nil
    }
}

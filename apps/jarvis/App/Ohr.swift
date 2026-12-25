import AVFoundation
import Speech
import JarvisKern

/// Hört zu und macht aus Gesagtem Text. Zwei Arten: einmal (Taste gedrückt) oder dauerhaft auf den Zuruf „Jarvis“.
/// Dauerhaftes Zuhören gibt es nur, wenn das iPhone Deutsch selbst erkennt: Dann verlässt kein Ton das Gerät.
@MainActor
final class Ohr {
    enum Art { case einmal, dauerhaft }
    enum Hindernis: Error {
        case mikrofon, erkennung, nichtAufDemGeraet, technik
        var satz: String {
            switch self {
            case .mikrofon: return "Ohne Mikrofon höre ich nichts. Erlauben lässt es sich in den iOS-Einstellungen unter Jarvis."
            case .erkennung: return "Die Spracherkennung ist nicht erlaubt oder gerade nicht verfügbar. Bitte sehen Sie in den iOS-Einstellungen unter Jarvis nach."
            case .nichtAufDemGeraet: return "Dieses iPhone erkennt Deutsch nur über Apples Server. Dauerhaft zuzuhören wäre mir da zu indiskret; per Taste geht es."
            case .technik: return "Das Mikrofon ist gerade anderweitig vergeben. Bitte versuchen Sie es noch einmal."
            }
        }
    }

    private(set) var art: Art?
    /// Fragen kommen hier an.
    var beiFrage: (String) -> Void = { _ in }
    /// Was gerade gehört wird (für die Anzeige).
    var beiMitlesen: (String) -> Void = { _ in }
    var beiEnde: (Hindernis?) -> Void = { _ in }
    var pegel: Float { leitung.pegel }

    private let motor = AVAudioEngine()
    private let leitung = Leitung()
    private let erkenner = SFSpeechRecognizer(locale: Locale(identifier: "de-DE"))
    private var aufgabe: SFSpeechRecognitionTask?
    private var stille: Task<Void, Never>?
    private var neustart: Task<Void, Never>?
    private var lauf = 0
    private var gehoert = ""
    private var stumm = false
    private var fehlschlaege: [Date] = []
    /// Bis dahin zählt Gesagtes auch ohne „Jarvis“ (nach dem Zuruf und kurz nach einer Antwort).
    private var offenBis = Date.distantPast
    private var beobachter: [NSObjectProtocol] = []

    init() {
        let z = NotificationCenter.default
        beobachter.append(z.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] n in
            let art = (n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap { AVAudioSession.InterruptionType(rawValue: $0) }
            MainActor.assumeIsolated { self?.unterbrochen(art == .began) }
        })
        beobachter.append(z.addObserver(forName: .AVAudioEngineConfigurationChange, object: motor, queue: .main) { [weak self] _ in
            // Kopfhörer an- oder abgesteckt: Die Tonleitung muss neu gelegt werden.
            MainActor.assumeIsolated { self?.neuVerkabeln() }
        })
    }

    static func erlaubnis() async -> Hindernis? {
        guard await AVAudioApplication.requestRecordPermission() else { return .mikrofon }
        return await spracherlaubnis() ? nil : .erkennung
    }

    /// Außerhalb des Hauptakteurs, weil iOS die Antwort auf einem fremden Faden liefert.
    private nonisolated static func spracherlaubnis() async -> Bool {
        await withCheckedContinuation { f in SFSpeechRecognizer.requestAuthorization { f.resume(returning: $0 == .authorized) } }
    }

    var kannDauerhaft: Bool { erkenner?.supportsOnDeviceRecognition == true }

    func beginne(_ neu: Art) async throws {
        if let h = await Self.erlaubnis() { throw h }
        guard let erkenner, erkenner.isAvailable else { throw Hindernis.erkennung }
        if neu == .dauerhaft, !erkenner.supportsOnDeviceRecognition { throw Hindernis.nichtAufDemGeraet }
        art = neu
        stumm = false
        offenBis = .distantPast
        fehlschlaege = []
        do { try starteMotor() } catch { beende(); throw Hindernis.technik }
        lausche()
    }

    /// - Parameter schweigend: Tonsitzung stehen lassen, weil Jarvis gleich spricht
    func beende(schweigend: Bool = false) {
        art = nil
        haltAn()
        motor.inputNode.removeTap(onBus: 0)
        motor.stop()
        leitung.pegel = 0
        if !schweigend { Ton.ruhe() }
    }

    /// Während Jarvis spricht, hört er weg, sonst antwortet er sich selbst. Der Motor läuft weiter, damit iOS die App im
    /// Hintergrund nicht schlafen legt.
    func weghoeren(_ an: Bool) {
        guard art == .dauerhaft, stumm != an else { return }
        stumm = an
        if an { haltAn() } else {
            offenBis = Date().addingTimeInterval(8)
            lausche()
        }
    }

    // MARK: Ablauf

    private func starteMotor() throws {
        try Ton.hoeren()
        Self.anzapfen(motor.inputNode, leitung)
        motor.prepare()
        try motor.start()
    }

    /// Der Block läuft auf dem Tonfaden, deshalb nicht im Hauptakteur gebaut.
    private nonisolated static func anzapfen(_ eingang: AVAudioInputNode, _ leitung: Leitung) {
        eingang.removeTap(onBus: 0)
        let f = eingang.outputFormat(forBus: 0)
        guard f.sampleRate > 0, f.channelCount > 0 else { return }
        eingang.installTap(onBus: 0, bufferSize: 1024, format: f) { puffer, _ in leitung.nimm(puffer) }
    }

    private func haltAn() {
        lauf += 1
        stille?.cancel(); neustart?.cancel(); aufgabe?.cancel()
        stille = nil; neustart = nil; aufgabe = nil
        leitung.anfrage = nil
        gehoert = ""
    }

    private func lausche() {
        guard art != nil, !stumm, let erkenner else { return }
        haltAn()
        let r = SFSpeechAudioBufferRecognitionRequest()
        r.shouldReportPartialResults = true
        r.requiresOnDeviceRecognition = erkenner.supportsOnDeviceRecognition
        r.addsPunctuation = true
        r.taskHint = .dictation
        r.contextualStrings = ["Jarvis", "Lagebericht", "Klartext", "Gegenmeinung", "WhatsApp", "FaceTime", "Apple Health"]
        leitung.anfrage = r
        let n = lauf
        aufgabe = Self.erkenne(erkenner, r) { [weak self] text, fertig, fehler in
            Task { @MainActor in self?.ergebnis(n, text, fertig, fehler) }
        }
        if art == .einmal { warte(6) } else {
            // Lange Erkennungen werden träge: im Leerlauf regelmäßig frisch beginnen.
            neustart = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(45))
                    guard let self, !Task.isCancelled else { return }
                    if self.stille == nil { self.lausche(); return }
                }
            }
        }
    }

    private nonisolated static func erkenne(_ e: SFSpeechRecognizer, _ r: SFSpeechAudioBufferRecognitionRequest,
                                            _ fertig: @escaping @Sendable (String?, Bool, Bool) -> Void) -> SFSpeechRecognitionTask {
        e.recognitionTask(with: r) { ergebnis, fehler in
            fertig(ergebnis?.bestTranscription.formattedString, ergebnis?.isFinal ?? false, fehler != nil)
        }
    }

    private func ergebnis(_ n: Int, _ text: String?, _ fertig: Bool, _ fehler: Bool) {
        guard n == lauf, art != nil else { return }
        if let text, !text.isEmpty, text != gehoert {
            gehoert = text
            if let f = frage(text) {
                beiMitlesen(f)
                // Nach dem bloßen Namen etwas länger auf die Frage warten.
                warte(f.isEmpty ? 6 : 1.3)
            }
        }
        if fertig || fehler {
            if frage(gehoert)?.isEmpty == false { abschliessen(); return }
            if art == .einmal { beende(); beiEnde(nil); return }
            fehlschlaege = fehlschlaege.filter { $0 > Date().addingTimeInterval(-10) } + [Date()]
            if fehlschlaege.count > 8 { beende(); beiEnde(.technik); return }
            haltAn()
            let m = lauf
            neustart = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(400))
                guard let self, !Task.isCancelled, m == self.lauf else { return }
                self.lausche()
            }
        }
    }

    /// Der Teil des Gehörten, der Jarvis gilt. nil: nicht gemeint.
    private func frage(_ text: String) -> String? {
        if art == .einmal { return Weckwort.befehl(in: text).flatMap { $0.isEmpty ? nil : $0 } ?? text }
        if let b = Weckwort.befehl(in: text) { offenBis = Date().addingTimeInterval(8); return b }
        return Date() < offenBis ? text : nil
    }

    private func warte(_ sekunden: Double) {
        stille?.cancel()
        stille = Task { [weak self] in
            try? await Task.sleep(for: .seconds(sekunden))
            guard let self, !Task.isCancelled else { return }
            self.stille = nil
            self.abschliessen()
        }
    }

    private func abschliessen() {
        let f = frage(gehoert)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if art == .einmal { beende(schweigend: !f.isEmpty) } else { offenBis = .distantPast; lausche() }
        beiMitlesen("")
        if !f.isEmpty { beiFrage(f) } else if art == nil { beiEnde(nil) }
    }

    // MARK: Störungen

    private func unterbrochen(_ beginn: Bool) {
        guard let a = art else { return }
        if beginn { haltAn(); motor.stop() } else if a == .dauerhaft { neuVerkabeln() } else { beende(); beiEnde(nil) }
    }

    private func neuVerkabeln() {
        guard art != nil else { return }
        haltAn()
        motor.stop()
        do { try starteMotor(); lausche() } catch { beende(); beiEnde(.technik) }
    }
}

/// Verbindet Tonfaden und Spracherkennung.
private final class Leitung: @unchecked Sendable {
    private let sperre = NSLock()
    private var _anfrage: SFSpeechAudioBufferRecognitionRequest?
    private var _pegel: Float = 0

    var anfrage: SFSpeechAudioBufferRecognitionRequest? {
        get { sperre.withLock { _anfrage } }
        set {
            let alt = sperre.withLock { let a = _anfrage; _anfrage = newValue; return a }
            alt?.endAudio()
        }
    }
    var pegel: Float {
        get { sperre.withLock { _pegel } }
        set { sperre.withLock { _pegel = newValue } }
    }

    func nimm(_ p: AVAudioPCMBuffer) {
        anfrage?.append(p)
        guard let k = p.floatChannelData?[0], p.frameLength > 0 else { return }
        var summe: Float = 0
        for i in stride(from: 0, to: Int(p.frameLength), by: 4) { summe += k[i] * k[i] }
        let laut = sqrt(summe / Float(p.frameLength / 4 + 1))
        let neu = min(1, max(0, (20 * log10(max(laut, 1e-6)) + 50) / 40))
        sperre.withLock { _pegel = _pegel * 0.7 + neu * 0.3 }
    }
}

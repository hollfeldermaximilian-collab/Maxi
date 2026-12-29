import AVFoundation
import IonFang
import IonKern
#if os(macOS)
import CoreAudio
#endif

/// Ein Motor für Mikrofon und Stimme. Je nach Lage wird er neu gebaut: Beim bloßen Mithören bleibt der Ton anderer Programme unberührt,
/// im Gespräch rechnet Apples Sprachverarbeitung die eigene Stimme aus dem Mikrofon heraus.
@MainActor
final class Tonwerk {
    enum Lage: Equatable { case aus, lauschen, gespraech, stimme }

    let aufnahme = Aufnahme()
    private(set) var lage: Lage = .aus
    /// Rechnet gerade Apples Sprachverarbeitung das Echo heraus?
    private(set) var bereinigt = false
    /// iPhone im Hintergrund: Ein geschlossenes Mikrofon lässt iOS dort nicht wieder öffnen. Darum bleibt der Motor stehen, wie er ist;
    /// auf dem iPhone kann er in jeder Lage hören und sprechen.
    var amStueck = false
    private var gedaempft = true
    private var motor: AVAudioEngine?
    private var umbau: Task<Void, Never>?
    private var beobachter: [NSObjectProtocol] = []
    /// Quelle der Stimme. Jeder Neubau holt einen frischen Knoten am selben Band.
    var knoten: () -> AVAudioNode? = { nil }
    /// Das Mikrofon ist auf oder zu, mit Grund, wenn es nicht aufging.
    var beiMikrofon: (Bool, String?) -> Void = { _, _ in }

    init() {
        let z = NotificationCenter.default
        beobachter.append(z.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: .main) { [weak self] n in
            let m = n.object as AnyObject?
            MainActor.assumeIsolated { if let self, let eigen = self.motor, m === eigen { self.neuBald() } }
        })
        #if os(iOS)
        beobachter.append(z.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] n in
            let art = (n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init)
            MainActor.assumeIsolated { self?.unterbrochen(art == .began) }
        })
        beobachter.append(z.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.neuBald() } })
        #endif
    }

    static var mikrofonErlaubt: Bool { AVAudioApplication.shared.recordPermission == .granted }
    var laeuft: Bool { motor?.isRunning == true }
    var mikrofonOffen: Bool { laeuft && (lage == .lauschen || lage == .gespraech) }

    /// Baut den Motor für die neue Lage. Bleibt bei derselben Lage untätig.
    func stelle(_ neu: Lage) throws {
        if amStueck, mikrofonOffen, neu == .lauschen || neu == .gespraech {
            // Nach dem Gespräch soll die Musik wieder laut werden, ohne dass das Mikrofon dafür zugeht.
            if lage == .gespraech, gedaempft != (neu == .gespraech) { gedaempft.toggle(); Tonsitzung.daempfe(gedaempft) }
            return
        }
        if neu == lage, neu == .aus || motor?.isRunning == true { return }
        umbau?.cancel()
        let warOffen = mikrofonOffen
        baueAb()
        lage = neu
        gedaempft = true
        guard neu != .aus else {
            Tonsitzung.ruhe()
            if warOffen { beiMikrofon(false, nil) }
            return
        }
        let mitOhr = neu != .stimme
        if mitOhr, !Self.mikrofonErlaubt { lage = .aus; beiMikrofon(false, "nicht_erlaubt"); throw IonFehler.nichtErlaubt("Das Mikrofon darf ich noch nicht benutzen.") }
        do {
            try Tonsitzung.stelle(neu)
            do { try baue(neu, bereinigt: neu == .gespraech && !Tongeraete.kopfhoerer) } catch {
                // Manche Geräte vertragen die Sprachverarbeitung nicht. Ohne sie geht es auch, nur mit etwas Echo.
                guard neu == .gespraech else { throw error }
                protokoll.error("Ohne Sprachverarbeitung: \(error.localizedDescription, privacy: .public)")
                baueAb()
                try baue(neu, bereinigt: false)
            }
        } catch {
            baueAb()
            lage = .aus
            beiMikrofon(false, "technik")
            throw IonFehler.nichtDa(mitOhr ? "Das Mikrofon lässt sich gerade nicht öffnen." : "Der Ton lässt sich gerade nicht öffnen.")
        }
        if mitOhr || warOffen { beiMikrofon(mitOhr, nil) }
    }

    private func baue(_ neu: Lage, bereinigt: Bool) throws {
        let m = AVAudioEngine(), s = neu == .lauschen && !Tonsitzung.immerMitStimme ? nil : knoten(), mitOhr = neu != .stimme, aufnahme = aufnahme
        var fehler: Error?
        aufnahme.leere()
        let grund = IonFange {
            do {
                if mitOhr {
                    #if os(macOS)
                    if !bereinigt, let g = Tongeraete.besseresMikrofon { try m.inputNode.auAudioUnit.setDeviceID(g) }
                    #endif
                    if bereinigt {
                        try m.inputNode.setVoiceProcessingEnabled(true)
                        m.inputNode.voiceProcessingOtherAudioDuckingConfiguration = .init(enableAdvancedDucking: false, duckingLevel: .min)
                    }
                    let f = m.inputNode.outputFormat(forBus: 0)
                    guard f.sampleRate > 0, f.channelCount > 0 else { throw IonFehler.nichtDa("Kein Mikrofon gefunden.") }
                    Self.zapfe(m.inputNode, f, aufnahme)
                }
                if let s {
                    m.attach(s)
                    m.connect(s, to: m.mainMixerNode, format: Band.form)
                }
                m.prepare()
                try m.start()
            } catch { fehler = error }
        }
        if let fehler { throw fehler }
        if let grund { throw IonFehler.fehler(grund) }
        motor = m
        self.bereinigt = bereinigt
    }

    /// Außerhalb des Hauptakteurs, weil der Block auf dem Tonfaden läuft.
    nonisolated private static func zapfe(_ e: AVAudioInputNode, _ f: AVAudioFormat, _ a: Aufnahme) {
        e.installTap(onBus: 0, bufferSize: 1024, format: f) { p, _ in a.nimm(p) }
    }

    private func baueAb() {
        guard let m = motor else { return }
        motor = nil
        let mitOhr = lage != .stimme
        if let g = IonFange({ if m.isRunning { m.stop() }; if mitOhr { m.inputNode.removeTap(onBus: 0) } }) { protokoll.error("Abbau: \(g, privacy: .public)") }
    }

    /// Kopfhörer an- oder abgesteckt, Gerät gewechselt: kurz warten, dann neu bauen.
    private func neuBald() {
        umbau?.cancel()
        umbau = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(350))
            guard let self, !Task.isCancelled, self.lage != .aus else { return }
            let l = self.lage
            self.baueAb()
            self.lage = .aus
            try? self.stelle(l)
        }
    }

    #if os(iOS)
    private var vorUnterbrechung: Lage = .aus
    private func unterbrochen(_ beginnt: Bool) {
        if beginnt { vorUnterbrechung = lage; baueAb(); if lage != .aus { lage = .aus; beiMikrofon(false, "unterbrochen") } }
        else if vorUnterbrechung != .aus { let l = vorUnterbrechung; vorUnterbrechung = .aus; try? stelle(l) }
    }
    #endif
}

/// Die Tonsitzung des iPhones. Auf dem Mac gibt es keine.
enum Tonsitzung {
    #if os(iOS)
    static let immerMitStimme = true
    private static let imGespraech: AVAudioSession.CategoryOptions = [.defaultToSpeaker, .allowBluetoothHFP, .allowBluetoothA2DP, .bluetoothHighQualityRecording]
    #else
    static let immerMitStimme = false
    #endif
    /// Musik leiser stellen oder nur mitlaufen lassen, bei laufendem Mikrofon.
    static func daempfe(_ an: Bool) {
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .voiceChat, options: imGespraech.union(an ? .duckOthers : .mixWithOthers))
        #endif
    }
    static func stelle(_ l: Tonwerk.Lage) throws {
        #if os(iOS)
        let s = AVAudioSession.sharedInstance()
        switch l {
        case .aus: break
        // Beim Mithören laufen Musik und Videos weiter, und Kopfhörer behalten ihren guten Klang.
        case .lauschen:
            try s.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker, .allowBluetoothA2DP])
            // Im Hintergrund spricht Ion mit genau diesem Motor. Wo das iPhone es kann, rechnet es seine Stimme schon hier heraus.
            if s.isEchoCancelledInputAvailable { try? s.setPrefersEchoCancelledInput(true) }
        case .gespraech: try s.setCategory(.playAndRecord, mode: .voiceChat, options: imGespraech.union(.duckOthers))
        case .stimme: try s.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        }
        try s.setActive(true)
        #endif
    }
    static func ruhe() {
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        #endif
    }
}

enum Tongeraete {
    #if os(iOS)
    /// Mit Kopfhörern gibt es kein Echo. Auf dem iPhone bleibt die Sprachverarbeitung trotzdem an, sie wählt das Mikrofon mit.
    static var kopfhoerer: Bool { false }
    #else
    private static func lies<T>(_ id: AudioObjectID, _ was: AudioObjectPropertySelector, _ wo: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal, _ leer: T) -> T? {
        var a = AudioObjectPropertyAddress(mSelector: was, mScope: wo, mElement: kAudioObjectPropertyElementMain), v = leer, n = UInt32(MemoryLayout<T>.size)
        return withUnsafeMutablePointer(to: &v) { AudioObjectGetPropertyData(id, &a, 0, nil, &n, $0) } == noErr ? v : nil
    }
    static var ausgabe: AudioObjectID? { lies(AudioObjectID(kAudioObjectSystemObject), kAudioHardwarePropertyDefaultOutputDevice, leer: 0) }
    static var eingabe: AudioObjectID? { lies(AudioObjectID(kAudioObjectSystemObject), kAudioHardwarePropertyDefaultInputDevice, leer: 0) }
    private static func lies(_ id: AudioObjectID, _ was: AudioObjectPropertySelector, leer: UInt32) -> UInt32? { lies(id, was, kAudioObjectPropertyScopeGlobal, leer).flatMap { $0 == 0 ? nil : $0 } }
    static func art(_ id: AudioObjectID) -> UInt32 { lies(id, kAudioDevicePropertyTransportType, leer: 0) ?? 0 }
    private static func funk(_ id: AudioObjectID) -> Bool { [kAudioDeviceTransportTypeBluetooth, kAudioDeviceTransportTypeBluetoothLE].contains(art(id)) }

    static var alle: [AudioObjectID] {
        var a = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain), n: UInt32 = 0
        let s = AudioObjectID(kAudioObjectSystemObject)
        guard AudioObjectGetPropertyDataSize(s, &a, 0, nil, &n) == noErr, n > 0 else { return [] }
        var l = [AudioObjectID](repeating: 0, count: Int(n) / MemoryLayout<AudioObjectID>.size)
        return AudioObjectGetPropertyData(s, &a, 0, nil, &n, &l) == noErr ? l : []
    }
    static func hatEingang(_ id: AudioObjectID) -> Bool {
        var a = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreams, mScope: kAudioDevicePropertyScopeInput, mElement: kAudioObjectPropertyElementMain), n: UInt32 = 0
        return AudioObjectGetPropertyDataSize(id, &a, 0, nil, &n) == noErr && n > 0
    }

    /// Kopfhörer über Funk oder in der Buchse: Dann hört das Mikrofon die Stimme nicht.
    static var kopfhoerer: Bool {
        guard let a = ausgabe else { return false }
        if funk(a) { return true }
        let quelle: UInt32? = lies(a, kAudioDevicePropertyDataSource, kAudioDevicePropertyScopeOutput, 0)
        return quelle == 0x6864_706E // „hdpn“
    }

    /// Das Mikrofon von Funkkopfhörern verdirbt deren Klang. Gibt es ein eingebautes, nehmen wir das.
    static var besseresMikrofon: AudioObjectID? {
        guard let e = eingabe, funk(e) else { return nil }
        return alle.first { art($0) == kAudioDeviceTransportTypeBuiltIn && hatEingang($0) }
    }

    /// Benutzt gerade ein anderes Programm das Mikrofon? Nur aussagekräftig, solange Ion selbst nicht zuhört.
    static var mikrofonBelegt: Bool? { eingabe.flatMap { lies($0, kAudioDevicePropertyDeviceIsRunningSomewhere, kAudioObjectPropertyScopeGlobal, UInt32(0)) }.map { $0 != 0 } }

    // MARK: Lautstärke, 0 bis 100
    private static let laut: AudioObjectPropertySelector = 0x766D_7663 // „vmvc“, kAudioHardwareServiceDeviceProperty_VirtualMainVolume
    static var lautstaerke: Int? {
        guard let a = ausgabe, let v: Float32 = lies(a, laut, kAudioDevicePropertyScopeOutput, 0) else { return nil }
        return Int((v * 100).rounded())
    }
    static var stummgeschaltet: Bool? { ausgabe.flatMap { lies($0, kAudioDevicePropertyMute, kAudioDevicePropertyScopeOutput, UInt32(0)) }.map { $0 != 0 } }
    static func setzeLautstaerke(_ w: Int) throws -> Int {
        guard let g = ausgabe else { throw IonFehler.nichtDa("Es ist kein Lautsprecher angeschlossen.") }
        func setze<T>(_ was: AudioObjectPropertySelector, _ v: T) -> OSStatus {
            var a = AudioObjectPropertyAddress(mSelector: was, mScope: kAudioDevicePropertyScopeOutput, mElement: kAudioObjectPropertyElementMain), v = v
            return withUnsafePointer(to: &v) { AudioObjectSetPropertyData(g, &a, 0, nil, UInt32(MemoryLayout<T>.size), $0) }
        }
        guard setze(laut, Float32(min(100, max(0, w))) / 100) == noErr else { throw IonFehler.nichtDa("Dieser Ausgang lässt sich nicht regeln.") }
        if w > 0, stummgeschaltet == true { _ = setze(kAudioDevicePropertyMute, UInt32(0)) }
        return lautstaerke ?? w
    }
    #endif
}

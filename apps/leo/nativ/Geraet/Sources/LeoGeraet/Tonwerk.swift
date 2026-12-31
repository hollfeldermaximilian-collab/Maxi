import AVFoundation
import CoreAudio
import LeoFang
import LeoKern

/// Ein Motor für Mikrofon und Stimme. Je nach Lage wird er neu gebaut: Beim bloßen Mithören bleibt der Ton anderer Programme unberührt,
/// im Gespräch rechnet Apples Sprachverarbeitung die eigene Stimme aus dem Mikrofon heraus.
@MainActor
final class Tonwerk {
    enum Lage: Equatable { case aus, lauschen, gespraech, stimme }

    let aufnahme = Aufnahme()
    private(set) var lage: Lage = .aus
    /// Rechnet gerade Apples Sprachverarbeitung das Echo heraus?
    private(set) var bereinigt = false
    private var motor: AVAudioEngine?
    private var umbau: Task<Void, Never>?
    private var beobachter: [NSObjectProtocol] = []
    /// Hat sich der Ton dieses Geräts schon einmal zügig geöffnet, und ging er dabei auch an?
    private(set) var bereit = false, geht = false
    private var stockt = false, wartende: [CheckedContinuation<Void, Never>] = []
    /// Der Ton lässt sich jetzt benutzen.
    var beiBereit: () -> Void = {}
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
        probiere()
    }

    /// Antwortet Apples Tondienst nicht, steht jeder Aufruf minutenlang still, und mit ihm die ganze App.
    /// Darum öffnet den Ton zuerst ein eigener Faden. Der Motor kommt erst, wenn das zügig ging.
    private func probiere() {
        Thread.detachNewThread { [weak self] in
            var pause = 5.0
            while true {
                let von = Date(), an = Self.oeffneEinmal()
                if -von.timeIntervalSinceNow < Self.frist {
                    Task { @MainActor [weak self] in self?.wirdBereit(an) }
                    return
                }
                protokoll.error("Der Tondienst antwortet nicht, neuer Versuch in \(Int(pause)) s")
                Thread.sleep(forTimeInterval: pause)
                pause = min(60, pause * 2)
            }
        }
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(Self.frist))
            guard let self, !self.bereit else { return }
            self.stockt = true
            self.lassWeiter()
            self.beiMikrofon(false, "technik")
        }
    }
    nonisolated private static let frist = 4.0
    nonisolated private static func oeffneEinmal() -> Bool {
        var gut = false
        let grund = LeoFange {
            let m = AVAudioEngine()
            _ = m.mainMixerNode
            m.prepare()
            gut = (try? m.start()) != nil
            m.stop()
        }
        return gut && grund == nil
    }
    private func wirdBereit(_ an: Bool) {
        geht = an
        bereit = true
        stockt = false
        Tongeraete.antwortet = true
        lassWeiter()
        beiMikrofon(false, nil)
        beiBereit()
    }
    private func lassWeiter() {
        let w = wartende
        wartende = []
        w.forEach { $0.resume() }
    }
    /// Kurz nach dem Start: wartet, bis der Ton da ist, höchstens bis zur Frist.
    func warte() async {
        guard !bereit, !stockt else { return }
        await withCheckedContinuation { wartende.append($0) }
    }

    /// Gefragt wird die Kamera- und Mikrofonverwaltung des Systems. `AVAudioApplication` weiß dasselbe, fragt dafür aber den Tondienst, und der kann die App anhalten.
    static var mikrofonrecht: AVAuthorizationStatus { AVCaptureDevice.authorizationStatus(for: .audio) }
    static var mikrofonErlaubt: Bool { mikrofonrecht == .authorized }
    var laeuft: Bool { motor?.isRunning == true }
    var mikrofonOffen: Bool { laeuft && (lage == .lauschen || lage == .gespraech) }

    /// Baut den Motor für die neue Lage. Bleibt bei derselben Lage untätig.
    func stelle(_ neu: Lage) throws {
        if neu == lage, neu == .aus || motor?.isRunning == true { return }
        guard neu == .aus || bereit else { throw LeoFehler.nichtDa("Der Ton dieses Geräts antwortet gerade nicht.") }
        umbau?.cancel()
        let warOffen = mikrofonOffen
        baueAb()
        lage = neu
        guard neu != .aus else {
            if warOffen { beiMikrofon(false, nil) }
            return
        }
        let mitOhr = neu != .stimme
        if mitOhr, !Self.mikrofonErlaubt { lage = .aus; beiMikrofon(false, "nicht_erlaubt"); throw LeoFehler.nichtErlaubt("Das Mikrofon darf ich noch nicht benutzen.") }
        do {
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
            throw LeoFehler.nichtDa(mitOhr ? "Das Mikrofon lässt sich gerade nicht öffnen." : "Der Ton lässt sich gerade nicht öffnen.")
        }
        if mitOhr || warOffen { beiMikrofon(mitOhr, nil) }
    }

    private func baue(_ neu: Lage, bereinigt: Bool) throws {
        let m = AVAudioEngine(), s = neu == .lauschen ? nil : knoten(), mitOhr = neu != .stimme, aufnahme = aufnahme
        var fehler: Error?
        aufnahme.leere()
        let grund = LeoFange {
            do {
                if mitOhr {
                    if !bereinigt, let g = Tongeraete.besseresMikrofon { try m.inputNode.auAudioUnit.setDeviceID(g) }
                    if bereinigt {
                        try m.inputNode.setVoiceProcessingEnabled(true)
                        m.inputNode.voiceProcessingOtherAudioDuckingConfiguration = .init(enableAdvancedDucking: false, duckingLevel: .min)
                    }
                    let f = m.inputNode.outputFormat(forBus: 0)
                    guard f.sampleRate > 0, f.channelCount > 0 else { throw LeoFehler.nichtDa("Kein Mikrofon gefunden.") }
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
        if let grund { throw LeoFehler.fehler(grund) }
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
        if let g = LeoFange({ if m.isRunning { m.stop() }; if mitOhr { m.inputNode.removeTap(onBus: 0) } }) { protokoll.error("Abbau: \(g, privacy: .public)") }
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

}

enum Tongeraete {
    /// Vorher wird das Tonsystem gar nicht erst gefragt: Jede Frage könnte die App anhalten.
    nonisolated(unsafe) static var antwortet = false
    private static func lies<T>(_ id: AudioObjectID, _ was: AudioObjectPropertySelector, _ wo: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal, _ leer: T) -> T? {
        guard antwortet else { return nil }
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

    /// Benutzt gerade ein anderes Programm das Mikrofon? Nur aussagekräftig, solange Leo selbst nicht zuhört.
    static var mikrofonBelegt: Bool? { eingabe.flatMap { lies($0, kAudioDevicePropertyDeviceIsRunningSomewhere, kAudioObjectPropertyScopeGlobal, UInt32(0)) }.map { $0 != 0 } }

    // MARK: Lautstärke, 0 bis 100
    private static let laut: AudioObjectPropertySelector = 0x766D_7663 // „vmvc“, kAudioHardwareServiceDeviceProperty_VirtualMainVolume
    static var lautstaerke: Int? {
        guard let a = ausgabe, let v: Float32 = lies(a, laut, kAudioDevicePropertyScopeOutput, 0) else { return nil }
        return Int((v * 100).rounded())
    }
    static var stummgeschaltet: Bool? { ausgabe.flatMap { lies($0, kAudioDevicePropertyMute, kAudioDevicePropertyScopeOutput, UInt32(0)) }.map { $0 != 0 } }
    static func setzeLautstaerke(_ w: Int) throws -> Int {
        guard let g = ausgabe else { throw LeoFehler.nichtDa("Es ist kein Lautsprecher angeschlossen.") }
        func setze<T>(_ was: AudioObjectPropertySelector, _ v: T) -> OSStatus {
            var a = AudioObjectPropertyAddress(mSelector: was, mScope: kAudioDevicePropertyScopeOutput, mElement: kAudioObjectPropertyElementMain), v = v
            return withUnsafePointer(to: &v) { AudioObjectSetPropertyData(g, &a, 0, nil, UInt32(MemoryLayout<T>.size), $0) }
        }
        guard setze(laut, Float32(min(100, max(0, w))) / 100) == noErr else { throw LeoFehler.nichtDa("Dieser Ausgang lässt sich nicht regeln.") }
        if w > 0, stummgeschaltet == true { _ = setze(kAudioDevicePropertyMute, UInt32(0)) }
        return lautstaerke ?? w
    }
}

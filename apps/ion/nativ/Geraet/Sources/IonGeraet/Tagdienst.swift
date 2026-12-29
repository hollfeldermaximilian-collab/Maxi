import Foundation
import IonKern
#if os(macOS)
import AppKit
import CoreAudio
import CoreGraphics
#endif

/// Merkt, wenn das Gerät angeht: `system.wach` jedes Mal, `tag.beginnt` einmal am Tag. Reden soll Ion dann nur, wenn es gerade passt.
@MainActor
public final class Tagdienst {
    private let huelle: Huelle, ablage: Ablage, kalender: Kalenderdienst
    private var waechter = Tagwaechter()
    private var zuletzt = Date.distantPast
    /// Der Bericht für diesen Tag ist erledigt, hier oder auf dem anderen Gerät.
    public var beiErledigt: (String) -> Void = { _ in }

    init(_ h: Huelle, _ a: Ablage, _ k: Kalenderdienst) {
        huelle = h
        ablage = a
        kalender = k
        h.biete("tag.gemeldet") { [self] w in
            erledige(w.feld("tag") ?? Tagwaechter.tag())
            return ["ok": true]
        }
    }

    public func erledigt(_ tag: String = Tagwaechter.tag()) -> Bool {
        Merker.text("tag") == tag || ablage.lies(Tagwaechter.liste).contains { $0["id"].alsText == tag } || ablage.lies("mitteilungen").contains { $0["id"].alsText == "tagesbericht-\(tag)" }
    }
    /// Gilt auch für das gekoppelte Gerät, denn die Liste gleicht sich ab.
    public func erledige(_ tag: String) {
        Merker.setze("tag", tag)
        try? ablage.setze(Tagwaechter.liste, tag, ["zeit": .zahl(Zeit.ms()), "geraet": .text(huelle.art)])
        for e in ablage.lies(Tagwaechter.liste) { if let id = e["id"].alsText, (e["zeit"].alsZahl ?? 0) < Zeit.ms() - 14 * 86_400_000 { ablage.loesche(Tagwaechter.liste, id) } }
        beiErledigt(tag)
    }

    /// Das Gerät ging an, wurde entsperrt oder die App geöffnet.
    public func angegangen() {
        guard zuletzt.timeIntervalSinceNow < -5 else { return }
        zuletzt = Date()
        huelle.melde("system.wach", [:])
        guard waechter.beginnt(schonErledigt: { erledigt($0) }) else { return }
        Task {
            let g = await grund()
            huelle.melde("tag.beginnt", .aus(["leise": .ja(g != nil), "grund": g.map { .text($0) }]))
        }
    }

    /// Warum Ion jetzt besser schweigt. nil: Es passt.
    public func grund() async -> String? {
        let termin = await kalender.laeuftTermin()
        #if os(macOS)
        return Tagwaechter.grund(fokus: Self.fokus, tonAus: Tongeraete.stummgeschaltet == true || Tongeraete.lautstaerke == 0, mikrofonBelegt: Self.fremdesMikrofon, termin: termin)
        #else
        return Tagwaechter.grund(fokus: nil, tonAus: nil, mikrofonBelegt: nil, termin: termin)
        #endif
    }

    #if os(macOS)
    private var beobachter: [NSObjectProtocol] = []
    /// Mac: hört auf Aufwachen, Anmelden und Entsperren und meldet das erste Mal gleich selbst.
    public func starte() {
        let auf: @Sendable (Notification) -> Void = { [weak self] _ in MainActor.assumeIsolated { self?.vielleichtAngegangen() } }
        for n in [NSWorkspace.didWakeNotification, NSWorkspace.screensDidWakeNotification, NSWorkspace.sessionDidBecomeActiveNotification] {
            beobachter.append(NSWorkspace.shared.notificationCenter.addObserver(forName: n, object: nil, queue: .main, using: auf))
        }
        beobachter.append(DistributedNotificationCenter.default().addObserver(forName: Notification.Name("com.apple.screenIsUnlocked"), object: nil, queue: .main, using: auf))
        vielleichtAngegangen()
    }
    /// Hinter der Sperre sieht und hört niemand zu. Dann zählt erst das Entsperren.
    private func vielleichtAngegangen() { if !Self.gesperrt { angegangen() } }
    static var gesperrt: Bool {
        guard let d = CGSessionCopyCurrentDictionary() as? [String: Any], let g = d["CGSSessionScreenIsLocked"] else { return false }
        return (g as? NSNumber)?.boolValue ?? false
    }

    /// Ob ein Fokus an ist, verrät macOS nur Programmen mit Festplattenvollzugriff. Ohne ihn bleibt es unbekannt, danach gefragt wird nicht.
    static var fokus: Bool? {
        let u = URL.homeDirectory.appending(path: "Library/DoNotDisturb/DB/Assertions.json")
        guard let d = try? Data(contentsOf: u), let w = try? Wert(json: d) else { return nil }
        return w["data"].elemente.contains { !$0["storeAssertionRecords"].elemente.isEmpty }
    }

    /// Nimmt gerade ein anderes Programm auf, etwa eine Videokonferenz? Apples eigene Horcher zählen nicht.
    static var fremdesMikrofon: Bool? {
        func lies<T>(_ id: AudioObjectID, _ was: AudioObjectPropertySelector, _ leer: T) -> T? {
            var a = AudioObjectPropertyAddress(mSelector: was, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain), v = leer, n = UInt32(MemoryLayout<T>.size)
            return withUnsafeMutablePointer(to: &v) { AudioObjectGetPropertyData(id, &a, 0, nil, &n, $0) } == noErr ? v : nil
        }
        let s = AudioObjectID(kAudioObjectSystemObject)
        var a = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyProcessObjectList, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain), n: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(s, &a, 0, nil, &n) == noErr, n > 0 else { return nil }
        var l = [AudioObjectID](repeating: 0, count: Int(n) / MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(s, &a, 0, nil, &n, &l) == noErr else { return nil }
        for p in l where lies(p, kAudioProcessPropertyIsRunningInput, UInt32(0)) == 1 {
            guard let pid: pid_t = lies(p, kAudioProcessPropertyPID, pid_t(0)), pid != getpid() else { continue }
            var r: Unmanaged<CFString>?
            var b = AudioObjectPropertyAddress(mSelector: kAudioProcessPropertyBundleID, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain), g = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
            let k = withUnsafeMutablePointer(to: &r) { AudioObjectGetPropertyData(p, &b, 0, nil, &g, $0) } == noErr ? (r?.takeRetainedValue() as String? ?? "") : ""
            if !k.hasPrefix("com.apple.") || ["com.apple.FaceTime", "com.apple.avconferenced", "com.apple.VoiceMemos", "com.apple.QuickTimePlayerX", "com.apple.GarageBand10"].contains(k) { return true }
        }
        return false
    }
    #endif
}

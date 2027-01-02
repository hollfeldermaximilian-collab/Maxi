import AppKit
import LeoGeraet
import LeoKern
import QuartzCore
import WebKit

/// Geht Leo mit dem Mac an, steht sofort ein schwarzes Bild über allen Bildschirmen, und links darin fährt er hoch. Danach gleitet es weg, und er steht im großen Fenster, wie nach jedem Öffnen.
/// Apples eigenes Startbild und die Anmeldung davor lassen sich nicht ersetzen. Und nichts hier darf den Mac versperren: Esc oder ein Klick überspringt, und wenn etwas hängt, geht das Bild nach wenigen Sekunden von selbst.
@MainActor
final class Startbild {
    private static let merker = "startbild"
    /// Vorgabe: ja. Es kommt nur, wenn Leo mit dem Mac startet, nie beim Öffnen von Hand.
    static var an: Bool { Merker.text(merker) != "aus" }
    private(set) var laeuft = false
    /// Welche Stelle es zuletzt beendet hat. Für den Selbsttest.
    private(set) var beendet = ""
    /// Gibt die Seite an das große Fenster weiter oder versteckt sie.
    var uebergib: (Fenster.Form) -> Void = { _ in }
    weak var hintergrund: Hintergrund?
    private weak var huelle: Huelle?
    private weak var seite: Seite?
    private var tafeln: [Startfenster] = [], uhr = Startuhr(.now), takt: Timer?, tasten: Any?, schirme: NSObjectProtocol?
    private var lebt = false, spielt = false, esc: Date?
    /// Auf dem Weg hinaus: diese Fenster, und wohin die Seite danach gehört.
    private var abgang: (fenster: [Startfenster], form: Fenster.Form)?

    /// Was die Seite davon wissen und sagen darf.
    func melde(_ h: Huelle) {
        huelle = h
        h.biete("start.stand") { [self] _ in ["laeuft": .ja(laeuft), "an": .ja(Self.an)] }
        h.biete("start.setze") { [self] a in
            Merker.setze(Self.merker, a["an"].alsJa ?? true ? "an" : "aus")
            return ["laeuft": .ja(laeuft), "an": .ja(Self.an)]
        }
        h.biete("start.spielt") { [self] _ in
            guard laeuft else { return [:] }
            spielt = true
            uhr.intro(.now)
            oeffneAndere()
            return [:]
        }
        h.biete("start.fertig") { [self] _ in schluss(.gross); return [:] }
    }

    // MARK: Anfang

    /// Als Allererstes: schwarz auf allen Bildschirmen, ehe irgendetwas lädt.
    func beginne() {
        guard !laeuft, !NSScreen.screens.isEmpty else { return }
        (laeuft, lebt, spielt, esc) = (true, false, false, nil)
        uhr = Startuhr(.now)
        ordne()
        NSApp.activate()
        tafeln.first?.makeKeyAndOrderFront(nil)
        NSCursor.setHiddenUntilMouseMoves(true)
        // Was jetzt kommt, belegt den Hauptfaden eine Weile. Das Schwarz soll vorher wirklich da sein.
        for t in tafeln { t.display() }
        CATransaction.flush()
        let z = Timer(timeInterval: 0.2, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.schlag() } }
        RunLoop.main.add(z, forMode: .common)
        takt = z
        schirme = NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { if let self, self.laeuft { self.ordne() } }
        }
        tasten = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .leftMouseDown, .rightMouseDown]) { [weak self] e in
            let taste: UInt16? = e.type == .keyDown ? e.keyCode : nil, nr = e.windowNumber
            let genommen = MainActor.assumeIsolated { self?.nimm(taste: taste, fenster: nr) ?? false }
            return genommen ? nil : e
        }
    }
    /// Je Bildschirm ein Fenster, das linke zuerst. Auch wenn nach der Anmeldung noch ein Bildschirm aufwacht.
    private func ordne() {
        guard let links = NSScreen.linker else { return schluss(.klein) }
        let alle = [links] + NSScreen.screens.filter { $0 != links }
        while tafeln.count > alle.count { tafeln.removeLast().orderOut(nil) }
        for (i, s) in alle.enumerated() {
            if i < tafeln.count { tafeln[i].setFrame(s.frame, display: true); continue }
            let t = Startfenster(s.frame)
            tafeln.append(t)
            // Läuft das Intro schon, bleibt ein später Bildschirm, wie er ist.
            if !spielt { t.orderFrontRegardless() }
        }
    }
    /// Die Seite zieht ein. Sie ist durchsichtig, darunter ist es schwarz.
    func nimm(_ s: Seite) {
        seite = s
        guard laeuft, let t = tafeln.first, let f = t.contentView else { return }
        let a = s.ansicht
        a.removeFromSuperview()
        a.frame = f.bounds
        a.autoresizingMask = [.width, .height]
        f.addSubview(a)
        t.makeKeyAndOrderFront(nil)
        t.makeFirstResponder(a)
        // Die übrigen Bildschirme fahren unter ihrem Schwarz schon mit hoch.
        hintergrund?.hebe(Startfenster.darunter)
    }
    func lebenszeichen() {
        guard laeuft, !lebt else { return }
        lebt = true
        uhr.lebenszeichen(.now)
    }

    // MARK: Lauf

    private func schlag() {
        guard laeuft else { return }
        if spielt { oeffneAndere() }
        if let g = uhr.schluss(.now) {
            protokoll.error("Startbild: \(g, privacy: .public)")
            // Ohne Seite gibt es nichts zu zeigen. Sie kommt später, still und auf Zuruf.
            schluss(lebt ? .gross : .klein)
        }
    }
    /// Auf den übrigen Bildschirmen geht das Schwarz auf, sobald darunter etwas lebt.
    private func oeffneAndere() {
        for (i, t) in tafeln.enumerated() where i > 0 && !t.geht && (!Hintergrund.an || hintergrund?.zeigt(auf: t.frame) == true) { t.geh(0.5) }
    }
    /// - Returns: Der Druck ist erledigt und geht nicht weiter.
    private func nimm(taste: UInt16?, fenster nr: Int) -> Bool {
        guard laeuft, let wo = tafeln.firstIndex(where: { $0.windowNumber == nr }) ?? (taste == nil ? nil : 0) else { return false }
        if !lebt { if taste == nil || taste == 53 { schluss(.klein) }; return true }
        // Links gehört er der Seite: Sie überspringt ihr Intro selbst und sagt dann Bescheid. Tut sie das nicht, genügt ein zweites Esc.
        if taste == 53 {
            if let e = esc, e.timeIntervalSinceNow < -0.8 { schluss(.gross); return true }
            esc = esc ?? .now
        }
        if taste == nil, wo > 0 { huelle?.melde("start.weiter"); return true }
        return false
    }

    // MARK: Ende

    /// Gleitet weg. Solange die Seite umzieht, steht ihr letztes Bild an ihrer Stelle.
    /// - Parameter sofort: ohne auf das letzte Bild zu warten, weil die Seite gleich woanders gebraucht wird
    func schluss(_ f: Fenster.Form, sofort: Bool = false, _ wer: String = #fileID, _ zeile: Int = #line) {
        guard laeuft else {
            if abgang != nil { abgang?.form = f; if sofort { gleite(nil) } }
            return
        }
        laeuft = false
        beendet = "\(wer):\(zeile)"
        takt?.invalidate()
        takt = nil
        if let t = tasten { NSEvent.removeMonitor(t) }
        tasten = nil
        if let s = schirme { NotificationCenter.default.removeObserver(s) }
        schirme = nil
        abgang = (tafeln, f)
        tafeln = []
        guard f == .gross, !sofort, lebt, let a = seite?.ansicht else { return gleite(nil) }
        // Kommt die Seite nicht zum Zeichnen, antwortet das System nie. Länger als einen Augenblick wartet hier niemand.
        Task { @MainActor [weak self] in
            let b = try? await a.takeSnapshot(configuration: nil)
            self?.gleite(b)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { [weak self] in self?.gleite(nil) }
    }
    private func gleite(_ b: NSImage?) {
        guard let (weg, f) = abgang else { return }
        abgang = nil
        if let b { weg.first?.zeige(b) }
        uebergib(f)
        hintergrund?.senke()
        for t in weg where !t.geht { t.geh(0.7) }
    }

    /// Für den Selbsttest.
    var fenster: [NSWindow] { tafeln }
}

/// Schwarz und ohne Rand über dem ganzen Bildschirm, auch über Menüleiste und Dock.
/// Es nimmt die Tastatur auch dann an, wenn macOS Leo nach der Anmeldung nicht nach vorn lässt. So geht Esc immer.
final class Startfenster: NSPanel {
    static let darunter = NSWindow.Level(rawValue: NSWindow.Level.screenSaver.rawValue - 1)
    private(set) var geht = false
    init(_ r: NSRect) {
        super.init(contentRect: r, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        level = .screenSaver
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        isOpaque = true
        backgroundColor = NSColor(srgbRed: 0.02, green: 0.02, blue: 0.024, alpha: 1)
        hasShadow = false
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
        isExcludedFromWindowsMenu = true
        isRestorable = false
        animationBehavior = .none
        title = "L.E.O."
        setFrame(r, display: false)
    }
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
    /// Das große Fenster lässt sich am oberen Rand ziehen, dieses nicht.
    override func performDrag(with e: NSEvent) {}
    override func constrainFrameRect(_ r: NSRect, to s: NSScreen?) -> NSRect { r }

    func zeige(_ b: NSImage) {
        guard let f = contentView else { return }
        let v = NSImageView(frame: f.bounds)
        v.image = b
        v.imageScaling = .scaleAxesIndependently
        v.autoresizingMask = [.width, .height]
        f.addSubview(v)
    }
    /// Ab jetzt gehören Klicks wieder dem, was darunter liegt.
    func geh(_ dauer: Double) {
        geht = true
        ignoresMouseEvents = true
        NSAnimationContext.runAnimationGroup({ $0.duration = Tisch.ruhig ? 0.2 : dauer; animator().alphaValue = 0 }, completionHandler: { [self] in MainActor.assumeIsolated { orderOut(nil) } })
    }
}

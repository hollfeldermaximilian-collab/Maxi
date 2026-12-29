import AppKit
import IonGeraet
import IonKern

/// Ein Ion, zwei Formen, dieselbe Seite: `klein` schwebt über allem auf jedem Schreibtisch, `gross` ist ein gewöhnliches Fenster.
@MainActor
final class Fenster: NSObject, NSWindowDelegate {
    enum Form: String { case gross, klein }
    static let kern = NSSize(width: 132, height: 132)
    /// Nur solange ihr Fenster vorn ist, erfährt die Seite vom Mauszeiger. In der kleinen Form sagt es ihr deshalb die App.
    static let zusatz = "addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent='body[data-form=klein][data-nah] #kknoepfe{opacity:1}';document.head.append(s)});\n"

    private(set) var form = Form.gross
    /// Vom Nutzer ausgeblendet. Ion hört weiter und kommt mit dem Tastenkürzel zurück.
    private(set) var versteckt = false
    var beiWechsel: () -> Void = {}
    let klein = Kleinfenster(groesse: Fenster.kern), gross = Grossfenster(breite: 1180, hoehe: 780)

    private let huelle: Huelle
    private weak var seite: Seite?
    private var groesse = Fenster.kern
    /// Rechte untere Ecke der kleinen Form. Sie bleibt, wo sie hingelegt wurde, auch wenn eine Sprechblase dazukommt.
    private var ecke: NSPoint?
    private var stelltSelbst = false, danachKlein = false
    private var farbe: NSKeyValueObservation?

    init(_ h: Huelle) {
        huelle = h
        super.init()
        if let t = Merker.text("ort")?.split(separator: "|").compactMap({ Double($0) }), t.count == 2 { ecke = NSPoint(x: t[0], y: t[1]) }
        klein.delegate = self
        gross.delegate = self
        klein.nahfeld.beiNaehe = { [weak self] da in self?.seite?.ansicht.evaluateJavaScript("document.body&&document.body.toggleAttribute('data-nah',\(da))", completionHandler: nil) }
        h.biete("fenster.form") { [self] a in
            if let t = a.feld("form") {
                guard let f = Form(rawValue: t) else { throw IonFehler.fehler("Diese Form kenne ich nicht.") }
                var g: NSSize?
                if let b = a["breite"].alsZahl, let h = a["hoehe"].alsZahl { g = NSSize(width: min(900, max(60, b)), height: min(700, max(60, h))) }
                stelle(f, g)
            }
            return ["form": .text(form.rawValue)]
        }
        h.biete("fenster.zieh") { [self] a in
            if a["zwei"].alsJa == true { if form == .gross { gross.performZoom(nil) } } else { seite?.ansicht.ziehe() }
            return [:]
        }
        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { if self?.form == .klein { self?.lege() } }
        }
    }

    func nimm(_ s: Seite, _ f: Form) {
        seite = s
        farbe = s.ansicht.observe(\.themeColor, options: [.initial, .new]) { [weak self] a, _ in MainActor.assumeIsolated { self?.passeAn(a.themeColor) } }
        form = f
        wechsle()
        s.beiLeben = { [weak self] in guard let self, self.form == .klein else { return }; self.huelle.melde("fenster.form", ["form": "klein"]) }
    }

    /// Von der App aus: Menüleiste, Schließknopf, Dock. Die Seite erfährt es und zeichnet sich passend.
    func zeige(_ f: Form) {
        versteckt = false
        if f != form { huelle.melde("fenster.form", ["form": .text(f.rawValue)]) }
        stelle(f, nil)
        if f == .gross { gross.deminiaturize(nil); gross.makeKeyAndOrderFront(nil); NSApp.activate() } else { klein.orderFrontRegardless() }
        beiWechsel()
    }
    func zeigeWieder() { if versteckt { zeige(form) } }
    func verstecke() {
        if form == .gross { zeige(.klein) }
        versteckt = true
        klein.orderOut(nil)
        beiWechsel()
    }
    /// Sieht der Nutzer die Seite gerade wirklich?
    var wirdGesehen: Bool { form == .gross ? gross.isKeyWindow && gross.occlusionState.contains(.visible) : false }

    private func stelle(_ f: Form, _ g: NSSize?) {
        let neu = f != form
        form = f
        if f == .klein { groesse = g ?? (neu ? Self.kern : groesse) }
        if neu { versteckt = false; wechsle(); beiWechsel() } else if f == .klein { lege() }
    }

    private func wechsle() {
        guard let a = seite?.ansicht else { return }
        if form == .gross {
            klein.orderOut(nil)
            setze(a, in: gross.flaeche)
            NSApp.setActivationPolicy(.regular)
            gross.makeKeyAndOrderFront(nil)
            gross.makeFirstResponder(a)
            // Erst nach dem Wechsel der Rolle nimmt das System die Bitte an, nach vorn zu kommen.
            DispatchQueue.main.async { [gross] in NSApp.activate(); gross.rueckeKnoepfe() }
        } else if gross.styleMask.contains(.fullScreen) {
            danachKlein = true
            gross.toggleFullScreen(nil)
        } else {
            gross.orderOut(nil)
            setze(a, in: klein.nahfeld)
            klein.alphaValue = 0
            lege()
            klein.orderFrontRegardless()
            // Einen Augenblick später hat die Seite ihre kleine Form gezeichnet.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.09) { [klein] in
                NSAnimationContext.runAnimationGroup { $0.duration = 0.18; klein.animator().alphaValue = 1 }
            }
            NSApp.setActivationPolicy(.accessory)
        }
    }
    private func setze(_ a: NSView, in f: NSView) {
        a.removeFromSuperview()
        a.frame = f.bounds
        a.autoresizingMask = [.width, .height]
        f.addSubview(a)
    }

    /// Legt die kleine Form an ihren Ort. Ragte sie über den Rand, rückt sie nur für diesen Augenblick hinein.
    private func lege() {
        let innen = ecke.map { NSPoint(x: $0.x - 8, y: $0.y + 8) }
        guard let s = innen.flatMap({ e in NSScreen.screens.first { $0.frame.contains(e) } }) ?? NSScreen.main ?? NSScreen.screens.first else { return }
        let f = s.visibleFrame, passt = innen.map { s.frame.contains($0) } ?? false
        let e = passt ? ecke! : NSPoint(x: f.maxX - 18, y: f.minY + 18)
        let x = min(max(e.x - groesse.width, f.minX), f.maxX - groesse.width), y = min(max(e.y, f.minY), f.maxY - groesse.height)
        stelltSelbst = true
        klein.setFrame(NSRect(x: x, y: y, width: groesse.width, height: groesse.height), display: true)
        stelltSelbst = false
    }

    /// Das Glas hinter der Seite folgt ihrer Farbe, auch wenn sie anders eingestellt ist als das System.
    private func passeAn(_ f: NSColor?) {
        guard let c = f?.usingColorSpace(.sRGB) else { return }
        let hell = 0.3 * c.redComponent + 0.59 * c.greenComponent + 0.11 * c.blueComponent > 0.5
        gross.appearance = NSAppearance(named: hell ? .aqua : .darkAqua)
    }

    func windowDidMove(_ n: Notification) {
        guard n.object as? NSWindow === klein, !stelltSelbst, form == .klein else { return }
        let e = NSPoint(x: klein.frame.maxX, y: klein.frame.minY)
        ecke = e
        Merker.setze("ort", "\(e.x)|\(e.y)")
    }
    /// Schließen heißt klein werden. Ion bleibt da.
    func windowShouldClose(_ w: NSWindow) -> Bool { zeige(.klein); return false }
    func windowDidResize(_ n: Notification) { if n.object as? NSWindow === gross { gross.rueckeKnoepfe() } }
    func windowDidBecomeKey(_ n: Notification) { if n.object as? NSWindow === gross { gross.rueckeKnoepfe() } }
    func windowDidResignKey(_ n: Notification) { if n.object as? NSWindow === gross { gross.rueckeKnoepfe() } }
    func windowDidChangeOcclusionState(_ n: Notification) { if n.object as? NSWindow === gross { gross.rueckeKnoepfe() } }
    func windowDidExitFullScreen(_ n: Notification) {
        gross.rueckeKnoepfe()
        if danachKlein { danachKlein = false; if form == .klein { wechsle() } }
    }
}

/// Die kleine Form: rahmenlos, durchsichtig, nimmt anderen Programmen nicht die Tastatur weg.
final class Kleinfenster: NSPanel {
    let nahfeld: Nahfeld
    init(groesse: NSSize) {
        nahfeld = Nahfeld(frame: NSRect(origin: .zero, size: groesse))
        super.init(contentRect: NSRect(origin: .zero, size: groesse), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        hidesOnDeactivate = false
        becomesKeyOnlyIfNeeded = true
        isReleasedWhenClosed = false
        isExcludedFromWindowsMenu = true
        title = "Ion"
        contentView = nahfeld
    }
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

/// Merkt, wenn der Mauszeiger kommt und geht, auch ohne dass das Fenster vorn ist.
final class Nahfeld: NSView {
    var beiNaehe: (Bool) -> Void = { _ in }
    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self, userInfo: nil))
    }
    override func mouseEntered(with e: NSEvent) { beiNaehe(true) }
    override func mouseExited(with e: NSEvent) { beiNaehe(false) }
}

/// Die große Form: Glas über die ganze Fläche, die drei Knöpfe auf Höhe der Kopfzeile.
final class Grossfenster: NSWindow {
    let flaeche = NSVisualEffectView()
    init(breite: Double, hoehe: Double) {
        super.init(contentRect: NSRect(x: 0, y: 0, width: breite, height: hoehe), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        title = "Ion"
        titlebarAppearsTransparent = true
        titleVisibility = .hidden
        titlebarSeparatorStyle = .none
        tabbingMode = .disallowed
        collectionBehavior = [.fullScreenPrimary]
        contentMinSize = NSSize(width: 1000, height: 640)
        isReleasedWhenClosed = false
        isMovableByWindowBackground = false
        flaeche.material = .hudWindow
        flaeche.blendingMode = .behindWindow
        flaeche.state = .followsWindowActiveState
        contentView = flaeche
        center()
        setFrameAutosaveName("gross")
    }
    /// Von selbst säßen die Knöpfe zu hoch. Im Vollbild ordnet das System sie.
    func rueckeKnoepfe() {
        guard !styleMask.contains(.fullScreen), let zu = standardWindowButton(.closeButton), let ab = standardWindowButton(.miniaturizeButton), let zoom = standardWindowButton(.zoomButton), let leiste = zu.superview?.superview else { return }
        let hoehe = 82.0, schritt = max(20, ab.frame.minX - zu.frame.minX)
        leiste.frame = NSRect(x: leiste.frame.minX, y: frame.height - hoehe, width: leiste.frame.width, height: hoehe)
        for (i, k) in [zu, ab, zoom].enumerated() { k.setFrameOrigin(NSPoint(x: 24 + Double(i) * schritt, y: (hoehe - k.frame.height) / 2)) }
    }
}

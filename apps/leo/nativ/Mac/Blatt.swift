import AppKit
import LeoKern
import QuartzCore

/// Der Mac zählt Fenster von unten links, Mausereignisse und Bedienungshilfen von oben links. Gerechnet wird in Leo von oben links.
@MainActor
enum Tisch {
    static var hoehe: Double { Double(NSScreen.screens.first?.frame.height ?? 0) }
    static func fenster(_ r: CGRect) -> CGRect { CGRect(x: r.minX, y: hoehe - r.maxY, width: r.width, height: r.height) }
    static func oben(_ p: NSPoint) -> CGPoint { CGPoint(x: p.x, y: hoehe - p.y) }
    static var maus: CGPoint { oben(NSEvent.mouseLocation) }
    static var ruhig: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
}

/// Ein Stück Bild ohne Fenster darum, über allen Programmen. Es nimmt keinen Klick an, wird nie aktiv und steht auf keinem Foto des Bildschirms.
final class Blatt: NSPanel {
    init(klickbar: Bool = false) {
        super.init(contentRect: NSRect(x: 0, y: 0, width: 10, height: 10), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        level = .screenSaver
        ignoresMouseEvents = !klickbar
        sharingType = .none
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
        isExcludedFromWindowsMenu = true
        animationBehavior = .none
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        title = "L.E.O."
        Ausweiche.dazu(self)
    }
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
    /// Kein Rand des Bildschirms hält es auf.
    override func constrainFrameRect(_ r: NSRect, to s: NSScreen?) -> NSRect { r }

    /// - Parameter r: von oben links gezählt
    func lege(_ v: NSView, _ r: CGRect) {
        v.frame = NSRect(origin: .zero, size: r.size)
        contentView = v
        setFrame(Tisch.fenster(r), display: true)
        orderFrontRegardless()
    }
    func hell(_ w: Double, _ dauer: Double, danach: @escaping () -> Void = {}) {
        NSAnimationContext.runAnimationGroup({ $0.duration = Tisch.ruhig ? 0 : dauer; animator().alphaValue = w }, completionHandler: { MainActor.assumeIsolated { danach() } })
    }
}

/// Fragt das System selbst etwas, ein Kennwort, eine Freigabe, eine Anmeldung, dann liegt von Leo nichts darüber. Nachgesehen wird nur, solange etwas von ihm zu sehen ist.
@MainActor
enum Ausweiche {
    private struct Merk { weak var f: NSWindow?; weak var teil: NSView? }
    private static var alle: [Merk] = [], namen: [pid_t: Bool] = [:], uhr: Timer?

    /// - Parameter teil: nur dieses Stück des Fensters. Ohne weicht der ganze Inhalt.
    static func dazu(_ f: NSWindow, _ teil: NSView? = nil) {
        alle.append(Merk(f: f, teil: teil))
        guard uhr == nil else { return }
        namen = [:]
        let t = Timer(timeInterval: 0.2, repeats: true) { _ in MainActor.assumeIsolated { schlag() } }
        RunLoop.main.add(t, forMode: .common)
        uhr = t
    }
    private static func schlag() {
        alle.removeAll { $0.f == nil }
        guard !alle.isEmpty else { uhr?.invalidate(); uhr = nil; return }
        if alle.contains(where: { $0.f?.isVisible == true }) { sieh(abfragen()) }
    }
    /// Nur was die Abfrage berührt, weicht. Der Rahmen am Rand bleibt: Er zeigt, dass Leo hinsieht.
    /// - Parameter l: von oben links gezählt
    static func sieh(_ l: [CGRect]) {
        let da = l.map(Tisch.fenster)
        for m in alle {
            guard let f = m.f, let v = m.teil ?? f.contentView else { continue }
            let r = m.teil.map { f.convertToScreen($0.convert($0.bounds, to: nil)) } ?? f.frame, weg = da.contains { $0.intersects(r) }
            if v.isHidden != weg { v.isHidden = weg }
        }
    }
    private static func abfragen() -> [CGRect] {
        let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        return l.compactMap { f in
            guard let p = f[kCGWindowOwnerPID as String] as? pid_t, p != getpid(), (f[kCGWindowAlpha as String] as? Double ?? 1) > 0.05 else { return nil }
            let ja = namen[p] ?? Steuern.systemfrage(kennung: NSRunningApplication(processIdentifier: p)?.bundleIdentifier ?? "", programm: f[kCGWindowOwnerName as String] as? String ?? "")
            namen[p] = ja
            guard ja, let r = (f[kCGWindowBounds as String] as? NSDictionary).flatMap({ CGRect(dictionaryRepresentation: $0 as CFDictionary) }), r.width > 8, r.height > 8 else { return nil }
            return r
        }
    }
}

/// Leos eigener Zeiger: ein Lichtpunkt. Er gleitet zum Ziel und leuchtet dort auf, erst dann wird geklickt. Der Mauszeiger des Nutzers springt nur für den Klick selbst.
@MainActor
final class Zeiger {
    private static let halb = 38.0
    private let blatt = Blatt(), ring = CAShapeLayer(), schein = CAGradientLayer()
    private var fort = false
    private(set) var ort: CGPoint

    init(_ wo: CGPoint) {
        ort = wo
        let g = 2 * Self.halb, v = NSView(frame: NSRect(x: 0, y: 0, width: g, height: g)), akzent = NSColor(srgbRed: 0.447, green: 0.816, blue: 1, alpha: 1)
        v.wantsLayer = true
        func kreis(_ r: Double) -> CGPath { CGPath(ellipseIn: CGRect(x: Self.halb - r, y: Self.halb - r, width: 2 * r, height: 2 * r), transform: nil) }
        schein.type = .radial
        schein.frame = CGRect(x: Self.halb - 24, y: Self.halb - 24, width: 48, height: 48)
        schein.colors = [akzent.withAlphaComponent(0.5).cgColor, akzent.withAlphaComponent(0).cgColor]
        schein.startPoint = CGPoint(x: 0.5, y: 0.5)
        schein.endPoint = CGPoint(x: 1, y: 1)
        v.layer?.addSublayer(schein)
        ring.frame = v.bounds
        ring.path = kreis(10)
        ring.fillColor = nil
        ring.strokeColor = NSColor(srgbRed: 0.745, green: 0.918, blue: 1, alpha: 1).cgColor
        ring.lineWidth = 2.4
        ring.opacity = 0
        ring.contentsScale = 2
        v.layer?.addSublayer(ring)
        // Ein dunkler Hauch darunter, damit man den Punkt auch auf weißen Seiten sieht.
        for (r, f) in [(8.6, NSColor(srgbRed: 0.016, green: 0.055, blue: 0.1, alpha: 0.35)), (6.6, akzent), (3.4, NSColor(srgbRed: 0.94, green: 0.98, blue: 1, alpha: 1))] {
            let l = CAShapeLayer()
            l.frame = v.bounds
            l.path = kreis(r)
            l.fillColor = f.cgColor
            l.contentsScale = 2
            v.layer?.addSublayer(l)
        }
        blatt.lege(v, rahmen(wo))
    }
    private func rahmen(_ p: CGPoint) -> CGRect { CGRect(x: p.x - Self.halb, y: p.y - Self.halb, width: 2 * Self.halb, height: 2 * Self.halb) }

    func setze(_ p: CGPoint) {
        ort = p
        if !fort { blatt.setFrameOrigin(Tisch.fenster(rahmen(p)).origin) }
    }
    /// - Parameter weiter: wirft, wenn angehalten wurde
    func gleite(_ nach: CGPoint, _ t: Tempo, _ weiter: () throws -> Void) async throws {
        let von = ort, dx = nach.x - von.x, dy = nach.y - von.y, dauer = Tisch.ruhig ? 0 : t.dauer(hypot(dx, dy)), ab = ProcessInfo.processInfo.systemUptime
        while true {
            let jetzt = ProcessInfo.processInfo.systemUptime - ab
            guard jetzt < dauer else { break }
            try weiter()
            let k = Tempo.bahn(jetzt / dauer)
            setze(CGPoint(x: von.x + dx * k, y: von.y + dy * k))
            try await Task.sleep(for: .milliseconds(8))
        }
        try weiter()
        setze(nach)
    }
    func leuchte(_ dauer: Double, _ weiter: () throws -> Void) async throws {
        let groesse = CABasicAnimation(keyPath: "transform.scale"), licht = CABasicAnimation(keyPath: "opacity"), beide = CAAnimationGroup()
        (groesse.fromValue, groesse.toValue, licht.fromValue, licht.toValue) = (1, 3.2, 0.95, 0)
        beide.animations = [groesse, licht]
        beide.duration = max(0.18, dauer)
        beide.timingFunction = CAMediaTimingFunction(name: .easeOut)
        ring.add(beide, forKey: "leuchten")
        let bis = ProcessInfo.processInfo.systemUptime + max(dauer, 0.024)
        while ProcessInfo.processInfo.systemUptime < bis { try weiter(); try await Task.sleep(for: .milliseconds(8)) }
    }
    /// Solange der Nutzer selbst dran ist, steht der Punkt blass da.
    func ruht(_ r: Bool) { if !fort { blatt.hell(r ? 0.4 : 1, 0.15) } }
    func weg() {
        guard !fort else { return }
        fort = true
        blatt.hell(0, 0.2) { [blatt] in blatt.orderOut(nil) }
    }
    /// Für den Selbsttest.
    var fenster: NSWindow { blatt }
}

/// Zeichnet, was `Zeigen` ausgerechnet hat: Ring, Pfeil und Notiz.
final class Zeichnung: NSView {
    private let z: Zeigen.Zeichnung, notiz: String, farbe: NSColor
    init(_ z: Zeigen.Zeichnung, _ notiz: String, _ farbe: NSColor) {
        (self.z, self.notiz, self.farbe) = (z, notiz, farbe)
        super.init(frame: NSRect(origin: .zero, size: z.flaeche.size))
        setAccessibilityElement(true)
        setAccessibilityRole(.staticText)
        setAccessibilityLabel(notiz.isEmpty ? "L.E.O. zeigt hierhin" : notiz)
    }
    required init?(coder: NSCoder) { nil }
    override var isFlipped: Bool { true }

    private static let innenX = 15.0, innenY = 10.0, breitest = 270.0
    private static func text(_ t: String) -> NSAttributedString {
        let a = NSMutableParagraphStyle()
        a.lineBreakMode = .byWordWrapping
        return NSAttributedString(string: t, attributes: [.font: NSFont.systemFont(ofSize: 14.5, weight: .semibold), .foregroundColor: NSColor(srgbRed: 0.96, green: 0.96, blue: 0.97, alpha: 1), .paragraphStyle: a])
    }
    /// Wie groß die Notiz wird, samt Luft ringsum.
    static func miss(_ notiz: String) -> NSSize {
        guard !notiz.isEmpty else { return .zero }
        let t = text(notiz).boundingRect(with: NSSize(width: breitest, height: 400), options: [.usesLineFragmentOrigin, .usesFontLeading])
        return NSSize(width: ceil(t.width) + 2 * innenX, height: ceil(t.height) + 2 * innenY)
    }
    /// Erst breit und zart, dann schmal und hell: So leuchtet ein Strich.
    private func leuchte(_ p: NSBezierPath) {
        p.lineCapStyle = .round
        p.lineJoinStyle = .round
        func strich(_ f: NSColor, _ dick: Double) { f.setStroke(); p.lineWidth = dick; p.stroke() }
        for (dick, deckung) in [(19.0, 0.04), (14, 0.063), (10, 0.1), (6.5, 0.235)] { strich(farbe.withAlphaComponent(deckung), dick) }
        // Auf einer weißen Seite trägt dieser dunkle Saum den hellen Strich.
        strich(NSColor(srgbRed: 0.016, green: 0.055, blue: 0.1, alpha: 0.27), 4.6)
        strich(farbe, 3)
    }
    override func draw(_ schmutz: NSRect) {
        guard let k = NSGraphicsContext.current?.cgContext else { return }
        k.translateBy(x: -z.flaeche.minX, y: -z.flaeche.minY)
        let ring = z.rund ? NSBezierPath(ovalIn: z.ring) : NSBezierPath(roundedRect: z.ring, xRadius: min(12, z.ring.height / 2), yRadius: min(12, z.ring.height / 2))
        farbe.withAlphaComponent(0.08).setFill()
        ring.fill()
        leuchte(ring)
        if z.pfeil {
            let p = NSBezierPath(), von = z.von, bug = z.bug, nach = z.nach
            p.move(to: von)
            p.curve(to: nach, controlPoint1: NSPoint(x: von.x + (bug.x - von.x) * 2 / 3, y: von.y + (bug.y - von.y) * 2 / 3), controlPoint2: NSPoint(x: nach.x + (bug.x - nach.x) * 2 / 3, y: nach.y + (bug.y - nach.y) * 2 / 3))
            let w = atan2(nach.y - bug.y, nach.x - bug.x)
            func fluegel(_ d: Double) -> NSPoint { NSPoint(x: nach.x - cos(w + d) * 13, y: nach.y - sin(w + d) * 13) }
            p.move(to: fluegel(0.52))
            p.line(to: nach)
            p.line(to: fluegel(-0.52))
            leuchte(p)
        }
        guard z.notiz.width > 0 else { return }
        let glas = NSBezierPath(roundedRect: z.notiz, xRadius: 16, yRadius: 16), s = NSShadow()
        NSGraphicsContext.saveGraphicsState()
        s.shadowColor = NSColor(srgbRed: 0, green: 0.01, blue: 0.05, alpha: 0.45)
        s.shadowBlurRadius = 12
        s.shadowOffset = NSSize(width: 0, height: -4)
        s.set()
        NSColor(srgbRed: 0.078, green: 0.082, blue: 0.098, alpha: 0.95).setFill()
        glas.fill()
        NSGraphicsContext.restoreGraphicsState()
        Self.text(notiz).draw(with: z.notiz.insetBy(dx: Self.innenX, dy: Self.innenY), options: [.usesLineFragmentOrigin, .usesFontLeading])
    }
}

/// Das X, mit dem man eine Zeichnung wegnimmt.
final class Kreuz: NSView {
    private let weg: () -> Void
    init(_ weg: @escaping () -> Void) {
        self.weg = weg
        super.init(frame: NSRect(x: 0, y: 0, width: Zeigen.knopf, height: Zeigen.knopf))
        setAccessibilityElement(true)
        setAccessibilityRole(.button)
        setAccessibilityLabel("Zeichnung wegnehmen")
    }
    required init?(coder: NSCoder) { nil }
    override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true }
    override func resetCursorRects() { addCursorRect(bounds, cursor: .pointingHand) }
    override func mouseDown(with e: NSEvent) { weg() }
    override func accessibilityPerformPress() -> Bool { weg(); return true }
    override func draw(_ schmutz: NSRect) {
        NSColor(srgbRed: 0.227, green: 0.235, blue: 0.267, alpha: 0.98).setFill()
        NSBezierPath(ovalIn: bounds.insetBy(dx: 0.5, dy: 0.5)).fill()
        let p = NSBezierPath(), a = bounds.width * 0.35, c = bounds.width * 0.65
        p.move(to: NSPoint(x: a, y: a))
        p.line(to: NSPoint(x: c, y: c))
        p.move(to: NSPoint(x: c, y: a))
        p.line(to: NSPoint(x: a, y: c))
        p.lineWidth = 2
        p.lineCapStyle = .round
        NSColor(srgbRed: 0.96, green: 0.96, blue: 0.97, alpha: 1).setStroke()
        p.stroke()
    }
}

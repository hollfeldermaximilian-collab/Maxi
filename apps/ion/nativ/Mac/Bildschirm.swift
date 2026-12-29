import AppKit
import IonGeraet
import IonKern
import QuartzCore
import ScreenCaptureKit

/// Sieht auf Befehl auf den Bildschirm, nie von selbst. Währenddessen steht ein blauer Rahmen darum.
/// Das Bild geht an die Seite und mit der Frage an den Verstand; gespeichert wird es nicht.
@MainActor
final class Bildschirm {
    /// Das letzte Programm, das nicht Ion war.
    private var vorn: NSRunningApplication?
    private var beobachter: NSObjectProtocol?

    init(_ h: Huelle, _ f: Freigaben) {
        vorn = NSWorkspace.shared.frontmostApplication.flatMap { $0 == .current ? nil : $0 }
        beobachter = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] n in
            let p = n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
            MainActor.assumeIsolated { if let p, p != .current { self?.vorn = p } }
        }
        h.biete("bildschirm.vorne") { [self] _ in Self.wert(vorne()) }
        h.biete("bildschirm.sehen") { [self] _ in
            guard CGPreflightScreenCaptureAccess() else {
                CGRequestScreenCaptureAccess()
                throw IonFehler.nichtErlaubt("Den Bildschirm darf ich noch nicht sehen. Bitte erlauben Sie es in den Systemeinstellungen unter Datenschutz & Sicherheit, Bildschirmaufnahme, und starten Sie mich dann neu.")
            }
            let v = vorne(), b = try await bild()
            guard let d = NSBitmapImageRep(cgImage: b).representation(using: .jpeg, properties: [.compressionFactor: 0.74]) else { throw IonFehler.fehler("Das Bild ließ sich nicht lesen.") }
            var w = Self.wert(v)
            w["bild"] = .text("data:image/jpeg;base64," + d.base64EncodedString())
            return w
        }
        // Ob schon einmal gefragt wurde, verrät das System nicht. Deshalb gilt „nein“ erst nach der ersten Frage als abgelehnt.
        f.nimm("bildschirm", stand: { CGPreflightScreenCaptureAccess() ? "erlaubt" : Merker.ja("gefragt.bildschirm") ? "abgelehnt" : "offen" }, frage: {
            Merker.setze("gefragt.bildschirm", true)
            return CGRequestScreenCaptureAccess() ? "erlaubt" : "offen"
        })
    }

    private static func wert(_ v: (programm: String, titel: String)) -> Wert { ["programm": .text(v.programm), "titel": .text(v.titel)] }

    private func vorne() -> (programm: String, titel: String) {
        var p = NSWorkspace.shared.frontmostApplication
        if p == nil || p == .current || p?.isTerminated == true { p = vorn }
        guard let p, !p.isTerminated else { return ("", "") }
        return (p.localizedName ?? "", Self.titel(p.processIdentifier))
    }
    /// Fenstertitel über die Bedienungshilfe oder die Fensterliste, je nachdem, was erlaubt ist. Sonst leer.
    private static func titel(_ pid: pid_t) -> String {
        if let t = Bedienung.fenstertitel(pid), !t.isEmpty { return t }
        let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        for f in l where f[kCGWindowOwnerPID as String] as? pid_t == pid && f[kCGWindowLayer as String] as? Int == 0 {
            if let t = f[kCGWindowName as String] as? String, !t.isEmpty { return t }
        }
        return ""
    }

    /// Der Bildschirm, auf dem gearbeitet wird: der mit dem vorderen Fenster, sonst der mit dem Mauszeiger.
    private static func schirm(_ pid: pid_t?) -> NSScreen? {
        if let pid, let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]],
           let f = l.first(where: { $0[kCGWindowOwnerPID as String] as? pid_t == pid && $0[kCGWindowLayer as String] as? Int == 0 }),
           let r = (f[kCGWindowBounds as String] as? NSDictionary).flatMap({ CGRect(dictionaryRepresentation: $0 as CFDictionary) }), let h = NSScreen.screens.first?.frame.height {
            let mitte = NSPoint(x: r.midX, y: h - r.midY)
            if let s = NSScreen.screens.first(where: { $0.frame.contains(mitte) }) { return s }
        }
        let m = NSEvent.mouseLocation
        return NSScreen.screens.first { $0.frame.contains(m) } ?? NSScreen.main
    }

    private func bild() async throws -> CGImage {
        let s = Self.schirm(vorn?.processIdentifier), nummer = s?.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID
        let rahmen = s.map { Rahmen($0) }
        defer { rahmen?.weg() }
        let inhalt = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let d = inhalt.displays.first(where: { $0.displayID == nummer }) ?? inhalt.displays.first else { throw IonFehler.nichtDa("Ich finde keinen Bildschirm.") }
        let ich = getpid(), filter = SCContentFilter(display: d, excludingApplications: inhalt.applications.filter { $0.processID == ich }, exceptingWindows: [])
        let k = SCStreamConfiguration(), echt = Double(max(d.width, d.height)) * Double(filter.pointPixelScale), lang = min(1568, echt), m = lang / Double(max(d.width, d.height))
        k.width = Int(Double(d.width) * m)
        k.height = Int(Double(d.height) * m)
        k.showsCursor = false
        return try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: k)
    }

    /// Zeigt, dass Ion gerade hinsieht.
    @MainActor
    private final class Rahmen {
        private let f: NSWindow
        private let seit = Date()
        init(_ s: NSScreen) {
            f = NSWindow(contentRect: s.frame, styleMask: .borderless, backing: .buffered, defer: false)
            f.isOpaque = false
            f.backgroundColor = .clear
            f.hasShadow = false
            f.level = .statusBar
            f.ignoresMouseEvents = true
            f.isReleasedWhenClosed = false
            f.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
            let v = NSView(frame: NSRect(origin: .zero, size: s.frame.size)), l = CALayer(), blau = NSColor(srgbRed: 0.45, green: 0.82, blue: 1, alpha: 1).cgColor
            l.borderColor = blau
            l.borderWidth = 3
            l.cornerRadius = 11
            l.shadowColor = blau
            l.shadowOpacity = 0.9
            l.shadowRadius = 14
            l.shadowOffset = .zero
            v.layer = l
            v.wantsLayer = true
            f.contentView = v
            f.alphaValue = 0
            f.setFrame(s.frame, display: true)
            f.orderFrontRegardless()
            NSAnimationContext.runAnimationGroup { $0.duration = 0.12; f.animator().alphaValue = 1 }
        }
        /// Mindestens eine knappe Sekunde, damit man es auch wahrnimmt.
        func weg() {
            let f = self.f, rest = max(0, 0.9 + seit.timeIntervalSinceNow)
            DispatchQueue.main.asyncAfter(deadline: .now() + rest) {
                NSAnimationContext.runAnimationGroup({ $0.duration = 0.35; f.animator().alphaValue = 0 }, completionHandler: { MainActor.assumeIsolated { f.orderOut(nil) } })
            }
        }
    }
}

/// Bedienungshilfe des Systems: liest Fenstertitel und drückt Knöpfe in anderen Programmen, nur wenn der Nutzer es erlaubt hat und nur auf Befehl.
@MainActor
enum Bedienung {
    static var erlaubt: Bool { AXIsProcessTrusted() }
    static func frage() { _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary) }

    static func lies(_ e: AXUIElement, _ was: String) -> CFTypeRef? {
        var w: CFTypeRef?
        return AXUIElementCopyAttributeValue(e, was as CFString, &w) == .success ? w : nil
    }
    static func text(_ e: AXUIElement, _ was: String) -> String { lies(e, was) as? String ?? "" }
    static func teil(_ e: AXUIElement, _ was: String) -> AXUIElement? {
        guard let w = lies(e, was), CFGetTypeID(w) == AXUIElementGetTypeID() else { return nil }
        return (w as! AXUIElement)
    }
    static func programm(_ pid: pid_t) -> AXUIElement {
        let e = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(e, 1.5)
        return e
    }
    static func fenstertitel(_ pid: pid_t) -> String? {
        guard erlaubt, let f = teil(programm(pid), kAXFocusedWindowAttribute) else { return nil }
        return text(f, kAXTitleAttribute)
    }
    /// Durchsucht die Oberfläche eines Programms, bis etwas passt. Höchstens einige tausend Teile, damit nichts hängen bleibt.
    static func finde(_ wurzel: AXUIElement, _ passt: (AXUIElement) -> Bool) -> AXUIElement? {
        var offen = [wurzel], zahl = 0
        while !offen.isEmpty, zahl < 4000 {
            let e = offen.removeFirst()
            zahl += 1
            if passt(e) { return e }
            offen += (lies(e, kAXChildrenAttribute) as? [AXUIElement]) ?? []
        }
        return nil
    }
    static func druecke(_ e: AXUIElement) -> Bool { AXUIElementPerformAction(e, kAXPressAction as CFString) == .success }
    /// Schickt die Eingabetaste genau an ein Programm.
    static func eingabetaste(_ pid: pid_t) {
        for unten in [true, false] { CGEvent(keyboardEventSource: nil, virtualKey: 36, keyDown: unten)?.postToPid(pid) }
    }
}

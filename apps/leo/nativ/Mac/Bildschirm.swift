import AppKit
import LeoGeraet
import LeoKern
import QuartzCore
import ScreenCaptureKit

/// Sieht auf Befehl auf den Bildschirm, nie von selbst. Währenddessen steht ein blauer Rahmen darum.
/// Das Bild geht an die Seite und mit der Frage an den Verstand; gespeichert wird es nicht.
@MainActor
final class Bildschirm {
    init(_ h: Huelle, _ f: Freigaben) {
        _ = Vordergrund.eins
        h.biete("bildschirm.vorne") { [self] _ in Self.wert(vorne()) }
        h.biete("bildschirm.sehen") { [self] _ in
            guard CGPreflightScreenCaptureAccess() else {
                CGRequestScreenCaptureAccess()
                throw LeoFehler.nichtErlaubt(Self.fehlt)
            }
            let p = Vordergrund.eins.programm, kennung = p?.bundleIdentifier ?? "", name = p?.localizedName ?? ""
            // Liegt ein Programm für Passwörter oder Geld vorn, sieht er gar nicht erst hin.
            if Steuern.unsichtbar(kennung: kennung, programm: name), let satz = Steuern.gesperrt(kennung: kennung, programm: name) {
                return ["programm": .text(name), "gesperrt": .text(satz)]
            }
            let v = vorne(), s = Self.schirm(p?.processIdentifier), rahmen = s.map { Rahmen($0) }
            defer { rahmen?.weg() }
            var w = Self.wert(v)
            // Liegen sie weiter hinten, fehlen sie auf dem Bild.
            let foto = try await Self.foto(s, ohne: { Steuern.unsichtbar(kennung: $0.bundleIdentifier, programm: $0.applicationName) })
            w["bild"] = .text(try Self.jpeg(foto.bild))
            return w
        }
        // Ob schon einmal gefragt wurde, verrät das System nicht. Deshalb gilt „nein“ erst nach der ersten Frage als abgelehnt.
        f.nimm("bildschirm", stand: { CGPreflightScreenCaptureAccess() ? "erlaubt" : Merker.ja("gefragt.bildschirm") ? "abgelehnt" : "offen" }, frage: {
            Merker.setze("gefragt.bildschirm", true)
            return CGRequestScreenCaptureAccess() ? "erlaubt" : "offen"
        })
    }

    static let fehlt = "Den Bildschirm darf ich noch nicht sehen. Bitte erlaub es in den Systemeinstellungen unter Datenschutz & Sicherheit, Bildschirmaufnahme, und starte mich dann neu."

    private static func wert(_ v: (programm: String, titel: String)) -> Wert { ["programm": .text(v.programm), "titel": .text(v.titel)] }

    private func vorne() -> (programm: String, titel: String) {
        guard let p = Vordergrund.eins.programm else { return ("", "") }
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
    static func schirm(_ pid: pid_t?) -> NSScreen? {
        if let pid, let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]],
           let f = l.first(where: { $0[kCGWindowOwnerPID as String] as? pid_t == pid && $0[kCGWindowLayer as String] as? Int == 0 }),
           let r = (f[kCGWindowBounds as String] as? NSDictionary).flatMap({ CGRect(dictionaryRepresentation: $0 as CFDictionary) }), let h = NSScreen.screens.first?.frame.height {
            let mitte = NSPoint(x: r.midX, y: h - r.midY)
            if let s = NSScreen.screens.first(where: { $0.frame.contains(mitte) }) { return s }
        }
        let m = NSEvent.mouseLocation
        return NSScreen.screens.first { $0.frame.contains(m) } ?? NSScreen.main
    }

    /// Ein Foto des Bildschirms und seine Lage auf dem Schreibtisch, gezählt von oben links. Leo selbst ist nie darauf, `ohne` lässt weitere Programme weg.
    /// `kante`: längste Seite in Bildpunkten.
    static func foto(_ s: NSScreen?, kante: Double = 1568, ohne: (SCRunningApplication) -> Bool = { _ in false }) async throws -> (bild: CGImage, rahmen: CGRect) {
        let nummer = s?.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID
        let inhalt = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let d = inhalt.displays.first(where: { $0.displayID == nummer }) ?? inhalt.displays.first else { throw LeoFehler.nichtDa("Ich finde keinen Bildschirm.") }
        let ich = getpid(), filter = SCContentFilter(display: d, excludingApplications: inhalt.applications.filter { $0.processID == ich || ohne($0) }, exceptingWindows: [])
        filtervorrat = (d.displayID, filter, Date())
        let k = SCStreamConfiguration(), echt = Double(max(d.width, d.height)) * Double(filter.pointPixelScale), lang = min(kante, echt), m = lang / Double(max(d.width, d.height))
        k.width = Int(Double(d.width) * m)
        k.height = Int(Double(d.height) * m)
        k.showsCursor = false
        return (try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: k), CGDisplayBounds(d.displayID))
    }
    /// Was zum Fotografieren eines Bildschirms nötig ist. Es zusammenzustellen dauert, deshalb gilt es ein paar Minuten; neue Fenster sind trotzdem dabei.
    private static var filtervorrat: (schirm: CGDirectDisplayID, filter: SCContentFilter, um: Date)?
    static func filter(_ s: NSScreen?) async -> SCContentFilter? {
        let nummer = Auge.nummer(s)
        if let v = filtervorrat, v.schirm == nummer, -v.um.timeIntervalSinceNow < 300 { return v.filter }
        guard let inhalt = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true), let d = inhalt.displays.first(where: { $0.displayID == nummer }) else { return nil }
        let ich = getpid(), f = SCContentFilter(display: d, excludingApplications: inhalt.applications.filter { $0.processID == ich }, exceptingWindows: [])
        filtervorrat = (nummer, f, Date())
        return f
    }
    static func jpeg(_ b: CGImage, guete: Double = 0.74) throws -> String {
        guard let d = NSBitmapImageRep(cgImage: b).representation(using: .jpeg, properties: [.compressionFactor: guete]) else { throw LeoFehler.fehler("Das Bild ließ sich nicht lesen.") }
        return "data:image/jpeg;base64," + d.base64EncodedString()
    }

    /// Zeigt, dass Leo gerade hinsieht.
    @MainActor
    final class Rahmen {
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

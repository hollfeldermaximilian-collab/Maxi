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
        h.biete("bildschirm.vorne") { [self] _ in .objekt(Self.wert(vorne())) }
        Self.ladeSperren()
        h.biete("blickschutz.stand") { _ in .objekt(Self.sperren()) }
        h.biete("blickschutz.setze") { a in
            if let p = a["privat"].alsJa { Blickschutz.privatErlaubt = p; Merker.setze("blick.privat", p) }
            guard let n = a.feld("programm") else { return .objekt(Self.sperren()) }
            let neu = Blickschutz.merke(n, gesperrt: a["an"].alsJa ?? true)
            Merker.setze("blick.gesperrt", Blickschutz.eigene.joined(separator: "\n"))
            var w = Self.sperren()
            w["neu"] = .ja(neu)
            // Heißt gerade nichts so, soll der Nutzer das wissen: Vielleicht hat er sich versprochen.
            w["laeuft"] = .text(NSWorkspace.shared.runningApplications.first { $0.activationPolicy == .regular && Blickschutz.passt(n, kennung: $0.bundleIdentifier ?? "", programm: $0.localizedName ?? "") }?.localizedName ?? "")
            return .objekt(w)
        }
        h.biete("bildschirm.sehen") { [self] a in
            guard CGPreflightScreenCaptureAccess() else {
                CGRequestScreenCaptureAccess()
                throw LeoFehler.nichtErlaubt(Self.fehlt)
            }
            if a["fenster"].alsJa == true || a.feld("programm") != nil { return try await Self.einFenster(a.feld("programm")) }
            let genannt = try a.feld("schirm").map(Self.gewuenscht)
            let p = Vordergrund.eins.programm, kennung = p?.bundleIdentifier ?? "", name = p?.localizedName ?? ""
            // Liegt ein Programm für Passwörter oder Geld vorn, sieht er gar nicht erst hin.
            let s = genannt ?? Self.schirm(p?.processIdentifier)
            if let p, genannt == nil || genannt == Self.schirm(p.processIdentifier), let satz = Self.sperre(p) { return ["programm": .text(name), "gesperrt": .text(satz)] }
            let v = vorne(), rahmen = s.map { Rahmen($0.frame) }
            defer { rahmen?.weg() }
            var w = genannt == nil ? Self.wert(v) : [:]
            // Liegen sie weiter hinten, fehlen sie auf dem Bild.
            let foto = try await Self.foto(s, ohne: { Steuern.unsichtbar(kennung: $0.bundleIdentifier, programm: $0.applicationName) })
            w["bild"] = .text(try Self.jpeg(foto.bild))
            w["verdeckt"] = .liste(Self.verborgen(foto.rahmen).map(Wert.text))
            return .objekt(w)
        }
        // Ob schon einmal gefragt wurde, verrät das System nicht. Deshalb gilt „nein“ erst nach der ersten Frage als abgelehnt.
        f.nimm("bildschirm", stand: { CGPreflightScreenCaptureAccess() ? "erlaubt" : Merker.ja("gefragt.bildschirm") ? "abgelehnt" : "offen" }, frage: {
            Merker.setze("gefragt.bildschirm", true)
            return CGRequestScreenCaptureAccess() ? "erlaubt" : "offen"
        })
    }

    static let fehlt = "Den Bildschirm darf ich noch nicht sehen. Bitte erlauben Sie es in den Systemeinstellungen unter Datenschutz & Sicherheit, Bildschirmaufnahme, und starten Sie mich dann neu."

    private static func wert(_ v: (programm: String, titel: String)) -> [String: Wert] { ["programm": .text(v.programm), "titel": .text(v.titel)] }

    // MARK: Was er nicht ansieht

    private static func ladeSperren() {
        Blickschutz.setze((Merker.text("blick.gesperrt") ?? "").split(separator: "\n").map(String.init))
        Blickschutz.privatErlaubt = Merker.ja("blick.privat")
    }
    private static func sperren() -> [String: Wert] { ["eigene": .liste(Blickschutz.eigene.map(Wert.text)), "privat": .ja(Blickschutz.privatErlaubt)] }

    /// Ein Fenster, wie das System es aufzählt.
    struct Offen { let nummer: CGWindowID, pid: pid_t, kennung: String, programm: String, titel: [String], rahmen: CGRect
        var grund: String? { Blickschutz.grund(kennung: kennung, programm: programm, titel: titel) }
    }
    /// Alle sichtbaren Fenster, das vorderste zuerst, ohne Leos eigene. Rahmen gezählt von oben links.
    static func offene() -> [Offen] {
        let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        var genauer: [pid_t: [(CGRect, String)]] = [:]
        return l.compactMap { f in
            guard f[kCGWindowLayer as String] as? Int == 0, (f[kCGWindowAlpha as String] as? Double ?? 1) > 0.05, let pid = f[kCGWindowOwnerPID as String] as? pid_t, pid != getpid(), let nummer = f[kCGWindowNumber as String] as? CGWindowID,
                  let r = (f[kCGWindowBounds as String] as? NSDictionary).flatMap({ CGRect(dictionaryRepresentation: $0 as CFDictionary) }), r.width > 40, r.height > 40 else { return nil }
            let p = NSRunningApplication(processIdentifier: pid), kennung = p?.bundleIdentifier ?? "", name = p?.localizedName ?? f[kCGWindowOwnerName as String] as? String ?? ""
            var titel = [f[kCGWindowName as String] as? String ?? ""]
            // „Privat“ schreibt mancher Browser nur in den Titel, den die Bedienungshilfe liest.
            if Arbeitsstand.istBrowser(kennung), Bedienung.erlaubt {
                let l = genauer[pid] ?? Bedienung.fenster(pid)
                genauer[pid] = l
                titel += l.filter { abs($0.0.minX - r.minX) < 3 && abs($0.0.minY - r.minY) < 3 && abs($0.0.width - r.width) < 3 && abs($0.0.height - r.height) < 3 }.map(\.1)
            }
            return Offen(nummer: nummer, pid: pid, kennung: kennung, programm: name, titel: titel.filter { !$0.isEmpty }, rahmen: r)
        }
    }
    /// Warum er sich das vordere Fenster dieses Programms nicht ansieht.
    static func sperre(_ p: NSRunningApplication) -> String? {
        let kennung = p.bundleIdentifier ?? "", name = p.localizedName ?? ""
        return Blickschutz.grund(kennung: kennung, programm: name, titel: [Bedienung.fenstertitel(p.processIdentifier) ?? ""] + (offene().first { $0.pid == p.processIdentifier }?.titel ?? []))
    }
    /// Namen der Programme, die auf diesem Stück Schreibtisch liegen und auf dem Bild fehlen.
    private static func verborgen(_ r: CGRect) -> [String] {
        var l: [String] = []
        for f in offene() where f.rahmen.intersects(r) && f.grund != nil && !l.contains(f.programm) { l.append(f.programm) }
        return l
    }
    /// Deckt ab, was er nicht sehen soll. Programme, die schon beim Fotografieren fehlen, verdecken dabei nichts.
    static func verdecke(_ b: CGImage, _ flaeche: CGRect, _ offen: [Offen]) throws -> CGImage {
        let da = offen.filter { !Steuern.unsichtbar(kennung: $0.kennung, programm: $0.programm) }
        guard da.contains(where: { $0.grund != nil && $0.rahmen.intersects(flaeche) }) else { return b }
        guard let c = CGContext(data: nil, width: b.width, height: b.height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { throw LeoFehler.fehler("Ein privates Fenster ließ sich auf dem Bild nicht abdecken. Deshalb sehe ich nicht hin.") }
        let ganz = CGRect(x: 0, y: 0, width: b.width, height: b.height), m = Double(b.width) / flaeche.width
        c.draw(b, in: ganz)
        c.translateBy(x: 0, y: ganz.height)
        c.scaleBy(x: 1, y: -1)
        c.setFillColor(red: 0.09, green: 0.11, blue: 0.14, alpha: 1)
        func auf(_ r: CGRect) -> CGRect { CGRect(x: (r.minX - flaeche.minX) * m, y: (r.minY - flaeche.minY) * m, width: r.width * m, height: r.height * m) }
        for (i, f) in da.enumerated() where f.grund != nil {
            c.saveGState()
            // Was davor liegt, bleibt stehen.
            for d in da[..<i] where d.rahmen.intersects(f.rahmen) && d.rahmen.intersects(flaeche) {
                c.addRect(ganz)
                c.addRect(auf(d.rahmen.intersection(flaeche)))
                c.clip(using: .evenOdd)
            }
            c.fill(auf(f.rahmen))
            c.restoreGState()
        }
        guard let neu = c.makeImage() else { throw LeoFehler.fehler("Das Bild ließ sich nicht lesen.") }
        return neu
    }

    // MARK: Ein bestimmtes Fenster, ein bestimmter Bildschirm

    /// Nur das Fenster eines Programms, ohne Namen das vordere. Andere Fenster kommen nicht mit aufs Bild, auch wenn sie davor liegen.
    private static func einFenster(_ gesucht: String?) async throws -> Wert {
        guard let p = try gesucht.map(Bediendienst.finde) ?? Vordergrund.eins.programm else { throw LeoFehler.nichtDa("Es ist gerade kein anderes Programm offen.") }
        let name = p.localizedName ?? ""
        guard let f = offene().first(where: { $0.pid == p.processIdentifier }) else { throw LeoFehler.nichtDa("Von „\(name)“ ist gerade kein Fenster zu sehen. Vielleicht liegt es im Dock oder auf einem anderen Schreibtisch.") }
        if let satz = f.grund { return ["programm": .text(name), "gesperrt": .text(satz)] }
        let inhalt = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let w = inhalt.windows.first(where: { $0.windowID == f.nummer }) else { throw LeoFehler.nichtDa("Das Fenster von „\(name)“ ist gerade verschwunden.") }
        let hoch = NSScreen.screens.first?.frame.height ?? 0, rahmen = Rahmen(CGRect(x: f.rahmen.minX, y: hoch - f.rahmen.maxY, width: f.rahmen.width, height: f.rahmen.height))
        defer { rahmen.weg() }
        let filter = SCContentFilter(desktopIndependentWindow: w), k = SCStreamConfiguration(), echt = max(f.rahmen.width, f.rahmen.height) * Double(filter.pointPixelScale), m = min(1568, echt) / max(f.rahmen.width, f.rahmen.height)
        k.width = max(1, Int(f.rahmen.width * m))
        k.height = max(1, Int(f.rahmen.height * m))
        k.showsCursor = false
        let b = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: k)
        // In der Zwischenzeit könnte daraus ein privates Fenster geworden sein.
        if let satz = offene().first(where: { $0.nummer == f.nummer })?.grund { return ["programm": .text(name), "gesperrt": .text(satz)] }
        return ["programm": .text(name), "titel": .text(f.titel.first ?? ""), "fenster": .ja(true), "bild": .text(try jpeg(b))]
    }
    /// Der Bildschirm, den der Nutzer nennt: links, rechts, mitte, oben, unten, haupt, anderer oder eine Zahl von links.
    private static func gewuenscht(_ wunsch: String) throws -> NSScreen {
        let l = NSScreen.screens, jetzt = schirm(Vordergrund.eins.programm?.processIdentifier).flatMap(l.firstIndex(of:)) ?? 0
        guard let i = Schirmwahl.finde(wunsch, l.map { (x: $0.frame.midX, y: -$0.frame.midY) }, haupt: 0, jetzt: jetzt) else { throw LeoFehler.nichtDa(Schirmwahl.fehlt(l.count)) }
        return l[i]
    }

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
        // Vorher und nachher nachgesehen: Ein Fenster kann sich dazwischen bewegen.
        let flaeche = CGDisplayBounds(d.displayID), davor = offene(), b = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: k)
        return (try verdecke(try verdecke(b, flaeche, davor), flaeche, offene()), flaeche)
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
        init(_ r: NSRect) {
            f = NSWindow(contentRect: r, styleMask: .borderless, backing: .buffered, defer: false)
            f.isOpaque = false
            f.backgroundColor = .clear
            f.hasShadow = false
            f.level = .statusBar
            f.ignoresMouseEvents = true
            f.isReleasedWhenClosed = false
            f.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
            let v = NSView(frame: NSRect(origin: .zero, size: r.size)), l = CALayer(), blau = NSColor(srgbRed: 0.45, green: 0.82, blue: 1, alpha: 1).cgColor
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
            f.setFrame(r, display: true)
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

    nonisolated static func lies(_ e: AXUIElement, _ was: String) -> CFTypeRef? {
        var w: CFTypeRef?
        return AXUIElementCopyAttributeValue(e, was as CFString, &w) == .success ? w : nil
    }
    nonisolated static func text(_ e: AXUIElement, _ was: String) -> String { lies(e, was) as? String ?? "" }
    static func teil(_ e: AXUIElement, _ was: String) -> AXUIElement? {
        guard let w = lies(e, was), CFGetTypeID(w) == AXUIElementGetTypeID() else { return nil }
        return (w as! AXUIElement)
    }
    nonisolated static func programm(_ pid: pid_t) -> AXUIElement {
        let e = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(e, 1.5)
        return e
    }
    static func fenstertitel(_ pid: pid_t) -> String? {
        guard erlaubt, let f = teil(programm(pid), kAXFocusedWindowAttribute) else { return nil }
        return text(f, kAXTitleAttribute)
    }
    /// Lage und Titel aller Fenster eines Programms, gezählt von oben links.
    static func fenster(_ pid: pid_t) -> [(CGRect, String)] {
        ((lies(programm(pid), kAXWindowsAttribute) as? [AXUIElement]) ?? []).prefix(24).compactMap { f in
            rahmen(f).map { ($0, text(f, kAXTitleAttribute)) }
        }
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

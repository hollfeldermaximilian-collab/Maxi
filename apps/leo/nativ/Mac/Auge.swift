import AppKit
import LeoKern
import ScreenCaptureKit

/// Sieht sich ein Fenster an: Elementliste, auf Wunsch mit Bild. Merkt sich, was zu welcher Nummer gehört. Bedienen und Zeigen haben je ein eigenes, damit sich ihre Nummern nicht vermischen.
@MainActor
final class Auge {
    private var geweckt: Set<pid_t> = []
    private var vorrat: (pid: pid_t, titel: String, um: Date, fund: Abtaster.Fund)?
    private var voraus: Task<Void, Never>?
    private(set) var fund = Abtaster.Fund()
    private(set) var blick: Schirmbild?
    /// Zählt die Blicke. Eine Handlung nennt den, auf dem sie beruht, und gilt nur für diesen.
    private(set) var folge = 0
    /// Das Programm und das Fenster, die er zuletzt angesehen hat.
    private(set) var pid: pid_t = 0
    private var fenster: AXUIElement?

    static let kante = 1568.0
    static func kante(_ a: Wert) -> Double { min(kante, max(640, a["kante"].alsZahl ?? kante)) }

    func vergiss() {
        for p in geweckt { Abtaster.oeffne(p, false) }
        geweckt = []
        fund = Abtaster.Fund()
        (blick, fenster, vorrat, pid) = (nil, nil, nil, 0)
    }
    /// Liegt noch dasselbe Fenster vorn? Verrät ein Programm es nicht, zählt das Programm.
    func nochDa(_ p: pid_t) -> Bool {
        guard pid != 0 else { return true }
        guard p == pid else { return false }
        guard let alt = fenster, let neu = Abtaster.fenster(p) else { return true }
        return CFEqual(alt, neu)
    }

    private func wecke(_ p: pid_t) async {
        guard geweckt.insert(p).inserted, Abtaster.oeffne(p, true) else { return }
        try? await Task.sleep(for: .milliseconds(450))
    }
    /// Während der Satz noch läuft: weckt das Fenster und liest seine Liste schon. Kein Bild, keine Handlung, und nach zwei Sekunden ist es vergessen.
    func schonmal(_ p: NSRunningApplication) async {
        if let v = voraus { await v.value; return }
        let t = Task { @MainActor in
            let pid = p.processIdentifier
            guard Steuern.gesperrt(kennung: p.bundleIdentifier ?? "", programm: p.localizedName ?? "") == nil, vorrat?.pid != pid || -(vorrat?.um.timeIntervalSinceNow ?? -9) > 1 else { return }
            await wecke(pid)
            let flaeche = Self.flaeche(Bildschirm.schirm(pid)), f = await Task.detached(priority: .userInitiated) { Abtaster.lies(pid, flaeche) }.value
            vorrat = (pid, Bedienung.fenstertitel(pid) ?? "", Date(), f)
        }
        voraus = t
        await t.value
        voraus = nil
    }

    static func nummer(_ s: NSScreen?) -> CGDirectDisplayID { s?.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID ?? CGMainDisplayID() }
    static func flaeche(_ s: NSScreen?) -> CGRect { CGDisplayBounds(nummer(s)) }

    /// - Parameters:
    ///   - kopf: womit die Antwort beginnt
    ///   - kante: längste Seite des Bildes
    ///   - wach: wirft, wenn inzwischen angehalten wurde
    func sieh(_ p: NSRunningApplication, _ s: NSScreen?, _ kopf: [String: Wert], bild mitBild: Bool, kante: Double, wach: () throws -> Void) async throws -> Wert {
        let kennung = p.bundleIdentifier ?? "", name = p.localizedName ?? "", pid = p.processIdentifier
        var w = kopf
        // Was gesperrt ist, sieht er sich gar nicht erst an.
        if let satz = Steuern.gesperrt(kennung: kennung, programm: name) ?? Bildschirm.sperre(p) { w["gesperrt"] = .text(satz); return .objekt(w) }
        await voraus?.value
        let flaeche = Self.flaeche(s)
        if let v = vorrat, v.pid == pid, v.titel == Bedienung.fenstertitel(pid) ?? "", -v.um.timeIntervalSinceNow < 2 { fund = v.fund } else {
            await wecke(pid)
            fund = await Task.detached(priority: .userInitiated) { Abtaster.lies(pid, flaeche) }.value
        }
        vorrat = nil
        self.pid = pid
        fenster = Abtaster.fenster(pid)
        folge += 1
        w["blick"] = .zahl(Double(folge))
        try wach()
        if let satz = Steuern.gesperrteSeite(titel: fund.titel, adresse: fund.adresse) { w["gesperrt"] = .text(satz); return .objekt(w) }
        var bild = Schirmbild(schirm: flaeche, breite: flaeche.width, hoehe: flaeche.height)
        if mitBild {
            let f = try await Bildschirm.foto(s, kante: kante) { Steuern.unsichtbar(kennung: $0.bundleIdentifier, programm: $0.applicationName) }
            bild = Schirmbild(schirm: f.rahmen, breite: Double(f.bild.width), hoehe: Double(f.bild.height))
            w["bild"] = .text(try Bildschirm.jpeg(f.bild, guete: kante < Self.kante ? 0.62 : 0.74))
        }
        try wach()
        blick = bild
        w["titel"] = .text(Steuern.kurz(fund.titel, 160))
        w["adresse"] = fund.adresse.isEmpty ? .nichts : .text(Steuern.kurz(fund.adresse, 200))
        w["breite"] = .zahl(bild.breite)
        w["hoehe"] = .zahl(bild.hoehe)
        w["elemente"] = .liste(fund.teile.map { $0.teil.alsWert(bild) })
        return .objekt(w)
    }

    /// Wartet nach einer Handlung, bis sich im Fenster nichts mehr bewegt. Ohne Erlaubnis zu sehen bleibt die feste Wartezeit.
    static func ruhe(_ g: Graubild?, _ vorher: [UInt8]?, wach: () throws -> Void) async throws {
        guard let g, let vorher else { try await Task.sleep(for: .milliseconds(Ruhemesser.anlauf)); return }
        var m = Ruhemesser(vorher)
        let ab = ProcessInfo.processInfo.systemUptime
        while true {
            try await Task.sleep(for: .milliseconds(Ruhemesser.takt))
            try wach()
            let bild = await g.nimm() ?? vorher
            if m.steht(bild, Int((ProcessInfo.processInfo.systemUptime - ab) * 1000)) { return }
        }
    }
}

/// Winzige graue Bilder immer desselben Ausschnitts. Nur um zu sehen, ob sich dort noch etwas bewegt; keines wird behalten. Leo selbst ist nie darauf.
@MainActor
final class Graubild {
    private let filter: SCContentFilter, k = SCStreamConfiguration()

    /// `nil`, wenn Leo den Bildschirm nicht sehen darf.
    /// - Parameter r: von oben links gezählt
    init?(_ s: NSScreen?, _ r: CGRect) async {
        guard CGPreflightScreenCaptureAccess(), r.width > 8, r.height > 8, let f = await Bildschirm.filter(s) else { return nil }
        filter = f
        let schirm = Auge.flaeche(s)
        k.sourceRect = CGRect(x: r.minX - schirm.minX, y: r.minY - schirm.minY, width: r.width, height: r.height)
        k.width = 48
        k.height = max(8, min(48, Int(48 * r.height / r.width)))
        k.scalesToFit = true
        k.showsCursor = false
    }
    func nimm() async -> [UInt8]? {
        guard let b = try? await SCScreenshotManager.captureImage(contentFilter: filter, configuration: k), b.width > 0, b.height > 0 else { return nil }
        var p = [UInt8](repeating: 0, count: b.width * b.height)
        let gut = p.withUnsafeMutableBytes { z -> Bool in
            guard let c = CGContext(data: z.baseAddress, width: b.width, height: b.height, bitsPerComponent: 8, bytesPerRow: b.width, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
            c.draw(b, in: CGRect(x: 0, y: 0, width: b.width, height: b.height))
            return true
        }
        return gut ? p : nil
    }
    /// Der Teil des Fensters, auf den es ankommt. Der leuchtende Rahmen am Bildschirmrand zählt nicht.
    static func sicht(_ pid: pid_t, _ s: NSScreen?) -> CGRect {
        let schirm = Auge.flaeche(s).insetBy(dx: 34, dy: 34), r = Abtaster.fenster(pid).flatMap(Bedienung.rahmen)?.intersection(schirm) ?? schirm
        return r.isNull || r.width < 40 || r.height < 40 ? schirm : r
    }
}

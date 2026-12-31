import AppKit
import LeoGeraet
import LeoKern

/// Zeigt, statt zu tun: ein Ring um das Element, das der Nutzer sucht, dazu Pfeil und kurze Notiz, durchsichtig über allen Programmen. Er klickt hier nie.
/// Jede Zeichnung geht weg über ihr X, auf Zuruf, und von selbst, sobald darunter etwas anderes liegt.
@MainActor
final class Zeigedienst {
    @MainActor
    private final class Gezeigt {
        let id: String, pid: pid_t, titel: String, notiz: String, farbe: NSColor, art: String?, schirm: CGRect, stueck: Abtaster.Stueck?, blatt = Blatt(), seit = Date()
        var ziel: CGRect, lage: CGRect, bild: Zeigen.Zeichnung, kreuz: Blatt?, grau: Graubild?, fleck: [UInt8]?, geht = false
        init(id: String, pid: pid_t, titel: String, notiz: String, farbe: NSColor, art: String?, schirm: CGRect, stueck: Abtaster.Stueck?, ziel: CGRect, lage: CGRect) {
            (self.id, self.pid, self.titel, self.notiz, self.farbe, self.art, self.schirm, self.stueck, self.ziel, self.lage) = (id, pid, titel, notiz, farbe, art, schirm, stueck, ziel, lage)
            let g = Zeichnung.miss(notiz)
            bild = Zeigen.lege(ziel, schirm, g.width, g.height, art: art)
        }
        func zeichne() {
            let g = Zeichnung.miss(notiz)
            bild = Zeigen.lege(ziel, schirm, g.width, g.height, art: art)
            blatt.lege(Zeichnung(bild, notiz, farbe), bild.flaeche)
            (grau, fleck) = (nil, nil)
        }
    }

    private let huelle: Huelle, auge = Auge()
    private var alle: [Gezeigt] = [], uhr: Timer?, klickohr: Any?, schlaf: Task<Void, Never>?
    private var geprueft = Date.distantPast, prueft = false, zahl = 0

    init(_ h: Huelle) {
        huelle = h
        h.biete("zeigen.sehen") { [self] a in try await sehen(a) }
        h.biete("zeigen.male") { [self] a in try await male(a) }
        h.biete("zeigen.weg") { [self] a in
            let id = a.feld("id")
            for g in alle where id == nil || g.id == id { nimm(g) }
            return ["offen": .zahl(Double(alle.filter { !$0.geht }.count))]
        }
    }

    private func sehen(_ a: Wert) async throws -> Wert {
        guard CGPreflightScreenCaptureAccess() else { CGRequestScreenCaptureAccess(); throw LeoFehler.nichtErlaubt(Bildschirm.fehlt) }
        schlaf?.cancel()
        let p = try await Steuerdienst.nachVorn(), s = Bildschirm.schirm(p.processIdentifier), rahmen = s.map { Bildschirm.Rahmen($0.frame) }
        defer { rahmen?.weg() }
        return try await auge.sieh(p, s, ["programm": .text(p.localizedName ?? "")], bild: a["bild"].alsJa ?? true, kante: Auge.kante(a), wach: {})
    }

    private func male(_ a: Wert) async throws -> Wert {
        guard let b = auge.blick else { throw LeoFehler.fehler("Ich muss erst hinsehen.") }
        guard let p = Vordergrund.eins.programm, auge.nochDa(p.processIdentifier) else { throw LeoFehler.nichtDa("Inzwischen liegt etwas anderes vorn.") }
        var stueck: Abtaster.Stueck?, ziel: CGRect
        if let n = a["nr"].alsZahl, n > 0 {
            guard let s = auge.fund.teile.first(where: { $0.teil.nr == Int(n) }) else { throw LeoFehler.nichtDa("Dieses Element gibt es nicht mehr.") }
            ziel = Abtaster.rahmen(s)
            guard ziel.width >= 2, ziel.height >= 2 else { throw LeoFehler.nichtDa("„\(s.teil.name)“ ist nicht mehr zu sehen.") }
            stueck = s
        } else {
            guard let x = a["x"].alsZahl, let y = a["y"].alsZahl, let o = b.punkt(x, y) else { throw LeoFehler.fehler("Diese Stelle liegt nicht auf dem Bildschirm.") }
            let w = min(b.breite, max(0, a["b"].alsZahl ?? 0)) * b.schirm.width / b.breite, h = min(b.hoehe, max(0, a["h"].alsZahl ?? 0)) * b.schirm.height / b.hoehe
            ziel = CGRect(x: o.x - w / 2, y: o.y - h / 2, width: w, height: h)
        }
        if a["dazu"].alsJa != true || alle.count > 3 { alle.forEach { nimm($0) } }
        let c = Zeigen.farbe(a["farbe"].alsText) ?? [114, 208, 255]
        zahl += 1
        let pid = p.processIdentifier
        let neu = Gezeigt(id: "z\(zahl)", pid: pid, titel: Bedienung.fenstertitel(pid) ?? "", notiz: Steuern.kurz(a["notiz"].alsText ?? "", 110), farbe: NSColor(srgbRed: Double(c[0]) / 255, green: Double(c[1]) / 255, blue: Double(c[2]) / 255, alpha: 1),
                          art: a.feld("art"), schirm: b.schirm, stueck: stueck, ziel: ziel, lage: Abtaster.fenster(pid).flatMap(Bedienung.rahmen) ?? .zero)
        neu.blatt.alphaValue = 0
        neu.zeichne()
        neu.blatt.hell(1, 0.2)
        alle.append(neu)
        beginne()
        return ["stand": "gezeigt", "id": .text(neu.id), "merkt": .ja(klickohr != nil)]
    }

    private func beginne() {
        // Gemeldet werden nur Klicks in andere Programme, nur ihr Ort, und nur solange eine Zeichnung steht.
        klickohr = klickohr ?? NSEvent.addGlobalMonitorForEvents(matching: .leftMouseDown) { [weak self] e in
            let eigen = e.cgEvent?.getIntegerValueField(.eventSourceUserData) == Waechter.marke
            MainActor.assumeIsolated { if !eigen { self?.geklickt(Tisch.maus) } }
        }
        guard uhr == nil else { return }
        let t = Timer(timeInterval: 0.05, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.schlag() } }
        RunLoop.main.add(t, forMode: .common)
        uhr = t
    }
    /// Verblasst und ist dann fort.
    private func nimm(_ g: Gezeigt, _ melde: String? = nil) {
        guard !g.geht else { return }
        g.geht = true
        g.kreuz?.orderOut(nil)
        g.kreuz = nil
        g.blatt.hell(0, 0.16) { [weak self] in g.blatt.orderOut(nil); self?.alle.removeAll { $0 === g } }
        if let melde { huelle.melde("zeigen.weg", ["id": .text(g.id), "grund": .text(melde)]) }
    }

    private func schlag() {
        let m = Tisch.maus
        for g in alle where !g.geht { kreuze(g, Zeigen.darauf(g.bild, m)) }
        guard !alle.isEmpty else {
            uhr?.invalidate()
            uhr = nil
            klickohr.map { NSEvent.removeMonitor($0) }
            klickohr = nil
            // Kommt gleich der nächste Schritt, bleibt das Programm wach.
            schlaf?.cancel()
            schlaf = Task { @MainActor [weak self] in
                try? await Task.sleep(for: .seconds(60))
                if !Task.isCancelled, let self, self.alle.isEmpty { self.auge.vergiss() }
            }
            return
        }
        if !prueft, -geprueft.timeIntervalSinceNow > 0.24 { Task { await pruefe() } }
    }
    private func kreuze(_ g: Gezeigt, _ da: Bool) {
        guard da else { g.kreuz?.orderOut(nil); g.kreuz = nil; return }
        guard g.kreuz == nil else { return }
        let b = Blatt(klickbar: true)
        b.lege(Kreuz { [weak self] in self?.nimm(g, "kreuz") }, g.bild.kreuz)
        g.kreuz = b
    }

    /// Zeigt die Zeichnung noch auf das Richtige? Gemessen wird neben dem Hauptfaden, denn ein fremdes Programm antwortet manchmal langsam.
    private func pruefe() async {
        guard !prueft else { return }
        prueft = true
        defer { prueft = false; geprueft = Date() }
        for g in alle where !g.geht {
            let vorn = NSWorkspace.shared.frontmostApplication
            if let vorn, vorn != .current, vorn.processIdentifier != g.pid { nimm(g, "fenster"); continue }
            guard let p = NSRunningApplication(processIdentifier: g.pid), !p.isTerminated, !p.isHidden, auge.nochDa(g.pid) else { nimm(g, "fenster"); continue }
            if let s = g.stueck {
                let r = await Task.detached(priority: .userInitiated) { Abtaster.rahmen(s) }.value
                if g.geht { continue }
                switch Zeigen.danach(g.ziel, r) {
                case .weg: nimm(g, "fenster")
                case .nachziehen:
                    g.ziel = r
                    g.kreuz?.orderOut(nil)
                    g.kreuz = nil
                    g.zeichne()
                case .bleibt: break
                }
                continue
            }
            // Eine Stelle im Bild hat keinen Namen. Sie gilt, solange Fenster, Titel und der Fleck darunter dieselben sind.
            let lage = Abtaster.fenster(g.pid).flatMap(Bedienung.rahmen) ?? .zero
            if Bedienung.fenstertitel(g.pid) ?? "" != g.titel || lage != g.lage { nimm(g, "fenster"); continue }
            guard -g.seit.timeIntervalSinceNow > 0.5, !Zeigen.darauf(g.bild, Tisch.maus) else { continue }
            let s = NSScreen.screens.first { Auge.flaeche($0) == g.schirm }
            if g.grau == nil { g.grau = await Graubild(s, g.bild.ring.insetBy(dx: min(0, (g.bild.ring.width - 12) / 2), dy: min(0, (g.bild.ring.height - 12) / 2))) }
            guard !g.geht, let fleck = await g.grau?.nimm(), !g.geht else { continue }
            if let alt = g.fleck, Ruhemesser.anders(alt, fleck) { nimm(g, "fenster") } else if g.fleck == nil { g.fleck = fleck }
        }
    }
    private func geklickt(_ p: CGPoint) {
        for g in alle where !g.geht && Zeigen.trifft(g.bild, p) {
            nimm(g)
            huelle.melde("zeigen.klick", ["id": .text(g.id)])
        }
    }
}

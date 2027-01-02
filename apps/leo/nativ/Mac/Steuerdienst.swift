import AppKit
import Carbon.HIToolbox
import LeoGeraet
import LeoKern
import QuartzCore

/// Bedient auf Befehl den Bildschirm: sehen, klicken, ziehen, scrollen, tippen, Tasten, Programm wechseln. Immer eine Handlung auf einmal.
///
/// Jede Übernahme gilt für einen Auftrag. Solange sie läuft, steht ein leuchtender Rahmen um den Schirm, und ein Lichtpunkt zeigt, wohin Leo greift. Bewegt der Nutzer
/// die Maus, klickt oder tippt er, hält Leo im selben Augenblick an und macht erst weiter, wenn anderthalb Sekunden Ruhe war. Mit Escape ist sofort Schluss.
/// Was erlaubt ist, entscheidet `Steuern.pruefe` an dem, was wirklich unter dem Zeiger liegt.
@MainActor
final class Steuerdienst {
    private let huelle: Huelle, auge = Auge()
    /// Leos eigene Fenster. Die kleine Form bleibt beim Bedienen anfassbar, denn dort sitzt der Knopf zum Anhalten.
    private weak var eigenes: Fenster?
    private var lauf: Uebernahme?
    private var waechter: Waechter?
    private var anzeige: Anzeige?
    private var zeiger: Zeiger?
    private var tempo = Tempo.ausgewogen
    private var uhr: Timer?, puls: Timer?
    private var beschaeftigt = false
    /// Eigene Fenster lassen Klicks durch, solange er bedient. So kann er sich selbst nicht bedienen.
    private var durchlaessig: [NSWindow] = []
    private lazy var hand = Hand({ [weak self] in try self?.wach() }, zeiger: { [weak self] in self?.zeiger }, tempo: { [weak self] in self?.tempo ?? .ausgewogen })

    static let fehlt = Recht.bedienungSatz

    init(_ h: Huelle, _ f: Fenster?) {
        (huelle, eigenes) = (h, f)
        h.biete("steuern.stand") { [self] _ in await stand() }
        h.biete("steuern.sehen") { [self] a in try await einzeln(neu: a["neu"].alsJa == true) { try await self.sehen(a) } }
        h.biete("steuern.tu") { [self] a in try await einzeln { try await self.tu(a) } }
        h.biete("steuern.vorab") { [self] a in await vorab(a) }
        // Anhalten geht immer, auch ohne Kennung. Mit Kennung trifft es nur die eigene Übernahme und keine, die inzwischen begonnen hat.
        h.biete("steuern.ende") { [self] a in
            if let s = a.feld("sitzung"), let l = lauf, l.id != s { return [:] }
            beende("fertig")
            return [:]
        }
    }

    private func stand() async -> Wert {
        let b = Bedienung.erlaubt, r = await Recht.bildschirm(), s = r == .erlaubt
        return .aus(["bedienung": .ja(b), "bildschirm": .ja(s), "laeuft": .ja(lauf?.laeuft(Date()) == true), "fehlt": !b ? .text(Self.fehlt) : !s ? .text(Recht.satz(r)) : nil])
    }
    private func einzeln(neu: Bool = false, _ f: () async throws -> Wert) async throws -> Wert {
        // Ein neuer Auftrag löst den alten ab. Dessen angefangener Schritt bricht erst ab, dann geht es los.
        if neu, beschaeftigt {
            beende("neu")
            for _ in 0..<250 where beschaeftigt { try await Task.sleep(for: .milliseconds(20)) }
        }
        guard !beschaeftigt else { throw LeoFehler.fehler("Einen Schritt nach dem anderen.") }
        beschaeftigt = true
        defer { beschaeftigt = false }
        return try await f()
    }

    // MARK: Anfang und Ende

    /// Vor jedem einzelnen Tastendruck und jeder Bewegung gefragt.
    private func wach() throws {
        guard let l = lauf, l.laeuft(Date()), let w = waechter, !w.beendet else { throw LeoFehler("abgebrochen", "Ich habe angehalten.") }
        if w.haelt { throw LeoFehler("pausiert", "Sie sind gerade dran, ich warte.") }
    }

    private func beginne() async throws {
        beende("neu")
        // Kann er nicht merken, dass jemand eingreift, fängt er nicht an.
        guard let w = Waechter({ [weak self] esc in DispatchQueue.main.async { [weak self] in MainActor.assumeIsolated { self?.eingegriffen(esc) } } }) else { throw LeoFehler.fehler("Ich könnte nicht merken, wenn Sie selbst eingreifen. Deshalb fange ich nicht an.") }
        waechter = w
        lauf = Uebernahme(UUID().uuidString, Date())
        for f in NSApp.windows where f.isVisible && !f.ignoresMouseEvents && f !== eigenes?.klein {
            f.ignoresMouseEvents = true
            durchlaessig.append(f)
        }
        stelleUhr()
        do { try await Self.nachVorn() } catch { beende("fehler"); throw error }
    }
    /// Niemand mehr da? Dann steht der Rahmen nicht ewig.
    private func stelleUhr() {
        uhr = Timer.scheduledTimer(withTimeInterval: 4, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { if let self, let l = self.lauf, !l.laeuft(Date()) { self.beende("still") } }
        }
    }
    private func eingegriffen(_ esc: Bool) {
        guard lauf != nil else { return }
        if esc {
            lauf?.halt("nutzer")
            beende("nutzer")
            huelle.melde("steuern.halt", ["grund": "esc"])
            return
        }
        lauf?.ruhe(Date())
        hand.vergiss()
        ruht(true)
        puls?.invalidate()
        let t = Timer(timeInterval: 0.12, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.warte() } }
        RunLoop.main.add(t, forMode: .common)
        puls = t
        huelle.melde("steuern.pause")
    }
    /// Er wartet, bis der Nutzer fertig ist. Dauert das lange, ist der Auftrag vorbei, statt später überraschend weiterzugehen.
    private func warte() {
        guard lauf != nil, let w = waechter else { puls?.invalidate(); puls = nil; return }
        if w.zuLang { beende("still"); huelle.melde("steuern.halt", ["grund": "still"]); return }
        guard w.weiter() else { return }
        puls?.invalidate()
        puls = nil
        lauf?.ruhe(Date())
        ruht(false)
        huelle.melde("steuern.weiter")
    }
    private func ruht(_ r: Bool) { zeiger?.ruht(r); anzeige?.ruht(r) }
    private func beende(_ grund: String) {
        // Erst die Maus zurück, solange der Wächter noch weiß, dass sie Leo gehört.
        if grund == "nutzer" { hand.vergiss() } else { hand.zurueck() }
        lauf?.halt(grund)
        waechter?.schluss()
        waechter = nil
        uhr?.invalidate()
        uhr = nil
        puls?.invalidate()
        puls = nil
        anzeige?.weg(angehalten: grund == "nutzer")
        anzeige = nil
        zeiger?.weg()
        zeiger = nil
        for f in durchlaessig { f.ignoresMouseEvents = false }
        durchlaessig = []
        if grund != "neu" { auge.vergiss() }
    }

    /// Liegt Leo selbst vorn, holt er das Programm dahinter zurück. Sonst landete Getipptes in der eigenen Seite.
    @discardableResult
    static func nachVorn() async throws -> NSRunningApplication {
        guard let p = Vordergrund.eins.programm else { throw LeoFehler.nichtDa("Es ist gerade kein Programm offen, das ich bedienen könnte.") }
        guard NSWorkspace.shared.frontmostApplication == .current else { return p }
        guard let ort = p.bundleURL else { throw LeoFehler.nichtDa("Dieses Programm lässt sich nicht nach vorn holen.") }
        let k = NSWorkspace.OpenConfiguration()
        k.activates = true
        _ = try await NSWorkspace.shared.openApplication(at: ort, configuration: k)
        for _ in 0..<30 where NSWorkspace.shared.frontmostApplication == .current { try await Task.sleep(for: .milliseconds(50)) }
        guard NSWorkspace.shared.frontmostApplication != .current else { throw LeoFehler.fehler("\(p.localizedName ?? "Das Programm") kam nicht nach vorn.") }
        return p
    }

    // MARK: Sehen

    /// Der Nutzer spricht noch, aber was er will, steht schon fest. Folgenloses beginnt: ein Programm, das schon läuft, nach vorn holen und seine Liste lesen. Kein Bild, kein Klick.
    private func vorab(_ a: Wert) async -> Wert {
        guard lauf == nil, !beschaeftigt, Bedienung.erlaubt else { return ["voraus": false] }
        if let n = a.feld("programm") { _ = try? await huelle.tu("programm.vorn", ["name": .text(n)]) }
        guard lauf == nil, let p = Vordergrund.eins.programm else { return ["voraus": false] }
        await auge.schonmal(p)
        return ["voraus": true, "programm": .text(p.localizedName ?? "")]
    }

    private func sehen(_ a: Wert) async throws -> Wert {
        let mitBild = a["bild"].alsJa ?? true
        guard Bedienung.erlaubt else { throw LeoFehler.nichtErlaubt(Self.fehlt) }
        if mitBild { try await Recht.brauchtBild() }
        if a["neu"].alsJa == true { try await beginne() } else {
            guard lauf != nil else { throw LeoFehler("abgebrochen", "Die Übernahme ist beendet.") }
            try lauf?.weiter(a.feld("sitzung"), Date(), tut: false)
        }
        try wach()
        let p = try await Self.nachVorn(), s = Bildschirm.schirm(p.processIdentifier)
        if anzeige == nil || anzeige?.schirm != s?.frame { anzeige?.weg(angehalten: false); anzeige = s.map { Anzeige($0, satz: eigenes?.arbeitet != true) } }
        if zeiger == nil { zeiger = Zeiger(Tisch.maus) }
        return try await auge.sieh(p, s, ["sitzung": .text(lauf?.id ?? ""), "programm": .text(p.localizedName ?? "")], bild: mitBild, kante: Auge.kante(a), ganz: a["ganz"].alsJa == true) { try self.wach() }
    }

    // MARK: Tun

    private func tu(_ a: Wert) async throws -> Wert {
        let h = try Steuern.handlung(a)
        guard Bedienung.erlaubt else { throw LeoFehler.nichtErlaubt(Self.fehlt) }
        guard lauf != nil else { throw LeoFehler("abgebrochen", "Die Übernahme ist beendet.") }
        try lauf?.weiter(a.feld("sitzung"), Date(), tut: true)
        try wach()
        let p = try await Self.nachVorn(), ja = a.feld("ja"), pid = p.processIdentifier
        // Vorbedingung: Die Handlung gehört zum letzten Blick und zu dem Fenster, das er dabei sah. Drängt sich ein fremder Dialog davor, wird nichts gedrückt.
        switch h {
        case .programm, .warten: break
        default: if let alt = Steuern.ueberholt(a["blick"].alsZahl, letzter: auge.folge, selbesFenster: auge.nochDa(pid), vorn: p.localizedName ?? "") { throw LeoFehler.nichtDa(alt) }
        }
        tempo = Tempo.gesagt(a.feld("tempo"))
        let s = Bildschirm.schirm(pid), grau = await Graubild(s, Graubild.sicht(pid, s)), vorher = await grau?.nimm()
        try wach()

        func pruefe(_ u: [Steuern.Umstand]) throws -> Wert? {
            var frage: String?
            for var x in u {
                x.ja = ja
                switch Steuern.pruefe(h, x) {
                case .nie(let satz): throw LeoFehler.nichtErlaubt(satz)
                case .frage(let was): frage = frage ?? was
                case .frei: break
                }
            }
            return frage.map { ["stand": "frage", "was": .text($0), "programm": .text(p.localizedName ?? "")] }
        }
        func hier(_ ziel: Steuern.Teil? = nil) -> Steuern.Umstand { umstand(p, ziel: ziel) }

        switch h {
        case .warten(let s):
            try await Task.sleep(for: .milliseconds(Int(s * 1000)))
        case .programm(let name):
            if let f = try pruefe([hier()]) { return f }
            let o = try await huelle.tu("programm.oeffnen", ["name": .text(name)])
            if let satz = Steuern.gesperrt(kennung: "", programm: o["name"].alsText ?? "") { throw LeoFehler.nichtErlaubt(satz) }
            for _ in 0..<40 where NSWorkspace.shared.frontmostApplication?.localizedName != o["name"].alsText { try await Task.sleep(for: .milliseconds(50)) }
            // Hat das Programm mehrere Fenster offen, nennt er das gemeinte beim Titel.
            if let t = a.feld("fenster") { _ = try await huelle.tu("programm.vorn", ["name": .text(name), "titel": .text(t)]) }
            try await Task.sleep(for: .milliseconds(250))
        case .klick(let art, let z):
            let s = try stelle(z)
            if let f = try pruefe(try unter(s, p)) { return f }
            try await weiche([s.ort]) { try await self.hand.klick(s.ort, art) }
        case .ziehen(let von, let nach):
            let s = try stelle(von), t = try stelle(nach)
            if let f = try pruefe(try unter(s, p) + unter(t, p).map { var u = $0; u.ziel = nil; return u }) { return f }
            try await weiche([s.ort, t.ort]) { try await self.hand.ziehe(s.ort, t.ort) }
        case .scrollen(let r, let menge, let z):
            let s = try z.map(stelle)
            if let f = try pruefe([hier()]) { return f }
            // Gescrollt wird, was unter dem Zeiger liegt. Ohne Ziel ist das die Mitte des vorderen Fensters.
            let ort = s?.ort ?? fensterMitte(p.processIdentifier)
            try await weiche([ort]) { try await self.hand.rolle(ort, r, menge) }
        case .tippen(let text, let z, let ersetzen, let zurueck):
            if let z {
                let s = try stelle(z), u = try unter(s, p)
                if let f = try pruefe(u) { return f }
                try await weiche([s.ort]) { try await self.hand.klick(s.ort, .einfach) }
                try await Task.sleep(for: .milliseconds(160))
            }
            // Inzwischen kann ein anderes Programm nach vorn gekommen sein. Dorthin tippt er nicht.
            if let v = NSWorkspace.shared.frontmostApplication, v.processIdentifier != pid { throw LeoFehler.nichtDa("Inzwischen liegt \(v.localizedName ?? "etwas anderes") vorn.") }
            // Erst jetzt zählt, wo der Text wirklich landet.
            guard !IsSecureEventInputEnabled() else { throw LeoFehler.nichtErlaubt("Gerade ist ein Kennwortfeld aktiv. Das füllen Sie bitte selbst aus.") }
            let u = hier()
            if let f = try pruefe([u]) { return f }
            guard Abtaster.nimmtText(p.processIdentifier) ?? (z != nil) else { throw LeoFehler.nichtDa("Dort ist gerade kein Textfeld aktiv.") }
            if ersetzen { try await hand.taste(Tastendruck(zeichen: "a", [.befehl])) }
            if !zurueck.isEmpty {
                // Gelöscht wird nur, was nachweislich vor der Schreibmarke steht.
                guard let vor = Abtaster.vorMarke(pid, zurueck.utf16.count + 4) else { throw LeoFehler.nichtDa("Ich sehe hier nicht, was vor der Schreibmarke steht. Deshalb lösche ich nichts.") }
                guard Steuern.stehtDavor(vor, zurueck) else { throw LeoFehler.nichtDa("Vor der Schreibmarke steht inzwischen etwas anderes. Deshalb lösche ich nichts.") }
                for _ in 0..<Steuern.rueckschritte(zurueck) { try await hand.taste(Tastendruck(nummer: Tastendruck.rueck)) }
            }
            let soll = Steuern.tippbar(text, u)
            do { try await hand.tippe(soll) } catch let e as LeoFehler where e.code == "pausiert" && a["halb"].alsJa == true {
                // Der Nutzer griff mitten im Satz ein. Der Rest folgt danach, ohne dass etwas doppelt dasteht.
                return ["stand": "halb", "getippt": .text(String(soll.prefix(hand.getippt)))]
            }
            if a["halb"].alsJa == true {
                try? await Task.sleep(for: .milliseconds(60))
                let steht = soll.isEmpty ? nil : Abtaster.vorMarke(pid, soll.utf16.count + 4).map { Steuern.stehtDavor($0, soll) }
                return .aus(["stand": "getan", "getippt": .text(soll), "steht": steht.map { .ja($0) }, "programm": .text(p.localizedName ?? "")])
            }
        case .taste(let k):
            guard !IsSecureEventInputEnabled() || k.nummer == Tastendruck.esc || k.nummer == Tastendruck.tab else { throw LeoFehler.nichtErlaubt("Gerade ist ein Kennwortfeld aktiv. Das machen Sie bitte selbst.") }
            if let f = try pruefe([hier()]) { return f }
            try await hand.taste(k)
        }
        // Getan ist getan. Greift der Nutzer erst jetzt ein, hört er es beim nächsten Schritt.
        if case .warten = h {} else { do { try await Auge.ruhe(grau, vorher, wach: { try self.wach() }) } catch let e as LeoFehler where e.code == "pausiert" {} }
        let v = Vordergrund.eins.programm
        return ["stand": "getan", "programm": .text(v?.localizedName ?? ""), "titel": .text(Steuern.kurz(v.flatMap { Bedienung.fenstertitel($0.processIdentifier) } ?? "", 160))]
    }

    /// Liegt Leos kleine Form über der Stelle, lässt sie für diesen Schritt Klicks durch. Sich selbst bedient er nicht.
    private func weiche(_ orte: [CGPoint], _ f: () async throws -> Void) async throws {
        guard let k = eigenes?.klein, k.isVisible, !k.ignoresMouseEvents, orte.contains(where: { k.frame.contains(CGPoint(x: $0.x, y: Tisch.hoehe - $0.y)) }) else { return try await f() }
        k.ignoresMouseEvents = true
        defer { k.ignoresMouseEvents = false }
        try await Task.sleep(for: .milliseconds(30))
        try await f()
    }

    private struct Stelle { var ort: CGPoint, teil: Steuern.Teil? = nil }
    /// Wo die Handlung hingeht. Ein Element wird noch einmal ausgemessen, denn seit dem Foto kann es gewandert sein.
    private func stelle(_ z: Steuern.Ziel) throws -> Stelle {
        guard let b = auge.blick else { throw LeoFehler.fehler("Ich muss erst hinsehen.") }
        switch z {
        case .punkt(let x, let y):
            guard let o = b.punkt(x, y) else { throw LeoFehler.fehler("Diese Stelle liegt nicht auf dem Bildschirm.") }
            return Stelle(ort: o)
        case .nr(let n):
            guard let s = auge.fund.teile.first(where: { $0.teil.nr == n }) else { throw LeoFehler.nichtDa("Dieses Element gibt es nicht mehr.") }
            guard !s.teil.aus else { throw LeoFehler.nichtDa("„\(s.teil.name)“ ist gerade nicht wählbar.") }
            let r = Abtaster.rahmen(s)
            guard r.width >= 2, r.height >= 2 else { throw LeoFehler.nichtDa("„\(s.teil.name)“ ist nicht mehr zu sehen.") }
            return Stelle(ort: CGPoint(x: r.midX, y: r.midY), teil: s.teil)
        }
    }

    private func umstand(_ p: NSRunningApplication, ziel: Steuern.Teil?) -> Steuern.Umstand {
        let pid = p.processIdentifier, vorn = pid == Vordergrund.eins.programm?.processIdentifier
        return Steuern.Umstand(kennung: p.bundleIdentifier ?? "", programm: p.localizedName ?? "", titel: Bedienung.fenstertitel(pid) ?? "", adresse: vorn ? Abtaster.adresse(auge.fund.netz) : "", eigenes: pid == getpid(),
                               ziel: ziel, fokus: Abtaster.fokus(pid), standard: Abtaster.standardknopf(pid))
    }
    /// Was wirklich unter der Stelle liegt, dazu das Element, das gemeint war. Beide müssen erlaubt sein.
    private func unter(_ s: Stelle, _ vorn: NSRunningApplication) throws -> [Steuern.Umstand] {
        guard let t = Abtaster.unter(s.ort) else { return [umstand(vorn, ziel: s.teil)] }
        let p = NSRunningApplication(processIdentifier: t.pid) ?? vorn
        var l = [umstand(p, ziel: t.teil)]
        if let g = s.teil {
            guard p.processIdentifier == vorn.processIdentifier || t.teil?.name == g.name else { throw LeoFehler.nichtDa("„\(g.name)“ ist gerade verdeckt.") }
            l.append(umstand(vorn, ziel: g))
        }
        return l
    }
    private func fensterMitte(_ pid: pid_t) -> CGPoint {
        let e = Bedienung.programm(pid), f = Bedienung.teil(e, kAXFocusedWindowAttribute) ?? Bedienung.teil(e, kAXMainWindowAttribute), b = auge.schirm ?? CGDisplayBounds(CGMainDisplayID())
        let r = f.flatMap(Bedienung.rahmen)?.intersection(b) ?? b
        return r.isEmpty ? CGPoint(x: b.midX, y: b.midY) : CGPoint(x: r.midX, y: r.midY)
    }
}

// MARK: Maus und Tastatur

/// Bewegt Maus und Tasten wie eine Hand. Vor jeder Bewegung fragt sie, ob es noch weitergehen darf.
/// Leos eigener Zeiger zeigt den Weg, der Mauszeiger selbst springt erst zum Klick dorthin.
@MainActor
final class Hand {
    private let quelle = CGEventSource(stateID: .privateState), weiter: () throws -> Void, zeiger: () -> Zeiger?, tempo: () -> Tempo
    private var vorher: CGPoint?, hier: CGPoint?
    /// Wie viele Zeichen des letzten Texts wirklich hinausgingen.
    private(set) var getippt = 0
    init(_ weiter: @escaping () throws -> Void, zeiger: @escaping () -> Zeiger? = { nil }, tempo: @escaping () -> Tempo = { .ausgewogen }) {
        (self.weiter, self.zeiger, self.tempo) = (weiter, zeiger, tempo)
        // Sonst überhörte das System den Nutzer für einen Augenblick nach jedem künstlichen Klick.
        quelle?.localEventsSuppressionInterval = 0
    }

    private func schick(_ e: CGEvent?) throws {
        guard let e else { throw LeoFehler.fehler("Das System nimmt gerade keine Eingaben an.") }
        try weiter()
        e.setIntegerValueField(.eventSourceUserData, value: Waechter.marke)
        e.post(tap: .cghidEventTap)
    }
    private func maus(_ art: CGEventType, _ p: CGPoint, _ knopf: CGMouseButton = .left, mal: Int64 = 1) throws {
        let e = CGEvent(mouseEventSource: quelle, mouseType: art, mouseCursorPosition: p, mouseButton: knopf)
        if art != .mouseMoved { e?.setIntegerValueField(.mouseEventClickState, value: mal) }
        try schick(e)
    }
    private func ruhe(_ ms: Int) async throws { try await Task.sleep(for: .milliseconds(ms)) }

    /// Zum Ziel: erst der Lichtpunkt, dann sein Aufleuchten, zuletzt die Maus.
    private func hin(_ p: CGPoint, leuchten: Bool = true) async throws {
        guard let z = zeiger() else { try await gleite(p); try await ruhe(50); return }
        let t = tempo()
        try await z.gleite(p, t, weiter)
        if leuchten { try await z.leuchte(t.leuchten, weiter) }
        try weiter()
        vorher = vorher ?? CGEvent(source: nil)?.location
        // Der kleine Umweg zeigt dem Programm darunter eine echte Bewegung. Manches klappt sonst nicht auf.
        try maus(.mouseMoved, CGPoint(x: p.x - 2, y: p.y - 1))
        try await ruhe(12)
        try maus(.mouseMoved, p)
        hier = p
        try await ruhe(30)
    }
    /// Legt die Maus dorthin zurück, wo der Nutzer sie gelassen hat. Hat er sie inzwischen selbst bewegt, bleibt sie bei ihm.
    func zurueck() {
        defer { vergiss() }
        guard let v = vorher, let h = hier, let c = CGEvent(source: nil)?.location, abs(c.x - h.x) + abs(c.y - h.y) < 4, let e = CGEvent(mouseEventSource: quelle, mouseType: .mouseMoved, mouseCursorPosition: v, mouseButton: .left) else { return }
        e.setIntegerValueField(.eventSourceUserData, value: Waechter.marke)
        e.post(tap: .cghidEventTap)
    }
    func vergiss() { (vorher, hier) = (nil, nil) }

    /// Der Zeiger gleitet, damit man sieht, wohin er will.
    private func gleite(_ nach: CGPoint, _ art: CGEventType = .mouseMoved) async throws {
        let von = CGEvent(source: nil)?.location ?? nach, weit = hypot(nach.x - von.x, nach.y - von.y), n = weit < 4 ? 1 : NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 2 : min(18, max(6, Int(weit / 60)))
        for i in 1...n {
            let t = Double(i) / Double(n), w = t * t * (3 - 2 * t)
            let p = CGPoint(x: von.x + (nach.x - von.x) * w, y: von.y + (nach.y - von.y) * w)
            try maus(art, p)
            zeiger()?.setze(p)
            try await ruhe(11)
        }
    }
    func klick(_ p: CGPoint, _ art: Steuern.Klick) async throws {
        try await hin(p)
        let rechts = art == .rechts
        for mal in 1...(art == .doppelt ? 2 : 1) {
            try maus(rechts ? .rightMouseDown : .leftMouseDown, p, rechts ? .right : .left, mal: Int64(mal))
            // Losgelassen wird immer, auch wenn genau dazwischen angehalten wurde.
            defer { los(rechts ? .rightMouseUp : .leftMouseUp, p, rechts ? .right : .left, Int64(mal)) }
            try? await Task.sleep(for: .milliseconds(45))
        }
    }
    private func los(_ art: CGEventType, _ p: CGPoint, _ k: CGMouseButton, _ mal: Int64) {
        let e = CGEvent(mouseEventSource: quelle, mouseType: art, mouseCursorPosition: p, mouseButton: k)
        e?.setIntegerValueField(.mouseEventClickState, value: mal)
        e?.setIntegerValueField(.eventSourceUserData, value: Waechter.marke)
        e?.post(tap: .cghidEventTap)
    }
    func ziehe(_ von: CGPoint, _ nach: CGPoint) async throws {
        try await hin(von)
        try await ruhe(50)
        try maus(.leftMouseDown, von)
        do {
            try await ruhe(120)
            try await gleite(nach, .leftMouseDragged)
            try await ruhe(120)
        } catch { los(.leftMouseUp, CGEvent(source: nil)?.location ?? von, .left, 1); throw error }
        los(.leftMouseUp, nach, .left, 1)
        hier = nach
    }
    func rolle(_ p: CGPoint, _ r: Steuern.Richtung, _ menge: Int) async throws {
        try await hin(p, leuchten: false)
        var rest = menge
        while rest > 0 {
            let n = Int32(min(3, rest)), hoch = r == .hoch ? n : r == .runter ? -n : 0, quer = r == .links ? n : r == .rechts ? -n : 0
            try schick(CGEvent(scrollWheelEvent2Source: quelle, units: .line, wheelCount: 2, wheel1: hoch, wheel2: quer, wheel3: 0))
            rest -= Int(n)
            try await ruhe(16)
        }
    }
    func taste(_ t: Tastendruck) async throws {
        var f: CGEventFlags = []
        for z in t.zusatz { f.insert([.befehl: .maskCommand, .umschalt: .maskShift, .wahl: .maskAlternate, .ctrl: .maskControl][z] ?? []) }
        var n = t.nummer
        if n == nil, let c = t.zeichen {
            guard let k = Self.nummer(c) else { throw LeoFehler.nichtDa("Diese Taste gibt es auf dieser Tastatur nicht.") }
            n = k.nummer
            if k.umschalt { f.insert(.maskShift) }
        }
        guard let n else { return }
        for unten in [true, false] {
            let e = CGEvent(keyboardEventSource: quelle, virtualKey: n, keyDown: unten)
            if let e { e.flags = e.flags.union(f) }
            try schick(e)
            try await ruhe(14)
        }
    }
    func tippe(_ text: String) async throws {
        getippt = 0
        for c in text {
            if c == "\n" { try await taste(Tastendruck(nummer: Tastendruck.eingabe)); getippt += 1; continue }
            if c == "\t" { try await taste(Tastendruck(nummer: Tastendruck.tab)); getippt += 1; continue }
            let u = Array(String(c).utf16)
            for unten in [true, false] {
                let e = CGEvent(keyboardEventSource: quelle, virtualKey: 0, keyDown: unten)
                e?.flags = []
                e?.keyboardSetUnicodeString(stringLength: u.count, unicodeString: u)
                try schick(e)
                // Mit dem Druck steht das Zeichen da, auch wenn gleich danach jemand eingreift.
                if unten { getippt += 1 }
            }
            try await ruhe(7)
        }
    }

    /// Wo ein Zeichen auf der eingestellten Tastatur liegt. „z“ und „y“ tauschen auf einer deutschen den Platz.
    static func nummer(_ c: Character) -> (nummer: UInt16, umschalt: Bool)? {
        let ersatz = Tastendruck.amerikanisch[c].map { ($0, false) }
        guard let q = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(), let z = TISGetInputSourceProperty(q, kTISPropertyUnicodeKeyLayoutData) else { return ersatz }
        let d = Unmanaged<CFData>.fromOpaque(z).takeUnretainedValue() as Data
        return d.withUnsafeBytes { roh -> (UInt16, Bool)? in
            guard let l = roh.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return nil }
            for um in [false, true] {
                for k in UInt16(0)...50 where k != 36 && k != 48 && k != 49 {
                    var tot: UInt32 = 0, n = 0, zeichen = [UniChar](repeating: 0, count: 4)
                    guard UCKeyTranslate(l, k, UInt16(kUCKeyActionDisplay), um ? UInt32(shiftKey >> 8) & 0xFF : 0, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysMask), &tot, zeichen.count, &n, &zeichen) == noErr, n > 0 else { continue }
                    if String(utf16CodeUnits: zeichen, count: n) == String(c) { return (k, um) }
                }
            }
            return nil
        } ?? ersatz
    }
}

// MARK: Wächter

/// Merkt sofort, wenn der Nutzer selbst Maus oder Tastatur benutzt, und wann er damit fertig ist. Läuft auf einem eigenen Faden, damit er auch dann aufpasst, wenn Leo gerade rechnet.
final class Waechter: @unchecked Sendable {
    /// So sind Leos eigene Bewegungen gekennzeichnet.
    static let marke: Int64 = 0x494F_4E21
    private let schloss = NSLock(), melde: @Sendable (Bool) -> Void
    private var halten = Innehalten(ProcessInfo.processInfo.systemUptime), aus = false
    private var hahn: CFMachPort?

    var beendet: Bool { schloss.withLock { aus } }
    /// Der Nutzer ist gerade selbst dran.
    var haelt: Bool { schloss.withLock { halten.haelt } }
    var ruhig: Bool { schloss.withLock { !aus && !halten.haelt } }
    var zuLang: Bool { schloss.withLock { halten.zuLang(ProcessInfo.processInfo.systemUptime) } }
    /// Genau einmal wahr, wenn wieder Ruhe ist. Eine gehaltene Maustaste ist keine Ruhe.
    func weiter() -> Bool {
        let jetzt = ProcessInfo.processInfo.systemUptime, unten = [CGMouseButton.left, .right].contains { CGEventSource.buttonState(.hidSystemState, button: $0) }
        return schloss.withLock {
            if unten { halten.ruehrt(jetzt) }
            return !aus && halten.weiter(jetzt)
        }
    }
    func schluss() { schloss.withLock { aus = true } }

    /// `nil`, wenn das System das Mithören nicht erlaubt.
    init?(_ melde: @escaping @Sendable (_ esc: Bool) -> Void) {
        self.melde = melde
        let arten: [CGEventType] = [.mouseMoved, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseDragged, .rightMouseDragged, .scrollWheel, .keyDown]
        let maske = arten.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << CGEventMask($1.rawValue)) }
        guard let p = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap, eventsOfInterest: maske, callback: { _, art, e, selbst in
            guard let selbst else { return Unmanaged.passUnretained(e) }
            return Unmanaged<Waechter>.fromOpaque(selbst).takeUnretainedValue().sieh(art, e)
        }, userInfo: Unmanaged.passUnretained(self).toOpaque()) else { return nil }
        hahn = p
        let t = Thread { [self] in
            CFRunLoopAddSource(CFRunLoopGetCurrent(), CFMachPortCreateRunLoopSource(nil, hahn, 0), .commonModes)
            if let hahn { CGEvent.tapEnable(tap: hahn, enable: true) }
            while !beendet { CFRunLoopRunInMode(.defaultMode, 0.25, false) }
            if let hahn { CGEvent.tapEnable(tap: hahn, enable: false); CFMachPortInvalidate(hahn) }
        }
        t.name = "Leo Wächter"
        t.qualityOfService = .userInteractive
        t.start()
    }

    private func sieh(_ art: CGEventType, _ e: CGEvent) -> Unmanaged<CGEvent>? {
        let durch = Unmanaged.passUnretained(e)
        if art == .tapDisabledByTimeout || art == .tapDisabledByUserInput {
            if !beendet, let hahn { CGEvent.tapEnable(tap: hahn, enable: true) }
            return durch
        }
        if e.getIntegerValueField(.eventSourceUserData) == Self.marke { return durch }
        // Der Nachlauf einer Wischbewegung ist kein neuer Eingriff.
        if art == .scrollWheel, e.getIntegerValueField(.scrollWheelEventMomentumPhase) != 0 { return durch }
        let jetzt = ProcessInfo.processInfo.systemUptime, esc = art == .keyDown && e.getIntegerValueField(.keyboardEventKeycode) == Int64(Tastendruck.esc)
        let bewegt = art == .mouseMoved || art == .leftMouseDragged || art == .rightMouseDragged
        let ruf = schloss.withLock { () -> Innehalten.Ruf in
            guard !aus else { return .nichts }
            let r = bewegt ? halten.maus(e.getDoubleValueField(.mouseEventDeltaX), e.getDoubleValueField(.mouseEventDeltaY), jetzt) : halten.taste(esc: esc, jetzt)
            if r == .ende { aus = true }
            return r
        }
        guard ruf != .nichts else { return durch }
        melde(ruf == .ende)
        // Escape galt Leo und nicht dem Programm darunter.
        return ruf == .ende ? nil : durch
    }
}

// MARK: Ablesen

/// Liest ein Fenster über die Bedienungshilfen ab: was dort steht und was man anfassen kann. Mit Zeitgrenze, denn manche Seite hat zehntausend Teile.
enum Abtaster {
    /// - zu: der wievielte gefundene Dialog, zu dem es gehört
    struct Stueck { var teil: Steuern.Teil, e: AXUIElement, sicht: CGRect, zu = -1 }
    /// Was auf keinem Bild stehen darf: ein Feld für Geheimes oder ein Text mit Schlüssel, Karten- oder Kontonummer.
    /// - stellen: nur die Stellen im Text, nicht das ganze Element
    struct Versteck: @unchecked Sendable { let e: AXUIElement, sicht: CGRect, stellen: Bool }
    /// - ganz: falsch, wenn die Zeit nicht für alles reichte
    struct Fund: @unchecked Sendable { var titel = "", adresse = "", teile: [Stueck] = [], netz: AXUIElement?, geheim: [Versteck] = [], dialog: Dialog?, ganz = true }

    private static let felder = [kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute, kAXPositionAttribute, kAXSizeAttribute, kAXEnabledAttribute, kAXFocusedAttribute, kAXHelpAttribute, "AXPlaceholderValue", "AXURL", kAXChildrenAttribute]
    private static func alles(_ e: AXUIElement) -> [String: CFTypeRef] {
        var w: CFArray?
        guard AXUIElementCopyMultipleAttributeValues(e, felder as CFArray, AXCopyMultipleAttributeOptions(), &w) == .success, let l = w as? [CFTypeRef], l.count == felder.count else { return [:] }
        var o: [String: CFTypeRef] = [:]
        for (k, v) in zip(felder, l) {
            // Fehlendes kommt als Fehlerwert, nicht als Lücke.
            if CFGetTypeID(v) == AXValueGetTypeID(), AXValueGetType(v as! AXValue) == .axError { continue }
            if CFGetTypeID(v) == CFNullGetTypeID() { continue }
            o[k] = v
        }
        return o
    }
    private static func lies(_ e: AXUIElement, _ was: String) -> CFTypeRef? {
        var w: CFTypeRef?
        return AXUIElementCopyAttributeValue(e, was as CFString, &w) == .success ? w : nil
    }
    private static func element(_ w: CFTypeRef?) -> AXUIElement? { w.flatMap { CFGetTypeID($0) == AXUIElementGetTypeID() ? ($0 as! AXUIElement) : nil } }
    private static func rahmen(_ o: [String: CFTypeRef]) -> CGRect? {
        guard let p = o[kAXPositionAttribute], let g = o[kAXSizeAttribute], CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(g) == AXValueGetTypeID() else { return nil }
        var ort = CGPoint.zero, groesse = CGSize.zero
        guard AXValueGetValue(p as! AXValue, .cgPoint, &ort), AXValueGetValue(g as! AXValue, .cgSize, &groesse) else { return nil }
        return CGRect(origin: ort, size: groesse)
    }
    private static func programm(_ pid: pid_t) -> AXUIElement {
        let e = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(e, 1)
        return e
    }
    /// Das Fenster, in dem gearbeitet wird.
    static func fenster(_ pid: pid_t) -> AXUIElement? {
        let app = programm(pid)
        return element(lies(app, kAXFocusedWindowAttribute)) ?? element(lies(app, kAXMainWindowAttribute))
    }
    /// Wo ein Element jetzt liegt, soweit es zu sehen ist. Leer, wenn es verschwunden ist.
    static func rahmen(_ s: Stueck) -> CGRect {
        guard let p = lies(s.e, kAXPositionAttribute), let g = lies(s.e, kAXSizeAttribute), let r = rahmen([kAXPositionAttribute: p, kAXSizeAttribute: g])?.intersection(s.sicht), !r.isNull else { return .zero }
        return r
    }
    private static func text(_ w: CFTypeRef?) -> String { (w as? String) ?? (w as? NSAttributedString)?.string ?? "" }

    /// Name eines Elements, wie ihn ein Mensch läse: Aufschrift, Beschreibung, sonst Platzhalter oder Hilfetext.
    private static func name(_ o: [String: CFTypeRef], _ r: Steuern.Rolle, _ e: AXUIElement) -> String {
        for k in [kAXTitleAttribute, kAXDescriptionAttribute] { let t = text(o[k]); if !t.isEmpty { return t } }
        if r == .text { return text(o[kAXValueAttribute]) }
        if r != .link, r != .zeile, r != .bild, let t = element(lies(e, kAXTitleUIElementAttribute)) {
            let s = text(lies(t, kAXValueAttribute)), q = s.isEmpty ? text(lies(t, kAXTitleAttribute)) : s
            if !q.isEmpty { return q }
        }
        for k in ["AXPlaceholderValue", kAXHelpAttribute] { let t = text(o[k]); if !t.isEmpty { return t } }
        return ""
    }
    private static func teil(_ e: AXUIElement, _ o: [String: CFTypeRef]) -> Steuern.Teil? {
        guard let r = Steuern.rolle(text(o[kAXRoleAttribute]), text(o[kAXSubroleAttribute])) else { return nil }
        let v = o[kAXValueAttribute], wert: String
        switch r {
        case .kennwort, .text: wert = ""
        case .kaestchen, .schalter, .wahl: wert = (v as? NSNumber).map { $0.intValue == 1 ? "an" : $0.intValue == 0 ? "aus" : "teils" } ?? ""
        case .regler: wert = (v as? NSNumber).map { String(format: "%g", $0.doubleValue) } ?? ""
        default: wert = text(v)
        }
        return Steuern.Teil(r, name(o, r, e), wert: wert, rahmen: rahmen(o) ?? .zero, aus: (o[kAXEnabledAttribute] as? Bool) == false, fokus: (o[kAXFocusedAttribute] as? Bool) == true)
    }

    /// Der sichtbare Text eines Felds und wo er im ganzen beginnt.
    private static func sichtbar(_ e: AXUIElement) -> (text: String, ab: Int)? {
        var r = CFRange()
        if let w = lies(e, kAXVisibleCharacterRangeAttribute), CFGetTypeID(w) == AXValueGetTypeID(), AXValueGetValue(w as! AXValue, .cfRange, &r), r.length > 0, let b = AXValueCreate(.cfRange, &r) {
            var aus: CFTypeRef?
            if AXUIElementCopyParameterizedAttributeValue(e, kAXStringForRangeParameterizedAttribute as CFString, b, &aus) == .success, let s = aus as? String { return (s, r.location) }
        }
        return (lies(e, kAXValueAttribute) as? String).map { ($0, 0) }
    }
    /// `nil`: unbedenklich. Falsch: das ganze Element. Wahr: nur die Stellen im Text.
    private static func heikel(_ e: AXUIElement, _ o: [String: CFTypeRef], _ t: Steuern.Teil?) -> Bool? {
        if t?.geheim == true { return false }
        let r = text(o[kAXRoleAttribute])
        guard ["AXTextArea", "AXTextField", "AXComboBox", "AXStaticText"].contains(r) else { return t?.verdeckt == true ? false : nil }
        let w = text(o[kAXValueAttribute])
        if Geheimtext.drin(w) { return true }
        // Ein Terminal hält viel mehr Text bereit, als zu sehen ist. Dort zählt das Sichtbare.
        if w.utf16.count > Geheimtext.hoechstens, let s = sichtbar(e), Geheimtext.drin(s.text) { return true }
        return t?.verdeckt == true ? false : nil
    }
    /// Die Flächen der geheimen Stellen in einem Text. `nil`, wenn das Programm sie nicht nennt: Dann wird das ganze Element schwarz.
    private static func textstellen(_ e: AXUIElement) -> [CGRect]? {
        guard let s = sichtbar(e) else { return nil }
        var aus: [CGRect] = []
        for n in Geheimtext.stellen(s.text) {
            var b = CFRange(location: s.ab + n.location, length: n.length), w: CFTypeRef?, r = CGRect.zero
            guard let a = AXValueCreate(.cfRange, &b), AXUIElementCopyParameterizedAttributeValue(e, kAXBoundsForRangeParameterizedAttribute as CFString, a, &w) == .success, let w, CFGetTypeID(w) == AXValueGetTypeID(), AXValueGetValue(w as! AXValue, .cgRect, &r), !r.isEmpty else { return nil }
            aus.append(r)
        }
        return aus
    }
    /// Wo das Geheime in diesem Augenblick liegt, gezählt von oben links.
    static func flecken(_ l: [Versteck]) -> [CGRect] {
        l.flatMap { v -> [CGRect] in
            let r = rahmen(Stueck(teil: Steuern.Teil(.text, ""), e: v.e, sicht: v.sicht))
            guard r.width > 0, r.height > 0 else { return [] }
            guard v.stellen, let s = textstellen(v.e) else { return [r] }
            return s.map { $0.intersection(r) }.filter { !$0.isNull && !$0.isEmpty }
        }
    }

    /// - Parameters:
    ///   - hoechstens: Sekunden, nach denen er aufhört
    ///   - alle: jedes Fenster des Programms, nicht nur das vordere
    static func lies(_ pid: pid_t, _ schirm: CGRect, hoechstens: Double = 1.8, alle: Bool = false) -> Fund {
        let app = programm(pid), bis = Date().addingTimeInterval(hoechstens)
        var f = Fund(), roh: [Stueck] = [], schlange: [(e: AXUIElement, sicht: CGRect, zeile: Int?, zu: Int)] = [], i = 0
        var dialoge: [(titel: String, texte: [String], knoepfe: [String], sicher: Bool)] = []
        let fenster = element(lies(app, kAXFocusedWindowAttribute)) ?? element(lies(app, kAXMainWindowAttribute)) ?? (lies(app, kAXWindowsAttribute) as? [AXUIElement])?.first
        // Offene Menüs zuerst: Sie liegen über allem.
        for k in (lies(app, kAXChildrenAttribute) as? [AXUIElement]) ?? [] where text(lies(k, kAXRoleAttribute)) == "AXMenu" { schlange.append((k, schirm, nil, -1)) }
        if let fenster {
            f.titel = text(lies(fenster, kAXTitleAttribute))
            schlange.append((fenster, schirm, nil, -1))
            if alle { for w in (lies(app, kAXWindowsAttribute) as? [AXUIElement]) ?? [] where !CFEqual(w, fenster) && (lies(w, kAXMinimizedAttribute) as? Bool) != true { schlange.append((w, schirm, nil, -1)) } }
        }
        if let m = element(lies(app, kAXMenuBarAttribute)) { schlange.append((m, schirm, nil, -1)) }
        while i < schlange.count, i < 3500, i % 24 != 0 || Date() < bis {
            let (e, sicht, zeile, vater) = schlange[i]
            i += 1
            let o = alles(e), r = text(o[kAXRoleAttribute]), neben = text(o[kAXSubroleAttribute]), flaeche = rahmen(o)
            var innen = sicht, naechste = zeile, zu = vater
            if let g = flaeche, g.width > 0, g.height > 0 {
                let s = g.intersection(sicht)
                if s.isNull || s.isEmpty { continue }
                if ["AXWindow", "AXSheet", "AXScrollArea", "AXWebArea", "AXMenu", "AXPopover"].contains(r) { innen = s }
            }
            if r == "AXWebArea", f.netz == nil { f.netz = e; f.adresse = adresse(e) }
            // Ein Blatt am Fenster oder ein Hinweisfenster will beantwortet werden. Bei einem Dialog einer Webseite entscheidet der Kern am Wortlaut, ob es eine Meldung ist.
            if zu < 0, r == "AXSheet" || ["AXDialog", "AXSystemDialog", "AXApplicationDialog", "AXApplicationAlertDialog"].contains(neben) {
                zu = dialoge.count
                dialoge.append((text(o[kAXTitleAttribute]), [], [], neben != "AXApplicationDialog"))
            }
            let gelesen = teil(e, o)
            if let g = flaeche, !g.isEmpty, let stellen = heikel(e, o, gelesen) { f.geheim.append(Versteck(e: e, sicht: sicht, stellen: stellen)) }
            if var t = gelesen, let g = flaeche {
                let s = g.intersection(sicht)
                if zu >= 0, !t.name.isEmpty { if t.rolle == .text { dialoge[zu].texte.append(t.name) } else if t.rolle == .knopf { dialoge[zu].knoepfe.append(t.name) } }
                if t.rolle == .text, let z = zeile, roh[z].teil.name.count < 70, !t.name.isEmpty, !roh[z].teil.name.contains(t.name) {
                    // Eine Zeile oder ein Knopf ohne eigene Aufschrift heißt wie der Text darin.
                    roh[z].teil.name = Steuern.kurz(roh[z].teil.name.isEmpty ? t.name : roh[z].teil.name + ", " + t.name)
                    if t.verdeckt { roh[z].teil.verdeckt = true }
                } else if s.width >= 4, s.height >= 4 {
                    t.rahmen = s
                    roh.append(Stueck(teil: t, e: e, sicht: sicht, zu: zu))
                    if t.name.isEmpty, [.zeile, .knopf, .link, .menuepunkt, .reiter].contains(t.rolle) { naechste = roh.count - 1 } else if t.rolle != .text { naechste = nil }
                }
            }
            // Zugeklappte Menüs haben auch Kinder. Die sieht niemand.
            if r == "AXMenuBarItem", (lies(e, kAXSelectedAttribute) as? Bool) != true { continue }
            let kinder: [AXUIElement]
            switch r {
            case "AXTable", "AXOutline": kinder = (lies(e, kAXVisibleRowsAttribute) as? [AXUIElement]) ?? (o[kAXChildrenAttribute] as? [AXUIElement]) ?? []
            case "AXList": kinder = (lies(e, kAXVisibleChildrenAttribute) as? [AXUIElement]) ?? (o[kAXChildrenAttribute] as? [AXUIElement]) ?? []
            default: kinder = (o[kAXChildrenAttribute] as? [AXUIElement]) ?? []
            }
            for k in kinder.prefix(600) { schlange.append((k, innen, naechste, zu)) }
        }
        f.ganz = i >= schlange.count
        // Zuerst zählt, was das System selbst einen Dialog nennt. Mit vielen Feldern ist es ein Formular, dann entscheidet der Wortlaut.
        for sicher in [true, false] where f.dialog == nil {
            for (n, d) in dialoge.enumerated() where d.sicher == sicher && f.dialog == nil {
                guard let x = Dialog(titel: d.titel, texte: d.texte, knoepfe: d.knoepfe, sicher: sicher && d.knoepfe.count <= 5 && d.texte.count <= 12) else { continue }
                f.dialog = x
                for q in roh.indices where roh[q].zu == n { roh[q].teil.dialog = true }
            }
        }
        // Geordnet wird im Kern. Der Rahmen verrät danach, welches Element zu welcher Nummer gehört.
        f.teile = Steuern.ordne(roh.map(\.teil)).compactMap { t in
            roh.first { $0.teil.rolle == t.rolle && $0.teil.name == t.name && $0.teil.rahmen == t.rahmen }.map { Stueck(teil: t, e: $0.e, sicht: $0.sicht, zu: $0.zu) }
        }
        return f
    }

    /// Browser und Programmen auf Webgrundlage muss man sagen, dass jemand mitlesen will. Wahr, wenn es etwas zu warten gibt.
    @discardableResult
    static func oeffne(_ pid: pid_t, _ an: Bool) -> Bool {
        let e = programm(pid), w = (an ? kCFBooleanTrue : kCFBooleanFalse)!, k = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier ?? ""
        let a = AXUIElementSetAttributeValue(e, "AXManualAccessibility" as CFString, w) == .success
        guard Steuern.istChromium(k) else { return a }
        return AXUIElementSetAttributeValue(e, "AXEnhancedUserInterface" as CFString, w) == .success || a
    }

    static func adresse(_ netz: AXUIElement?) -> String { netz.flatMap { lies($0, "AXURL") as? URL }?.absoluteString ?? "" }

    private static func aktiv(_ pid: pid_t) -> AXUIElement? { element(lies(programm(pid), kAXFocusedUIElementAttribute)) }
    static func fokus(_ pid: pid_t) -> Steuern.Teil? {
        guard let e = aktiv(pid) else { return nil }
        let o = alles(e)
        if let t = teil(e, o) { return t }
        // Ein beschreibbarer Bereich einer Webseite ist oft nur eine Gruppe.
        return schreibbar(e) ? Steuern.Teil(.textfeld, text(o[kAXDescriptionAttribute])) : nil
    }
    private static func schreibbar(_ e: AXUIElement) -> Bool {
        var ja = DarwinBoolean(false)
        return lies(e, kAXSelectedTextRangeAttribute) != nil && AXUIElementIsAttributeSettable(e, kAXValueAttribute as CFString, &ja) == .success && ja.boolValue
    }
    /// Landet Getipptes in einem Textfeld? `nil`, wenn das Programm nicht sagt, was aktiv ist.
    static func nimmtText(_ pid: pid_t) -> Bool? {
        guard let e = aktiv(pid) else { return nil }
        let r = Steuern.rolle(text(lies(e, kAXRoleAttribute)), text(lies(e, kAXSubroleAttribute)))
        return [.feld, .textfeld, .suchfeld].contains(r) || schreibbar(e)
    }
    /// Die letzten Zeichen vor der Schreibmarke im aktiven Feld. `nil`, wenn das Programm das nicht verrät oder etwas markiert ist.
    static func vorMarke(_ pid: pid_t, _ zahl: Int) -> String? {
        guard let e = aktiv(pid), let w = lies(e, kAXSelectedTextRangeAttribute), CFGetTypeID(w) == AXValueGetTypeID() else { return nil }
        var marke = CFRange()
        guard AXValueGetValue(w as! AXValue, .cfRange, &marke), marke.length == 0, marke.location >= 0 else { return nil }
        let ab = max(0, marke.location - zahl)
        var teil = CFRange(location: ab, length: marke.location - ab), aus: CFTypeRef?
        if let b = AXValueCreate(.cfRange, &teil), AXUIElementCopyParameterizedAttributeValue(e, kAXStringForRangeParameterizedAttribute as CFString, b, &aus) == .success, let s = aus as? String { return s }
        guard let s = lies(e, kAXValueAttribute) as? String, marke.location <= (s as NSString).length else { return nil }
        return (s as NSString).substring(with: NSRange(location: ab, length: marke.location - ab))
    }
    static func standardknopf(_ pid: pid_t) -> String {
        guard let f = element(lies(programm(pid), kAXFocusedWindowAttribute)) else { return "" }
        let blatt = ((lies(f, kAXChildrenAttribute) as? [AXUIElement]) ?? []).first { text(lies($0, kAXRoleAttribute)) == "AXSheet" }
        return element(lies(blatt ?? f, kAXDefaultButtonAttribute)).map { text(lies($0, kAXTitleAttribute)) } ?? ""
    }

    /// Was an dieser Stelle zuoberst liegt, Leo selbst nicht mitgezählt.
    static func unter(_ p: CGPoint) -> (pid: pid_t, teil: Steuern.Teil?)? {
        var e: AXUIElement?, pid: pid_t = 0
        if AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(p.x), Float(p.y), &e) == .success, let e { AXUIElementGetPid(e, &pid) }
        // Webinhalte laufen in einem eigenen Prozess, und das eigene, durchlässige Fenster zählt nicht. Beide Male sagt die Fensterliste, wem die Stelle gehört.
        let k = pid == getpid() ? nil : NSRunningApplication(processIdentifier: pid)?.bundleIdentifier
        if k == nil || k?.hasPrefix("com.apple.WebKit") == true {
            let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
            let w = l.first { f in
                guard let n = f[kCGWindowOwnerPID as String] as? pid_t, n != getpid(), NSRunningApplication(processIdentifier: n) != nil, (f[kCGWindowAlpha as String] as? Double ?? 1) > 0.01,
                      let b = f[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b as CFDictionary) else { return false }
                return r.contains(p)
            }
            guard let n = w?[kCGWindowOwnerPID as String] as? pid_t else { return nil }
            pid = n
            e = nil
            _ = AXUIElementCopyElementAtPosition(programm(n), Float(p.x), Float(p.y), &e)
        }
        // Meist trifft man das Symbol oder den Text im Knopf. Gemeint ist der Knopf.
        var hier = e, bester: Steuern.Teil?
        for _ in 0..<7 {
            guard let q = hier else { break }
            if let t = teil(q, alles(q)) {
                if t.rolle != .text, t.rolle != .bild { bester = Steuern.Teil(t.rolle, t.name.isEmpty ? bester?.name ?? "" : t.name, geheim: t.geheim, aus: t.aus); break }
                if bester == nil || bester?.name.isEmpty == true { bester = t }
            }
            hier = element(lies(q, kAXParentAttribute))
        }
        return (pid, bester)
    }
}

// MARK: Anzeige

/// Rahmen um den Bildschirm und ein Satz, solange Leo ihn bedient. Liegt über allem, nimmt keinen Klick an und kommt auf kein Foto.
@MainActor
private final class Anzeige {
    let schirm: NSRect
    private let f: NSWindow, satz = NSTextField(labelWithString: "L.E.O. bedient den Bildschirm. Esc beendet."), rahmen = CALayer(), glas = NSVisualEffectView(), seit = Date()

    /// - Parameter mitSatz: Steht Leos Leiste schon oben, sagt sie dasselbe besser.
    init(_ s: NSScreen, satz mitSatz: Bool) {
        schirm = s.frame
        f = NSWindow(contentRect: s.frame, styleMask: .borderless, backing: .buffered, defer: false)
        f.isOpaque = false
        f.backgroundColor = .clear
        f.hasShadow = false
        f.level = .screenSaver
        f.ignoresMouseEvents = true
        f.sharingType = .none
        f.isReleasedWhenClosed = false
        f.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        let v = NSView(frame: NSRect(origin: .zero, size: s.frame.size)), blau = NSColor(srgbRed: 0.45, green: 0.82, blue: 1, alpha: 1).cgColor
        v.wantsLayer = true
        rahmen.frame = v.bounds
        rahmen.borderColor = blau
        rahmen.borderWidth = 3
        rahmen.cornerRadius = 11
        rahmen.shadowColor = blau
        rahmen.shadowOpacity = 0.9
        rahmen.shadowRadius = 16
        rahmen.shadowOffset = .zero
        v.layer?.addSublayer(rahmen)
        if !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            let a = CABasicAnimation(keyPath: "opacity")
            (a.fromValue, a.toValue, a.duration, a.autoreverses, a.repeatCount) = (1, 0.55, 1.3, true, .infinity)
            a.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
            rahmen.add(a, forKey: "atem")
        }

        satz.font = .systemFont(ofSize: 13, weight: .medium)
        satz.textColor = NSColor(srgbRed: 0.9, green: 0.96, blue: 1, alpha: 1)
        satz.sizeToFit()
        let g = NSSize(width: ceil(satz.frame.width) + 36, height: 36), oben = s.visibleFrame.maxY - s.frame.minY - 12
        glas.frame = NSRect(x: ((s.frame.width - g.width) / 2).rounded(), y: oben - g.height, width: g.width, height: g.height)
        glas.material = .hudWindow
        glas.blendingMode = .behindWindow
        glas.state = .active
        glas.appearance = NSAppearance(named: .darkAqua)
        glas.wantsLayer = true
        glas.layer?.cornerRadius = g.height / 2
        glas.layer?.masksToBounds = true
        satz.setFrameOrigin(NSPoint(x: 18, y: ((g.height - satz.frame.height) / 2).rounded()))
        glas.addSubview(satz)
        v.addSubview(glas)
        f.contentView = v
        f.alphaValue = 0
        f.setFrame(s.frame, display: true)
        f.orderFrontRegardless()
        glas.alphaValue = mitSatz ? 1 : 0
        Ausweiche.dazu(f, glas)
        NSAnimationContext.runAnimationGroup { $0.duration = 0.16; f.animator().alphaValue = 1 }
    }

    /// Solange der Nutzer selbst dran ist, tritt der Rahmen zurück.
    func ruht(_ r: Bool) {
        NSAnimationContext.runAnimationGroup { $0.duration = 0.2; f.animator().alphaValue = r ? 0.4 : 1 }
        satz.stringValue = r ? "Sie sind dran, ich warte." : "L.E.O. bedient den Bildschirm. Esc beendet."
        satz.alignment = .center
    }
    /// Mindestens eine knappe Sekunde, damit man es auch bei einem einzelnen Klick wahrnimmt.
    func weg(angehalten: Bool) {
        let f = self.f
        if angehalten { f.alphaValue = 1; glas.alphaValue = 1 }
        if angehalten { satz.stringValue = "L.E.O. hat angehalten."; satz.alignment = .center }
        let rest = angehalten ? 1.1 : max(0, 0.9 + seit.timeIntervalSinceNow)
        DispatchQueue.main.asyncAfter(deadline: .now() + rest) {
            NSAnimationContext.runAnimationGroup({ $0.duration = 0.3; f.animator().alphaValue = 0 }, completionHandler: { MainActor.assumeIsolated { f.orderOut(nil) } })
        }
    }
}

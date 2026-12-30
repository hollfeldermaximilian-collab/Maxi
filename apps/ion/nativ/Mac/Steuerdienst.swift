import AppKit
import Carbon.HIToolbox
import IonGeraet
import IonKern
import QuartzCore

/// Bedient auf Befehl den Bildschirm: sehen, klicken, ziehen, scrollen, tippen, Tasten, Programm wechseln. Immer eine Handlung auf einmal.
///
/// Jede Übernahme gilt für einen Auftrag. Solange sie läuft, steht ein leuchtender Rahmen um den Schirm. Bewegt der Nutzer die Maus, klickt, tippt er
/// oder drückt Escape, ist sie im selben Augenblick zu Ende. Was erlaubt ist, entscheidet `Steuern.pruefe` an dem, was wirklich unter dem Zeiger liegt.
@MainActor
final class Steuerdienst {
    private let huelle: Huelle
    private var lauf: Uebernahme?
    private var waechter: Waechter?
    private var anzeige: Anzeige?
    private var uhr: Timer?
    private var beschaeftigt = false
    private var fund = Abtaster.Fund(), blick: Schirmbild?
    /// Eigene Fenster lassen Klicks durch, solange er bedient. So kann er sich selbst nicht bedienen.
    private var durchlaessig: [NSWindow] = []
    private var geoeffnet: Set<pid_t> = []
    private lazy var hand = Hand { [weak self] in try self?.wach() }

    static let fehlt = "Bedienen darf ich andere Programme erst, wenn Sie es erlauben: Systemeinstellungen, Datenschutz & Sicherheit, Bedienungshilfen, dort Ion einschalten."

    init(_ h: Huelle) {
        huelle = h
        h.biete("steuern.stand") { [self] _ in stand() }
        h.biete("steuern.erlauben") { [self] _ in
            // Erst die Bedienungshilfen, dann das Sehen: Zwei Fragen auf einmal beantwortet niemand richtig.
            if !Bedienung.erlaubt {
                Merker.setze("gefragt.bedienung", true)
                Bedienung.frage()
            } else if !CGPreflightScreenCaptureAccess() {
                Merker.setze("gefragt.bildschirm", true)
                CGRequestScreenCaptureAccess()
            }
            return stand()
        }
        h.biete("steuern.sehen") { [self] a in try await einzeln(neu: a["neu"].alsJa == true) { try await self.sehen(a) } }
        h.biete("steuern.tu") { [self] a in try await einzeln { try await self.tu(a) } }
        // Anhalten geht immer, auch ohne Kennung. Mit Kennung trifft es nur die eigene Übernahme und keine, die inzwischen begonnen hat.
        h.biete("steuern.ende") { [self] a in
            if let s = a.feld("sitzung"), let l = lauf, l.id != s { return [:] }
            beende("fertig")
            return [:]
        }
    }

    private func stand() -> Wert {
        let b = Bedienung.erlaubt, s = CGPreflightScreenCaptureAccess()
        return .aus(["bedienung": .ja(b), "bildschirm": .ja(s), "laeuft": .ja(lauf?.laeuft(Date()) == true), "fehlt": !b ? .text(Self.fehlt) : !s ? .text(Bildschirm.fehlt) : nil])
    }
    private func einzeln(neu: Bool = false, _ f: () async throws -> Wert) async throws -> Wert {
        // Ein neuer Auftrag löst den alten ab. Dessen angefangener Schritt bricht erst ab, dann geht es los.
        if neu, beschaeftigt {
            beende("neu")
            for _ in 0..<250 where beschaeftigt { try await Task.sleep(for: .milliseconds(20)) }
        }
        guard !beschaeftigt else { throw IonFehler.fehler("Einen Schritt nach dem anderen.") }
        beschaeftigt = true
        defer { beschaeftigt = false }
        return try await f()
    }

    // MARK: Anfang und Ende

    /// Vor jedem einzelnen Tastendruck und jeder Bewegung gefragt.
    private func wach() throws {
        guard let l = lauf, l.laeuft(Date()), waechter?.ruhig == true else { throw IonFehler("abgebrochen", "Ich habe angehalten.") }
    }

    private func beginne() async throws {
        beende("neu")
        // Kann er nicht merken, dass jemand eingreift, fängt er nicht an.
        guard let w = Waechter({ [weak self] esc in DispatchQueue.main.async { [weak self] in MainActor.assumeIsolated { self?.eingegriffen(esc) } } }) else { throw IonFehler.fehler("Ich könnte nicht merken, wenn Sie selbst eingreifen. Deshalb fange ich nicht an.") }
        waechter = w
        lauf = Uebernahme(UUID().uuidString, Date())
        for f in NSApp.windows where f.isVisible && !f.ignoresMouseEvents {
            f.ignoresMouseEvents = true
            durchlaessig.append(f)
        }
        stelleUhr()
        do { try await nachVorn() } catch { beende("fehler"); throw error }
    }
    /// Niemand mehr da? Dann steht der Rahmen nicht ewig.
    private func stelleUhr() {
        uhr = Timer.scheduledTimer(withTimeInterval: 4, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { if let self, let l = self.lauf, !l.laeuft(Date()) { self.beende("still") } }
        }
    }
    private func eingegriffen(_ esc: Bool) {
        guard lauf != nil else { return }
        lauf?.halt("nutzer")
        beende("nutzer")
        huelle.melde("steuern.halt", ["grund": esc ? "esc" : "nutzer"])
    }
    private func beende(_ grund: String) {
        lauf?.halt(grund)
        waechter?.schluss()
        waechter = nil
        uhr?.invalidate()
        uhr = nil
        anzeige?.weg(angehalten: grund == "nutzer")
        anzeige = nil
        for f in durchlaessig { f.ignoresMouseEvents = false }
        durchlaessig = []
        for p in geoeffnet { Abtaster.oeffne(p, false) }
        geoeffnet = []
        fund = Abtaster.Fund()
        blick = nil
    }

    /// Liegt Ion selbst vorn, holt er das Programm dahinter zurück. Sonst landete Getipptes in der eigenen Seite.
    @discardableResult
    private func nachVorn() async throws -> NSRunningApplication {
        guard let p = Vordergrund.eins.programm else { throw IonFehler.nichtDa("Es ist gerade kein Programm offen, das ich bedienen könnte.") }
        guard NSWorkspace.shared.frontmostApplication == .current else { return p }
        guard let ort = p.bundleURL else { throw IonFehler.nichtDa("Dieses Programm lässt sich nicht nach vorn holen.") }
        let k = NSWorkspace.OpenConfiguration()
        k.activates = true
        _ = try await NSWorkspace.shared.openApplication(at: ort, configuration: k)
        for _ in 0..<30 where NSWorkspace.shared.frontmostApplication == .current { try await Task.sleep(for: .milliseconds(50)) }
        guard NSWorkspace.shared.frontmostApplication != .current else { throw IonFehler.fehler("\(p.localizedName ?? "Das Programm") kam nicht nach vorn.") }
        return p
    }

    // MARK: Sehen

    private func sehen(_ a: Wert) async throws -> Wert {
        let mitBild = a["bild"].alsJa ?? true
        guard Bedienung.erlaubt else { throw IonFehler.nichtErlaubt(Self.fehlt) }
        guard !mitBild || CGPreflightScreenCaptureAccess() else { throw IonFehler.nichtErlaubt(Bildschirm.fehlt) }
        if a["neu"].alsJa == true { try await beginne() } else {
            guard lauf != nil else { throw IonFehler("abgebrochen", "Die Übernahme ist beendet.") }
            try lauf?.weiter(a.feld("sitzung"), Date(), tut: false)
        }
        try wach()
        let p = try await nachVorn(), kennung = p.bundleIdentifier ?? "", name = p.localizedName ?? "", pid = p.processIdentifier
        let s = Bildschirm.schirm(pid)
        if anzeige == nil || anzeige?.schirm != s?.frame { anzeige?.weg(angehalten: false); anzeige = s.map { Anzeige($0) } }
        let kopf: [(String, Wert)] = [("sitzung", .text(lauf?.id ?? "")), ("programm", .text(name))]
        func gesperrt(_ satz: String) -> Wert { .objekt(Dictionary(kopf + [("gesperrt", .text(satz))], uniquingKeysWith: { $1 })) }
        // Was gesperrt ist, sieht er sich gar nicht erst an.
        if let satz = Steuern.gesperrt(kennung: kennung, programm: name) { return gesperrt(satz) }

        if geoeffnet.insert(pid).inserted, Abtaster.oeffne(pid, true) { try await Task.sleep(for: .milliseconds(450)) }
        let nummer = s?.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID, flaeche = nummer.map(CGDisplayBounds) ?? CGDisplayBounds(CGMainDisplayID())
        fund = await Task.detached(priority: .userInitiated) { Abtaster.lies(pid, flaeche) }.value
        try wach()
        if let satz = Steuern.gesperrteSeite(titel: fund.titel, adresse: fund.adresse) { return gesperrt(satz) }

        var w: Wert = .objekt(Dictionary(kopf, uniquingKeysWith: { $1 }))
        var bild = Schirmbild(schirm: flaeche, breite: flaeche.width, hoehe: flaeche.height)
        if mitBild {
            let f = try await Bildschirm.foto(s) { Steuern.unsichtbar(kennung: $0.bundleIdentifier, programm: $0.applicationName) }
            bild = Schirmbild(schirm: f.rahmen, breite: Double(f.bild.width), hoehe: Double(f.bild.height))
            w["bild"] = .text(try Bildschirm.jpeg(f.bild))
        }
        try wach()
        blick = bild
        w["titel"] = .text(Steuern.kurz(fund.titel, 160))
        w["adresse"] = fund.adresse.isEmpty ? .nichts : .text(Steuern.kurz(fund.adresse, 200))
        w["breite"] = .zahl(bild.breite)
        w["hoehe"] = .zahl(bild.hoehe)
        w["elemente"] = .liste(fund.teile.map { $0.teil.alsWert(bild) })
        return w
    }

    // MARK: Tun

    private func tu(_ a: Wert) async throws -> Wert {
        let h = try Steuern.handlung(a)
        guard Bedienung.erlaubt else { throw IonFehler.nichtErlaubt(Self.fehlt) }
        guard lauf != nil else { throw IonFehler("abgebrochen", "Die Übernahme ist beendet.") }
        try lauf?.weiter(a.feld("sitzung"), Date(), tut: true)
        try wach()
        let p = try await nachVorn(), ja = a.feld("ja")

        func pruefe(_ u: [Steuern.Umstand]) throws -> Wert? {
            var frage: String?
            for var x in u {
                x.ja = ja
                switch Steuern.pruefe(h, x) {
                case .nie(let satz): throw IonFehler.nichtErlaubt(satz)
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
            if let satz = Steuern.gesperrt(kennung: "", programm: o["name"].alsText ?? "") { throw IonFehler.nichtErlaubt(satz) }
            for _ in 0..<40 where NSWorkspace.shared.frontmostApplication?.localizedName != o["name"].alsText { try await Task.sleep(for: .milliseconds(50)) }
            try await Task.sleep(for: .milliseconds(600))
        case .klick(let art, let z):
            let s = try stelle(z)
            if let f = try pruefe(try unter(s, p)) { return f }
            try await hand.klick(s.ort, art)
        case .ziehen(let von, let nach):
            let s = try stelle(von), t = try stelle(nach)
            if let f = try pruefe(try unter(s, p) + unter(t, p).map { var u = $0; u.ziel = nil; return u }) { return f }
            try await hand.ziehe(s.ort, t.ort)
        case .scrollen(let r, let menge, let z):
            let s = try z.map(stelle)
            if let f = try pruefe([hier()]) { return f }
            // Gescrollt wird, was unter dem Zeiger liegt. Ohne Ziel ist das die Mitte des vorderen Fensters.
            let ort = s?.ort ?? fensterMitte(p.processIdentifier)
            try await hand.rolle(ort, r, menge)
        case .tippen(let text, let z, let ersetzen):
            if let z {
                let s = try stelle(z), u = try unter(s, p)
                if let f = try pruefe(u) { return f }
                try await hand.klick(s.ort, .einfach)
                try await Task.sleep(for: .milliseconds(160))
            }
            // Erst jetzt zählt, wo der Text wirklich landet.
            guard !IsSecureEventInputEnabled() else { throw IonFehler.nichtErlaubt("Gerade ist ein Kennwortfeld aktiv. Das füllen Sie bitte selbst aus.") }
            let u = hier()
            if let f = try pruefe([u]) { return f }
            guard Abtaster.nimmtText(p.processIdentifier) ?? (z != nil) else { throw IonFehler.nichtDa("Dort ist gerade kein Textfeld aktiv.") }
            if ersetzen { try await hand.taste(Tastendruck(zeichen: "a", [.befehl])) }
            try await hand.tippe(Steuern.tippbar(text, u))
        case .taste(let k):
            guard !IsSecureEventInputEnabled() || k.nummer == Tastendruck.esc || k.nummer == Tastendruck.tab else { throw IonFehler.nichtErlaubt("Gerade ist ein Kennwortfeld aktiv. Das machen Sie bitte selbst.") }
            if let f = try pruefe([hier()]) { return f }
            try await hand.taste(k)
        }
        try await Task.sleep(for: .milliseconds(320))
        try wach()
        let v = Vordergrund.eins.programm
        return ["stand": "getan", "programm": .text(v?.localizedName ?? ""), "titel": .text(Steuern.kurz(v.flatMap { Bedienung.fenstertitel($0.processIdentifier) } ?? "", 160))]
    }

    private struct Stelle { var ort: CGPoint, teil: Steuern.Teil? = nil }
    /// Wo die Handlung hingeht. Ein Element wird noch einmal ausgemessen, denn seit dem Foto kann es gewandert sein.
    private func stelle(_ z: Steuern.Ziel) throws -> Stelle {
        guard let b = blick else { throw IonFehler.fehler("Ich muss erst hinsehen.") }
        switch z {
        case .punkt(let x, let y):
            guard let o = b.punkt(x, y) else { throw IonFehler.fehler("Diese Stelle liegt nicht auf dem Bildschirm.") }
            return Stelle(ort: o)
        case .nr(let n):
            guard let s = fund.teile.first(where: { $0.teil.nr == n }) else { throw IonFehler.nichtDa("Dieses Element gibt es nicht mehr.") }
            guard !s.teil.aus else { throw IonFehler.nichtDa("„\(s.teil.name)“ ist gerade nicht wählbar.") }
            guard let r = Bedienung.rahmen(s.e)?.intersection(s.sicht), r.width >= 2, r.height >= 2 else { throw IonFehler.nichtDa("„\(s.teil.name)“ ist nicht mehr zu sehen.") }
            return Stelle(ort: CGPoint(x: r.midX, y: r.midY), teil: s.teil)
        }
    }

    private func umstand(_ p: NSRunningApplication, ziel: Steuern.Teil?) -> Steuern.Umstand {
        let pid = p.processIdentifier, vorn = pid == Vordergrund.eins.programm?.processIdentifier
        return Steuern.Umstand(kennung: p.bundleIdentifier ?? "", programm: p.localizedName ?? "", titel: Bedienung.fenstertitel(pid) ?? "", adresse: vorn ? Abtaster.adresse(fund.netz) : "", eigenes: pid == getpid(),
                               ziel: ziel, fokus: Abtaster.fokus(pid), standard: Abtaster.standardknopf(pid))
    }
    /// Was wirklich unter der Stelle liegt, dazu das Element, das gemeint war. Beide müssen erlaubt sein.
    private func unter(_ s: Stelle, _ vorn: NSRunningApplication) throws -> [Steuern.Umstand] {
        guard let t = Abtaster.unter(s.ort) else { return [umstand(vorn, ziel: s.teil)] }
        let p = NSRunningApplication(processIdentifier: t.pid) ?? vorn
        var l = [umstand(p, ziel: t.teil)]
        if let g = s.teil {
            guard p.processIdentifier == vorn.processIdentifier || t.teil?.name == g.name else { throw IonFehler.nichtDa("„\(g.name)“ ist gerade verdeckt.") }
            l.append(umstand(vorn, ziel: g))
        }
        return l
    }
    private func fensterMitte(_ pid: pid_t) -> CGPoint {
        let e = Bedienung.programm(pid), f = Bedienung.teil(e, kAXFocusedWindowAttribute) ?? Bedienung.teil(e, kAXMainWindowAttribute), b = blick?.schirm ?? CGDisplayBounds(CGMainDisplayID())
        let r = f.flatMap(Bedienung.rahmen)?.intersection(b) ?? b
        return r.isEmpty ? CGPoint(x: b.midX, y: b.midY) : CGPoint(x: r.midX, y: r.midY)
    }
}

// MARK: Maus und Tastatur

/// Bewegt Maus und Tasten wie eine Hand. Vor jeder Bewegung fragt sie, ob es noch weitergehen darf.
@MainActor
final class Hand {
    private let quelle = CGEventSource(stateID: .privateState), weiter: () throws -> Void
    init(_ weiter: @escaping () throws -> Void) {
        self.weiter = weiter
        // Sonst überhörte das System den Nutzer für einen Augenblick nach jedem künstlichen Klick.
        quelle?.localEventsSuppressionInterval = 0
    }

    private func schick(_ e: CGEvent?) throws {
        guard let e else { throw IonFehler.fehler("Das System nimmt gerade keine Eingaben an.") }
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

    /// Der Zeiger gleitet, damit man sieht, wohin er will.
    private func gleite(_ nach: CGPoint, _ art: CGEventType = .mouseMoved) async throws {
        let von = CGEvent(source: nil)?.location ?? nach, weit = hypot(nach.x - von.x, nach.y - von.y), n = weit < 4 ? 1 : NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 2 : min(18, max(6, Int(weit / 60)))
        for i in 1...n {
            let t = Double(i) / Double(n), w = t * t * (3 - 2 * t)
            try maus(art, CGPoint(x: von.x + (nach.x - von.x) * w, y: von.y + (nach.y - von.y) * w))
            try await ruhe(11)
        }
    }
    func klick(_ p: CGPoint, _ art: Steuern.Klick) async throws {
        try await gleite(p)
        try await ruhe(50)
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
        try await gleite(von)
        try await ruhe(80)
        try maus(.leftMouseDown, von)
        do {
            try await ruhe(120)
            try await gleite(nach, .leftMouseDragged)
            try await ruhe(120)
        } catch { los(.leftMouseUp, CGEvent(source: nil)?.location ?? von, .left, 1); throw error }
        los(.leftMouseUp, nach, .left, 1)
    }
    func rolle(_ p: CGPoint, _ r: Steuern.Richtung, _ menge: Int) async throws {
        try await gleite(p)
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
            guard let k = Self.nummer(c) else { throw IonFehler.nichtDa("Diese Taste gibt es auf dieser Tastatur nicht.") }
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
        for c in text {
            if c == "\n" { try await taste(Tastendruck(nummer: Tastendruck.eingabe)); continue }
            if c == "\t" { try await taste(Tastendruck(nummer: Tastendruck.tab)); continue }
            let u = Array(String(c).utf16)
            for unten in [true, false] {
                let e = CGEvent(keyboardEventSource: quelle, virtualKey: 0, keyDown: unten)
                e?.flags = []
                e?.keyboardSetUnicodeString(stringLength: u.count, unicodeString: u)
                try schick(e)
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

/// Merkt sofort, wenn der Nutzer selbst Maus oder Tastatur benutzt. Läuft auf einem eigenen Faden, damit er auch dann aufpasst, wenn Ion gerade rechnet.
final class Waechter: @unchecked Sendable {
    /// So sind Ions eigene Bewegungen gekennzeichnet.
    static let marke: Int64 = 0x494F_4E21
    private let schloss = NSLock(), melde: @Sendable (Bool) -> Void
    private var eingriff = Eingriff(ProcessInfo.processInfo.systemUptime), aus = false
    private var hahn: CFMachPort?

    var ruhig: Bool { schloss.withLock { !aus } }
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
            while ruhig { CFRunLoopRunInMode(.defaultMode, 0.25, false) }
            if let hahn { CGEvent.tapEnable(tap: hahn, enable: false); CFMachPortInvalidate(hahn) }
        }
        t.name = "Ion Wächter"
        t.qualityOfService = .userInteractive
        t.start()
    }

    private func sieh(_ art: CGEventType, _ e: CGEvent) -> Unmanaged<CGEvent>? {
        let durch = Unmanaged.passUnretained(e)
        if art == .tapDisabledByTimeout || art == .tapDisabledByUserInput {
            if ruhig, let hahn { CGEvent.tapEnable(tap: hahn, enable: true) }
            return durch
        }
        if e.getIntegerValueField(.eventSourceUserData) == Self.marke { return durch }
        // Der Nachlauf einer Wischbewegung ist kein neuer Eingriff.
        if art == .scrollWheel, e.getIntegerValueField(.scrollWheelEventMomentumPhase) != 0 { return durch }
        let jetzt = ProcessInfo.processInfo.systemUptime, esc = art == .keyDown && e.getIntegerValueField(.keyboardEventKeycode) == Int64(Tastendruck.esc)
        let bewegt = art == .mouseMoved || art == .leftMouseDragged || art == .rightMouseDragged
        let greift = schloss.withLock { () -> Bool in
            guard !aus else { return false }
            aus = bewegt ? eingriff.maus(e.getDoubleValueField(.mouseEventDeltaX), e.getDoubleValueField(.mouseEventDeltaY), jetzt) : eingriff.taste(esc: esc, jetzt)
            return aus
        }
        guard greift else { return durch }
        melde(esc)
        // Escape galt Ion und nicht dem Programm darunter.
        return esc ? nil : durch
    }
}

// MARK: Ablesen

/// Liest ein Fenster über die Bedienungshilfen ab: was dort steht und was man anfassen kann. Mit Zeitgrenze, denn manche Seite hat zehntausend Teile.
enum Abtaster {
    struct Stueck { var teil: Steuern.Teil, e: AXUIElement, sicht: CGRect }
    struct Fund: @unchecked Sendable { var titel = "", adresse = "", teile: [Stueck] = [], netz: AXUIElement? }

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

    static func lies(_ pid: pid_t, _ schirm: CGRect) -> Fund {
        let app = programm(pid), bis = Date().addingTimeInterval(1.8)
        var f = Fund(), roh: [Stueck] = [], schlange: [(e: AXUIElement, sicht: CGRect, zeile: Int?)] = [], i = 0
        let fenster = element(lies(app, kAXFocusedWindowAttribute)) ?? element(lies(app, kAXMainWindowAttribute)) ?? (lies(app, kAXWindowsAttribute) as? [AXUIElement])?.first
        // Offene Menüs zuerst: Sie liegen über allem.
        for k in (lies(app, kAXChildrenAttribute) as? [AXUIElement]) ?? [] where text(lies(k, kAXRoleAttribute)) == "AXMenu" { schlange.append((k, schirm, nil)) }
        if let fenster {
            f.titel = text(lies(fenster, kAXTitleAttribute))
            schlange.append((fenster, schirm, nil))
        }
        if let m = element(lies(app, kAXMenuBarAttribute)) { schlange.append((m, schirm, nil)) }
        while i < schlange.count, i < 3500, i % 24 != 0 || Date() < bis {
            let (e, sicht, zeile) = schlange[i]
            i += 1
            let o = alles(e), r = text(o[kAXRoleAttribute]), flaeche = rahmen(o)
            var innen = sicht, naechste = zeile
            if let g = flaeche, g.width > 0, g.height > 0 {
                let s = g.intersection(sicht)
                if s.isNull || s.isEmpty { continue }
                if ["AXWindow", "AXSheet", "AXScrollArea", "AXWebArea", "AXMenu", "AXPopover"].contains(r) { innen = s }
            }
            if r == "AXWebArea", f.netz == nil { f.netz = e; f.adresse = adresse(e) }
            if var t = teil(e, o), let g = flaeche {
                let s = g.intersection(sicht)
                if t.rolle == .text, let z = zeile, roh[z].teil.name.count < 70, !t.name.isEmpty, !roh[z].teil.name.contains(t.name) {
                    // Eine Zeile oder ein Knopf ohne eigene Aufschrift heißt wie der Text darin.
                    roh[z].teil.name = Steuern.kurz(roh[z].teil.name.isEmpty ? t.name : roh[z].teil.name + ", " + t.name)
                } else if s.width >= 4, s.height >= 4 {
                    t.rahmen = s
                    roh.append(Stueck(teil: t, e: e, sicht: sicht))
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
            for k in kinder.prefix(600) { schlange.append((k, innen, naechste)) }
        }
        // Geordnet wird im Kern. Der Rahmen verrät danach, welches Element zu welcher Nummer gehört.
        f.teile = Steuern.ordne(roh.map(\.teil)).compactMap { t in
            roh.first { $0.teil.rolle == t.rolle && $0.teil.name == t.name && $0.teil.rahmen == t.rahmen }.map { Stueck(teil: t, e: $0.e, sicht: $0.sicht) }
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
    static func standardknopf(_ pid: pid_t) -> String {
        guard let f = element(lies(programm(pid), kAXFocusedWindowAttribute)) else { return "" }
        let blatt = ((lies(f, kAXChildrenAttribute) as? [AXUIElement]) ?? []).first { text(lies($0, kAXRoleAttribute)) == "AXSheet" }
        return element(lies(blatt ?? f, kAXDefaultButtonAttribute)).map { text(lies($0, kAXTitleAttribute)) } ?? ""
    }

    /// Was an dieser Stelle zuoberst liegt, Ion selbst nicht mitgezählt.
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

/// Rahmen um den Bildschirm und ein Satz, solange Ion ihn bedient. Liegt über allem, nimmt keinen Klick an und kommt auf kein Foto.
@MainActor
private final class Anzeige {
    let schirm: NSRect
    private let f: NSWindow, satz = NSTextField(labelWithString: "ION bedient den Bildschirm. Esc hält an."), rahmen = CALayer(), seit = Date()

    init(_ s: NSScreen) {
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
        let glas = NSVisualEffectView(frame: NSRect(x: ((s.frame.width - g.width) / 2).rounded(), y: oben - g.height, width: g.width, height: g.height))
        glas.material = .hudWindow
        glas.blendingMode = .behindWindow
        glas.state = .active
        glas.appearance = NSAppearance(named: .darkAqua)
        glas.wantsLayer = true
        glas.layer?.cornerRadius = g.height / 2
        glas.layer?.masksToBounds = true
        glas.layer?.borderWidth = 1
        glas.layer?.borderColor = NSColor(srgbRed: 0.6, green: 0.88, blue: 1, alpha: 0.35).cgColor
        satz.setFrameOrigin(NSPoint(x: 18, y: ((g.height - satz.frame.height) / 2).rounded()))
        glas.addSubview(satz)
        v.addSubview(glas)
        f.contentView = v
        f.alphaValue = 0
        f.setFrame(s.frame, display: true)
        f.orderFrontRegardless()
        NSAnimationContext.runAnimationGroup { $0.duration = 0.16; f.animator().alphaValue = 1 }
    }

    /// Mindestens eine knappe Sekunde, damit man es auch bei einem einzelnen Klick wahrnimmt.
    func weg(angehalten: Bool) {
        let f = self.f
        if angehalten { satz.stringValue = "ION hat angehalten."; satz.alignment = .center }
        let rest = angehalten ? 1.1 : max(0, 0.9 + seit.timeIntervalSinceNow)
        DispatchQueue.main.asyncAfter(deadline: .now() + rest) {
            NSAnimationContext.runAnimationGroup({ $0.duration = 0.3; f.animator().alphaValue = 0 }, completionHandler: { MainActor.assumeIsolated { f.orderOut(nil) } })
        }
    }
}

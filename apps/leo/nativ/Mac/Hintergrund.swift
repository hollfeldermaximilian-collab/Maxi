import AppKit
import LeoGeraet
import LeoKern

/// Der lebendige Hintergrund: auf jedem Bildschirm ein Fenster mit der Seite und eigenem Motiv, über dem Bild des Nutzers und unter den Symbolen und Widgets. Er läuft nur auf ausdrücklichen Wunsch. Ohne ihn gibt es hier kein Fenster, keine Uhr und keine Messung, und der Schreibtisch bleibt, wie er ist; geht er aus oder endet Leo, ist alles wie vorher.
/// Klicks gehen an den Finder wie immer. Nur über den Knöpfen der Musik liegt je ein kleines Fenster, das sie annimmt.
@MainActor
final class Hintergrund {
    /// Bis zum 02.01.2027 war er von selbst an und hieß in den Einstellungen nur „hintergrund“. Was dort noch steht, zählt nicht: An ist er erst, wenn es jemand in dieser Fassung gesagt hat.
    static let merker = "hintergrund.gewollt"
    /// Was ein Knopf auf dem Hintergrund auslösen darf, mehr nicht.
    private static let erlaubt: Set<String> = ["pause", "weiter", "naechstes", "vorheriges", "stelle"]
    private let huelle: Huelle, zusatz: String
    private(set) var tafeln: [Wandtafel] = []
    private var plan: [Wandplatz] = []
    private var letzte = Verpasst(), bedarf = Bedarf(), beiBedarf: (Bedarf) -> Void = { _ in }
    private var uhr: Timer?, bald: Task<Void, Never>?, suche: Task<Void, Never>?
    private var gesperrt = false, dunkel = false, fremd = false, strom: (zeit: Date, akku: Bool)?
    private var symbolZeit = Date.distantPast, liegt = Ausweichlage()
    /// Macht darunter dunkel, damit die Menüleiste dazu passt. Erst wenn er steht, sonst wird es kurz ohne ihn schwarz.
    private let tisch = Tischbild()
    private var tischOffen = false
    private var gesehen: [Wandplatz] = []
    private var beobachter: [(NotificationCenter, NSObjectProtocol)] = []
    /// So hoch liegen die Fenster neben dem Startbild, solange es läuft.
    private var gehoben: NSWindow.Level?

    /// - Parameter zusatz: weiteres Skript vor der Seite, für den Selbsttest
    init(_ h: Huelle, zusatz: String = "") {
        (huelle, self.zusatz) = (h, zusatz)
        h.biete("hintergrund") { [self] _ in stand() }
        h.biete("hintergrund.stand") { [self] _ in stand() }
        h.biete("hintergrund.setze") { [self] a in try await stelle(a["an"].alsJa ?? true); return stand() }
        h.biete("hintergrund.sag") { [self] a in sag(a); return [:] }
    }

    /// Vom Nutzer ausdrücklich gewünscht. Vorgabe: nein.
    static var an: Bool { Merker.text(merker) == "an" }
    private var grund: String? { tafeln.isEmpty || tafeln.contains(where: \.zuSehen) ? nil : tafeln.allSatisfy(\.scheitert) ? "Die Seite für den Hintergrund lädt nicht." : nil }
    func stand() -> Wert {
        let p = plan.isEmpty ? Wand.ordne(Self.schirme()) : plan
        return .aus(["an": .ja(Self.an), "zeigt": .zahl(Double(tafeln.filter(\.zuSehen).count)), "grund": grund.map { .text($0) }, "schirme": .liste(p.map(\.stand))])
    }

    /// Was auf dem Hintergrund steht, kommt von hier: die Werte des Rechners und die Musik. Beide arbeiten nur, solange es jemand sieht.
    func verbinde(_ rechner: Rechnerdienst, _ musik: Musikdienst) {
        rechner.beiStand = { [weak self] in self?.sag($0) }
        musik.beiWand = { [weak self] in self?.sag($0) }
        beiBedarf = { b in rechner.stelle(b.rechner); musik.stelle(b.musik) }
        beiBedarf(bedarf)
    }
    private func sag(_ d: Wert) { letzte.merke(d); for t in tafeln { t.sag(d) } }

    // MARK: An und aus

    /// Beim Start der App, ohne auf etwas zu warten.
    func beginne() {
        // Ist er aus, bleibt nur eines zu tun: zurücklegen, was nach einem Absturz noch vertauscht ist.
        guard Self.an else { return tisch.stelleZurueck() }
        guard uhr == nil else { return }
        tischOffen = true
        hoere()
        let t = Timer(timeInterval: 1, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.sieh() } }
        t.tolerance = 0.25
        RunLoop.main.add(t, forMode: .common)
        uhr = t
        richte()
    }
    /// Schaltet um und sagt es, wenn der Hintergrund nicht erscheint.
    func stelle(_ an: Bool) async throws {
        Merker.setze(Self.merker, an ? "an" : "aus")
        guard an else { return beende() }
        beginne()
        let bis = Date() + 20
        while !tafeln.isEmpty, !tafeln.contains(where: \.zuSehen) {
            guard Date() < bis, uhr != nil else { throw LeoFehler.fehler(grund ?? "Der Hintergrund braucht ungewöhnlich lange. Er erscheint, sobald seine Seite geladen ist.") }
            try await Task.sleep(for: .milliseconds(100))
        }
    }
    /// Hält an und räumt auf. Der Wunsch des Nutzers bleibt gespeichert.
    func beende() {
        // Zuerst das eigene Bild, dann gehen die Fenster davor weg.
        tisch.stelleZurueck()
        uhr?.invalidate()
        uhr = nil
        bald?.cancel()
        suche?.cancel()
        suche = nil
        for (m, b) in beobachter { m.removeObserver(b) }
        beobachter = []
        leere()
        plan = []
    }
    private func leere() {
        for t in tafeln { t.schliesse() }
        tafeln = []
        (symbolZeit, liegt) = (.distantPast, Ausweichlage())
        melde(Bedarf())
    }
    private func melde(_ b: Bedarf) {
        guard b != bedarf else { return }
        bedarf = b
        beiBedarf(b)
    }

    // MARK: Was der Mac sagt

    private func hoere() {
        func auf(_ m: NotificationCenter, _ n: Notification.Name, _ f: @escaping @MainActor (Hintergrund) -> Void) {
            let b = m.addObserver(forName: n, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { if let self { f(self) } } }
            beobachter.append((m, b))
        }
        let raum = NSWorkspace.shared.notificationCenter, alle = DistributedNotificationCenter.default()
        // Beim An- und Abstecken meldet sich macOS mehrmals. Gebaut wird, wenn Ruhe ist.
        auf(.default, NSApplication.didChangeScreenParametersNotification) { $0.tischOffen = true; $0.richteBald() }
        auf(raum, NSWorkspace.screensDidSleepNotification) { $0.dunkel = true; $0.ruhe() }
        auf(raum, NSWorkspace.screensDidWakeNotification) { $0.dunkel = false; $0.richteBald(); $0.ruhe() }
        auf(raum, NSWorkspace.willSleepNotification) { $0.dunkel = true; $0.ruhe() }
        auf(raum, NSWorkspace.didWakeNotification) { $0.dunkel = false; $0.richteBald(); $0.ruhe() }
        auf(raum, NSWorkspace.sessionDidResignActiveNotification) { $0.fremd = true; $0.ruhe() }
        auf(raum, NSWorkspace.sessionDidBecomeActiveNotification) { $0.fremd = false; $0.ruhe() }
        auf(raum, NSWorkspace.activeSpaceDidChangeNotification) { $0.ruhe() }
        auf(raum, NSWorkspace.didActivateApplicationNotification) { $0.ruhe() }
        auf(alle, Notification.Name("com.apple.screenIsLocked")) { $0.gesperrt = true; $0.ruhe() }
        auf(alle, Notification.Name("com.apple.screenIsUnlocked")) { $0.gesperrt = false; $0.ruhe() }
        auf(.default, Notification.Name.NSProcessInfoPowerStateDidChange) { $0.strom = nil; $0.ruhe() }
    }
    private func richteBald() {
        bald?.cancel()
        bald = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(700))
            if !Task.isCancelled { self?.richte() }
        }
    }

    // MARK: Aufbau

    static func schirme() -> [Bildflaeche] {
        let erster = NSScreen.screens.first
        return NSScreen.screens.map { s in
            Bildflaeche(nummer: (s.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0, ganz: Tisch.fenster(s.frame), frei: Tisch.fenster(s.visibleFrame), haupt: s == erster)
        }
    }
    /// Jede Sekunde: Stimmt noch alles, und wer ist zu sehen? macOS meldet nicht jeden Umbau und gar nicht, wenn ein Fenster ein anderes verdeckt.
    private func sieh() {
        let neu = Wand.ordne(Self.schirme())
        // Im Vollbild fehlt die Menüleiste, beim Wechsel des Space für einen Augenblick auch das Dock. Die Anzeigen rücken deshalb erst, wenn zwei Blicke dasselbe sagen und jemand hinsieht.
        let nurRand = neu.map(\.schirm.ganz) == plan.map(\.schirm.ganz), sieht = tafeln.contains { $0.regel.sichtbar }
        if dunkel || neu == plan || neu != gesehen || nurRand && !sieht { ruhe() } else { richte() }
        gesehen = neu
        for t in tafeln { t.sieh() }
        if tischOffen, sieht, !dunkel, !tafeln.isEmpty, tafeln.allSatisfy({ $0.zuSehen && $0.fenster.alphaValue > 0.98 }) { tischOffen = false; tisch.verdunkle() }
    }
    private func richte() {
        guard uhr != nil else { return }
        // Schläft der Bildschirm, fehlen oft welche, die gleich wieder da sind.
        guard !dunkel else { return }
        plan = Wand.ordne(Self.schirme())
        if tafeln.map(\.platz.frage) != plan.map(\.frage) {
            leere()
            tafeln = plan.map { p in
                let t = Wandtafel(p, zusatz: zusatz, letzte: letzte.alle, musik: { [weak self] in try await self?.musik($0) ?? [:] }, neuerBedarf: { [weak self] in self?.symbolZeit = .distantPast; self?.ruhe() })
                if p.nr > 0, let g = gehoben { t.fenster.level = g }
                return t
            }
        } else { for (t, p) in zip(tafeln, plan) { t.rueck(p) } }
        ruhe()
    }
    /// Ein Knopf auf dem Hintergrund. Er darf nur, was in `erlaubt` steht, und geht denselben Weg wie ein gesprochener Wunsch.
    private func musik(_ a: Wert) async throws -> Wert {
        let was = try a.pflicht("aktion", "was ich tun soll")
        guard Self.erlaubt.contains(was) else { throw LeoFehler.nichtErlaubt("Das geht vom Hintergrund aus nicht.") }
        return try await huelle.tu("musik.tu", .aus(["aktion": .text(was), "wert": a["wert"].alsZahl.map { .zahl($0) }]))
    }

    // MARK: Ruhe

    private func ruhe() {
        guard !tafeln.isEmpty else { return }
        let unsichtbar = gesperrt || dunkel || fremd, jetzt = Date()
        if strom == nil || jetzt.timeIntervalSince(strom!.zeit) > 15 { strom = (jetzt, Systemdienst.akku()?.amNetz == false) }
        let langsam = strom?.akku == true, sparsam = ProcessInfo.processInfo.isLowPowerModeEnabled, davor = unsichtbar ? [] : Self.fenster({ $0 == 0 })
        for t in tafeln {
            // Neben dem Startbild liegt er vorn, da verdeckt ihn nichts.
            let v = gehoben != nil && t.platz.nr > 0 ? Verdeckung.frei : Wand.verdeckt(t.platz.schirm, davor)
            let (ruhe, schlaf) = t.regel.pruefe(v, unsichtbar: unsichtbar, sparsam: sparsam, jetzt)
            t.stelle(ruhe: ruhe, schlaf: schlaf, langsam: langsam)
        }
        let b = tafeln.filter(\.regel.sichtbar).reduce(Bedarf()) { $0.und($1.will) }
        melde(b)
        // Symbole und Widgets wandern selten, darum genügt ein Blick ab und zu. Hat sich etwas geändert, folgt gleich ein zweiter: Erst wenn er dasselbe zeigt, rücken die Anzeigen.
        guard b != Bedarf(), suche == nil, jetzt.timeIntervalSince(symbolZeit) > (liegt.unsicher ? 1.5 : 12) else { return }
        symbolZeit = jetzt
        suche = Task { [weak self] in
            let s = await Self.symbole()
            guard let self, !Task.isCancelled else { return }
            self.suche = nil
            if let neu = self.liegt.sieh(s) { for t in self.tafeln { t.weiche(neu) } }
        }
    }
    /// Die Rahmen aller sichtbaren Fenster auf bestimmten Ebenen, von oben links gezählt. Titel und Inhalt liest das nicht, darum braucht es keine Freigabe.
    /// - Parameter deckkraft: Was durchsichtiger ist, zählt nicht. Ein Fenster verdeckt nur, wenn es deckt; ein Widget ist auch abgeblendet im Weg.
    private static func fenster(_ ebene: (Int) -> Bool, fremde: Bool = false, deckkraft: Double = 0.9) -> [CGRect] {
        let l = CGWindowListCopyWindowInfo(fremde ? [.optionOnScreenOnly] : [.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        return l.compactMap { f -> CGRect? in
            guard let e = f[kCGWindowLayer as String] as? Int, ebene(e), (f[kCGWindowAlpha as String] as? Double ?? 1) > deckkraft, !fremde || f[kCGWindowOwnerPID as String] as? Int32 != ProcessInfo.processInfo.processIdentifier,
                  let r = f[kCGWindowBounds as String] as? NSDictionary else { return nil }
            return CGRect(dictionaryRepresentation: r as CFDictionary)
        }
    }
    /// Wo Widgets und Symbole liegen, damit die Anzeigen ausweichen. Die Symbole kennt nur der Finder; er verrät sie, wenn Leo die Bedienungshilfen schon nutzen darf. Dafür eigens fragen wird er nicht.
    private static func symbole() async -> [CGRect] {
        let unten = Wandfenster.ebene.rawValue, flaechen = schirme()
        let widgets = fenster({ $0 > unten && $0 < 0 }, fremde: true, deckkraft: 0.02).filter { r in flaechen.contains { !Wand.liegt([r], auf: $0).isEmpty } }
        guard Bedienung.erlaubt, let finder = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.finder").first?.processIdentifier else { return widgets }
        let symbole = try? await Abseits.tu { () -> [CGRect] in
            let kinder = (Bedienung.lies(Bedienung.programm(finder), kAXChildrenAttribute) as? [AXUIElement]) ?? []
            var r: [CGRect] = []
            for tisch in kinder where Bedienung.text(tisch, kAXRoleAttribute) == kAXScrollAreaRole {
                for gruppe in (Bedienung.lies(tisch, kAXChildrenAttribute) as? [AXUIElement]) ?? [] {
                    for s in ((Bedienung.lies(gruppe, kAXChildrenAttribute) as? [AXUIElement]) ?? []).prefix(240) { if let q = Bedienung.rahmen(s) { r.append(q) } }
                }
            }
            return r
        }
        return widgets + (symbole ?? []).filter { $0.width < 400 && $0.height < 400 }
    }

    // MARK: Neben dem Startbild

    /// Solange links das Startbild steht, liegen die übrigen Bildschirme unter dessen schwarzen Fenstern und fahren dort mit hoch.
    func hebe(_ e: NSWindow.Level) { gehoben = e; for t in tafeln where t.platz.nr > 0 { t.fenster.level = e; if t.zuSehen { t.fenster.orderFrontRegardless() } } }
    /// Lebt auf diesem Bildschirm schon etwas?
    func zeigt(auf r: NSRect) -> Bool { tafeln.contains { $0.zuSehen && $0.fenster.frame == r } }
    func senke() {
        guard gehoben != nil else { return }
        gehoben = nil
        for t in tafeln { t.fenster.level = Wandfenster.ebene }
        ruhe()
    }
}

/// Ein Fenster ohne Rand auf der Ebene des Schreibtischs: über dem Hintergrundbild, unter den Symbolen. Auf jedem Space dasselbe, für Maus und Tastatur nicht da.
final class Wandfenster: NSWindow {
    static let ebene = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)))
    init(_ r: NSRect) {
        super.init(contentRect: r, styleMask: [.borderless], backing: .buffered, defer: false)
        level = Self.ebene
        collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
        ignoresMouseEvents = true
        isOpaque = true
        backgroundColor = NSColor(srgbRed: 0.016, green: 0.016, blue: 0.02, alpha: 1)
        hasShadow = false
        canHide = false
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
        isExcludedFromWindowsMenu = true
        isRestorable = false
        animationBehavior = .none
        title = "L.E.O. Hintergrund"
        setFrame(r, display: false)
    }
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
    /// Kein Rand des Bildschirms hält es auf.
    override func constrainFrameRect(_ r: NSRect, to s: NSScreen?) -> NSRect { r }
}

/// Der Hintergrund eines Bildschirms. An die App kommt seine Seite nur mit „hintergrund.“ heran; Mikrofon, Kamera und Ton hat sie nicht.
@MainActor
final class Wandtafel {
    private(set) var platz: Wandplatz
    let fenster: Wandfenster, seite: Seite
    var regel = Wandruhe()
    /// Was die Anzeigen auf diesem Bildschirm brauchen.
    private(set) var will = Bedarf()
    private(set) var ruht = false, schlaeft = false, zuSehen = false
    /// Mehrmals geladen und nie etwas gehört.
    var scheitert: Bool { !zuSehen && versuche > 2 }
    private let huelle = Huelle()
    /// Was zuletzt galt, für den Fall, dass die Seite neu lädt, und was sie im Schlaf versäumt hat.
    private var letzte = Verpasst(), verpasst = Verpasst(), symbole: Wert = .liste([]), langsam = false, zu = false
    private var versuche = 0, geladen = Date(), gelebt = false
    private var knoepfe: [Wandknopf] = []

    /// - Parameters:
    ///   - musik: ein Knopf für die Musik
    ///   - neuerBedarf: Die Seite braucht jetzt anderes als vorher.
    init(_ p: Wandplatz, zusatz: String, letzte l: [Wert], musik: @escaping Huelle.Handlung, neuerBedarf: @escaping @MainActor () -> Void) {
        platz = p
        for d in l { letzte.merke(d) }
        fenster = Wandfenster(Tisch.fenster(p.schirm.ganz))
        let ordner = (Bundle.main.resourceURL ?? Bundle.main.bundleURL).absoluteURL.appending(path: "Seite", directoryHint: .isDirectory), h = huelle
        // Die Seite fragt nur, was hier schon angemeldet ist. Darum erst das Angebot, dann sie.
        let post = Postfach()
        h.biete("hintergrund.bereit") { _ in post.bereit() }
        h.biete("hintergrund.will") { a in post.will(a); return [:] }
        h.biete("hintergrund.knoepfe") { a in post.knoepfe(a["felder"]); return [:] }
        h.biete("hintergrund.musik", musik)
        seite = Seite(h, ordner: ordner, zusatz: zusatz, frage: p.frage)
        post.bereit = { [weak self] in
            guard let self else { return [:] }
            return .aus(["nr": .zahl(Double(self.platz.nr)), "von": .zahl(Double(self.platz.von)), "ruhe": .ja(self.ruht), "langsam": .ja(self.langsam), "rand": self.platz.rand, "symbole": self.symbole])
        }
        post.will = { [weak self] a in self?.will = Bedarf(a); neuerBedarf() }
        post.knoepfe = { [weak self] l in self?.lege(l) }
        seite.ansicht.frame = NSRect(origin: .zero, size: fenster.frame.size)
        seite.ansicht.autoresizingMask = [.width, .height]
        fenster.contentView = seite.ansicht
        seite.beiLeben = { [weak self] in self?.erscheine() }
        seite.beiAbsturz = { [weak self] in self?.nochmal() }
        lade()
    }
    /// Die Antworten an die Seite. Sie muss ihre Aufrufe kennen, ehe es diese Tafel ganz gibt.
    @MainActor private final class Postfach {
        var bereit: () -> Wert = { [:] }
        var will: (Wert) -> Void = { _ in }
        var knoepfe: (Wert) -> Void = { _ in }
    }

    private func lade() {
        (gelebt, geladen, will) = (false, Date(), Bedarf())
        versuche += 1
        lege(.liste([]))
        // Was gerade gilt, wartet in der Seite, bis sie zuhört.
        seite.lade()
        for d in letzte.alle { huelle.melde("hintergrund.sag", d) }
    }
    /// Abgestürzt: erst gleich, dann mit wachsendem Abstand wieder laden. Wer jedes Mal abstürzt, soll den Mac nicht beschäftigen.
    private func nochmal() {
        guard !zu else { return }
        if geladen.timeIntervalSinceNow < -600 { versuche = 0 }
        let pause = min(300, pow(3, Double(versuche)) / 3)
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(pause))
            if let self, !self.zu { self.lade() }
        }
    }
    /// Jede Sekunde: Hat sich die Seite nach dem Laden gemeldet?
    func sieh() { if !gelebt, !zu, versuche < 4, geladen.timeIntervalSinceNow < -Double(20 * versuche) { lade() } }

    /// Erst wenn die Seite steht, und weich. Bis dahin sieht man das Bild des Nutzers.
    private func erscheine() {
        gelebt = true
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(250))
            self?.blende()
        }
    }
    private func blende() {
        guard !zu, !zuSehen else { return }
        zuSehen = true
        fenster.alphaValue = 0
        fenster.orderFrontRegardless()
        NSAnimationContext.runAnimationGroup({ $0.duration = Tisch.ruhig ? 0 : 0.8; fenster.animator().alphaValue = 1 }, completionHandler: nil)
    }

    /// Bildschirm verschoben, andere Größe, Dock oder Menüleiste anders.
    func rueck(_ p: Wandplatz) {
        guard p != platz else { return }
        platz = p
        fenster.setFrame(Tisch.fenster(p.schirm.ganz), display: true)
        huelle.melde("hintergrund.bereit", ["rand": p.rand, "symbole": symbole])
    }
    func weiche(_ alle: [CGRect]) {
        let s = platz.symbole(alle)
        guard s != symbole else { return }
        symbole = s
        huelle.melde("hintergrund.symbole", ["felder": s])
    }
    func sag(_ d: Wert) { letzte.merke(d); if schlaeft { verpasst.merke(d) } else { huelle.melde("hintergrund.sag", d) } }
    func stelle(ruhe: Bool, schlaf: Bool, langsam l: Bool) {
        if schlaeft, !schlaf { schlaeft = false; for d in verpasst.nimm() { huelle.melde("hintergrund.sag", d) } }
        if ruhe != ruht || l != langsam { (ruht, langsam) = (ruhe, l); huelle.melde("hintergrund.ruhe", ["ruhe": .ja(ruhe), "langsam": .ja(l)]) }
        schlaeft = schlaf
    }
    func schliesse() {
        zu = true
        zuSehen = false
        for k in knoepfe { k.orderOut(nil) }
        knoepfe = []
        seite.ansicht.stopLoading()
        fenster.orderOut(nil)
        fenster.contentView = nil
    }

    // MARK: Knöpfe

    /// Die Seite nennt, wo gerade Knöpfe zu sehen sind, als [x, y, Breite, Höhe]. Genau darüber und nirgends sonst liegt ein Fenster, das Klicks annimmt.
    private func lege(_ l: Wert) {
        let ganz = CGRect(origin: .zero, size: platz.schirm.ganz.size)
        let felder = l.elemente.prefix(8).compactMap { f -> CGRect? in
            let z = f.elemente.compactMap(\.alsZahl)
            guard z.count == 4, z[2] >= 8, z[3] >= 8, z[2] <= ganz.width / 2, z[3] <= 200 else { return nil }
            let r = CGRect(x: z[0], y: z[1], width: z[2], height: z[3])
            return ganz.contains(r) ? r : nil
        }
        while knoepfe.count > felder.count { knoepfe.removeLast().orderOut(nil) }
        for (i, r) in felder.enumerated() {
            if i == knoepfe.count {
                knoepfe.append(Wandknopf(klick: { [weak self] p in self?.huelle.melde("hintergrund.klick", Self.wert(p)) }, drauf: { [weak self] p in self?.huelle.melde("hintergrund.maus", p.map(Self.wert) ?? [:]) }))
            }
            knoepfe[i].lege(r, auf: platz.schirm.ganz.origin)
        }
    }
    private static func wert(_ p: CGPoint) -> Wert { ["x": .zahl(Double(p.x).rounded()), "y": .zahl(Double(p.y).rounded())] }
    /// Für den Selbsttest.
    var klickfenster: [NSWindow] { knoepfe }
}

/// Liegt unsichtbar über einem Knopf des Hintergrunds und reicht Klicks an ihn weiter. Es wird nie aktiv, das Programm davor behält den Fokus.
final class Wandknopf: NSPanel {
    private let flaeche: Flaeche
    init(klick: @escaping (CGPoint) -> Void, drauf: @escaping (CGPoint?) -> Void) {
        flaeche = Flaeche(klick, drauf)
        super.init(contentRect: NSRect(x: 0, y: 0, width: 10, height: 10), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)) + 1)
        collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        canHide = false
        hidesOnDeactivate = false
        isReleasedWhenClosed = false
        isExcludedFromWindowsMenu = true
        isRestorable = false
        animationBehavior = .none
        // Ausdrücklich gesetzt, nimmt ein Fenster auch dort Klicks an, wo es durchsichtig ist.
        ignoresMouseEvents = false
        contentView = flaeche
    }
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
    override func constrainFrameRect(_ r: NSRect, to s: NSScreen?) -> NSRect { r }

    /// - Parameters:
    ///   - r: in den Maßen der Seite
    ///   - ecke: wo deren Bildschirm beginnt, von oben links
    func lege(_ r: CGRect, auf ecke: CGPoint) {
        flaeche.mitte = CGPoint(x: r.minX, y: r.minY)
        let f = Tisch.fenster(r.offsetBy(dx: ecke.x, dy: ecke.y))
        if f != frame { setFrame(f, display: true) }
        if !isVisible { orderFrontRegardless() }
    }

    private final class Flaeche: NSView {
        /// Obere linke Ecke in der Seite.
        var mitte = CGPoint.zero
        private let klick: (CGPoint) -> Void, drauf: (CGPoint?) -> Void
        init(_ k: @escaping (CGPoint) -> Void, _ d: @escaping (CGPoint?) -> Void) {
            (klick, drauf) = (k, d)
            super.init(frame: NSRect(x: 0, y: 0, width: 10, height: 10))
            addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self, userInfo: nil))
            setAccessibilityElement(false)
        }
        required init?(coder: NSCoder) { nil }
        override var isFlipped: Bool { true }
        override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true }
        private func ort(_ e: NSEvent) -> CGPoint { let p = convert(e.locationInWindow, from: nil); return CGPoint(x: mitte.x + p.x, y: mitte.y + p.y) }
        override func mouseEntered(with e: NSEvent) { drauf(CGPoint(x: mitte.x + bounds.midX, y: mitte.y + bounds.midY)) }
        override func mouseExited(with e: NSEvent) { drauf(nil) }
        override func mouseDown(with e: NSEvent) {}
        override func mouseUp(with e: NSEvent) { if bounds.contains(convert(e.locationInWindow, from: nil)) { klick(ort(e)) } }
    }
}

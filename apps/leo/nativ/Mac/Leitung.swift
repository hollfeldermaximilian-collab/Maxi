import AppKit
import LeoGeraet
import LeoKern

/// Setzt die Mac-App zusammen: Dienste, Fenster, Menüleiste, Tastenkürzel.
@MainActor
final class Leitung: NSObject, NSApplicationDelegate {
    private(set) var ion: Leo!
    private(set) var fenster: Fenster!
    private(set) var leiste: Menueleiste!
    private(set) var kuerzel: Kuerzel!
    private(set) var hintergrund: Hintergrund!
    let start = Startbild()
    private var dienste: [AnyObject] = []

    func applicationWillFinishLaunching(_ n: Notification) { NSApp.mainMenu = Hauptmenue.baue(self) }

    func applicationDidFinishLaunching(_ n: Notification) {
        #if PRUEFUNG
        let ordner = Selbsttest.ordner.appending(path: "ablage", directoryHint: .isDirectory)
        #else
        // Zwei Leos auf einem Schreibtisch redeten durcheinander.
        if let k = Bundle.main.bundleIdentifier, let anderer = NSRunningApplication.runningApplications(withBundleIdentifier: k).first(where: { $0 != .current }) {
            anderer.activate()
            return NSApp.terminate(nil)
        }
        let ordner = Dateien.eigene
        #endif
        let schon = Merker.ja("war.da")
        #if PRUEFUNG
        let leise = true
        #else
        // Vor allem anderen: Startet der Mac, soll gleich Leo zu sehen sein und nicht erst nach dem Laden.
        let leise = Anmeldung.eben
        if leise, schon, Startbild.an { start.beginne() }
        #endif
        let ion = Leo(ordner: ordner), h = ion.huelle
        self.ion = ion
        start.melde(h)
        hintergrund = Hintergrund(h, zusatz: Self.pruefzusatz)
        start.hintergrund = hintergrund
        #if !PRUEFUNG
        // Nur wenn er gewünscht ist. Beim allerersten Start ist er das nie.
        if schon { hintergrund.beginne() }
        #endif
        fenster = Fenster(h)
        kuerzel = Kuerzel()
        let spiele = Spieldienst(h)
        Druckdienst.biete(h)
        Recht.biete(h)
        Handgriffe.biete(h)
        let musik = Musikdienst(h), rechner = Rechnerdienst(h)
        hintergrund.verbinde(rechner, musik)
        dienste = [musik, rechner, Bildschirm(h, ion.freigaben), Programmdienst(h), Bediendienst(h, ordner), Anordnungsdienst(h), Auswahldienst(h), Ordnerdienst(h), Projektdienst(h, ordner), Werkdienst(h, ordner), Arbeitsdienst(h), Steuerdienst(h, fenster), Zeigedienst(h), Postdienst(h), Rufdienst(h, ion.freigaben), Anmeldung(h), spiele, Leistungsdienst(h, spiele), Spielstanddienst(h, spiele)]
        #if PRUEFUNG
        Selbsttest.sperre(h)
        #endif

        let seite = ion.oeffneSeite(zusatz: Fenster.zusatz + Self.pruefzusatz)
        seite.oeffne = { NSWorkspace.shared.open($0) }
        Merker.setze("war.da", true)
        // Mit dem Mac gestartet: Startbild, oder still im Hintergrund, wenn er das nicht möchte. Von Hand geöffnet: das große Fenster.
        if start.laeuft { fenster.nimm(seite, .gross, start: start) } else { fenster.nimm(seite, leise && schon ? .klein : .gross) }
        ion.mitteiler.sichtbar = { [weak self] in self?.fenster.wirdGesehen ?? false }
        ion.mitteiler.beiTippen = { [weak self] _ in self?.fenster.zeige(.gross) }

        fenster.spricht = { ion.stimme.spricht }
        h.hoere { [weak self] name, _ in
            if name == "ohr.ruf" { self?.fenster.rufe() } else if name == "stimme.beginnt" { self?.fenster.meldeSich() }
        }

        leiste = Menueleiste(ion, fenster, kuerzel)
        leiste.hintergrund = { [weak self] in self?.schalteHintergrund() }
        kuerzel.stelle(.sprich) { [weak self] in self?.sprich() }
        kuerzel.stelle(.stumm) { ion.ohr.schalteStumm() }
        ion.starte()
        #if PRUEFUNG
        Selbsttest.laufe(self, seite)
        #else
        hintergrund.beginne()
        ion.tag.starte()
        #endif
    }

    /// Aus der Menüleiste.
    func schalteHintergrund() {
        Task { do { try await hintergrund.stelle(!Hintergrund.an) } catch { Hinweis.zeige("Hintergrund", LeoFehler.aus(error).satz) } }
    }

    /// Tastenkürzel und Menüleiste: Leo zeigen und hinhören.
    @objc func sprich() {
        fenster.rufe()
        ion.huelle.melde("taste.sprich")
    }

    /// Startet der Mac, öffnen ihn manchmal zwei zugleich: der Autostart und „Fenster wieder öffnen“. Das zweite Mal darf das Startbild nicht abbrechen, es führt ohnehin ins große Fenster.
    func applicationShouldHandleReopen(_ a: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if fenster?.startet == false { fenster.zeige(.gross) }
        return false
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { false }
    func applicationSupportsSecureRestorableState(_ a: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ n: Notification) { hintergrund?.beende(); ion?.beende() }

    @objc func kleinesFenster() { fenster.zeigeKleinUndBleib() }

    #if PRUEFUNG
    private static let pruefzusatz = Selbsttest.zusatz
    #else
    private static let pruefzusatz = ""
    #endif
}

/// Ohne Hauptmenü gäbe es in der Seite weder Kopieren noch Einsetzen.
@MainActor
enum Hauptmenue {
    static func baue(_ l: Leitung) -> NSMenu {
        let alles = NSMenu()
        func menue(_ titel: String, _ punkte: [NSMenuItem]) {
            let p = NSMenuItem(), m = NSMenu(title: titel)
            m.items = punkte
            p.submenu = m
            alles.addItem(p)
        }
        func punkt(_ t: String, _ a: Selector?, _ k: String = "", _ dazu: NSEvent.ModifierFlags = .command, ziel: AnyObject? = nil) -> NSMenuItem {
            let p = NSMenuItem(title: t, action: a, keyEquivalent: k)
            p.keyEquivalentModifierMask = dazu
            p.target = ziel
            return p
        }
        menue("L.E.O.", [
            punkt("Über L.E.O.", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(),
            punkt("L.E.O. ausblenden", #selector(NSApplication.hide(_:)), "h"),
            punkt("Andere ausblenden", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]), .separator(),
            punkt("L.E.O. beenden", #selector(NSApplication.terminate(_:)), "q")])
        menue("Bearbeiten", [
            punkt("Widerrufen", Selector(("undo:")), "z"), punkt("Wiederholen", Selector(("redo:")), "z", [.command, .shift]), .separator(),
            punkt("Ausschneiden", #selector(NSText.cut(_:)), "x"), punkt("Kopieren", #selector(NSText.copy(_:)), "c"),
            punkt("Einsetzen", #selector(NSText.paste(_:)), "v"), punkt("Alles auswählen", #selector(NSText.selectAll(_:)), "a")])
        menue("Fenster", [
            punkt("Im Dock ablegen", #selector(NSWindow.performMiniaturize(_:)), "m"),
            punkt("Kleine Form", #selector(Leitung.kleinesFenster), "w", ziel: l),
            punkt("Vollbild", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])])
        return alles
    }
}

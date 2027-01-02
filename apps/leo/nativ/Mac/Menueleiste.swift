import AppKit
import LeoGeraet
import LeoKern

/// Leos Zeichen in der Menüleiste. Es zeigt, ob das Mikrofon an ist, und führt zu allem, was auch ohne Fenster gehen muss.
@MainActor
final class Menueleiste: NSObject, NSMenuDelegate {
    private let platz = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let ion: Leo, fenster: Fenster, kuerzel: Kuerzel
    /// Schaltet den lebendigen Hintergrund um.
    var hintergrund: () -> Void = {}
    private var offen = false, alles = false

    init(_ i: Leo, _ f: Fenster, _ k: Kuerzel) {
        (ion, fenster, kuerzel) = (i, f, k)
        super.init()
        platz.autosaveName = "ion"
        platz.button?.toolTip = "L.E.O."
        let m = NSMenu()
        m.delegate = self
        m.autoenablesItems = false
        platz.menu = m
        i.huelle.hoere { [weak self] name, d in
            guard name == "ohr.stand", let self else { return }
            self.offen = d["offen"].alsJa ?? false
            self.alles = d["alles"].alsJa ?? false
            self.zeichne()
        }
        zeichne()
    }

    enum Zeichen { case stumm, zu, bereit, hoert }
    private var zeichen: Zeichen { ion.ohr.modus == .stumm ? .stumm : !offen ? .zu : alles ? .hoert : .bereit }

    private func zeichne() {
        let b = Self.bild(zeichen)
        b.accessibilityDescription = "Leo. " + lage
        platz.button?.image = b
    }
    private var lage: String {
        switch zeichen {
        case .stumm: return "Stumm, das Mikrofon ist aus"
        case .zu: return ion.ohr.erlaubt ? "Das Mikrofon ist gerade nicht offen" : "Das Mikrofon ist noch nicht erlaubt"
        case .bereit: return "Reagiert nur auf „Hey L.E.O.“"
        case .hoert: return "Hört Ihnen zu"
        }
    }

    /// Das L.E.O.-Zeichen in klein: drei Bögen mit dem L. Hört er zu, stehen dort Ausschläge, stumm sind die Bögen durchgestrichen, ohne Mikrofon bleiben nur die Bögen.
    static func bild(_ z: Zeichen) -> NSImage {
        let b = NSImage(size: NSSize(width: 18, height: 18), flipped: false) { _ in
            NSColor.black.set()
            for (a, b) in [(-60.0, 60.0), (116, 174), (186, 244)] {
                let p = NSBezierPath()
                p.appendArc(withCenter: NSPoint(x: 9, y: 9), radius: 7.5, startAngle: 90 - a, endAngle: 90 - b, clockwise: true)
                p.lineWidth = 1.7
                p.stroke()
            }
            let innen = NSBezierPath()
            innen.lineWidth = 1.7
            if z == .hoert {
                for (x, h) in [(6.2, 3.0), (9.0, 6.4), (11.8, 3.0)] { innen.move(to: NSPoint(x: x, y: 9 - h / 2)); innen.line(to: NSPoint(x: x, y: 9 + h / 2)) }
                innen.lineCapStyle = .round
            } else if z == .bereit {
                innen.move(to: NSPoint(x: 7.6, y: 12.4))
                innen.line(to: NSPoint(x: 7.6, y: 6.2))
                innen.line(to: NSPoint(x: 11.6, y: 6.2))
            }
            innen.stroke()
            if z == .stumm {
                let s = NSBezierPath()
                s.move(to: NSPoint(x: 3, y: 15.5))
                s.line(to: NSPoint(x: 15.5, y: 3))
                NSGraphicsContext.current?.compositingOperation = .clear
                s.lineWidth = 4.5
                s.stroke()
                NSGraphicsContext.current?.compositingOperation = .sourceOver
                s.lineWidth = 1.5
                s.lineCapStyle = .round
                s.stroke()
            }
            return true
        }
        b.isTemplate = true
        return b
    }

    // MARK: Menü

    func menuNeedsUpdate(_ m: NSMenu) {
        m.removeAllItems()
        func punkt(_ t: String, _ a: Selector?, _ ziel: AnyObject? = nil, an: Bool = false, taste: Kuerzel.Taste? = nil) {
            let p = NSMenuItem(title: t, action: a, keyEquivalent: taste?.menue.0 ?? "")
            if let taste { p.keyEquivalentModifierMask = taste.menue.1 }
            p.target = ziel ?? self
            p.state = an ? .on : .off
            p.isEnabled = a != nil
            m.addItem(p)
        }
        let stumm = ion.ohr.modus == .stumm
        punkt(lage, nil)
        m.addItem(.separator())
        punkt("Mit L.E.O. sprechen", #selector(sprich), taste: kuerzel.taste(.sprich))
        punkt("Stumm", #selector(stummSchalten), an: stumm, taste: kuerzel.taste(.stumm))
        m.addItem(.separator())
        if fenster.form == .klein || fenster.versteckt { punkt("Großes Fenster", #selector(gross)) }
        punkt("Kleine Form immer zeigen", #selector(bleiben), an: fenster.bleibt)
        let ecken = NSMenuItem(title: "Taucht auf", action: nil, keyEquivalent: ""), liste = NSMenu()
        for e in Platz.Ecke.allCases {
            let p = NSMenuItem(title: e.rawValue, action: #selector(ecke(_:)), keyEquivalent: "")
            p.target = self
            p.representedObject = e.rawValue
            p.state = fenster.platz.ecke == e ? .on : .off
            liste.addItem(p)
        }
        ecken.submenu = liste
        m.addItem(ecken)
        m.addItem(.separator())
        if !ion.ohr.erlaubt { punkt("Mikrofon erlauben …", #selector(mikrofon)) }
        punkt("L.E.O. als Hintergrund", #selector(hintergrundSchalten), an: Hintergrund.an)
        punkt("Mit dem Mac starten", #selector(starten), an: Anmeldung.an)
        punkt("Tastenkürzel …", #selector(kuerzelAendern))
        m.addItem(.separator())
        punkt("L.E.O. beenden", #selector(NSApplication.terminate(_:)), NSApp)
    }

    @objc private func sprich() { fenster.rufe(); ion.huelle.melde("taste.sprich") }
    @objc private func stummSchalten() { ion.ohr.schalteStumm() }
    @objc private func gross() { fenster.zeige(.gross) }
    @objc private func bleiben() { if fenster.bleibt { fenster.stelleBleibt(false) } else if fenster.form == .klein { fenster.stelleBleibt(true) } else { fenster.zeigeKleinUndBleib() } }
    @objc private func ecke(_ p: NSMenuItem) { if let t = p.representedObject as? String, let e = Platz.Ecke(rawValue: t) { fenster.stelleEcke(e) } }
    @objc private func mikrofon() { Task { if await ion.freigaben.stand("mikrofon") == "abgelehnt" { Freigaben.oeffne("mikrofon") } else { await ion.ohr.frage(); ion.ohr.richte() } } }
    @objc private func hintergrundSchalten() { hintergrund() }
    @objc private func starten() {
        do { try Anmeldung.stelle(!Anmeldung.an) } catch { Hinweis.zeige("Start mit dem Mac", LeoFehler.aus(error).satz) }
    }
    @objc private func kuerzelAendern() { Kuerzelfenster.zeige(kuerzel) }
}

@MainActor
enum Hinweis {
    static func zeige(_ titel: String, _ text: String) {
        let a = NSAlert()
        a.messageText = titel
        a.informativeText = text
        a.window.level = .floating
        NSApp.activate()
        a.runModal()
    }
}

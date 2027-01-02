import AppKit
import LeoGeraet
import LeoKern
import QuartzCore
import WebKit

/// Ein Leo, zwei Formen, dieselbe Seite: `klein` schwebt über allem auf jedem Schreibtisch, `gross` ist ein gewöhnliches Fenster.
/// Auf „Hey Leo“ kommt die kleine Form als Besuch: in ihre Ecke, auf den Bildschirm mit dem Mauszeiger, über jedes Programm und jedes Vollbild.
/// Nach dem Gespräch ist wieder alles wie zuvor.
@MainActor
final class Fenster: NSObject, NSWindowDelegate {
    enum Form: String { case gross, klein }
    /// Nur solange ihr Fenster vorn ist, erfährt die Seite vom Mauszeiger. In der kleinen Form sagt es ihr deshalb die App.
    /// Der Kern sitzt oben, die Sprechblase darunter; liegt er ganz unten am Rand, steht sie darüber.
    static let zusatz = """
    addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style'),k='body[data-form=klein]',L=k+'[data-links]',U=k+'[data-drunter]';s.textContent=
    k+'[data-nah] #kknoepfe{opacity:1}'+
    L+' #app>#buehne{right:auto;left:0}'+L+' #app::before{right:auto;left:9px}'+L+' #kknoepfe{right:auto;left:0}'+
    U+' #app>#buehne{bottom:auto;top:0}'+U+' #app::before{bottom:auto;top:9px}'+U+' #kknoepfe{bottom:auto;top:88px}'+
    k+' #blase,'+k+'[data-a] #blase{left:auto;right:4px;bottom:136px;max-width:calc(100% - 8px);border-radius:20px;transform:translateY(8px) scale(.96);transform-origin:calc(100% - 62px) 100%}'+
    k+'[data-blase] #blase{transform:none}'+k+' #app>#fuss{left:4px;right:4px;bottom:134px}'+k+'[data-a] #blase{bottom:184px}'+
    L+' #blase{right:auto!important;left:4px!important;transform-origin:62px 100%}'+
    U+' #blase,'+U+'[data-a] #blase{bottom:auto;top:134px;transform-origin:calc(100% - 62px) 0}'+U+' #app>#fuss{bottom:0}'+L+'[data-drunter] #blase{transform-origin:62px 0}';
    document.head.append(s)});

    """

    private(set) var form = Form.gross
    /// Nicht zu sehen. Leo hört weiter und kommt auf Zuruf.
    private(set) var versteckt = false
    /// Die kleine Form bleibt immer liegen, statt nur auf Zuruf zu kommen.
    private(set) var bleibt = Merker.ja("klein.bleibt")
    var beiWechsel: () -> Void = {}
    /// Klingt die Stimme noch?
    var spricht: () -> Bool = { false }
    let klein = Kleinfenster(groesse: Kleinform.kern), gross = Grossfenster(breite: 1180, hoehe: 780)

    private let huelle: Huelle
    private weak var seite: Seite?
    /// Solange der Mac startet, läuft die Seite dort. Danach gehört sie diesen Fenstern.
    private weak var start: Startbild?
    private(set) var platz = Merker.text("platz").flatMap(Platz.init(gemerkt:)) ?? Platz()
    /// Der Bildschirm, auf dem die kleine Form liegt, solange sie nicht zu Besuch ist.
    /// Wohin der Nutzer die kleine Form gezogen hat. Beim nächsten Start ist sie wieder links.
    private var daheim: CGDirectDisplayID?
    /// Hat die Seite gerade etwas zu lesen?
    private var blase = false
    private var lage = Kleinform(kern: .zero, blase: false, in: .zero)
    private var stelltSelbst = 0, fahrt = 0, danachKlein = false
    private var farbe: NSKeyValueObservation?

    /// Auf Zuruf da. Danach geht es zurück: ins Verborgene, an den alten Platz oder ins große Fenster.
    private struct Besuch { var zurueck: Zurueck, auftritt: Auftritt, schirm: NSScreen, geht = false, arbeit = false }
    private enum Zurueck { case weg, platz, gross }
    private var besuch: Besuch?
    private var uhr: Timer?
    /// Hält im großen Fenster das letzte Bild, solange die Seite zu Besuch ist.
    private var standbild: NSImageView?
    /// Zählt die Umzüge aus dem großen Fenster. Ist einer überholt, findet er nicht mehr statt.
    private var umzug = 0, ziehtUm = false
    private var vorholen = 0
    private var geholt = Date.distantPast
    var zuBesuch: Bool { besuch != nil }
    var startet: Bool { start != nil }
    /// Was den Besuch noch hält, für den Selbsttest.
    var besuchStand: String { besuch.map { $0.auftritt.stand + (spricht() ? ", die Stimme klingt" : "") + ($0.geht ? ", geht gerade" : "") } ?? "kein Besuch" }
    /// Er bedient gerade und liegt dafür als flache Leiste oben.
    var arbeitet: Bool { besuch?.arbeit == true }
    private var einrasten: Task<Void, Never>?

    init(_ h: Huelle) {
        huelle = h
        super.init()
        // Frühere Fassungen merkten sich nur einen Punkt: die rechte untere Ecke.
        if Merker.text("platz") == nil, let t = Merker.text("ort")?.split(separator: "|").compactMap({ Double($0) }), t.count == 2,
           let s = NSScreen.screens.first(where: { $0.frame.contains(NSPoint(x: t[0] - 8, y: t[1] + 8)) }) {
            platz = Platz(CGRect(x: t[0] - Kleinform.kern.width, y: t[1], width: Kleinform.kern.width, height: Kleinform.kern.height), in: s.visibleFrame)
        }
        klein.delegate = self
        gross.delegate = self
        klein.nahfeld.beiNaehe = { [weak self] da in
            self?.besuch?.auftritt.nah = da
            self?.seite?.ansicht.evaluateJavaScript("document.body&&document.body.toggleAttribute('data-nah',\(da))", completionHandler: nil)
        }
        h.biete("fenster.form") { [self] a in
            if let t = a.feld("form") {
                guard let f = Form(rawValue: t) else { throw LeoFehler.fehler("Diese Form kenne ich nicht.") }
                bitte(f, blase: (a["breite"].alsZahl ?? 0) > Kleinform.kern.width + 1)
            }
            return ["form": .text(form.rawValue)]
        }
        h.biete("fenster.zieh") { [self] a in
            if a["zwei"].alsJa == true { if form == .gross { gross.performZoom(nil) } } else { seite?.ansicht.ziehe() }
            return [:]
        }
        // Was die Seite gerade tut. Davon hängt ab, wann der Besuch endet.
        h.biete("fenster.lage") { [self] a in
            besuch?.auftritt.lage(a.feld("z") ?? "ruhe", dabei: a["dabei"].alsJa ?? false, wartet: a["wartet"].alsJa ?? false, Date())
            return [:]
        }
        // Solange er bedient: flache Leiste oben. Danach geht er wie jeder Besuch dorthin zurück, wo er war.
        h.biete("fenster.arbeit") { [self] a in
            arbeite(a["an"].alsJa ?? true)
            return ["arbeit": .ja(arbeitet)]
        }
        h.biete("fenster.ecke") { [self] a in
            if let t = a.feld("ecke") {
                guard let e = Platz.Ecke(gesagt: t) else { throw LeoFehler.fehler("Diese Ecke kenne ich nicht.") }
                stelleEcke(e)
            }
            if let b = a["bleibt"].alsJa { stelleBleibt(b) }
            return ["ecke": .text(platz.ecke.rawValue), "bleibt": .ja(bleibt)]
        }
        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, self.form == .klein else { return }
                if let n = self.besuch.map({ Self.nummer($0.schirm) }), let s = NSScreen.screens.first(where: { Self.nummer($0) == n }) ?? NSScreen.linker { self.besuch?.schirm = s }
                self.lege()
            }
        }
    }

    func nimm(_ s: Seite, _ f: Form, start b: Startbild? = nil) {
        seite = s
        start = b
        farbe = s.ansicht.observe(\.themeColor, options: [.initial, .new]) { [weak self] a, _ in MainActor.assumeIsolated { self?.passeAn(a.themeColor) } }
        form = f
        versteckt = f == .klein && !bleibt
        if let b { b.uebergib = { [weak self] in self?.uebernimm($0) }; b.nimm(s) } else { wechsle() }
        s.beiLeben = { [weak self] in
            self?.start?.lebenszeichen()
            guard let self, self.form == .klein else { return }
            self.huelle.melde("fenster.form", ["form": "klein"])
            self.sageLage()
        }
    }

    /// Das Startbild geht, die Seite zieht hierher um.
    private func uebernimm(_ f: Form) {
        start = nil
        form = f
        versteckt = f == .klein && !bleibt
        if f == .klein { huelle.melde("fenster.form", ["form": "klein"]) } else { gross.nachLinks() }
        wechsle()
        beiWechsel()
    }

    // MARK: Auf Zuruf

    /// „Hey Leo“, Tastenkürzel oder Menüleiste. Ist die Seite schon vor Augen, bleibt alles, wie es ist.
    func rufe() {
        guard start == nil, let s = NSScreen.linker else { return }
        if let b = besuch {
            besuch?.auftritt.ruf(Date())
            huelle.melde("fenster.besuch")
            // Er war schon am Gehen, oder ein Bildschirm ist dazugekommen.
            let anderswo = Self.nummer(b.schirm) != Self.nummer(s)
            besuch?.schirm = s
            besuch?.geht = false
            if form == .gross { leihe() } else if b.geht || anderswo || !klein.isVisible { erscheine(weiter: klein.isVisible && !anderswo) } else { siehNach() }
            return
        }
        if form == .gross, wirdGesehen { return }
        if form == .klein, !versteckt, klein.isVisible { return }
        besuche(form == .gross ? .gross : versteckt ? .weg : .platz, s)
    }
    /// Leo hat etwas zu sagen, etwa weil ein Wecker klingelt, und ist nicht zu sehen.
    func meldeSich() { if besuch == nil, form == .klein, versteckt, let s = NSScreen.linker { besuche(.weg, s) } }

    private func arbeite(_ an: Bool) {
        if let b = start { b.schluss(.gross, sofort: true) }
        if !an { if let b = besuch, b.arbeit, !b.geht { geh() }; return }
        // Auch wenn er auf einem anderen Bildschirm arbeitet, bleibt er links. Dort sieht man nur seinen Zeiger.
        guard let s = NSScreen.linker else { return }
        guard var b = besuch else { return besuche(form == .gross ? .gross : versteckt ? .weg : .platz, s, arbeit: true) }
        b.auftritt.ruf(Date())
        let bleibt = b.arbeit && !b.geht && Self.nummer(b.schirm) == Self.nummer(s)
        (b.arbeit, b.geht, b.schirm) = (true, false, s)
        besuch = b
        guard !bleibt else { return }
        if form == .gross { leihe() } else { erscheine() }
        beiWechsel()
    }
    private func besuche(_ z: Zurueck, _ s: NSScreen, arbeit: Bool = false) {
        besuch = Besuch(zurueck: z, auftritt: Auftritt(Date()), schirm: s, arbeit: arbeit)
        blase = false
        if z == .gross { leihe() } else { versteckt = false; erscheine() }
        uhr?.invalidate()
        uhr = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, let b = self.besuch, !b.geht else { return }
                if b.auftritt.sollGehen(Date(), spricht: self.spricht()) { self.geh() }
            }
        }
        beiWechsel()
        // Die Seite sagt darauf, was sie gerade tut, auch wenn sich daran nichts geändert hat.
        huelle.melde("fenster.besuch")
    }

    /// Gleitet in seine Ecke, über alles andere, ohne die Tastatur zu nehmen.
    private func erscheine(weiter: Bool = false) {
        guard let b = besuch, form == .klein else { return }
        let f = b.schirm.visibleFrame
        lage = Kleinform(kern: Kleinform.besuch(platz, in: f), blase: true, in: f)
        klein.level = .statusBar
        sageLage()
        fahre(von: weiter ? nil : daneben(flaeche), nach: flaeche, sichtbar: true, 0.42)
        siehNach()
    }
    /// Steht er danach wirklich da? Hat das System ihn mit der App verborgen oder nicht nach vorn gelassen, bittet er noch einmal.
    private func siehNach() {
        let diese = fahrt
        Task { @MainActor [weak self] in
            for versuch in 0..<3 {
                try? await Task.sleep(for: .milliseconds(700))
                guard let self, let b = self.besuch, !b.geht, self.form == .klein, self.fahrt == diese else { return }
                if self.klein.isVisible, self.klein.alphaValue > 0.5, self.klein.occlusionState.contains(.visible) { return }
                // Der letzte Weg: Die App wird wieder sichtbar, aber nicht aktiv. Das Programm davor behält die Tastatur.
                if versuch > 0, NSApp.isHidden { NSApp.unhideWithoutActivation() }
                self.klein.alphaValue = 1
                self.klein.orderFrontRegardless()
            }
        }
    }
    /// Verabschiedet sich dorthin, wo er vorher war.
    private func geh() {
        guard let b = besuch else { return }
        // Die Seite ist nie aus dem großen Fenster herausgekommen. Dann ist auch nichts zurückzubringen.
        guard form == .klein else { endeBesuch(); return beiWechsel() }
        besuch?.geht = true
        fahre(von: nil, nach: daneben(klein.frame), sichtbar: false, 0.3) { [weak self] in
            guard let self, self.besuch?.geht == true, self.form == .klein else { return }
            self.endeBesuch()
            self.klein.orderOut(nil)
            self.klein.level = .floating
            switch b.zurueck {
            case .weg: self.versteckt = true
            case .platz:
                self.lege()
                self.klein.orderFrontRegardless()
                self.blende()
            case .gross: self.gibZurueck()
            }
            self.beiWechsel()
        }
    }
    private func endeBesuch() {
        let war = arbeitet
        besuch = nil
        umzug += 1
        ziehtUm = false
        uhr?.invalidate()
        uhr = nil
        if war { sageLage() }
    }

    /// Das große Fenster ist offen, aber nicht vorn: dahinter, verdeckt, auf einem anderen Space, mit Cmd+H verborgen oder im Dock. Es bleibt, wo und wie es ist, und zeigt solange ein Standbild.
    private func leihe() {
        guard !ziehtUm, let a = seite?.ansicht else { return }
        umzug += 1
        ziehtUm = true
        let dieser = umzug
        // Ein Standbild braucht nur, was man auch sieht.
        let zuSehen = gross.isVisible && !gross.isMiniaturized && !NSApp.isHidden && gross.occlusionState.contains(.visible)
        Task { @MainActor in
            let b = zuSehen ? await Standbild.von(a) : nil
            guard dieser == umzug else { return }
            ziehtUm = false
            guard besuch != nil, form == .gross else { return }
            standbild?.removeFromSuperview()
            standbild = nil
            if let b {
                let v = NSImageView(frame: gross.flaeche.bounds)
                v.image = b
                v.imageScaling = .scaleAxesIndependently
                v.autoresizingMask = [.width, .height]
                gross.flaeche.addSubview(v)
                standbild = v
            }
            form = .klein
            setze(a, in: klein.nahfeld)
            huelle.melde("fenster.form", ["form": "klein"])
            // Über dem Vollbild eines anderen Programms darf nur schweben, wer kein eigenes Symbol im Dock hat.
            if !gross.styleMask.contains(.fullScreen) { NSApp.setActivationPolicy(.accessory) }
            erscheine()
        }
    }
    /// Die Seite kehrt ins große Fenster zurück, ohne dass es nach vorn kommt.
    private func gibZurueck() {
        guard let a = seite?.ansicht else { return }
        form = .gross
        NSApp.setActivationPolicy(.regular)
        setze(a, in: gross.flaeche)
        huelle.melde("fenster.form", ["form": "gross"])
        // Bis die Seite wieder groß gezeichnet ist, deckt sie das Standbild noch ab.
        if let v = standbild { gross.flaeche.addSubview(v) }
        let v = standbild
        standbild = nil
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { v?.removeFromSuperview() }
    }

    // MARK: Zeigen und verstecken

    /// Von der App aus: Menüleiste, Schließknopf, Dock. Die Seite erfährt es und zeichnet sich passend.
    func zeige(_ f: Form) {
        if let b = start { return b.schluss(f) }
        let neu = f != form
        // Wer nur zu Besuch in der Ecke war, macht nichts auf: Dann läuft das Gespräch schon.
        let auf = f == .gross && besuch == nil && (neu || !(gross.isVisible || gross.isMiniaturized))
        endeBesuch()
        klein.level = .floating
        versteckt = false
        if neu { huelle.melde("fenster.form", ["form": .text(f.rawValue)]) }
        stelle(f)
        if f == .gross {
            standbild?.removeFromSuperview()
            standbild = nil
            if auf { gross.nachLinks() }
            if NSApp.isHidden { NSApp.unhide(nil) }
            gross.deminiaturize(nil)
            gross.makeKeyAndOrderFront(nil)
            NSApp.activate()
            siehNachGross()
            if auf { huelle.melde("fenster.auf") }
        } else {
            klein.orderFrontRegardless()
            if !neu { raeumeGross(); blende() }
        }
        beiWechsel()
    }
    /// Kam das große Fenster wirklich nach vorn? Gleich nach dem Verbergen oder nach einem Besuch in der Ecke lehnt macOS die Bitte manchmal ab, dann bittet er noch einmal.
    /// War es einmal vorn, ist Schluss: Wer danach woandershin klickt, wird nicht zurückgeholt.
    private func siehNachGross() {
        vorholen += 1
        let diese = vorholen
        Task { @MainActor [weak self] in
            for blick in 1...36 {
                try? await Task.sleep(for: .milliseconds(50))
                guard let self, self.vorholen == diese, self.form == .gross, self.besuch == nil, self.start == nil else { return }
                // Auch ein eigener Dialog davor heißt: L.E.O. ist vorn.
                if self.gross.isVisible, !NSApp.isHidden, self.gross.isKeyWindow || (NSApp.isActive && NSApp.keyWindow != nil) { return }
                guard blick % 6 == 0 else { continue }
                if NSApp.isHidden { NSApp.unhide(nil) }
                self.gross.makeKeyAndOrderFront(nil)
                NSApp.activate()
                if blick == 18 { self.holeUeberSystem() }
            }
        }
    }
    /// Wer „Öffne das große Fenster“ sagt, klickt dabei nichts an, und dann lässt macOS ein Programm nicht von selbst nach vorn. Der Weg, den auch das Dock nimmt, geht trotzdem.
    /// Höchstens alle zehn Sekunden, denn das System meldet sich darauf mit demselben Wunsch zurück.
    private func holeUeberSystem() {
        guard Bundle.main.bundleURL.pathExtension == "app", -geholt.timeIntervalSinceNow > 10 else { return }
        geholt = Date()
        let w = NSWorkspace.OpenConfiguration()
        w.activates = true
        w.addsToRecentItems = false
        NSWorkspace.shared.openApplication(at: Bundle.main.bundleURL, configuration: w)
    }
    /// Die kleine Form auf ausdrücklichen Wunsch: Sie bleibt liegen.
    func zeigeKleinUndBleib() { merkeBleibt(true); zeige(.klein) }
    func verstecke() {
        vorholen += 1
        if let b = start { merkeBleibt(false); return b.schluss(.klein) }
        merkeBleibt(false)
        if form == .gross { zeige(.klein) }
        endeBesuch()
        klein.level = .floating
        raeumeGross()
        versteckt = true
        klein.orderOut(nil)
        beiWechsel()
    }
    /// Die Seite wohnt ab jetzt klein. Stand das große Fenster während eines Besuchs noch offen, geht es mit, statt leer stehen zu bleiben.
    private func raeumeGross() {
        standbild?.removeFromSuperview()
        standbild = nil
        guard form == .klein, !danachKlein else { return }
        if gross.styleMask.contains(.fullScreen) { danachKlein = true; gross.toggleFullScreen(nil) } else { gross.orderOut(nil) }
    }
    func stelleBleibt(_ b: Bool) {
        guard b != bleibt else { return }
        merkeBleibt(b)
        guard form == .klein else { return beiWechsel() }
        if var s = besuch { if s.zurueck != .gross { s.zurueck = b ? .platz : .weg; besuch = s } } else if b, versteckt { zeige(.klein) } else if !b, !versteckt { if let s = klein.screen ?? NSScreen.linker { besuche(.weg, s) } }
        beiWechsel()
    }
    private func merkeBleibt(_ b: Bool) { bleibt = b; Merker.setze("klein.bleibt", b) }

    /// Sieht der Nutzer die Seite gerade wirklich?
    var wirdGesehen: Bool { start != nil || form == .gross && gross.isKeyWindow && !NSApp.isHidden && gross.occlusionState.contains(.visible) }

    /// Die Seite bittet um eine Form: ein Knopf darin, „mach dich groß“, oder etwas, das nur im großen Fenster Platz hat.
    private func bitte(_ f: Form, blase b: Bool) {
        blase = f == .klein && b
        if let b = start { if f == .klein { merkeBleibt(true); b.schluss(f) }; return }
        if f == form {
            // Zu Besuch ist das Fenster von Anfang an groß genug.
            if f == .klein, besuch == nil, !versteckt { lege() }
            return
        }
        endeBesuch()
        if f == .klein { merkeBleibt(true) } else { klein.level = .floating }
        stelle(f)
        standbild?.removeFromSuperview()
        standbild = nil
    }
    private func stelle(_ f: Form) {
        let neu = f != form
        form = f
        if neu { versteckt = false; blase = false; wechsle(); beiWechsel() } else if f == .klein { lege() }
    }

    private func wechsle() {
        guard let a = seite?.ansicht else { return }
        if form == .gross {
            klein.orderOut(nil)
            setze(a, in: gross.flaeche)
            NSApp.setActivationPolicy(.regular)
            gross.makeKeyAndOrderFront(nil)
            gross.makeFirstResponder(a)
            // Erst nach dem Wechsel der Rolle nimmt das System die Bitte an, nach vorn zu kommen.
            DispatchQueue.main.async { [gross] in NSApp.activate(); gross.rueckeKnoepfe() }
        } else if gross.styleMask.contains(.fullScreen) {
            danachKlein = true
            gross.toggleFullScreen(nil)
        } else {
            gross.orderOut(nil)
            setze(a, in: klein.nahfeld)
            klein.alphaValue = 0
            lege()
            if !versteckt {
                klein.orderFrontRegardless()
                // Einen Augenblick später hat die Seite ihre kleine Form gezeichnet.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.09) { [weak self] in self?.blende() }
            }
            NSApp.setActivationPolicy(.accessory)
        }
    }
    private func setze(_ a: NSView, in f: NSView) {
        a.removeFromSuperview()
        a.frame = f.bounds
        a.autoresizingMask = [.width, .height]
        f.addSubview(a)
    }

    // MARK: Lage

    private static func nummer(_ s: NSScreen) -> CGDirectDisplayID? { s.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID }
    private static var ruhig: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }

    /// Legt die kleine Form an ihren Platz. Kommt eine Sprechblase dazu, bleibt der Kern stehen.
    private func lege() {
        if besuch != nil { return erscheineOhneFahrt() }
        guard let s = NSScreen.screens.first(where: { Self.nummer($0) == daheim }) ?? NSScreen.linker else { return }
        lage = Kleinform(kern: platz.rahmen(Kleinform.kern, in: s.visibleFrame), blase: blase, in: s.visibleFrame)
        sageLage()
        setzeRahmen(lage.fenster)
    }
    private func erscheineOhneFahrt() {
        guard let f = besuch?.schirm.visibleFrame else { return }
        lage = Kleinform(kern: Kleinform.besuch(platz, in: f), blase: true, in: f)
        sageLage()
        setzeRahmen(flaeche)
    }
    /// Wo das kleine Fenster liegen soll, und wo es herkommt.
    private var flaeche: CGRect {
        guard let b = besuch, b.arbeit else { return lage.fenster }
        return Arbeitsform.lage(Arbeitsform.gemerkt(Merker.text("platz.arbeit")), b.schirm.visibleFrame)
    }
    private func daneben(_ r: CGRect) -> CGRect { Self.ruhig ? r : arbeitet ? Arbeitsform.daneben(r) : Kleinform.daneben(r, rechts: lage.rechts) }
    private func setzeRahmen(_ r: CGRect) {
        stelltSelbst += 1
        klein.setFrame(r, display: true)
        stelltSelbst -= 1
    }
    /// Sagt der Seite, auf welcher Seite der Kern steht und ob die Sprechblase darunter Platz hat.
    private func sageLage() {
        let l = !lage.rechts && !arbeitet, u = lage.unten && !arbeitet
        seite?.ansicht.evaluateJavaScript("(b=>{if(!b)return;const w=()=>['links','drunter','arbeit'].map(k=>b.hasAttribute('data-'+k))+'',v=w();b.toggleAttribute('data-links',\(l));b.toggleAttribute('data-drunter',\(u));b.toggleAttribute('data-arbeit',\(arbeitet));if(v!==w())dispatchEvent(new Event('resize'))})(document.body)", completionHandler: nil)
    }
    /// - Parameter a: Anfang der Fahrt; ohne Angabe von dort, wo er gerade ist.
    private func fahre(von a: CGRect?, nach z: CGRect, sichtbar: Bool, _ dauer: Double, danach: @escaping () -> Void = {}) {
        fahrt += 1
        stelltSelbst += 1
        let diese = fahrt
        if let a {
            klein.alphaValue = 0
            klein.setFrame(a, display: true)
        }
        klein.orderFrontRegardless()
        // Hinein erst, wenn die Seite sich klein gezeichnet hat.
        DispatchQueue.main.asyncAfter(deadline: .now() + (a == nil ? 0 : 0.07)) { [weak self, klein] in
            NSAnimationContext.runAnimationGroup({ c in
                c.duration = dauer
                c.timingFunction = sichtbar ? CAMediaTimingFunction(controlPoints: 0.16, 0.9, 0.24, 1) : CAMediaTimingFunction(name: .easeIn)
                klein.animator().alphaValue = sichtbar ? 1 : 0
                klein.animator().setFrame(z, display: true)
            }, completionHandler: {
                MainActor.assumeIsolated {
                    guard let self else { return }
                    self.stelltSelbst -= 1
                    if self.fahrt == diese { danach() }
                }
            })
        }
    }
    private func blende() {
        NSAnimationContext.runAnimationGroup { [klein] in $0.duration = 0.18; klein.animator().alphaValue = 1 }
    }
    /// Eine der vier Ecken. Er zeigt gleich, wo das ist.
    func stelleEcke(_ e: Platz.Ecke) {
        merke(Platz(e))
        guard form == .klein, !versteckt else { return }
        lege()
    }
    private func merke(_ p: Platz) { platz = p; Merker.setze("platz", p.merken) }

    /// Das Glas hinter der Seite folgt ihrer Farbe, auch wenn sie anders eingestellt ist als das System.
    private func passeAn(_ f: NSColor?) {
        guard let c = f?.usingColorSpace(.sRGB) else { return }
        let hell = 0.3 * c.redComponent + 0.59 * c.greenComponent + 0.11 * c.blueComponent > 0.5
        gross.appearance = NSAppearance(named: hell ? .aqua : .darkAqua)
    }

    /// Hingelegt vom Nutzer: Dort liegt er ab jetzt, auf jedem Bildschirm im selben Abstand zur Ecke.
    func windowDidMove(_ n: Notification) {
        guard n.object as? NSWindow === klein, stelltSelbst == 0, form == .klein, !versteckt, let s = klein.screen else { return }
        if arbeitet { return rasteEin() }
        let f = klein.frame, k = CGRect(x: f.minX + lage.kernX, y: f.maxY - lage.kernY - Kleinform.kern.height, width: Kleinform.kern.width, height: Kleinform.kern.height)
        merke(Platz(k, in: s.visibleFrame))
        if besuch != nil { besuch?.schirm = s; if besuch?.zurueck != .platz { return } }
        daheim = Self.nummer(s)
    }
    /// Beim Bedienen rastet er oben ein, sobald losgelassen ist: Mitte, links oder rechts. Sein gewöhnlicher Platz bleibt davon unberührt.
    private func rasteEin() {
        einrasten?.cancel()
        einrasten = Task { @MainActor [weak self] in
            repeat { try? await Task.sleep(for: .milliseconds(140)) } while !Task.isCancelled && NSEvent.pressedMouseButtons & 1 == 1
            guard !Task.isCancelled, let self, let b = self.besuch, b.arbeit, !b.geht, let s = self.klein.screen else { return }
            self.besuch?.schirm = s
            Merker.setze("platz.arbeit", Arbeitsform.naechste(self.klein.frame, s.visibleFrame))
            self.fahre(von: nil, nach: self.flaeche, sichtbar: true, 0.26)
        }
    }
    /// Schließen heißt klein werden. Leo bleibt da: an seinem Platz oder nur für einen Augenblick, damit man sieht, wo er auftaucht.
    func windowShouldClose(_ w: NSWindow) -> Bool {
        zeige(.klein)
        if !bleibt, !danachKlein { if let s = klein.screen ?? NSScreen.linker { besuche(.weg, s) } }
        return false
    }
    func windowDidResize(_ n: Notification) { if n.object as? NSWindow === gross { gross.rueckeKnoepfe() } }
    func windowDidBecomeKey(_ n: Notification) {
        guard n.object as? NSWindow === gross else { return }
        gross.rueckeKnoepfe()
        // Er ist gerade zu Besuch, und jemand holt das große Fenster nach vorn: Dann gehört die Seite sofort dorthin.
        guard besuch?.zurueck == .gross else { return }
        if form == .klein { zeige(.gross) } else { endeBesuch(); beiWechsel() }
    }
    func windowDidResignKey(_ n: Notification) { if n.object as? NSWindow === gross { gross.rueckeKnoepfe() } }
    func windowDidChangeOcclusionState(_ n: Notification) { if n.object as? NSWindow === gross { gross.rueckeKnoepfe() } }
    func windowDidExitFullScreen(_ n: Notification) {
        gross.rueckeKnoepfe()
        guard danachKlein else { return }
        danachKlein = false
        guard form == .klein else { return }
        wechsle()
        if !bleibt { if let s = klein.screen ?? NSScreen.linker { besuche(.weg, s) } }
    }
}

/// Das letzte Bild einer Seite, falls es gleich zu haben ist. Ist ihr Fenster verdeckt, zeichnet der Browserkern nicht, und die Antwort kann ganz ausbleiben: Länger als einen Wimpernschlag wartet darauf niemand.
@MainActor
final class Standbild {
    private var fort: CheckedContinuation<NSImage?, Never>?
    private func fertig(_ b: NSImage?) {
        fort?.resume(returning: b)
        fort = nil
    }
    static func von(_ a: WKWebView, hoechstens: Double = 0.25) async -> NSImage? {
        let s = Standbild(), k = WKSnapshotConfiguration()
        // Das schon gezeichnete Bild genügt. Auf ein neues zu warten hieße, auf den nächsten Takt des Bildschirms zu warten.
        k.afterScreenUpdates = false
        return await withCheckedContinuation { c in
            s.fort = c
            a.takeSnapshot(with: k) { b, _ in s.fertig(b) }
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(hoechstens))
                s.fertig(nil)
            }
        }
    }
}

/// Die kleine Form: rahmenlos, durchsichtig, nimmt anderen Programmen nicht die Tastatur weg.
final class Kleinfenster: NSPanel {
    let nahfeld: Nahfeld
    init(groesse: NSSize) {
        nahfeld = Nahfeld(frame: NSRect(origin: .zero, size: groesse))
        super.init(contentRect: NSRect(origin: .zero, size: groesse), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        hidesOnDeactivate = false
        // Cmd+H verbirgt das große Fenster. Gerufen kommt er trotzdem.
        canHide = false
        becomesKeyOnlyIfNeeded = true
        isReleasedWhenClosed = false
        isExcludedFromWindowsMenu = true
        title = "L.E.O."
        contentView = nahfeld
    }
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

/// Merkt, wenn der Mauszeiger kommt und geht, auch ohne dass das Fenster vorn ist.
final class Nahfeld: NSView {
    var beiNaehe: (Bool) -> Void = { _ in }
    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self, userInfo: nil))
    }
    override func mouseEntered(with e: NSEvent) { beiNaehe(true) }
    override func mouseExited(with e: NSEvent) { beiNaehe(false) }
}

extension NSScreen {
    /// Der linke Bildschirm. Nur dort zeigt sich L.E.O. von selbst.
    static var linker: NSScreen? { screens.min { ($0.frame.minX, -$0.frame.maxY) < ($1.frame.minX, -$1.frame.maxY) } }
}

/// Die große Form: Glas über die ganze Fläche, die drei Knöpfe auf Höhe der Kopfzeile.
final class Grossfenster: NSWindow {
    let flaeche = NSVisualEffectView()
    init(breite: Double, hoehe: Double) {
        super.init(contentRect: NSRect(x: 0, y: 0, width: breite, height: hoehe), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        title = "L.E.O."
        titlebarAppearsTransparent = true
        titleVisibility = .hidden
        titlebarSeparatorStyle = .none
        tabbingMode = .disallowed
        collectionBehavior = [.fullScreenPrimary]
        contentMinSize = NSSize(width: 1000, height: 640)
        isReleasedWhenClosed = false
        isMovableByWindowBackground = false
        flaeche.material = .hudWindow
        flaeche.blendingMode = .behindWindow
        flaeche.state = .followsWindowActiveState
        contentView = flaeche
        center()
        setFrameAutosaveName("gross")
    }
    /// Geht das Fenster neu auf, dann auf dem linken Bildschirm, auch wenn es zuletzt auf einen anderen gezogen war.
    func nachLinks() {
        guard !styleMask.contains(.fullScreen), let v = NSScreen.linker?.visibleFrame, !v.contains(NSPoint(x: frame.midX, y: frame.midY)) else { return }
        let b = min(frame.width, v.width), h = min(frame.height, v.height)
        setFrame(NSRect(x: v.midX - b / 2, y: v.midY - h / 2, width: b, height: h), display: false)
    }
    /// Von selbst säßen die Knöpfe zu hoch. Im Vollbild ordnet das System sie.
    func rueckeKnoepfe() {
        guard !styleMask.contains(.fullScreen), let zu = standardWindowButton(.closeButton), let ab = standardWindowButton(.miniaturizeButton), let zoom = standardWindowButton(.zoomButton), let leiste = zu.superview?.superview else { return }
        let hoehe: CGFloat = 82, schritt: CGFloat = max(20, ab.frame.minX - zu.frame.minX)
        leiste.frame = NSRect(x: leiste.frame.minX, y: frame.height - hoehe, width: leiste.frame.width, height: hoehe)
        for (i, k) in [zu, ab, zoom].enumerated() {
            let x: CGFloat = 24 + CGFloat(i) * schritt, y: CGFloat = (hoehe - k.frame.height) / 2
            k.setFrameOrigin(NSPoint(x: x, y: y))
        }
    }
}

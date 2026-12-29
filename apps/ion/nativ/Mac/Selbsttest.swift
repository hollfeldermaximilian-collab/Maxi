#if PRUEFUNG
import AppKit
import AVFoundation
import IonGeraet
import IonKern
import WebKit

/// Prüffassung der Mac-App: `Ion --selbsttest <Ordner> [--fotos]`. Sie sieht nach, ob Seite, Brücke, Fenster und Stimme zusammenspielen,
/// schreibt `ergebnis<Lauf>.json` und Bilder der eigenen Seite in den Ordner und beendet sich.
/// Alles, was nach außen ginge oder um Erlaubnis bäte, ist hier abgeschaltet.
@MainActor
enum Selbsttest {
    static let ordner: URL = {
        let a = CommandLine.arguments, i = a.firstIndex(of: "--selbsttest").map { $0 + 1 } ?? a.count
        let u = i < a.count ? URL(filePath: a[i], directoryHint: .isDirectory) : FileManager.default.temporaryDirectory.appending(path: "ion-pruefung", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        return u
    }()
    /// Beim ersten Lauf ist alles leer wie nach dem Installieren, beim zweiten muss der Rest noch da sein.
    static let zweiter = Merker.ja("war.da")
    private static let fotos = CommandLine.arguments.contains("--fotos")

    static let zusatz = """
    self.__fehler=[];addEventListener('error',e=>__fehler.push(String(e.message||e.type).slice(0,300)));addEventListener('unhandledrejection',e=>__fehler.push('Zusage: '+String(e.reason?.message||e.reason).slice(0,300)));
    self.__klicks=[];addEventListener('click',e=>__klicks.push([e.clientX,e.clientY]),true);

    """ + (zweiter ? "" : "localStorage.clear();\n")

    /// Sperrt alles, was außerhalb dieses Programms etwas bewirkt.
    static func sperre(_ h: Huelle) {
        for n in h.kann where ["telefon.", "nachricht.", "mail.", "freigabe.frage", "freigabe.oeffne", "bildschirm.sehen", "adresse.", "programm.", "datei.", "kurzbefehl.", "anmeldung.", "musik.tu", "system.lautstaerke", "verstand.senden", "verstand.einrichten", "kopplung."].contains(where: n.hasPrefix) {
            h.biete(n) { _ in throw IonFehler.nichtErlaubt("Im Selbsttest gesperrt.") }
        }
        h.biete("verstand.vorwaermen") { _ in [:] }
    }

    private static var punkte: [Wert] = []
    private static func punkt(_ name: String, _ gut: Bool, _ wert: Any? = nil) {
        let w = wert.map { "\($0)" } ?? ""
        punkte.append(["name": .text(name), "gut": .ja(gut), "wert": .text(String(w.prefix(400)))])
        print("\(gut ? "gut " : "FEHL")  \(name)\(w.isEmpty ? "" : ": \(w.prefix(400))")")
        fflush(stdout)
    }

    static func laufe(_ l: Leitung, _ s: Seite) {
        // Was auch geschieht: Nach drei Minuten ist Schluss.
        Task { try? await Task.sleep(for: .seconds(180)); punkt("Zeitgrenze", false, "nicht fertig geworden"); schluss(l) }
        Task {
            var ereignisse: [(String, Wert)] = []
            l.ion.huelle.hoere { ereignisse.append(($0, $1)) }
            func warte(_ sekunden: Double, _ bis: () -> Bool) async -> Bool {
                for _ in 0..<Int(sekunden * 20) { if bis() { return true }; try? await Task.sleep(for: .milliseconds(50)) }
                return bis()
            }
            func js(_ t: String) async -> Any? { do { return try await s.fuehreAus(t) } catch { return "Fehler: \((error as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? error.localizedDescription)" } }
            func zahlen(_ w: Any?) -> [Double] { (w as? [Any])?.map { ($0 as? NSNumber)?.doubleValue ?? .nan } ?? [] }

            let von = Date()
            var lebt = false
            while !lebt, von.timeIntervalSinceNow > -20 { lebt = await js("return !!document.body?.dataset.z") as? Bool ?? false; try? await Task.sleep(for: .milliseconds(100)) }
            punkt("Seite lebt", lebt, String(format: "%.1f s", -von.timeIntervalSinceNow))

            guard zweiter else {
                try? await Task.sleep(for: .seconds(3))
                await bild(l, s, "einrichtung")
                let text = await js("return document.body.innerText") as? String
                punkt("Erster Start zeigt die Einrichtung im großen Fenster", l.fenster.form == .gross && text?.isEmpty == false)
                _ = await js("localStorage.setItem('ion.eingerichtet','1');localStorage.setItem('ion.probe','7')")
                await fehler(js)
                try? await Task.sleep(for: .seconds(1.5))
                return schluss(l)
            }

            // Brücke
            let kann = (await js("return [...__ionHuelle.kann]") as? [String]) ?? []
            let soll = ["ablage.setze", "abgleich.stand", "adresse.oeffnen", "anmeldung.start", "bildschirm.sehen", "bildschirm.vorne", "datei.oeffnen", "datei.suchen", "erinnerungen.anlegen", "erinnerungen.erledigen", "erinnerungen.lesen", "fenster.form", "kalender.aendern", "kalender.eintragen", "kalender.lesen", "kalender.loeschen", "kontakte.suchen", "kurzbefehl.starten", "mail.entwurf", "mail.lesen", "mail.senden", "mitteilung.loeschen", "mitteilung.planen", "musik.stand", "musik.tu", "nachricht.senden", "ohr.auf", "ohr.modus", "ohr.zu", "programm.oeffnen", "stimme.halt", "stimme.leise", "stimme.sprich", "stimme.stopp", "stimme.weiter", "system.lautstaerke", "system.stand", "tag.gemeldet", "telefon.anrufen", "verstand.einrichten", "verstand.stand", "wetter.lesen"]
            punkt("Alle Aufrufe der Absprachen sind da", soll.allSatisfy(kann.contains), soll.filter { !kann.contains($0) }.joined(separator: " "))
            punkt("Home fehlt auf dem Mac", !kann.contains { $0.hasPrefix("haus.") })
            punkt("Aufruf und Antwort", (await js("const s=await __ionHuelle.tu('system.stand');return typeof s.netz==='string'&&Array.isArray(s.kopfhoerer)")) as? Bool == true)
            punkt("Unbekanntes wird abgelehnt", (await js("try{await __ionHuelle.tu('gibt.es.nicht');return 'nein'}catch(e){return e.message}") as? String)?.hasPrefix("nicht_da|") == true)
            punkt("Ablage schreibt, liest, löscht", (await js("const t=__ionHuelle.tu;await t('ablage.setze',{liste:'probe',id:'a',daten:{text:'Grüße „ß“ 😀',zahl:1.5}});const l=await t('ablage.lies',{liste:'probe'});await t('ablage.loesche',{liste:'probe',id:'a'});const n=await t('ablage.lies',{liste:'probe'});return l.length===1&&l[0].text==='Grüße „ß“ 😀'&&l[0].zahl===1.5&&n.length===0")) as? Bool == true)
            punkt("Einstellungen überleben den Neustart", (await js("return localStorage.getItem('ion.probe')")) as? String == "7")
            punkt("Verstand sagt, was fehlt", (await js("const s=await __ionHuelle.tu('verstand.stand');return s.bereit?'bereit: '+s.name:s.hinweis") as? String).map { !$0.isEmpty && !$0.hasPrefix("Fehler") } ?? false)
            let geteilt = try? await Skript.lauf("on run argv\nreturn (item 1 of argv) & \"|\" & (count of argv)\nend run", ["-x a\"b", "zwei"], fuer: "Probe")
            punkt("Skript bekommt Argumente unverändert", geteilt == "-x a\"b|2", geteilt)

            // Fenster
            punkt("Zweiter Start in der kleinen Form", l.fenster.form == .klein && l.fenster.klein.isVisible && !l.fenster.gross.isVisible)
            try? await Task.sleep(for: .seconds(1))
            await bild(l, s, "klein")
            let ecke = NSPoint(x: l.fenster.klein.frame.maxX, y: l.fenster.klein.frame.minY)
            _ = await js("await __ionHuelle.tu('fenster.form',{form:'klein',breite:400,hoehe:152})")
            let breit = l.fenster.klein.frame
            _ = await js("await __ionHuelle.tu('fenster.form',{form:'klein',breite:132,hoehe:132})")
            punkt("Ecke der kleinen Form bleibt liegen", breit.width == 400 && breit.maxX == ecke.x && breit.minY == ecke.y && l.fenster.klein.frame.maxX == ecke.x, "\(breit)")

            // Verdeckt: Die Uhren der Seite müssen weitergehen.
            l.fenster.verstecke()
            try? await Task.sleep(for: .seconds(1))
            let u = zahlen(await js("let n=0;const a=performance.now(),i=setInterval(()=>n++,100);await __ionHuelle.tu('takt.warte',{ms:6000});clearInterval(i);return [n,performance.now()-a,document.hidden?1:0]"))
            punkt("Uhren laufen ohne sichtbares Fenster", u.count == 3 && u[0] >= 5 && u[1] < 6600, u.count == 3 ? "\(Int(u[0])) von 60 Schlägen, \(Int(u[1])) ms, versteckt \(u[2])" : "\(u)")

            l.fenster.zeige(.gross)
            punkt("Großes Fenster kommt", await warte(3) { l.fenster.gross.isVisible && !l.fenster.klein.isVisible })
            try? await Task.sleep(for: .seconds(1.5))
            await bild(l, s, "gross")
            await klicks(l, js, zahlen)

            // Last in Ruhe
            let last = await verbrauch(s)
            punkt("Last in Ruhe", true, last)

            // Stimme
            if await Stimme.tonGehtAuf(12) {
                ereignisse = []
                let los = Date()
                _ = try? await l.ion.huelle.tu("stimme.sprich", ["id": "p1", "text": "Guten Morgen. Das ist eine Probe."])
                let beginn = await warte(20) { ereignisse.contains { $0.0 == "stimme.beginnt" } }
                punkt("Stimme beginnt", beginn, String(format: "%.2f s", -los.timeIntervalSinceNow))
                punkt("Stimme endet von selbst", await warte(12) { ereignisse.contains { $0.0 == "stimme.ende" } })
            } else { punkt("Abspielen nicht geprüft", true, "Dieser Rechner hat keinen Lautsprecher, der antwortet.") }
            let art = (try? await l.ion.huelle.tu("stimme.liste"))?["art"].alsText
            punkt("Eigene Stimme, nicht die des Systems", art == "ion", art)
            if let p = await l.ion.stimme.probe("Guten Morgen. Heute wird es in Köln sonnig, bei höchstens achtzehn Grad. Um zehn Uhr haben Sie einen Termin.") {
                punkt("Rechnet schneller, als gesprochen wird", p.dauer < Double(p.ton.count) / p.rate, String(format: "%.1f s Ton in %.1f s", Double(p.ton.count) / p.rate, p.dauer))
                schreibe(p.ton, p.rate, ordner.appending(path: "stimme.wav"))
            }
            if fotos { await skripte() }
            await fehler(js)
            schluss(l)
        }
    }

    private static func fehler(_ js: (String) async -> Any?) async {
        let f = (await js("return __fehler")) as? [String] ?? ["unlesbar"]
        punkt("Keine Fehler in der Seite", f.isEmpty, f.joined(separator: " · "))
    }

    /// Klicks in der Kopfzeile müssen bei der Seite ankommen, die drei Knöpfe des Fensters beim Fenster.
    private static func klicks(_ l: Leitung, _ js: (String) async -> Any?, _ zahlen: (Any?) -> [Double]) async {
        let f = l.fenster.gross, h = f.frame.height
        _ = await js("__klicks.length=0")
        for y in [20.0, 41, 300] {
            for art in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                if let e = NSEvent.mouseEvent(with: art, location: NSPoint(x: 330, y: h - y), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: f.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: art == .leftMouseDown ? 1 : 0) { f.sendEvent(e) }
                try? await Task.sleep(for: .milliseconds(60))
            }
        }
        try? await Task.sleep(for: .milliseconds(400))
        let k = (await js("return __klicks.map(k=>k[1])") as? [Any])?.compactMap { ($0 as? NSNumber)?.doubleValue } ?? []
        punkt("Klicks in der Kopfzeile kommen an", [20.0, 41, 300].allSatisfy { y in k.contains { abs($0 - y) < 2 } }, k)
        guard let zu = f.standardWindowButton(.closeButton), let rahmen = f.contentView?.superview else { return punkt("Fensterknöpfe", false) }
        let m = zu.convert(NSPoint(x: zu.bounds.midX, y: zu.bounds.midY), to: nil)
        punkt("Fensterknöpfe sitzen in der Kopfzeile und sind klickbar", rahmen.hitTest(rahmen.convert(m, from: nil)) === zu && abs(h - m.y - 41) < 3, "\(Int(m.x)), \(Int(h - m.y)) von oben")
    }

    private static func verbrauch(_ s: Seite) async -> String {
        try? await Task.sleep(for: .seconds(4))
        var t: [String] = []
        let web = (s.ansicht.value(forKey: "_webProcessIdentifier") as? NSNumber)?.int32Value ?? 0
        for (n, p) in [("App", getpid()), ("Seite", web)] where p > 0 {
            let r = (try? await Programm.lauf("/bin/ps", ["-o", "pcpu=,rss=", "-p", "\(p)"], frist: 5))?.split(separator: " ").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) } ?? []
            if r.count == 2 { t.append("\(n) \(r[0]) % Prozessor, \((Int(r[1]) ?? 0) / 1024) MB") }
        }
        return t.joined(separator: "; ")
    }

    /// Übersetzt die Skripte, ohne sie auszuführen. Nur auf GitHub, denn dabei kann das jeweilige Programm starten.
    private static func skripte() async {
        for (name, kennung, text) in Postdienst.skripte + Rufdienst.skripte + Musikdienst.skripte where Skript.da(kennung) {
            do {
                _ = try await Programm.lauf("/usr/bin/osacompile", ["-o", ordner.appending(path: "probe.scpt").path(percentEncoded: false), "-e", text], frist: 40)
                punkt("Skript \(name) ist lesbar", true)
            } catch { punkt("Skript \(name) ist lesbar", false, IonFehler.aus(error).satz) }
        }
    }

    // MARK: Bilder

    /// Bild der eigenen Seite, auf Nachtblau gelegt, weil sie durchsichtig ist. Mit `--fotos` wartet der Lauf, bis draußen der ganze Schirm fotografiert ist.
    private static func bild(_ l: Leitung, _ s: Seite, _ name: String) async {
        let k = WKSnapshotConfiguration()
        k.afterScreenUpdates = true
        if let b = try? await s.ansicht.takeSnapshot(configuration: k) {
            let g = NSImage(size: b.size, flipped: false) { r in NSColor(srgbRed: 0.03, green: 0.06, blue: 0.12, alpha: 1).set(); r.fill(); b.draw(in: r); return true }
            if let t = g.tiffRepresentation, let d = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? d.write(to: ordner.appending(path: "seite-\(name).png")) }
            punkt("Bild \(name)", true, "\(Int(b.size.width)) × \(Int(b.size.height))")
        } else { punkt("Bild \(name)", false) }
        guard fotos else { return }
        let fertig = ordner.appending(path: "weiter-\(name)").path(percentEncoded: false)
        FileManager.default.createFile(atPath: ordner.appending(path: "bereit-\(name)").path(percentEncoded: false), contents: nil)
        for _ in 0..<60 where !FileManager.default.fileExists(atPath: fertig) { try? await Task.sleep(for: .milliseconds(250)) }
    }

    private static func schreibe(_ t: [Float], _ rate: Double, _ u: URL) {
        guard let f = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: rate, channels: 1, interleaved: true), let p = AVAudioPCMBuffer(pcmFormat: f, frameCapacity: AVAudioFrameCount(t.count)), let k = p.int16ChannelData,
              let d = try? AVAudioFile(forWriting: u, settings: f.settings, commonFormat: .pcmFormatInt16, interleaved: true) else { return }
        for (i, x) in t.enumerated() { k[0][i] = Int16(max(-1, min(1, x)) * 32767) }
        p.frameLength = AVAudioFrameCount(t.count)
        try? d.write(from: p)
    }

    private static var aus = false
    private static func schluss(_ l: Leitung) {
        guard !aus else { return }
        aus = true
        let gut = punkte.allSatisfy { $0["gut"].alsJa == true }
        try? Data(Wert.objekt(["gut": .ja(gut), "punkte": .liste(punkte)]).json().utf8).write(to: ordner.appending(path: "ergebnis\(zweiter ? 2 : 1).json"))
        l.ion.beende()
        UserDefaults.standard.synchronize()
        if zweiter {
            if let k = Bundle.main.bundleIdentifier { UserDefaults.standard.removePersistentDomain(forName: k) }
            WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { exit(gut ? 0 : 1) }
        } else { exit(gut ? 0 : 1) }
    }
}
#endif

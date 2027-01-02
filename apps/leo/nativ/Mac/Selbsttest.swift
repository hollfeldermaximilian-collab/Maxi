#if PRUEFUNG
import AppKit
import AVFoundation
import LeoGeraet
import LeoKern
import PDFKit
import Speech
import WebKit

/// Prüffassung der Mac-App: `Leo --selbsttest <Ordner> [--fotos] [--netz]`. Sie sieht nach, ob Seite, Brücke, Fenster und Stimme zusammenspielen,
/// schreibt `ergebnis<Lauf>.json` und Bilder der eigenen Seite in den Ordner und beendet sich.
/// Alles, was nach außen ginge oder um Erlaubnis bäte, ist hier abgeschaltet. Nur `--netz` ruft öffentliche Bilder und Wetter ab, wie es die Oberfläche tut.
@MainActor
enum Selbsttest {
    static let ordner: URL = {
        let a = CommandLine.arguments, i = a.firstIndex(of: "--selbsttest").map { $0 + 1 } ?? a.count
        let u = i < a.count ? URL(filePath: a[i], directoryHint: .isDirectory) : FileManager.default.temporaryDirectory.appending(path: "leo-pruefung", directoryHint: .isDirectory)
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
        for n in h.kann where ["bildschirm.foto", "werk.beginne", "werk.tu", "werk.zurueck", "system.aussehen", "recht.neu", "app.neustart", "anordnung.legen", "arbeit.", "besitzer.pruefen", "wolke.waehlen", "wolke.kennwort", "telefon.", "nachricht.", "mail.", "freigabe.frage", "freigabe.oeffne", "bildschirm.sehen", "blickschutz.setze", "adresse.", "programm.", "datei.", "zwischenablage.", "ordnen.", "projekt.", "spiele.start", "spiele.dazu", "spiele.weg", "spiele.zeigen", "spielstand.sichern", "spielstand.zurueck", "spielstand.zeigen", "leistung.modus", "leistung.schliessen", "leistung.raeume", "leistung.zurueck", "leistung.autostart.setze", "leistung.einstellung", "steuern.sehen", "steuern.tu", "steuern.vorab", "zeigen.sehen", "zeigen.male", "kurzbefehl.", "anmeldung.", "musik.tu", "system.helligkeit", "system.lautstaerke", "ton.waehle", "verstand.senden", "verstand.einrichten", "konto."].contains(where: n.hasPrefix) {
            h.biete(n) { _ in throw LeoFehler.nichtErlaubt("Im Selbsttest gesperrt.") }
        }
        h.biete("verstand.vorwaermen") { _ in [:] }
    }

    private static var punkte: [Wert] = []
    /// Hinter jedem Punkt steht, wie lange der Lauf schon dauert. So ist zu sehen, wo es hängt.
    nonisolated private static let beginn = Date()
    /// - Parameter streng: Sonst ist ein schlechtes Ergebnis nur ein Hinweis („hinw“), kein Fehler.
    private static func punkt(_ name: String, _ gut: Bool, _ wert: Any? = nil, streng: Bool = true) {
        let w = wert.map { "\($0)" } ?? ""
        punkte.append(["name": .text(name), "gut": .ja(gut || !streng), "hinweis": .ja(!gut && !streng), "wert": .text(String(w.prefix(400)))])
        print("\(gut ? "gut " : streng ? "FEHL" : "hinw")  \(name)\(w.isEmpty ? "" : ": \(w.prefix(400))") [\(Int(-beginn.timeIntervalSinceNow)) s]")
        fflush(stdout)
    }
    /// Die Rechner von GitHub sind geteilt und haben keinen Grafikkern. Was nur von der Geschwindigkeit abhängt, ist dort ein Hinweis; gemessen wird trotzdem.
    private static let langsam = fotos || ProcessInfo.processInfo.environment["CI"] != nil
    /// Alles außer der Rechenzeit der Stimme ist geprüft.
    private static var wesentliches = false

    /// Steht der Hauptfaden still, steht die ganze App. Ein eigener Faden merkt das und schreibt auf, woran er hängt.
    private static func bewache() {
        let puls = Puls()
        Thread.detachNewThread {
            var gezeigt = 0
            while gezeigt < 3 {
                DispatchQueue.main.async { puls.schlag() }
                Thread.sleep(forTimeInterval: 1)
                guard puls.stille > 4 else { continue }
                gezeigt += 1
                print("steht   Hauptfaden seit \(Int(puls.stille)) s, nach \(Int(-beginn.timeIntervalSinceNow)) s Laufzeit")
                for z in Self.kette() { print("steht   \(z)") }
                fflush(stdout)
                while puls.stille > 4 { Thread.sleep(forTimeInterval: 0.5) }
                print("steht   läuft wieder, nach \(Int(-beginn.timeIntervalSinceNow)) s Laufzeit")
                fflush(stdout)
            }
        }
    }
    /// Steht dagegen die Seite still, sind es die Prozesse des Browserkerns. In sie hineinsehen darf nur der Verwalter, den gibt es ohne Kennwort nur auf GitHub.
    private static func bewacheSeite(_ s: Seite) {
        guard ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true" else { return }
        let puls = Puls()
        Task {
            var gezeigt = 0
            while gezeigt < 3 {
                s.ansicht.evaluateJavaScript("1") { _, _ in puls.schlag() }
                try? await Task.sleep(for: .seconds(2))
                guard puls.stille > 12 else { continue }
                gezeigt += 1
                var ton = false
                for (name, feld) in [("Seite", "_webProcessIdentifier"), ("Grafik", "_gpuProcessIdentifier")] {
                    guard s.ansicht.responds(to: Selector((feld))), let nr = s.ansicht.value(forKey: feld) as? Int, nr > 0 else { continue }
                    let zeilen = await Task.detached { Self.kette(nr, verwalter: true) }.value
                    print("steht   \(name) seit \(Int(puls.stille)) s, nach \(Int(-beginn.timeIntervalSinceNow)) s Laufzeit")
                    for z in zeilen { print("steht   \(z)") }
                    ton = ton || zeilen.contains { $0.contains("CoreAudio") }
                }
                // Auf den Macs von GitHub antwortet der Tondienst des Systems manchmal minutenlang nicht, und jede Seite mit Ton steht so lange.
                // Dann zeigt das Protokoll, worauf er wartet, und er beginnt neu: Der Rest soll trotzdem geprüft werden.
                if ton {
                    for z in await Task.detached(operation: { Self.tondienst() }).value { print("steht   \(z)") }
                    punkt("Der Tondienst dieses Macs antwortet", false, "\(Int(puls.stille)) s nicht, darum neu gestartet", streng: false)
                }
                fflush(stdout)
                while puls.stille > 12 { try? await Task.sleep(for: .seconds(1)) }
                print("steht   Seite läuft wieder, nach \(Int(-beginn.timeIntervalSinceNow)) s Laufzeit")
                fflush(stdout)
            }
        }
    }
    nonisolated private static func verwalter(_ a: [String]) -> String {
        let p = Process(), rohr = Pipe()
        p.executableURL = URL(filePath: "/usr/bin/sudo")
        p.arguments = ["-n"] + a
        p.standardOutput = rohr
        p.standardError = FileHandle.nullDevice
        guard (try? p.run()) != nil else { return "" }
        return String(decoding: rohr.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
    }
    nonisolated private static func tondienst() -> [String] {
        let zeilen = verwalter(["/usr/bin/sample", "coreaudiod", "1", "-mayDie", "-file", "/dev/stdout"]).split(separator: "\n").map(String.init)
        let graph = zeilen.drop { !$0.hasPrefix("Call graph") }.prefix { !$0.hasPrefix("Total number") }
        _ = verwalter(["/usr/bin/killall", "-9", "coreaudiod"])
        return ["Tondienst:"] + graph.prefix(220).map { z in String(z.trimmingCharacters(in: CharacterSet(charactersIn: " +!:|")).prefix(150)) }
    }
    nonisolated private static func kette(_ nr: Int = Int(ProcessInfo.processInfo.processIdentifier), verwalter: Bool = false) -> [String] {
        let p = Process(), rohr = Pipe()
        p.executableURL = URL(filePath: verwalter ? "/usr/bin/sudo" : "/usr/bin/sample")
        p.arguments = (verwalter ? ["-n", "/usr/bin/sample"] : []) + ["\(nr)", "1", "-mayDie", "-file", "/dev/stdout"]
        p.standardOutput = rohr
        p.standardError = FileHandle.nullDevice
        guard (try? p.run()) != nil else { return ["keine Messung"] }
        let text = String(decoding: rohr.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        let zeilen = text.split(separator: "\n").map(String.init)
        guard let von = zeilen.firstIndex(where: { $0.contains("com.apple.main-thread") }) else { return ["keine Kette"] }
        // Nur Namen von Aufrufen, keine Pfade.
        let teil = zeilen[von...].prefix(verwalter ? 110 : 60).map { z in String(z.trimmingCharacters(in: CharacterSet(charactersIn: " +!:|")).prefix(150)) }
        return Array(teil)
    }
    private final class Puls: @unchecked Sendable {
        private let sperre = NSLock()
        private var zuletzt = Date()
        func schlag() { sperre.withLock { zuletzt = Date() } }
        var stille: Double { sperre.withLock { -zuletzt.timeIntervalSinceNow } }
    }

    static func laufe(_ l: Leitung, _ s: Seite) {
        _ = beginn
        bewache()
        bewacheSeite(s)
        // Was auch geschieht: Nach drei Minuten ist Schluss, auf langsamen Rechnern nach zehn. Hängen bleiben darf er auch dort nicht.
        Task {
            try? await Task.sleep(for: .seconds(langsam ? 600 : 180))
            punkt("Zeitgrenze", false, wesentliches ? "Die Stimme rechnet noch." : "nicht fertig geworden", streng: !(langsam && wesentliches))
            schluss(l)
        }
        Task {
            var ereignisse: [(String, Wert)] = []
            l.ion.huelle.hoere { ereignisse.append(($0, $1)) }
            func warte(_ sekunden: Double, _ bis: () -> Bool) async -> Bool {
                // Gezählt wird in Blicken, damit ein Ruckler keine Geduld kostet. Dauert aber schon die Frage Sekunden, ist irgendwann trotzdem Schluss.
                let ab = Date()
                for _ in 0..<Int(sekunden * 20) where -ab.timeIntervalSinceNow < sekunden * 3 { if bis() { return true }; try? await Task.sleep(for: .milliseconds(50)) }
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
                _ = await js("localStorage.setItem('ion.eingerichtet','1');localStorage.setItem('ion.profilfrage','1');localStorage.setItem('ion.probe','7')")
                await fehler(js)
                try? await Task.sleep(for: .seconds(1.5))
                return schluss(l)
            }

            // Brücke
            let kann = (await js("return [...__ionHuelle.kann]") as? [String]) ?? []
            let soll = ["profil.oeffnen", "wolke.stand", "wolke.waehlen", "wolke.jetzt", "wolke.kennwort", "wolke.aus", "werk.antwort", "werk.beginne", "werk.dazu", "werk.halt", "werk.pause", "werk.stand", "werk.tu", "werk.zurueck", "system.aussehen", "ton.frei", "bildschirm.foto", "recht.stand", "recht.neu", "app.neustart", "datei.auswahl", "datei.doppelte", "datei.drucken", "datei.grosse", "datei.holen", "datei.kopieren", "datei.packen", "datei.zeigen", "datei.zurueck", "ablage.setze", "adresse.oeffnen", "anmeldung.start", "anordnung.legen", "anordnung.lesen", "arbeit.lesen", "auftakt.lied", "besitzer.pruefen", "besitzer.stand", "bildschirm.sehen", "bildschirm.vorne", "blickschutz.setze", "blickschutz.stand", "boerse.lesen", "datei.binaer", "datei.oeffnen", "datei.suchen", "datei.teilen", "fenster.arbeit", "fenster.ecke", "fenster.form", "fenster.lage", "hintergrund", "hintergrund.sag", "hintergrund.setze", "hintergrund.stand", "kalender.aendern", "kalender.eintragen", "kalender.lesen", "kalender.loeschen", "konto.halt", "konto.ruf", "konto.stand", "kontakte.suchen", "kurzbefehl.starten", "lage.stand", "leistung.autostart", "leistung.autostart.setze", "leistung.einstellung", "leistung.modus", "leistung.programme", "leistung.raeume", "leistung.reste", "leistung.schliessen", "leistung.stand", "leistung.zurueck", "mail.anhaenge", "mail.anhang", "mail.archivieren", "mail.entwurf", "mail.gesendet", "mail.lesen", "mail.senden", "mitteilung.loeschen", "mitteilung.planen", "musik.stand", "musik.tu", "nachricht.senden", "ohr.abschrift", "ohr.auf", "ohr.modus", "ohr.paket", "ohr.zu", "ordnen.tu", "ordnen.vorschau", "ordnen.zurueck", "ordner.anlegen", "ordner.weg", "ort.lesen", "papier.lesen", "programm.fenster", "programm.oeffnen", "programm.offen", "programm.schliessen", "programm.vorn", "ordner.wache", "projekt.halt", "projekt.lies", "projekt.pruefe", "projekt.schreibe", "projekt.stand", "projekt.suche", "projekt.vorschlag", "projekt.waehlen", "projekt.zu", "projekt.zurueck", "rechner.stand", "spiele.bild", "spiele.dazu", "spiele.liste", "spiele.start", "spiele.weg", "spiele.zeigen", "spielstand.finde", "spielstand.liste", "spielstand.sichern", "spielstand.zeigen", "spielstand.zurueck", "start.fertig", "start.setze", "start.spielt", "start.stand", "steuern.ende", "steuern.sehen", "steuern.stand", "steuern.tu", "steuern.vorab", "stimme.halt", "stimme.leise", "stimme.sprich", "stimme.stopp", "stimme.weiter", "system.helligkeit", "system.lautstaerke", "system.stand", "tag.gemeldet", "telefon.anrufen", "ton.geraete", "ton.waehle", "verstand.einrichten", "verstand.kosten", "verstand.stand", "wetter.lesen", "zeigen.male", "zeigen.sehen", "zeigen.weg", "zwischenablage.lesen", "zwischenablage.schreiben"]
            punkt("Alle Aufrufe der Absprachen sind da", soll.allSatisfy(kann.contains), soll.filter { !kann.contains($0) }.joined(separator: " "))
            // Prüfsatz und Person sind erfunden (profil/kiste.py).
            let kiste = (try? Wert(json: #"{"leo":"profil","v":1,"runden":600000,"salz":"WCoIuIo2ggFHCGYcGrOHWA==","wege":[{"n":"AAAAAAAAAAAAAAAA","c":"krF6ig+z1RCHi5tQvx+r4nOKaAkFVEwrZerWyWthk3qsO8Nzy2Cz0u3nDPXlSW8d"},{"n":"DpvyAavG3SmtCQ1K","c":"krF6ig+z1RCHi5tQvx+r4nOKaAkFVEwrZerWyWthk3qsO8Nzy2Cz0u3nDPXlSW8d"}],"inhalt":{"n":"O2WJPzX4PQtJnz3+","c":"nGLHbsEFoneighOWfFlQ2GlsF6LhY/nIb3NdNIvC+SuzSORELm3dEkzJYhxpUzZTr9eGymTHtXjB5HTRFKgl9qWmGUSvSDZCaw/MbsOIZhk="}}"#)) ?? .nichts
            punkt("Das Profil öffnet nur das richtige Kennwort", Profilkiste.oeffne(kiste, "ABCDE fghjk-mnpqr-stuvw")?["felder"]["name"].wort == "Erika Beispiel" && Profilkiste.oeffne(kiste, "abcde-fghjk-mnpqr-stuvx") == nil)
            // Derselbe Prüfsatz wie auf dem PC (WolkeProben.cs): Beide Geräte müssen die Dateien des anderen lesen können.
            let fest = Data(#"{"c":"73gAji8RFHO7OIQgIGwQwKuRbcZsgP4=","n":"AQIDBAUGBwgJCgsM","v":1}"#.utf8), wolke = "gedaechtnis-aaaaaa.leo", schloss = Wolkenschloss.schluessel(" K7MN p2qr-S9TU-v4wx ")
            punkt("Gemeinsames Gedächtnis: dasselbe Schloss wie auf dem PC", schloss.map { k in Wolkenschloss.auf(k, fest, wolke) == Data("Grüße".utf8) && Wolkenschloss.auf(k, fest, "gedaechtnis-bbbbbb.leo") == nil && Wolkenschloss.zu(k, Data("Grüße".utf8), wolke).flatMap { Wolkenschloss.auf(k, $0, wolke) } == Data("Grüße".utf8) } ?? false)
            punkt("Gemeinsames Gedächtnis ist aus, solange niemand einen Ordner wählt", (await js("const s=await __ionHuelle.tu('wolke.stand');return s.an===false&&!s.fehler")) as? Bool == true)
            punkt("Aufruf und Antwort", (await js("const s=await __ionHuelle.tu('system.stand');return typeof s.netz==='string'&&Array.isArray(s.kopfhoerer)")) as? Bool == true)
            // Aufträge vom Handy und das Codewort brauchen die Verschlüsselung des Browserkerns. Den gibt es nur an sicheren Adressen, und ob „ion“ dazu zählt, entscheidet WebKit.
            punkt("Verschlüsseln geht auf der Seite", (await js("if(!self.crypto||!crypto.subtle)return false;const k=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt']);return !!k") as? Bool) == true)
            punkt("Unbekanntes wird abgelehnt", (await js("try{await __ionHuelle.tu('gibt.es.nicht');return 'nein'}catch(e){return e.message}") as? String)?.hasPrefix("nicht_da|") == true)
            punkt("Ablage schreibt, liest, löscht", (await js("const t=__ionHuelle.tu;await t('ablage.setze',{liste:'probe',id:'a',daten:{text:'Grüße „ß“ 😀',zahl:1.5}});const l=await t('ablage.lies',{liste:'probe'});await t('ablage.loesche',{liste:'probe',id:'a'});const n=await t('ablage.lies',{liste:'probe'});return l.length===1&&l[0].text==='Grüße „ß“ 😀'&&l[0].zahl===1.5&&n.length===0")) as? Bool == true)
            punkt("Einstellungen überleben den Neustart", (await js("return localStorage.getItem('ion.probe')")) as? String == "7")
            punkt("Verstand sagt, was fehlt", (await js("const s=await __ionHuelle.tu('verstand.stand');return s.bereit?'bereit: '+s.name:s.hinweis") as? String).map { !$0.isEmpty && !$0.hasPrefix("Fehler") } ?? false)
            punkt("Vollbild lässt sich lesen", (await js("const s=await __ionHuelle.tu('lage.stand');return typeof s.vollbild==='boolean'&&'mikrofon' in s&&typeof s.akku==='boolean'")) as? Bool == true)
            let pult = await js("const t=__ionHuelle.tu,a=await t('anordnung.lesen'),g=await t('ton.geraete').catch(e=>e.message.startsWith('nicht_da|')?{geraete:[]}:null);return [a.schirme,a.fenster.every(f=>f.name&&f.programm&&f.b>0&&!('titel' in f)),!!g].join(' ')") as? String
            punkt("Fensterplätze und Tongeräte lassen sich lesen", pult?.hasSuffix(" true true") == true, pult)
            // Spiele und Leistung: lesen mit den echten Diensten, ändern nur gesperrt. Ins Ergebnis kommen Zahlen, keine Namen. leistung.reste bleibt aus: Für „Downloads“ fragt macOS nach, und hier antwortet niemand.
            let sp = await js("const r=await __ionHuelle.tu('spiele.liste'),s=await __ionHuelle.tu('leistung.stand'),a=await __ionHuelle.tu('leistung.autostart'),p=await __ionHuelle.tu('leistung.programme');return [r.spiele.every(q=>q.id&&q.name&&q.quelle),s.an===false&&s.prozesse>10&&s.ram.frei>1e7&&s.laufwerke.some(d=>d.ganz>d.frei),a.every(q=>q.id&&typeof q.an==='boolean'),p.programme.every(q=>q.id!=='com.apple.finder'||q.sperre)].map(Number).join('')") as? String
            punkt("Spiele, Laufwerke, Autostart und Programme lassen sich lesen", sp == "1111", sp)
            punkt("Ändern ist dort im Selbsttest gesperrt", (await js("const n=[];for(const f of ['spiele.start','leistung.modus','leistung.raeume','leistung.schliessen','leistung.autostart.setze'])try{await __ionHuelle.tu(f,{});n.push(f)}catch(e){if(!e.message.startsWith('nicht_erlaubt|'))n.push(f)}return n.join(' ')") as? String) == "")
            let geteilt = try? await Skript.lauf("on run argv\nreturn (item 1 of argv) & \"|\" & (count of argv)\nend run", ["-x a\"b", "zwei"], fuer: "Probe")
            punkt("Skript bekommt Argumente unverändert", geteilt == "-x a\"b|2", geteilt)

            // Fenster
            let f = l.fenster!
            punkt("Zweiter Start: nichts im Weg, er kommt auf Zuruf", f.form == .klein && f.versteckt && !f.klein.isVisible && !f.gross.isVisible)
            let vorn = NSApp.isActive
            f.rufe()
            let da = await warte(3) { f.klein.isVisible && f.klein.alphaValue > 0.98 }
            let nutzbar = (f.klein.screen ?? NSScreen.main)?.visibleFrame ?? .zero, soll2 = Kleinform(kern: Kleinform.besuch(f.platz, in: nutzbar), blase: true, in: nutzbar).fenster
            punkt("Auf Zuruf erscheint er unten rechts über allem", da && f.zuBesuch && f.klein.level > .floating && abs(f.klein.frame.minX - soll2.minX) < 2 && abs(f.klein.frame.minY - soll2.minY) < 2, "\(f.klein.frame)")
            punkt("und nimmt niemandem die Tastatur", !f.klein.isKeyWindow && NSApp.isActive == vorn)
            _ = await js("document.querySelector('#blase span').textContent='Guten Tag, Sir. Wie kann ich helfen?';document.body.dataset.blase=''")
            let passt = await js("const q=i=>document.getElementById(i).getBoundingClientRect(),k=q('buehne'),b=q('blase');return Math.abs(k.top)<1&&Math.abs(k.right-innerWidth)<1&&k.width===132&&b.top>=k.bottom-1&&b.left>=0&&b.right<=innerWidth&&b.bottom<=innerHeight") as? Bool
            punkt("Kern oben, Sprechblase darunter, beides ganz zu sehen", passt == true)
            // Nach gut einer Sekunde sagt die Seite selbst, dass gerade Ruhe ist. Erst danach gilt, was hier gestellt wird.
            try? await Task.sleep(for: .seconds(1.7))
            _ = await js("await __ionHuelle.tu('fenster.lage',{z:'hoert'})")
            await bild(l, s, "ruf")
            try? await Task.sleep(for: .seconds(5))
            punkt("Solange er zuhört, bleibt er", f.klein.isVisible && f.zuBesuch)
            _ = await js("await __ionHuelle.tu('fenster.lage',{z:'ruhe'})")
            punkt("Nach dem Gespräch verschwindet er wieder", await warte(12) { !f.klein.isVisible && f.versteckt && !f.zuBesuch })

            f.zeigeKleinUndBleib()
            punkt("Kleine Form bleibt auf Wunsch liegen", await warte(2) { f.klein.isVisible } && !f.zuBesuch && f.bleibt)
            try? await Task.sleep(for: .seconds(1))
            await bild(l, s, "klein")
            let ecke = NSPoint(x: f.klein.frame.maxX, y: f.klein.frame.minY)
            _ = await js("await __ionHuelle.tu('fenster.form',{form:'klein',breite:400,hoehe:152})")
            let breit = f.klein.frame
            _ = await js("await __ionHuelle.tu('fenster.form',{form:'klein',breite:132,hoehe:132})")
            punkt("Der Kern bleibt liegen, wenn die Sprechblase kommt", breit.width == Kleinform.blase.width && breit.maxX == ecke.x && breit.minY == ecke.y && f.klein.frame.size == Kleinform.kern && f.klein.frame.maxX == ecke.x, "\(breit)")
            f.stelleEcke(.obenLinks)
            punkt("Andere Ecke gilt sofort", f.klein.frame.minX < nutzbar.midX && f.klein.frame.minY > nutzbar.midY, "\(f.klein.frame)")
            f.stelleEcke(.untenRechts)

            // Verdeckt: Die Uhren der Seite müssen weitergehen.
            l.fenster.verstecke()
            try? await Task.sleep(for: .seconds(1))
            let u = zahlen(await js("let n=0;const a=performance.now(),i=setInterval(()=>n++,100);await __ionHuelle.tu('takt.warte',{ms:6000});clearInterval(i);return [n,performance.now()-a,document.hidden?1:0]"))
            punkt("Uhren laufen ohne sichtbares Fenster", u.count == 3 && u[0] >= 5 && u[1] < 6600, u.count == 3 ? "\(Int(u[0])) von 60 Schlägen, \(Int(u[1])) ms, versteckt \(u[2])" : "\(u)")

            l.fenster.zeige(.gross)
            punkt("Großes Fenster kommt", await warte(3) { l.fenster.gross.isVisible && !l.fenster.klein.isVisible })
            await auftakt(l, s, js)
            try? await Task.sleep(for: .seconds(1.5))
            await bild(l, s, "gross")
            await klicks(l, js, zahlen)
            await steuerung(l)
            if fotos { await leihgabe(l, s, js, warte); await verdeckt(l, s, js, warte) }
            await startbild(l, s, js, warte)
            await schreibtisch(l, js, warte)

            await papier(l)
            if CommandLine.arguments.contains("--netz") { await netz(js); await hologramm(l, s, js) }

            // Vor der Stimme: Die rechnet auf den Bau-Rechnern so lange, dass danach oft nichts mehr drankommt.
            await geraet(js)
            await abschreiben(js)

            // Last in Ruhe
            let last = await verbrauch(s)
            punkt("Last in Ruhe", true, last)

            wesentliches = true

            // Stimme
            if await l.ion.stimme.tonGehtAuf(12) {
                ereignisse = []
                let los = Date()
                _ = try? await l.ion.huelle.tu("stimme.sprich", ["id": "p1", "text": "Guten Morgen. Das ist eine Probe."])
                let beginn = await warte(20) { ereignisse.contains { $0.0 == "stimme.beginnt" } }
                punkt("Stimme beginnt", beginn, String(format: "%.2f s", -los.timeIntervalSinceNow))
                punkt("Stimme endet von selbst", await warte(12) { ereignisse.contains { $0.0 == "stimme.ende" } })
            } else { punkt("Abspielen nicht geprüft", true, "Dieser Rechner hat keinen Lautsprecher, der antwortet.") }
            let liste = try? await l.ion.huelle.tu("stimme.liste"), art = liste?["art"].alsText
            if art != "ion", let r = Bundle.main.resourceURL {
                // Sagt, ob die Dateien fehlen oder nur der Weg dorthin nicht stimmt.
                let da = (try? FileManager.default.contentsOfDirectory(at: r.absoluteURL.appending(path: "Stimme"), includingPropertiesForKeys: nil))?.map(\.lastPathComponent).sorted() ?? []
                punkt("Dateien der Stimme", true, "\(da.count) da: \(da.joined(separator: ", ")); Weg bezogen angegeben: \(r.baseURL != nil)")
            }
            punkt("Eigene Stimme, nicht die des Systems", art == "ion", [art, liste?["grund"].alsText].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ": "))
            if let p = await l.ion.stimme.probe("Guten Morgen. Heute wird es in Köln sonnig, bei höchstens achtzehn Grad. Um zehn Uhr hast du einen Termin.") {
                punkt("Rechnet schneller, als gesprochen wird", p.dauer < Double(p.ton.count) / p.rate, String(format: "%.1f s Ton in %.1f s", Double(p.ton.count) / p.rate, p.dauer), streng: !langsam)
                schreibe(p.ton, p.rate, ordner.appending(path: "stimme.wav"))
                await lied(l, js)
            }
            await fehler(js)
            if fotos { await auftaktGanz(l, s, js) }
            await programme()
            if fotos { await skripte() }
            schluss(l)
        }
    }

    /// Geht das große Fenster auf, fährt er hoch. Für die übrigen Prüfungen bleibt der Auftakt danach aus, ohne Begrüßung.
    private static func auftakt(_ l: Leitung, _ s: Seite, _ js: (String) async -> Any?) async {
        let warten = "const w=ms=>new Promise(r=>setTimeout(r,ms));"
        // Hält dabei etwas die Seite an, steht hinterher da, was es war und wie lange.
        _ = await js("""
        const L=self.__halt=[],t0=performance.now(),s=v=>((v-t0)/1e3).toFixed(1)+' s',wie=f=>(f.name||String(f)).replace(/\\s+/g,' ').slice(0,90),mit=(art,f)=>typeof f!=='function'?f:function(...a){const v=performance.now();try{return f.apply(this,a)}finally{const d=performance.now()-v;if(d>400&&L.length<30)L.push(`${art} ${wie(f)}: ${Math.round(d)} ms ab ${s(v)}`)}};
        for(const n of ['requestAnimationFrame','setTimeout','setInterval']){const alt=self[n].bind(self);self[n]=(f,...a)=>alt(mit(n,f),...a)}
        let vor=performance.now();setInterval(()=>{const n=performance.now();if(n-vor>1500&&L.length<30)L.push(`Lücke ${Math.round(n-vor)} ms ab ${s(vor)}`);vor=n},200)
        """)
        let da = await js(warten + "for(let i=0;i<60&&!document.getElementById('auftakt');i++)await w(50);return !!document.getElementById('auftakt')") as? Bool == true
        try? await Task.sleep(for: .seconds(5))
        await bild(l, s, "auftakt")
        let weg = await js(warten + "const b=document.body.dataset;b.z='hoert';await w(300);b.z='ruhe';document.getElementById('e-auftakt').click();for(let i=0;i<40&&document.getElementById('auftakt');i++)await w(50);return !document.getElementById('auftakt')") as? Bool == true
        punkt("Beim Öffnen fährt er hoch und räumt danach auf", da && weg, "\(da), \(weg)")
        let halt = await js("return __halt.join(' | ')") as? String ?? "?"
        punkt("Nichts hält die Seite dabei an", halt.isEmpty, halt, streng: false)
        // Ohne Grafikchip kann eine Zeichenfläche auf der Karte die Seite minutenlang anhalten. Deshalb malt das kleine Startbild auf dem Prozessor; hier steht, was beides kostet.
        let zeit = await js("const m=(o,n)=>{const c=document.createElement('canvas');c.width=1180;c.height=780;const g=c.getContext('2d',o),a=performance.now();g.globalCompositeOperation='lighter';for(let i=0;i<n;i++){g.fillStyle=`rgba(150,205,255,${.4+i%7*.05})`;g.fillRect(i%40*29,i%26*30,3,3)}g.getImageData(0,0,1,1);return Math.round(performance.now()-a)};return m({willReadFrequently:true},1100)+' ms für 1100 Punkte, über die Karte '+m({},30)+' ms für 30'") as? String
        punkt("Das kleine Startbild malt ohne Umweg", Int(zeit?.prefix { $0.isNumber } ?? "").map { $0 < 400 } == true, zeit, streng: false)
    }

    /// Auf den Rechnern von GitHub ist „Bewegung reduzieren“ an, da zeigt der Auftakt nur kurz ein stilles Bild. Deshalb läuft er zum Schluss noch einmal ganz, wie auf einem gewöhnlichen Mac: Seite neu laden, drei Bilder, Dauer und gemalte Bilder zählen.
    private static func auftaktGanz(_ l: Leitung, _ s: Seite, _ js: (String) async -> Any?) async {
        _ = await js("const e=document.getElementById('e-auftakt');if(!e.checked)e.click();await new Promise(r=>setTimeout(r,500))")
        // Solange Angaben zur Person fehlen, fragt er nach dem Laden zuerst danach, und der Auftakt wartet. Hier gelten sie als gemacht.
        _ = await js("const e=JSON.parse(localStorage.getItem('ion.einst')||'{}');e.ueberich=1;localStorage.setItem('ion.einst',JSON.stringify(e))")
        l.fenster.zeige(.gross)
        let skript = """
        (()=>{const m=matchMedia.bind(self);self.matchMedia=q=>/reduced-motion/.test(q)?{matches:false,media:q,onchange:null,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}:m(q);
        const P=self.__lauf={ruhig:m('(prefers-reduced-motion:reduce)').matches,da:0,offen:0,weg:0,bilder:0,luecke:0,schlicht:false,alt:0};
        const z=t=>{const f=document.getElementById('auftakt');if(f){P.da||=t;P.bilder++;if(P.alt)P.luecke=Math.max(P.luecke,t-P.alt);P.alt=t;P.schlicht||=f.classList.contains('schlicht');if(!P.offen&&f.classList.contains('offen'))P.offen=t}else if(P.da)P.weg=t;if(!P.weg)requestAnimationFrame(z)};requestAnimationFrame(z)})()
        """
        s.ansicht.configuration.userContentController.addUserScript(WKUserScript(source: skript, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
        s.ansicht.reload()
        try? await Task.sleep(for: .seconds(1))
        let warten = "const w=ms=>new Promise(r=>setTimeout(r,ms));"
        _ = await js(warten + "for(let i=0;i<200&&!self.__lauf?.da;i++)await w(100)")
        for (nr, ms) in [(1, 5000), (2, 11_500), (3, 15_600)] {
            _ = await js(warten + "for(let i=0;i<200&&!__lauf.weg&&performance.now()-__lauf.da<\(ms);i++)await w(50)")
            await bild(l, s, "auftakt-\(nr)", warten: false)
        }
        let r = await js(warten + "const P=__lauf;for(let i=0;i<300&&!P.weg;i++)await w(100);return [P.weg-P.da,P.offen-P.da,P.bilder,P.luecke,P.schlicht?1:0,P.ruhig?1:0].map(Math.round)")
        let z = (r as? [Any])?.compactMap { ($0 as? NSNumber)?.intValue } ?? []
        punkt("Der ganze Auftakt läuft im großen Fenster", z.count == 6 && z[0] > 16_500 && z[4] == 0, z.count == 6 ? "\(z[0]) ms, öffnet nach \(z[1]) ms, \(z[2]) Bilder, längste Lücke \(z[3]) ms, schlicht \(z[4]), Bewegung hier reduziert \(z[5])" : r, streng: false)
        await fehler(js)
    }

    /// PDF: Text kommt als Text, ein Scan als Bild, Kaputtes wird erkannt. Alles auf dem Gerät.
    private static func papier(_ l: Leitung) async {
        func lies(_ d: Data) async -> Wert { (try? await l.ion.huelle.tu("papier.lesen", ["id": .text(UUID().uuidString), "teil": .text(d.base64EncodedString()), "bilder": 2])) ?? .nichts }
        let brief = await lies(pdf("Rechnung der Stadtwerke Beispielstadt über 84,20 Euro, zahlbar bis 15. Januar 2027")), text = brief["texte"][0].alsText ?? ""
        punkt("PDF lesen", brief["seiten"].alsGanz == 1 && text.contains("84,20 Euro") && brief["bilder"].elemente.isEmpty, text)
        let scan = await lies(pdf(nil)), b = scan["bilder"][0].alsText.flatMap { Data(base64Encoded: $0) }.flatMap { NSImage(data: $0) }
        punkt("Scan kommt als Seitenbild", (b?.size.height ?? 0) > (b?.size.width ?? 0), b.map { "\(Int($0.size.width)) × \(Int($0.size.height))" })
        let kaputt = await lies(Data("%PDF-1.4 kaputt".utf8))
        punkt("Kaputtes PDF wird erkannt", kaputt["grund"].alsText == "kaputt", kaputt["grund"].alsText)
    }
    /// Drucken bis kurz vor den Dialog: Er schreibt das Blatt in eine PDF-Datei statt an einen Drucker. Dazu ein echter „Download“ in einen beobachteten Ordner und die Helligkeit, nur gelesen.
    private static func geraet(_ js: (String) async -> Any?) async {
        let ordner = FileManager.default.temporaryDirectory.appending(path: "leo-probe-\(UUID().uuidString.prefix(8))")
        try? FileManager.default.createDirectory(at: ordner, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: ordner) }
        for (name, daten) in [("Einkaufsliste.pdf", pdf("Einkaufsliste: Milch, Brot, Eier")), ("Notiz.txt", Data("Grüße aus dem Selbsttest".utf8))] {
            let ziel = ordner.appending(path: "blatt-\(name).pdf")
            do {
                let o = try Druckdienst.bereite(name, daten)
                o.showsPrintPanel = false
                o.showsProgressPanel = false
                let info = o.printInfo
                info.jobDisposition = .save
                info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = ziel
                o.printInfo = info
                let gut = o.run(), text = PDFDocument(url: ziel)?.string ?? ""
                punkt("Blatt zum Drucken stimmt: \(name)", gut && text.contains(name.hasPrefix("E") ? "Milch" : "Grüße"), String(text.prefix(60)))
            } catch { punkt("Blatt zum Drucken stimmt: \(name)", false, "\(error)") }
        }
        do { _ = try Druckdienst.bereite("brief.docx", Data([1])); punkt("Fremde Dateien druckt er nicht", false) } catch { punkt("Fremde Dateien druckt er nicht", (error as? LeoFehler)?.code == "nicht_erlaubt", "\(error)") }
        do { let h = try Helligkeit.stelle([:]); punkt("Helligkeit lesen", true, "\(h)") } catch { punkt("Helligkeit lesen", (error as? LeoFehler)?.code == "nicht_da", "\(error)") }
        // Nicht „Downloads“: Dafür fragt macOS nach, und hier antwortet niemand.
        guard ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true" else { return }
        let wo = URL(filePath: NSHomeDirectory()).appending(path: "leo-probe-ordner"), halb = wo.appending(path: "leo-probe.bin.crdownload"), fertig = wo.appending(path: "leo-probe.bin")
        try? FileManager.default.createDirectory(at: wo, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: wo) }
        try? Data(count: 2000).write(to: halb)
        let laufend = await js("self.__neu=[];const a=self.__ionEreignis;self.__ionEreignis=(n,d)=>{if(n==='ordner.neu')__neu.push(d);a?.(n,d)};try{return (await __ionHuelle.tu('ordner.wache',{orte:['leo-probe-ordner']})).orte[0].laufend}catch(e){return e.message}")
        punkt("Ein laufender Download wird gesehen", (laufend as? NSNumber)?.intValue == 1, laufend.map { "\($0)" })
        try? await Task.sleep(for: .seconds(7))
        punkt("Halbe Dateien meldet er nicht", (await js("return __neu.length") as? NSNumber)?.intValue == 0)
        try? FileManager.default.moveItem(at: halb, to: fertig)
        for _ in 0..<20 {
            if ((await js("return __neu.length") as? NSNumber)?.intValue ?? 0) > 0 { break }
            try? await Task.sleep(for: .seconds(1))
        }
        let neu = await js("return __neu.map(d=>[d.ort,d.zahl,...d.dateien.map(x=>x.name+' '+x.groesse)].join(' ')).join(' | ')") as? String
        punkt("Der fertige Download wird gemeldet, einmal", neu == "leo-probe-ordner 1 leo-probe.bin 2000", neu)
        _ = await js("await __ionHuelle.tu('ordner.wache',{orte:[]})")
    }
    /// Abschreiben: Vorgelesen von macOS, das geht auch auf langsamen Rechnern. Ob hier die Spracherkennung erlaubt ist, steht nicht fest, deshalb nur ein Hinweis. Dazu die zwei Formate, in denen Sprachnachrichten meist ankommen, je eine halbe Sekunde Ton.
    private static func abschreiben(_ js: (String) async -> Any?) async {
        let formate = await js("const L=[];for(const b of ['T2dnUwACAAAAAAAAAAAAAAAAAAAAAEkq9qABE09wdXNIZWFkAQE4AYA+AAAAAABPZ2dTAAAAAAAAAAAAAAAAAAABAAAASZW+VAEuT3B1c1RhZ3MGAAAAZmZtcGVnAQAAABQAAABlbmNvZGVyPUxhdmMgbGlib3B1c09nZ1MABPheAAAAAAAAAAAAAAIAAAD2rOWqGhkWEhERExQSERQUFBMSExARExISEhISDxMQCIKIQJJh7Lkbb7LUjQRRAXi0XK//6ynLQAikiHi5G6tLns8+2luVhmHgbInNCoAInI+rMAvSEfCc8Oo0xfxIWIAInBdrMAvSEfGz+LU34tEGJAicF2swC9IR8bMF0VNb8nVICJwT/lC/NlCIaGplmecAi+8h3AicE/5QvzZQhxpWhSaO3+ys29iACJwXazAL0hHxsSBTTps65EjYCJwXazAL0hHxswXRqdaROuAInBP+UL82UIhseJEimO9aYjnnwAicE/5Qv1+qP8/xP/dgLrR947YYCJwXazAL0hHwnTBx7lGLrPm7soAInBP+UL82UIcY6TEt2iZcdHJgCJwXazAL0hHwnSHiQBQM9MHUCJwXazAL0hHxsT4jH9j0QL9NgAicF2swC9IR8bP4p4KABckInBdrMAvSEfGzC5QMDAl0eAicE/5Qvzg6QJtbq8a3/CvhAYEInBdrMAvSEfGxILEUlgaSM6AInBP+UL84OkGwyT7l4JVun7gInBP+UL/JrCi/9GA/gHSK2b8InBP+UL84OkAPqxO2BBECKhQInBP+UL84OkGxC+dhGKz1XlQInIyWzJ1g+kX3OyBvfigInVXoGzEwkDNJrSVsq92zWuyACAYaomXfbXxNlu6nvd5plQ==','AAAAHGZ0eXBNNEEgAAACAE00QSBpc29taXNvMgAAAAhmcmVlAAAD7W1kYXTeAgBMYXZjNjAuMzEuMTAyAAJInlnhKOVXP6cfF2WlRuRIkSBs7jXi7jXY2jdxbN3Fs3cXNNNYjqrpl5km9/hN8SRHk4/GjqNXducbJttjnZONU1U2lNamtTZzM5mcy0y0S0S0S0SUEoJQSiSiREi0MDAxs3KiRSmzZuWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWXgAEelNrJdWU6sl1ZTp//Z/9/ji71ev6//0v/P644u71/b/+5/7/XHF3evX/+f/z+uOLu9B76Uhj6p51TzhQVPg3V3TGNpGWpalqVMbVMDSzAypgZRwGlcJmBgaVwk4DAzFOoHvpQ5lNijMUTyonlRc88TyoudUX0eUIi+n0UIi7CIqMpc000xwJmCTnAARLvIEZSu+35/T+/+3761rU1clyLkkkm+Aujk8FFlllmbpq/FcP91fHw2Pf3hHx8BPv7kf4+APf3D/xmCff3B/jMHffQH/jMHffQMnxmGf30B/4zB330DJ8Zhn99AfQAABk+Pgs/vwD8LxCOJIChm6//ref/0641d69/xPf7z+3+03x+38/x8fxoBITNNNNMsy/D5xMuZc002E0000wScmtdwkJCQkJCXmcJCQkJCQl3UEhISEhISEr2j4a/5fyMJr1/y160gCkwCkDgAPAvIQSQEIQEIQCIQCJCvH/9/9//zkrq7+f3v+ufv7z2+QWpalwJoJoS6AwDhcvr+F2x3Op0E0EwDB+p1GnnnnnnnnOBPPPPPOFAhMEBYAp6gCkDgAD8LxNCRmZ//k/f//11xnm538T19T+n+Z7/f+P8fx+v9QBgYGBgYGBqL1lODMgwMDAzqBgYGBgYGBgbF3BgYGBgYGc24MDAwMDAzuoGBgYGBgYGBsXdwYGBgZ3W7gwMDAwMxAGf2AFIHAD0LxCOJhEwBCEAiEAiQzv//P+v/66zV3ff1f2/l/x+veef06GMsvo9D+Ry0DU+j3sGnZLPLPLEUUVUUUUUUUUSwIooooog4Pl8vl8vl8gC0gzCQBK4BSBwASYvGOV15z/6f4/ku13JEkkkSIBg5bmzuTO2dXnsAOd1wAEtzLv09KL+ruvVp6amdXdfHp6aruruvj09NTK+6+PHCq6vuvjx6atNfdf1Y9NWnq7r+rHpq01xX9WPTVp6ZL9mOFWmuS/qiwq08AFCLxCsEsK759fGuL00uSSRJJIkAIVRDapK2q/wrQ5pDBlab5tzkPPlab5tzkPPlabm3OQ8+Vpubc5DBlabm3OQwZWm5tzkMGVrnm3Oc0GVrnm3Oc27K1zzOuc0GVrnyuuc27K1z5XeAAAC+m1vb3YAAABsbXZoZAAAAAAAAAAAAAAAAAAAA+gAAAH0AAEAAAEAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAJJdHJhawAAAFx0a2hkAAAAAwAAAAAAAAAAAAAAAQAAAAAAAAH0AAAAAAAAAAAAAAABAQAAAAABAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAJGVkdHMAAAAcZWxzdAAAAAAAAAABAAAB9AAABAAAAQAAAAABwW1kaWEAAAAgbWRoZAAAAAAAAAAAAAAAAAAAPoAAACNAVcQAAAAAAC1oZGxyAAAAAAAAAABzb3VuAAAAAAAAAAAAAAAAU291bmRIYW5kbGVyAAAAAWxtaW5mAAAAEHNtaGQAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAATBzdGJsAAAAanN0c2QAAAAAAAAAAQAAAFptcDRhAAAAAAAAAAEAAAAAAAAAAAABABAAAAAAPoAAAAAAADZlc2RzAAAAAAOAgIAlAAEABICAgBdAFQAAAAAANz0AADc9BYCAgAUUCFblAAaAgIABAgAAACBzdHRzAAAAAAAAAAIAAAAIAAAEAAAAAAEAAANAAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAJAAAAAQAAADhzdHN6AAAAAAAAAAAAAAAJAAAAoQAAAIwAAABnAAAAZQAAAFUAAABpAAAAWQAAAG0AAABoAAAAFHN0Y28AAAAAAAAAAQAAACwAAAAac2dwZAEAAAByb2xsAAAAAgAAAAH//wAAABxzYmdwAAAAAHJvbGwAAAABAAAACQAAAAEAAAA9dWR0YQAAADVtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAAAhpbHN0'])try{const x=await new OfflineAudioContext(1,1,16000).decodeAudioData(Uint8Array.from(atob(b),c=>c.charCodeAt(0)).buffer);L.push(x.duration>.4&&x.sampleRate===16000?'ja':'leer')}catch(e){L.push(e.name)}return L.join(' ')") as? String
        punkt("Sprachnachrichten gehen auf (Opus, M4A)", formate == "ja ja", formate, streng: false)
        let ziel = FileManager.default.temporaryDirectory.appending(path: "leo-probe-\(UUID().uuidString.prefix(8)).wav")
        defer { try? FileManager.default.removeItem(at: ziel) }
        let p = Process()
        p.executableURL = URL(filePath: "/usr/bin/say")
        p.arguments = ["-v", "Anna", "-o", ziel.path, "--data-format=LEI16@16000", "Guten Morgen. Heute wird es in Köln sonnig. Um zehn Uhr hast du einen Termin."]
        try? p.run()
        for _ in 0..<60 where p.isRunning { try? await Task.sleep(for: .milliseconds(500)) }
        guard !p.isRunning, let d = try? Data(contentsOf: ziel), let a = d.range(of: Data("data".utf8))?.upperBound, d.count > a + 32_000 else { return punkt("Schreibt eine Aufnahme ab", false, "Hier gibt es keine deutsche Systemstimme zum Vorlesen.", streng: false) }
        // Fragt macOS nach, antwortet hier niemand: nach einer Minute weiter.
        let ton = d[(a + 4)...].base64EncodedString(), los = Date()
        let text = await js("return await Promise.race([__ionHuelle.tu('ohr.abschrift',{ton:'\(ton)'}).then(r=>r.text,e=>'Fehler: '+e.message),new Promise(f=>setTimeout(()=>f('keine Antwort'),60000))])") as? String
        punkt("Schreibt eine Aufnahme ab", text?.contains("Morgen") == true && text?.contains("Termin") == true, String(format: "%.1f s: ", -los.timeIntervalSinceNow) + (text ?? "") + (SFSpeechRecognizer.authorizationStatus() == .authorized ? "" : " (macOS fragt hier nach der Erlaubnis, und niemand antwortet)"), streng: false)
    }
    private static func pdf(_ text: String?) -> Data {
        let d = NSMutableData()
        var blatt = CGRect(x: 0, y: 0, width: 595, height: 842)
        guard let ziel = CGDataConsumer(data: d), let c = CGContext(consumer: ziel, mediaBox: &blatt, nil) else { return Data() }
        c.beginPDFPage(nil)
        if let text {
            c.textPosition = CGPoint(x: 40, y: 700)
            CTLineDraw(CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: [.font: NSFont.systemFont(ofSize: 12)])), c)
        } else { c.fill(CGRect(x: 100, y: 300, width: 200, height: 200)) }
        c.endPDFPage()
        c.closePDF()
        return d as Data
    }

    /// Auftaktlied: ohne geht es auch, übernommen kommt es bei der Seite an und lässt sich entziffern, ohne Kopie ist es wieder still. Als Lied dient die eben gerechnete Probe.
    private static func lied(_ l: Leitung, _ js: (String) async -> Any?) async {
        let hole = "const r=await fetch('klang/auftakt.mp3');if(!r.ok)return 'keins';const b=await new OfflineAudioContext(2,1,44100).decodeAudioData(await r.arrayBuffer());return b.duration>1?'da':'leer'"
        let ohne = await js(hole) as? String
        punkt("Ohne Auftaktlied sagt er es, und alles läuft weiter", ohne == "keins", ohne)
        let probe = ordner.appending(path: "stimme.wav")
        // Wie in der App abseits vom Hauptfaden: Ohne Lautsprecher antwortet das Tonsystem erst nach zwei Minuten.
        do { try await Task.detached(priority: .userInitiated) { try Auftaktlied.uebernimm(probe) }.value } catch { punkt("Auftaktlied übernehmen", false, LeoFehler.aus(error).satz) }
        let mit = await js(hole) as? String, stand = try? await l.ion.huelle.tu("auftakt.lied")
        punkt("Das Auftaktlied kommt bei der Seite an", mit == "da" && stand?["eigenes"].alsJa == true, mit)
        Auftaktlied.entferne()
        let danach = await js(hole) as? String
        punkt("und ist ohne Kopie wieder still", danach == "keins", danach)
        // Auf diesem Rechner liegt kein solches Lied: Die Suche muss schnell und ohne Nachfrage zurückkommen.
        let los = Date(), such = try? await l.ion.huelle.tu("auftakt.lied", ["tun": "suchen"])
        punkt("Sucht „Back in Black“ selbst und hält sich dabei nicht auf", such?["da"].alsJa == false && such?["neu"].alsJa == false && -los.timeIntervalSinceNow < 10, String(format: "%.1f s", -los.timeIntervalSinceNow))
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

    private final class Zaehler: NSObject {
        var zahl = 0
        @objc func klick() { zahl += 1 }
    }
    /// Zeigen und eigener Zeiger, an erfundenen Stellen: Beide liegen über allem, nehmen keinen Klick an und stehen auf keinem Foto. Der Mauszeiger rührt sich dabei nicht.
    private static func zeigeprobe() async {
        guard let s = NSScreen.screens.first else { return punkt("Zeigen", false, "kein Bildschirm") }
        let schirm = Auge.flaeche(s), ziel = CGRect(x: schirm.midX - 60, y: schirm.midY - 16, width: 120, height: 32), notiz = "Klick hier", g = Zeichnung.miss(notiz), z = Zeigen.lege(ziel, schirm, g.width, g.height), b = Blatt()
        b.lege(Zeichnung(z, notiz, .systemBlue), z.flaeche)
        punkt("Zeichnung liegt am Ziel, über allem, und lässt Klicks durch", b.isVisible && b.ignoresMouseEvents && !b.canBecomeKey && b.sharingType == .none && z.flaeche.contains(ziel) && !z.notiz.intersects(ziel) && schirm.contains(z.notiz), "\(b.frame)")
        Ausweiche.sieh([ziel])
        let gewichen = b.contentView?.isHidden == true
        Ausweiche.sieh([])
        punkt("Vor einer Abfrage des Systems tritt alles zurück", gewichen && b.contentView?.isHidden == false)
        b.orderOut(nil)
        let vorher = NSEvent.mouseLocation, p = Zeiger(CGPoint(x: schirm.midX - 200, y: schirm.midY)), ab = Date()
        do { try await p.gleite(CGPoint(x: schirm.midX, y: schirm.midY), .schnell, {}); try await p.leuchte(0.05, {}) } catch { punkt("Lichtpunkt", false, error) }
        let m = Tisch.fenster(CGRect(x: schirm.midX, y: schirm.midY, width: 0, height: 0)).origin
        punkt("Lichtpunkt gleitet zum Ziel, die Maus bleibt beim Nutzer", abs(p.fenster.frame.midX - m.x) < 1 && abs(p.fenster.frame.midY - m.y) < 1 && p.fenster.ignoresMouseEvents && NSEvent.mouseLocation == vorher, "\(Int(-ab.timeIntervalSinceNow * 1000)) ms", streng: false)
        p.weg()
    }

    /// Abdecken an einem erfundenen Bild: Das private Fenster verschwindet, was davor und daneben liegt, bleibt. Dafür braucht es keine Freigabe.
    private static func blickprobe() {
        let flaeche = CGRect(x: 100, y: 50, width: 800, height: 400), leer = CGContext(data: nil, width: 400, height: 200, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        leer?.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
        leer?.fill(CGRect(x: 0, y: 0, width: 400, height: 200))
        guard let weiss = leer?.makeImage() else { return punkt("Abdecken", false, "kein Bild") }
        func fenster(_ n: CGWindowID, _ kennung: String, _ name: String, _ titel: String, _ r: CGRect) -> Bildschirm.Offen { .init(nummer: n, pid: 1, kennung: kennung, programm: name, titel: [titel], rahmen: r) }
        let vorn = fenster(1, "com.apple.TextEdit", "TextEdit", "Notiz", CGRect(x: 300, y: 150, width: 200, height: 100))
        let privat = fenster(2, "com.google.Chrome", "Google Chrome", "Neuer Tab – Google Chrome (Inkognito)", CGRect(x: 200, y: 100, width: 400, height: 200))
        guard let b = try? Bildschirm.verdecke(weiss, flaeche, [vorn, privat]) else { return punkt("Abdecken", false, "misslang") }
        let r = NSBitmapImageRep(cgImage: b)
        func hell(_ x: CGFloat, _ y: CGFloat) -> Bool { (r.colorAt(x: Int((x - flaeche.minX) / 2), y: Int((y - flaeche.minY) / 2))?.brightnessComponent ?? -1) > 0.9 }
        punkt("Privates Fenster ist auf dem Bild abgedeckt, der Rest bleibt", !hell(220, 120) && !hell(580, 280) && hell(400, 200) && hell(150, 80) && hell(700, 350), "\(b.width) × \(b.height)")
        punkt("Ohne privates Fenster bleibt das Bild, wie es ist", (try? Bildschirm.verdecke(weiss, flaeche, [vorn])) === weiss)
        // Programm 2 hat ein Kennwortfeld, halb hinter dem Fenster von Programm 1.
        let dahinter = Bildschirm.Offen(nummer: 3, pid: 2, kennung: "com.apple.Safari", programm: "Safari", titel: ["Anmelden"], rahmen: CGRect(x: 200, y: 100, width: 400, height: 200))
        guard let c = try? Bildschirm.schwaerze(weiss, flaeche, [2: [CGRect(x: 220, y: 180, width: 360, height: 30)]], [vorn, dahinter]) else { return punkt("Schwärzen", false, "misslang") }
        let q = NSBitmapImageRep(cgImage: c)
        func weissBei(_ x: CGFloat, _ y: CGFloat) -> Bool { (q.colorAt(x: Int((x - flaeche.minX) / 2), y: Int((y - flaeche.minY) / 2))?.brightnessComponent ?? -1) > 0.9 }
        punkt("Ein Kennwortfeld ist auf dem Bild schwarz, was davor liegt, bleibt", !weissBei(240, 195) && !weissBei(560, 195) && weissBei(400, 195) && weissBei(240, 240) && weissBei(240, 120))
    }

    /// Bildschirm bedienen, ungefährlich: den Stand lesen und, wo die Freigabe da ist, im eigenen Prüffenster klicken und tippen. Fremde Fenster fasst er nicht an, gefragt wird nichts.
    private static func steuerung(_ l: Leitung) async {
        await zeigeprobe()
        blickprobe()
        let s = try? await l.ion.huelle.tu("steuern.stand"), fehlt = s?["fehlt"].alsText
        punkt("Steuerung sagt, was erlaubt ist und was fehlt", s?["bedienung"].alsJa == Bedienung.erlaubt && s?["laeuft"].alsJa == false && (fehlt == nil) == (Bedienung.erlaubt && s?["bildschirm"].alsJa == true), fehlt ?? "alles da")
        let z = Hand.nummer("z")
        punkt("Tastenkürzel kennen die eingestellte Tastatur", z != nil, z.map { "z liegt auf \($0.nummer)" })
        guard Bedienung.erlaubt else { return punkt("Klicken und Tippen nicht geprüft", true, "Die Bedienungshilfen sind hier nicht erlaubt.") }

        let f = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 360, height: 150), styleMask: [.titled], backing: .buffered, defer: false), zaehler = Zaehler()
        f.title = "Prüffenster"
        f.isReleasedWhenClosed = false
        f.level = .floating
        let knopf = NSButton(title: "Prüfen", target: zaehler, action: #selector(Zaehler.klick)), feld = NSTextField(frame: NSRect(x: 30, y: 30, width: 300, height: 24))
        knopf.frame = NSRect(x: 120, y: 90, width: 120, height: 32)
        f.contentView?.addSubview(knopf)
        f.contentView?.addSubview(feld)
        f.center()
        NSApp.activate()
        f.makeKeyAndOrderFront(nil)
        defer { f.close() }
        try? await Task.sleep(for: .milliseconds(700))
        guard NSApp.isActive, f.isKeyWindow, let hoehe = NSScreen.screens.first?.frame.height else { return punkt("Klicken und Tippen nicht geprüft", true, "Das Prüffenster kam nicht nach vorn.") }
        func mitte(_ v: NSView) -> CGPoint { let r = f.convertToScreen(v.convert(v.bounds, to: nil)); return CGPoint(x: r.midX, y: hoehe - r.midY) }
        let w = Waechter { _ in }
        punkt("Ein Eingriff des Nutzers würde bemerkt", w != nil)
        defer { w?.schluss() }
        // Sobald jemand anders vorn ist, hört die Hand auf.
        let hand = Hand { guard NSApp.isActive, f.isVisible else { throw LeoFehler.abgebrochen } }
        do {
            try await Task.sleep(for: .milliseconds(800))
            try await hand.klick(mitte(knopf), .einfach)
            try await Task.sleep(for: .milliseconds(250))
            punkt("Klick trifft den Knopf", zaehler.zahl == 1, zaehler.zahl)
            try await hand.klick(mitte(feld), .einfach)
            try await hand.tippe("Grüße, 3 € und ß")
            try await Task.sleep(for: .milliseconds(250))
            punkt("Getipptes kommt unverändert an", feld.stringValue == "Grüße, 3 € und ß", feld.stringValue)
            try await hand.taste(Tastendruck(zeichen: "a", [.befehl]))
            try await hand.tippe("neu")
            try await Task.sleep(for: .milliseconds(250))
            punkt("Befehl A wählt alles", feld.stringValue == "neu", feld.stringValue)
            try await hand.tippe(" Satz.")
            try await Task.sleep(for: .milliseconds(200))
            let vor = Abtaster.vorMarke(getpid(), 10)
            punkt("Beim Diktat sieht er, was vor der Schreibmarke steht", vor.map { Steuern.stehtDavor($0, " Satz.") } == true, vor ?? "nichts zu lesen")
            for _ in 0..<Steuern.rueckschritte(" Satz.") { try await hand.taste(Tastendruck(nummer: Tastendruck.rueck)) }
            try await Task.sleep(for: .milliseconds(200))
            punkt("Und nimmt genau das zurück", feld.stringValue == "neu", feld.stringValue)
            punkt("Eigene Bewegungen gelten nicht als Eingriff", w?.ruhig == true, streng: false)
        } catch { punkt("Klicken und Tippen", false, LeoFehler.aus(error).satz, streng: false) }
    }

    /// Das große Fenster liegt hinter einem anderen Programm. Auf Zuruf kommt er trotzdem in die Ecke, und das Fenster bleibt, wo es ist. Nur auf GitHub, denn dafür kommt der Finder nach vorn.
    private static func leihgabe(_ l: Leitung, _ s: Seite, _ js: (String) async -> Any?, _ warte: (Double, () -> Bool) async -> Bool) async {
        let f = l.fenster!, k = NSWorkspace.OpenConfiguration()
        k.activates = true
        _ = try? await NSWorkspace.shared.openApplication(at: URL(filePath: "/System/Library/CoreServices/Finder.app"), configuration: k)
        guard await warte(5, { !f.gross.isKeyWindow }) else { return punkt("Ruf bei verdecktem großen Fenster", true, "nicht geprüft, der Finder kam nicht nach vorn") }
        f.rufe()
        punkt("Großes Fenster dahinter: Er kommt trotzdem in die Ecke", await warte(4) { f.klein.isVisible && f.klein.alphaValue > 0.98 && s.ansicht.window === f.klein } && f.gross.isVisible && !NSApp.isActive)
        try? await Task.sleep(for: .seconds(1.7))
        _ = await js("await __ionHuelle.tu('fenster.lage',{z:'hoert'})")
        await bild(l, s, "leihgabe")
        _ = await js("await __ionHuelle.tu('fenster.lage',{z:'ruhe'})")
        punkt("und kehrt ins Fenster zurück, ohne es nach vorn zu holen", await warte(14) { !f.klein.isVisible && s.ansicht.window === f.gross } && f.form == .gross && f.gross.isVisible && !NSApp.isActive)
        f.zeige(.gross)
        _ = await warte(3) { f.gross.isKeyWindow }
    }

    /// Vom großen Fenster ist gar nichts zu sehen: ganz verdeckt, mit Cmd+H verborgen, im Dock. Er kommt trotzdem, jedes Mal, geht wieder, und das große Fenster lässt sich danach öffnen wie sonst.
    /// Vorher misst der Test, ob eine Aufnahme der verdeckten Seite überhaupt zurückkommt; darauf hat er früher gewartet. Nur auf GitHub, denn der Bildschirm ist solange zu.
    private static func verdeckt(_ l: Leitung, _ s: Seite, _ js: (String) async -> Any?, _ warte: (Double, () -> Bool) async -> Bool) async {
        let f = l.fenster!, k = NSWorkspace.OpenConfiguration()
        k.activates = true
        _ = try? await NSWorkspace.shared.openApplication(at: URL(filePath: "/System/Library/CoreServices/Finder.app"), configuration: k)
        guard await warte(5, { !f.gross.isKeyWindow }) else { return punkt("Ruf bei ganz verdecktem Fenster", true, "nicht geprüft, der Finder kam nicht nach vorn") }
        let decken = NSScreen.screens.map { b in
            let d = NSWindow(contentRect: b.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            d.isReleasedWhenClosed = false
            d.isOpaque = true
            d.backgroundColor = NSColor(srgbRed: 0.35, green: 0.4, blue: 0.45, alpha: 1)
            d.setFrame(b.frame, display: true)
            d.orderFrontRegardless()
            return d
        }
        let zu = await warte(5) { !f.gross.occlusionState.contains(.visible) }
        punkt("Ein anderes Fenster deckt den ganzen Bildschirm", zu && f.form == .gross && f.gross.isVisible, "großes Fenster \(f.gross.isVisible ? "offen" : "zu"), laut macOS \(zu ? "nicht zu sehen" : "noch zu sehen")", streng: false)
        for gleich in [false, true] {
            let fund = Aufnahme(), ab = Date(), w = WKSnapshotConfiguration()
            w.afterScreenUpdates = !gleich
            s.ansicht.takeSnapshot(with: w) { b, _ in fund.bild = b; fund.da = true }
            let kam = await warte(4) { fund.da }
            punkt(gleich ? "Aufnahme der verdeckten Seite, ohne auf ein neues Bild zu warten" : "Aufnahme der verdeckten Seite, wie die App sie früher machte", kam, kam ? String(format: "kommt nach %.2f s%@", -ab.timeIntervalSinceNow, fund.bild == nil ? ", aber leer" : "") : "hängt, auch nach 4 s keine Antwort", streng: false)
        }
        /// Rufen, kommen, gehen.
        func besuch(_ wo: String, zweimal: Bool = false, danach: () -> Bool) async {
            let ab = Date()
            f.rufe()
            let da = await warte(4) { f.klein.isVisible && f.klein.alphaValue > 0.98 && s.ansicht.window === f.klein }
            let dauer = -ab.timeIntervalSinceNow
            let oben = await warte(1) { f.klein.occlusionState.contains(.visible) }
            punkt("\(wo): Er kommt in die Ecke", da && f.zuBesuch && f.klein.level > .floating && !NSApp.isActive, String(format: "nach %.1f s, laut macOS ", dauer) + (oben ? "zu sehen" : "nicht zu sehen"))
            try? await Task.sleep(for: .seconds(1.7))
            if zweimal {
                f.rufe()
                // Auch nach diesem Ruf meldet sich erst die Seite selbst. Sonst gilt am Ende, was sie sagt, und nicht, was hier gestellt wird.
                try? await Task.sleep(for: .seconds(1.7))
                _ = await js("await __ionHuelle.tu('fenster.lage',{z:'hoert'})")
                punkt("Noch einmal gerufen, während er da ist: Er bleibt", f.klein.isVisible && f.klein.alphaValue > 0.98 && f.zuBesuch)
                await bild(l, s, "verdeckt")
            }
            _ = await js("await __ionHuelle.tu('fenster.lage',{z:'ruhe'})")
            let weg = await warte(14) { !f.klein.isVisible && !f.zuBesuch && s.ansicht.window === f.gross }
            punkt("\(wo): Er geht wieder, und die Seite ist zurück im großen Fenster", weg && f.form == .gross && danach(), weg ? nil : "nach 14 s noch da: \(f.besuchStand)")
        }
        /// Gerufen, und dann sagt niemand etwas. Hier stellt der Test nichts, nur die Seite meldet sich.
        func stiller() async {
            f.rufe()
            _ = await warte(4) { f.klein.isVisible && f.klein.alphaValue > 0.98 && s.ansicht.window === f.klein }
            try? await Task.sleep(for: .seconds(2))
            // Liegt ein Knopf bereit, bleibt er 25 Sekunden statt 5. So ist es gedacht.
            let sagt = f.besuchStand, ab = Date(), weg = await warte(sagt.contains("Knopf") ? 34 : 14) { !f.klein.isVisible && !f.zuBesuch && s.ansicht.window === f.gross }
            punkt("Gerufen, und niemand sagt etwas: Er geht von selbst", weg, (weg ? String(format: "nach %.1f s", 2 - ab.timeIntervalSinceNow) : "noch da: \(f.besuchStand)") + ", die Seite meldet: \(sagt)")
            if !weg { _ = await js("await __ionHuelle.tu('fenster.lage',{z:'ruhe'})"); _ = await warte(14) { !f.zuBesuch } }
        }
        await besuch("Ganz verdeckt", zweimal: true) { f.gross.isVisible }
        await besuch("Ganz verdeckt, zum zweiten Mal") { f.gross.isVisible }
        await stiller()
        for d in decken { d.orderOut(nil) }

        NSApp.hide(nil)
        if await warte(3, { NSApp.isHidden }) { await besuch("Mit Cmd+H verborgen") { true } } else { punkt("Mit Cmd+H verborgen", true, "nicht geprüft, die App ließ sich nicht verbergen") }
        f.zeige(.gross)
        let stand = await warte(4) { f.gross.isVisible && !NSApp.isHidden && s.ansicht.window === f.gross } && !f.zuBesuch
        punkt("Danach geht das große Fenster auf wie sonst", stand, stand ? nil : "sichtbar \(f.gross.isVisible), verborgen \(NSApp.isHidden), Seite darin \(s.ansicht.window === f.gross), zu Besuch \(f.zuBesuch)")
        // Ob ein Programm ohne Klick die Tastatur bekommt, entscheidet macOS. Auf einem Rechner ohne Nutzer lehnt es das manchmal ab.
        let ab = Date(), vorn = await warte(6) { f.gross.isKeyWindow }
        punkt("Und es hat die Tastatur", vorn, vorn ? String(format: "nach %.1f s", -ab.timeIntervalSinceNow) : "nein, vorn ist \(NSWorkspace.shared.frontmostApplication?.localizedName ?? "nichts"), L.E.O. aktiv \(NSApp.isActive)", streng: false)

        f.gross.miniaturize(nil)
        guard await warte(4, { f.gross.isMiniaturized && !f.gross.isKeyWindow }) else {
            f.zeige(.gross)
            _ = await warte(3) { f.gross.isKeyWindow && !f.gross.isMiniaturized }
            return punkt("Im Dock abgelegt", true, "nicht geprüft, das Fenster ließ sich nicht ablegen")
        }
        f.rufe()
        punkt("Im Dock abgelegt: Er kommt in die Ecke", await warte(4) { f.klein.isVisible && f.klein.alphaValue > 0.98 && s.ansicht.window === f.klein } && f.zuBesuch)
        // Mitten im Besuch holt jemand das große Fenster.
        f.zeige(.gross)
        punkt("Mitten im Besuch das große Fenster geholt: Die Seite zieht sofort dorthin", await warte(4) { f.gross.isVisible && !f.gross.isMiniaturized && !f.klein.isVisible && s.ansicht.window === f.gross } && f.form == .gross && !f.zuBesuch)
        _ = await warte(3) { f.gross.isKeyWindow }
    }

    /// Startet der Mac: Steht das Schwarz sofort über allem, läuft die Seite darin, und geht es wieder, auch wenn sie sich nie meldet?
    private static func startbild(_ l: Leitung, _ s: Seite, _ js: (String) async -> Any?, _ warte: (Double, () -> Bool) async -> Bool) async {
        let f = l.fenster!, b = l.start
        b.beginne()
        let alle = b.fenster
        punkt("Startet der Mac, ist sofort jeder Bildschirm schwarz", alle.count == NSScreen.screens.count && alle.allSatisfy { w in w.isVisible && w.level == .screenSaver && NSScreen.screens.contains { $0.frame == w.frame } }, "\(alle.count) Fenster")
        f.nimm(s, .gross, start: b)
        b.lebenszeichen()
        // Die Seite zieht gerade erst um. Sichtbar muss sie dort werden, sonst malt sie nichts; einen Augenblick darf es dauern.
        let stand = await js("const t=__ionHuelle.tu,s=await t('start.stand'),a=performance.now();await t('start.spielt');while(document.hidden&&performance.now()-a<4000)await new Promise(r=>setTimeout(r,50));return [s.laeuft,s.an,document.hidden].join(' ')+' '+Math.round(performance.now()-a)+' ms'") as? String
        punkt("Darin läuft die Seite", s.ansicht.window != nil && s.ansicht.window === alle.first && stand?.hasPrefix("true true false") == true, (stand ?? "") + (b.laeuft ? "" : ", beendet von \(b.beendet)"))
        let ab = Date()
        _ = await js("await __ionHuelle.tu('start.fertig')")
        let weg = await warte(6) { !alle.contains { $0.isVisible } }
        punkt("Danach gleitet es weg, und er steht im großen Fenster", weg && !b.laeuft && f.form == .gross && f.gross.isVisible && s.ansicht.window === f.gross, String(format: "%.1f s", -ab.timeIntervalSinceNow))
        // Nie gemeldet, nie begonnen: Es darf den Mac trotzdem nicht versperren.
        b.beginne()
        let leer = b.fenster, los = Date()
        let frei = await warte(Startuhr.laden + 4) { !b.laeuft && !leer.contains { $0.isVisible } }
        punkt("Meldet sich die Seite nicht, geht es von selbst", !leer.isEmpty && frei, String(format: "%.1f s", -los.timeIntervalSinceNow))
        f.zeige(.gross)
        _ = await warte(3) { f.gross.isVisible }
    }

    /// Der lebendige Hintergrund: Liegt er unter den Symbolen, malt er wirklich, stimmen die Werte, kommt ein Klick auf einen Knopf an, und ist danach alles weg?
    private static func schreibtisch(_ l: Leitung, _ js: (String) async -> Any?, _ warte: (Double, () -> Bool) async -> Bool) async {
        let h = l.hintergrund!, zahl = NSScreen.screens.count, wunsch = Merker.text(Hintergrund.merker), frueher = Merker.text("hintergrund")
        l.fenster.verstecke()
        // Was eine frühere Fassung gespeichert hat, zählt nicht: An ist er erst, wenn es jemand ausdrücklich sagt.
        Merker.setze(Hintergrund.merker, nil)
        Merker.setze("hintergrund", "an")
        h.beginne()
        let ohne = await js("const s=await __ionHuelle.tu('hintergrund.stand');return [s.an,s.zeigt].join(' ')") as? String
        punkt("Ungefragt ist der Hintergrund aus, auch wenn er früher an war", !Hintergrund.an && ohne == "false 0" && h.tafeln.isEmpty && !NSApp.windows.contains { ($0 is Wandfenster || $0 is Wandknopf) && $0.isVisible }, ohne)
        Merker.setze("hintergrund", frueher)
        // Die Menüleiste richtet sich nach dem Bild des Schreibtischs. Auf dem Wegwerfrechner liegt dort für den Test ein eigenes helles, sonst zählt, was da ist.
        typealias Bild = (schirm: NSScreen, datei: URL?, wie: [NSWorkspace.DesktopImageOptionKey: Any])
        func bilder() -> [Bild] { NSScreen.screens.map { ($0, NSWorkspace.shared.desktopImageURL(for: $0), NSWorkspace.shared.desktopImageOptions(for: $0) ?? [:]) } }
        func dateien() -> [String] { bilder().map { $0.datei?.standardizedFileURL.path(percentEncoded: false) ?? "keins" } }
        func masse() -> String { bilder().map { "\($0.wie[.imageScaling] ?? "–")/\($0.wie[.allowClipping] ?? "–")" }.joined(separator: " ") }
        let frage = Date(), eigene = bilder()
        punkt("Nach dem Bild des Schreibtischs gefragt", true, String(format: "Antwort nach %.1f s", -frage.timeIntervalSinceNow))
        if fotos, let hell = helligkeitsprobe() {
            for b in eigene { try? NSWorkspace.shared.setDesktopImageURL(hell, for: b.schirm, options: [.imageScaling: NSNumber(value: NSImageScaling.scaleProportionallyUpOrDown.rawValue), .allowClipping: NSNumber(value: true)]) }
            _ = await warte(5) { dateien().allSatisfy { $0.hasSuffix("schreibtisch-probe.png") } }
        }
        let vorher = dateien(), wie = masse(), darf = NSScreen.screens.allSatisfy { Tischbild.lage($0) != nil }
        /// Danach ist alles wie vor dem Test.
        func zurueck() {
            Merker.setze(Hintergrund.merker, wunsch)
            if fotos { for b in eigene { if let u = b.datei { try? NSWorkspace.shared.setDesktopImageURL(u, for: b.schirm, options: b.wie) } } }
            l.fenster.zeige(.gross)
        }
        let los = Date()
        let st = await js("const s=await __ionHuelle.tu('hintergrund.setze',{an:true}).catch(e=>({grund:e.message}));return [s.an,s.zeigt,(s.schirme||[]).length,s.grund||''].join(' ')") as? String
        let alle = await warte(20) { h.tafeln.count == zahl && h.tafeln.allSatisfy { $0.zuSehen && $0.fenster.alphaValue > 0.98 } }
        punkt("Hintergrund steht auf jedem Bildschirm", alle, "\(st ?? ""), nach " + String(format: "%.1f s", -los.timeIntervalSinceNow))
        guard alle, let erste = h.tafeln.first else { _ = await js("await __ionHuelle.tu('hintergrund.setze',{an:false})"); return zurueck() }
        if darf {
            let dunkel = await warte(8) { NSScreen.screens.allSatisfy(Tischbild.liegt) }
            punkt("Darunter liegt jetzt ein dunkles Bild, damit die Menüleiste dunkel wird", dunkel, streng: false)
            if dunkel {
                // So beginnt ein neuer Start nach einem Absturz: Er kennt nur, was auf der Platte steht.
                Tischbild().stelleZurueck()
                punkt("Nach einem Absturz legt der nächste Start das eigene Bild zurück", await warte(6) { dateien() == vorher })
                let wieder = Tischbild()
                wieder.verdunkle()
                punkt("und dunkel wird es auch beim zweiten Mal", await warte(6) { NSScreen.screens.allSatisfy(Tischbild.liegt) }, streng: false)
            }
        } else { punkt("Dunkle Menüleiste", true, "nicht geprüft, das Bild dieses Schreibtischs lässt sich nicht sicher zurücklegen und bleibt deshalb liegen") }
        let dazwischen = ((CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]]) ?? []).compactMap { w -> String? in
            guard let e = w[kCGWindowLayer as String] as? Int, e > Wandfenster.ebene.rawValue, e < 0, w[kCGWindowOwnerPID as String] as? Int32 != ProcessInfo.processInfo.processIdentifier, let r = (w[kCGWindowBounds as String] as? NSDictionary).flatMap({ CGRect(dictionaryRepresentation: $0 as CFDictionary) }) else { return nil }
            return "\(Int(r.width)) × \(Int(r.height)), Deckkraft \(w[kCGWindowAlpha as String] as? Double ?? 1)"
        }
        punkt("Was zwischen Hintergrund und Fenstern liegt", true, dazwischen.isEmpty ? "nichts" : dazwischen.prefix(8).joined(separator: "; "))
        let unten = Int(CGWindowLevelForKey(.desktopWindow)), symbole = Int(CGWindowLevelForKey(.desktopIconWindow))
        punkt("unter den Symbolen, so groß wie der Bildschirm, für Maus und Tastatur nicht da", h.tafeln.allSatisfy { t in
            let f = t.fenster
            return f.isVisible && f.level.rawValue == unten && unten < symbole && f.ignoresMouseEvents && !f.canBecomeKey && NSScreen.screens.contains { $0.frame == f.frame }
        }, "Ebene \(erste.fenster.level.rawValue), Symbole \(symbole)")
        try? await Task.sleep(for: .seconds(5))
        // Zweimal gemessen: das Hologramm für sich und die ganze Seite, wie sie der Bildschirm zeigt.
        func dort(_ t: Wandtafel, _ skript: String) async -> Any? { do { return try await t.seite.fuehreAus(skript) } catch { return "Fehler: \((error as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? error.localizedDescription)" } }
        let gemalt = await dort(erste, "const w=self.__wand;if(!w)return 'keine Wand';const v=w.W.bilder;await new Promise(r=>setTimeout(r,2500));const n=w.W.bilder-v;w.male();const k=document.createElement('canvas'),x=k.getContext('2d');k.width=96;k.height=54;x.drawImage(document.getElementById('wand'),0,0,96,54);const D=x.getImageData(0,0,96,54).data;let m=0;for(let i=0;i<D.length;i+=4)if(Math.max(D[i],D[i+1],D[i+2])>24)m++;return [n,Math.round(m/51.84),w.W.motiv,self.__wandfehler?.message||''].join(' ')")
        let teile = (gemalt as? String)?.split(separator: " ").map(String.init) ?? []
        let bilder = teile.first.flatMap(Int.init) ?? 0, hell = teile.count > 1 ? Int(teile[1]) ?? 0 : 0, ganz = await helles(erste.seite)
        punkt("Was er malt, ist nicht schwarz", hell > 0 || ganz > 0.002, "\(gemalt ?? ""), ganze Seite \(String(format: "%.1f", ganz * 100)) % hell")
        punkt("Er bewegt sich", bilder > 1, "\(bilder) Bilder in 2,5 s", streng: false)
        let felder = await dort(erste, "const n=s=>document.querySelectorAll(s).length;return [n('.ws-l>.w'),n('.ws-r>.w'),__ionHuelle.kann.slice().sort().join(',')].join(' ')") as? String
        let f = felder?.split(separator: " ").map(String.init) ?? []
        punkt("Links und rechts stehen mindestens vier Anzeigen, und mehr als „hintergrund.“ gibt es dort nicht", f.count == 3 && (Int(f[0]) ?? 0) >= 4 && (Int(f[1]) ?? 0) >= 4 && f[2].split(separator: ",").allSatisfy { $0.hasPrefix("hintergrund.") }, felder)
        let werte = await js("const r=await __ionHuelle.tu('rechner.stand');return [r.cpu>=0&&r.cpu<=100,r.kerne.length,r.ram.ganz>r.ram.voll&&r.ram.voll>1e8,r.laeuft>0,r.programme.length>0,r.laufwerke.length>0].join(' ')") as? String
        punkt("Der Mac nennt echte Werte", werte == "true \(ProcessInfo.processInfo.activeProcessorCount) true true true true", werte)
        await bild(l, erste.seite, "hintergrund")
        punkt("Last mit Hintergrund", true, await verbrauch(erste.seite))

        // Ein erfundenes Lied. Der Klick geht den ganzen Weg bis zum Musikdienst, dort endet er: Im Selbsttest ist er gesperrt.
        _ = await js("await __ionHuelle.tu('hintergrund.sag',{art:'musik',titel:'Probelied',von:'Probeband',album:'',laeuft:true,wo:'Probe',kann:['pause','vorheriges','naechstes','stelle'],dauer:200,tempo:1,stelle:65,um:Date.now()})")
        _ = await warte(6) { h.tafeln.contains { $0.klickfenster.count >= 3 } }
        if let t = h.tafeln.first(where: { $0.klickfenster.count >= 3 }) {
            let k = t.klickfenster, flaeche = k.reduce(0) { $0 + $1.frame.width * $1.frame.height } / (t.fenster.frame.width * t.fenster.frame.height)
            _ = await dort(t, "self.__klick=[];const a=self.__ionEreignis;self.__ionEreignis=(n,d)=>{if(n==='hintergrund.klick')__klick.push(document.elementFromPoint(d.x,d.y)?.closest('[data-tu]')?.dataset.tu||'daneben');a?.(n,d)}")
            for w in k.prefix(3) {
                for art in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                    if let e = NSEvent.mouseEvent(with: art, location: NSPoint(x: w.frame.width / 2, y: w.frame.height / 2), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: art == .leftMouseDown ? 1 : 0) { w.sendEvent(e) }
                }
            }
            try? await Task.sleep(for: .milliseconds(600))
            let an = await dort(t, "return __klick.join(' ')") as? String
            punkt("Ein Klick trifft genau den Knopf, alles daneben gehört dem Schreibtisch", an?.split(separator: " ").count == 3 && an?.contains("daneben") == false && flaeche < 0.08 && k.allSatisfy { $0.level.rawValue == symbole + 1 && !$0.canBecomeKey }, "\(an ?? ""), " + String(format: "%.1f %% der Fläche", flaeche * 100))
        } else { punkt("Knöpfe auf dem Hintergrund", false, "keine gemeldet", streng: false) }
        let schlecht = await dort(erste, "return __fehler.join(' · ')") as? String
        punkt("Keine Fehler im Hintergrund", schlecht == "", schlecht, streng: false)

        let aus = await js("const s=await __ionHuelle.tu('hintergrund.setze',{an:false});return [s.an,s.zeigt].join(' ')") as? String
        punkt("Ausgeschaltet bleibt nichts zurück, das eigene Bild ist wieder da", aus == "false 0" && h.tafeln.isEmpty && !NSApp.windows.contains { ($0 is Wandfenster || $0 is Wandknopf) && $0.isVisible }, aus)
        punkt("und auf dem Schreibtisch liegt genau das Bild von vorher", await warte(6) { dateien() == vorher }, vorher.map { ($0 as NSString).lastPathComponent }.joined(separator: " "))
        punkt("so zugeschnitten wie vorher", masse() == wie, "\(wie), danach \(masse())", streng: false)
        zurueck()
        _ = await warte(3) { l.fenster.gross.isVisible }
    }
    /// Ein helles Bild für den Schreibtisch des Wegwerfrechners.
    private static func helligkeitsprobe() -> URL? {
        let g = NSImage(size: NSSize(width: 800, height: 500), flipped: false) { r in NSColor(srgbRed: 0.86, green: 0.9, blue: 0.94, alpha: 1).set(); r.fill(); return true }, u = ordner.appending(path: "schreibtisch-probe.png")
        guard let t = g.tiffRepresentation, let d = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]), (try? d.write(to: u)) != nil else { return nil }
        return u
    }
    /// Wie viel von einer Seite heller als fast schwarz ist. −1, wenn sie gerade nicht zeichnet.
    private static func helles(_ s: Seite) async -> Double {
        var mehr = -1.0
        for _ in 0..<4 {
            let fund = Aufnahme(), k = WKSnapshotConfiguration()
            k.snapshotWidth = 480
            s.ansicht.takeSnapshot(with: k) { b, _ in fund.bild = b; fund.da = true }
            for _ in 0..<60 where !fund.da { try? await Task.sleep(for: .milliseconds(100)) }
            if let t = fund.bild?.tiffRepresentation, let r = NSBitmapImageRep(data: t) {
                var alle = 0, hell = 0
                for x in stride(from: 0, to: r.pixelsWide, by: 3) { for y in stride(from: 0, to: r.pixelsHigh, by: 3) { alle += 1; if (r.colorAt(x: x, y: y)?.brightnessComponent ?? 0) > 0.12 { hell += 1 } } }
                mehr = max(mehr, Double(hell) / Double(max(1, alle)))
            }
            if mehr > 0.002 { break }
            try? await Task.sleep(for: .seconds(1))
        }
        return mehr
    }

    /// Je ein echter Abruf bei den Diensten, von denen die Oberfläche lebt. Lehnt ein Dienst den Rechner ab, ist das ein Hinweis; kommt die Seite gar nicht hinaus, ein Fehler.
    private static func netz(_ js: (String) async -> Any?) async {
        let l = await js("""
        const zu=[],merke=e=>zu.push(e.blockedURI);addEventListener('securitypolicyviolation',merke);
        const wiki=(h,q)=>`https://${h}/w/api.php?format=json&formatversion=2&origin=*&${q}`;
        const hole=async(name,adresse,sieh)=>{let w='';for(let i=0;i<2;i++){const a=performance.now();try{
          const r=await fetch(adresse,{signal:AbortSignal.timeout(15000)});if(!r.ok)return[name,'abgelehnt','Antwort '+r.status];
          const t=await sieh(await r.json());return[name,t?'gut':'leer',(t||'')+', '+Math.round(performance.now()-a)+' ms']}catch(e){w=e.name+': '+e.message}}return[name,'fehl',w]};
        const bild=u=>new Promise((ja,nein)=>{const b=new Image;b.crossOrigin='anonymous';b.onerror=()=>nein(Error('Bild lädt nicht'));
          b.onload=()=>{const c=document.createElement('canvas');c.width=c.height=8;const x=c.getContext('2d');x.drawImage(b,0,0,8,8);try{x.getImageData(0,0,1,1);ja(b.naturalWidth+' × '+b.naturalHeight)}catch(e){nein(e)}};b.src=u});
        let vorschau='';const l=[];
        l.push(await hole('de.wikipedia.org',wiki('de.wikipedia.org','action=query&titles=Berlin&prop=pageimages&piprop=thumbnail&pithumbsize=330'),j=>{vorschau=j.query?.pages?.[0]?.thumbnail?.source||'';return vorschau&&'Titelbild gefunden'}));
        l.push(['Bild von upload.wikimedia.org',...(vorschau?await bild(vorschau).then(t=>['gut',t],e=>['fehl',e.message]):['leer','keine Adresse'])]);
        l.push(await hole('commons.wikimedia.org',wiki('commons.wikimedia.org','action=query&titles=File:Flag_of_Germany.svg&prop=imageinfo&iiprop=url&iiurlwidth=120'),j=>j.query?.pages?.[0]?.imageinfo?.[0]?.thumburl&&'Datei gefunden'));
        l.push(await hole('www.wikidata.org',wiki('www.wikidata.org','action=wbsearchentities&search=Berlin&language=de'),j=>j.search?.length&&j.search.length+' Treffer'));
        l.push(await hole('api.open-meteo.com','https://api.open-meteo.com/v1/forecast?latitude=52.52&longitude=13.41&current=temperature_2m',j=>typeof j.current?.temperature_2m==='number'&&'Temperatur da'));
        removeEventListener('securitypolicyviolation',merke);if(zu.length)l.push(['Regeln der Seite','fehl','gesperrt: '+zu.join(' ')]);return l
        """) as? [[String]] ?? []
        punkt("Netz: Abrufe liefen", l.count >= 5, l.count)
        for z in l where z.count == 3 { punkt("Netz: \(z[0])", z[1] == "gut", "\(z[1]), \(z[2])", streng: z[1] == "fehl") }
        // Der Weg der Seite selbst: Name, Artikel, Bild. Ein leeres Ergebnis ist ein Hinweis, kein Fehler.
        let namen = "['Indien','Berlin','Eiffelturm','Albert Einstein']"
        let b = await js("return await new Promise(f=>{setTimeout(f,40000,[]);dispatchEvent(new CustomEvent('ion:bildprobe',{detail:{namen:\(namen),fertig:f}}))})") as? [String] ?? []
        punkt("Netz: Bilder am Hologramm", b.count == 4 && b.allSatisfy { $0.hasPrefix("gut") }, b.joined(separator: " | "), streng: false)
    }

    /// Der ganze Weg ohne Claude: Bild aus dem Netz, freistellen, Tiefe, Schwarm. Wie schnell und wie schön, ist hier ein Hinweis; ohne Grafikkern dauert es.
    private static func hologramm(_ l: Leitung, _ s: Seite, _ js: (String) async -> Any?) async {
        var t = "keine Antwort"
        // Kurz nach vielen Abrufen bittet Wikimedia um eine Pause. Dann liegt es nicht am Hologramm: warten und noch einmal.
        for mal in 0..<3 {
            if mal > 0 { try? await Task.sleep(for: .seconds(35)) }
            t = await js("return await new Promise(f=>{setTimeout(f,150000,'schlecht: nicht fertig geworden');dispatchEvent(new CustomEvent('ion:holoprobe',{detail:{name:'Eiffelturm',fertig:f}}))})") as? String ?? "keine Antwort"
            if !t.contains(" 0 Bilder") { break }
        }
        punkt("Hologramm aus einem Bild aus dem Netz", t.hasPrefix("gut"), t, streng: false)
        try? await Task.sleep(for: .seconds(3))
        await bild(l, s, "hologramm")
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

    /// Hilfsprogramme antworten immer: viele hintereinander, eins, das nicht enden will, und eins, dessen Nachkomme die Ausgabe offen hält.
    private static func programme() async {
        let von = Date()
        var gut = 0
        for i in 0..<300 where (try? await Programm.lauf("/bin/echo", ["\(i)"])) == "\(i)\n" { gut += 1 }
        punkt("Hilfsprogramme antworten jedes Mal", gut == 300, String(format: "%d von 300 in %.1f s", gut, -von.timeIntervalSinceNow))
        let los = Date()
        let ewig = try? await Programm.lauf("/bin/sleep", ["60"], frist: 1)
        punkt("Hängt eins, geht es nach der Frist weiter", ewig == nil && los.timeIntervalSinceNow > -6, String(format: "%.1f s", -los.timeIntervalSinceNow))
        let dann = Date()
        let da = try? await Programm.lauf("/bin/sh", ["-c", "sleep 30 & echo da"], frist: 12)
        punkt("Hält ein Nachkomme die Ausgabe offen, kommt trotzdem eine Antwort", da == "da\n" && dann.timeIntervalSinceNow > -8, String(format: "%@ nach %.1f s", da ?? "nichts", -dann.timeIntervalSinceNow))
    }

    /// Übersetzt die Skripte, ohne sie auszuführen. Nur auf GitHub, denn dabei kann das jeweilige Programm starten.
    private static func skripte() async {
        for (name, kennung, text) in Postdienst.skripte + Rufdienst.skripte + Musikdienst.skripte where Skript.da(kennung) {
            do {
                _ = try await Programm.lauf("/usr/bin/osacompile", ["-o", ordner.appending(path: "probe.scpt").path(percentEncoded: false), "-e", text], frist: 40)
                punkt("Skript \(name) ist lesbar", true)
            } catch { punkt("Skript \(name) ist lesbar", false, LeoFehler.aus(error).satz) }
        }
    }

    // MARK: Bilder

    @MainActor private final class Aufnahme { var bild: NSImage?; var da = false }
    /// Bild der eigenen Seite, auf Schwarz gelegt, weil sie durchsichtig ist. Mit `--fotos` wartet der Lauf, bis draußen der ganze Schirm fotografiert ist.
    private static func bild(_ l: Leitung, _ s: Seite, _ name: String, warten: Bool = true) async {
        let k = WKSnapshotConfiguration()
        k.afterScreenUpdates = true
        // Kommt die Seite nicht zum Zeichnen, antwortet das System nie. Dann geht es nach einer halben Minute ohne Bild weiter.
        let fund = Aufnahme()
        s.ansicht.takeSnapshot(with: k) { b, _ in fund.bild = b; fund.da = true }
        for _ in 0..<300 where !fund.da { try? await Task.sleep(for: .milliseconds(100)) }
        if let b = fund.bild {
            let g = NSImage(size: b.size, flipped: false) { r in NSColor(srgbRed: 0.02, green: 0.02, blue: 0.024, alpha: 1).set(); r.fill(); b.draw(in: r); return true }
            if let t = g.tiffRepresentation, let d = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? d.write(to: ordner.appending(path: "seite-\(name).png")) }
            punkt("Bild \(name)", true, "\(Int(b.size.width)) × \(Int(b.size.height))")
        } else { punkt("Bild \(name)", false) }
        guard fotos, warten else { return }
        let fertig = ordner.appending(path: "weiter-\(name)").path(percentEncoded: false)
        FileManager.default.createFile(atPath: ordner.appending(path: "bereit-\(name)").path(percentEncoded: false), contents: nil)
        for _ in 0..<60 where !FileManager.default.fileExists(atPath: fertig) { try? await Task.sleep(for: .milliseconds(250)) }
    }

    /// Von Hand geschrieben: Der Tondienst antwortet auf Rechnern ohne Tongerät minutenlang nicht.
    private static func schreibe(_ t: [Float], _ rate: Double, _ u: URL) {
        var d = Data()
        func text(_ s: String) { d.append(contentsOf: Array(s.utf8)) }
        func vier(_ n: Int) { withUnsafeBytes(of: UInt32(n).littleEndian) { d.append(contentsOf: $0) } }
        func zwei(_ n: Int) { withUnsafeBytes(of: UInt16(n).littleEndian) { d.append(contentsOf: $0) } }
        let r = Int(rate)
        text("RIFF"); vier(36 + t.count * 2); text("WAVEfmt "); vier(16)
        zwei(1); zwei(1); vier(r); vier(r * 2); zwei(2); zwei(16)
        text("data"); vier(t.count * 2)
        var w = [Int16](repeating: 0, count: t.count)
        for (i, x) in t.enumerated() { w[i] = Int16(max(-1, min(1, x)) * 32767).littleEndian }
        w.withUnsafeBytes { d.append(contentsOf: $0) }
        try? d.write(to: u)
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

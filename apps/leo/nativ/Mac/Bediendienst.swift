import AppKit
import LeoGeraet
import LeoKern

/// Weiß, welches Programm vorn liegt oder zuletzt vorn lag, Leo selbst nicht mitgezählt.
@MainActor
final class Vordergrund {
    static let eins = Vordergrund()
    private var letztes: NSRunningApplication?
    private var beobachter: NSObjectProtocol?

    private init() {
        letztes = NSWorkspace.shared.frontmostApplication.flatMap { $0 == .current ? nil : $0 }
        beobachter = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] n in
            let p = n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
            MainActor.assumeIsolated { if let p, p != .current { self?.letztes = p } }
        }
    }
    var programm: NSRunningApplication? {
        let p = NSWorkspace.shared.frontmostApplication
        if let p, p != .current, !p.isTerminated { return p }
        return letztes?.isTerminated == false ? letztes : nil
    }
}

/// Bedient auf Befehl andere Programme: nach vorn holen, schließen, Fenster anordnen, Zwischenablage. Und räumt Ordner auf,
/// aber nur nach einer Vorschau, die der Nutzer gehört und bejaht hat. Erzwungen oder gelöscht wird nie.
@MainActor
final class Bediendienst {
    /// Vorschauen, die auf ein Ja warten. Jede gilt einmal und nur kurz.
    private var plaene: [String: (plan: Plan, zeit: Date)] = [:]
    /// Der zuletzt ausgeführte Plan, damit sich auch nach dem Zurücknehmen nachsehen lässt, was wo liegt.
    private var letzter: Plan?
    private var angelegt: String?
    /// Wo ein Fenster vor dem letzten Verschieben war.
    private var vorher: [pid_t: CGRect] = [:]
    private let tagebuch: URL

    init(_ h: Huelle, _ ordner: URL) {
        tagebuch = ordner.appending(path: "ordnen.json")
        h.biete("programm.offen") { _ in .liste(Self.offene().map { ["name": .text($0.localizedName ?? ""), "vorn": .ja($0 == Vordergrund.eins.programm)] }) }
        h.biete("programm.vorn") { a in
            let p: NSRunningApplication
            var titel = ""
            if let t = a.feld("titel") {
                try Bedienung.verlange()
                let l = try Bildschirm.gemeinte(a.feld("name"), t)
                guard l.count == 1, let q = NSRunningApplication(processIdentifier: l[0].pid) else { return Bildschirm.auswahl(l) }
                guard Bedienung.hebe(l[0].pid, l[0].rahmen) else { throw LeoFehler.fehler("Dieses Fenster von \(l[0].programm) kam nicht nach vorn.") }
                p = q
                titel = l[0].titel.first ?? ""
            } else { p = try Self.finde(try a.pflicht("name", "welches Programm")) }
            guard let ort = p.bundleURL else { throw LeoFehler.nichtDa("Dieses Programm lässt sich nicht nach vorn holen.") }
            let k = NSWorkspace.OpenConfiguration()
            k.activates = true
            _ = try await NSWorkspace.shared.openApplication(at: ort, configuration: k)
            return ["name": .text(p.localizedName ?? ""), "titel": .text(Steuern.kurz(titel, 120))]
        }
        h.biete("programm.schliessen") { a in
            let p = try Self.gemeint(a), name = p.localizedName ?? "Das Programm"
            guard p.bundleIdentifier != "com.apple.finder" else { throw LeoFehler.fehler("Der Finder läuft immer, den schließe ich nicht.") }
            // Wie ⌘Q: Ungesichertes fragt das Programm selbst ab. Erzwungen wird nichts.
            guard p.terminate() else { throw LeoFehler.fehler("\(name) lässt sich gerade nicht schließen.") }
            for _ in 0..<40 where !p.isTerminated { try await Task.sleep(for: .milliseconds(100)) }
            return ["name": .text(name), "zu": .ja(p.isTerminated)]
        }
        h.biete("programm.fenster") { [self] a in try await ordneFenster(a) }

        h.biete("zwischenablage.lesen") { _ in
            let b = NSPasteboard.general, arten = b.types ?? []
            // So kennzeichnen Kennwortverwaltungen, was niemand mitlesen soll.
            if arten.contains(where: { ["org.nspasteboard.ConcealedType", "org.nspasteboard.TransientType"].contains($0.rawValue) }) { throw LeoFehler.nichtErlaubt("In der Zwischenablage liegt etwas Vertrauliches, wohl ein Kennwort. Das lese ich nicht.") }
            if let t = b.string(forType: .string), !t.isEmpty { return ["art": "text", "text": .text(String(t.prefix(20_000))), "zeichen": .zahl(Double(t.count))] }
            if arten.contains(.fileURL), let u = b.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL], !u.isEmpty { return ["art": "dateien", "namen": .liste(u.prefix(20).map { .text($0.lastPathComponent) })] }
            if arten.contains(.png) || arten.contains(.tiff) { return ["art": "bild"] }
            return ["art": "leer"]
        }
        h.biete("zwischenablage.schreiben") { a in
            let t = try a.pflicht("text", "der Text"), b = NSPasteboard.general
            b.clearContents()
            guard b.setString(t, forType: .string) else { throw LeoFehler.fehler("Die Zwischenablage nahm den Text nicht an.") }
            return ["zeichen": .zahl(Double(t.count))]
        }

        h.biete("ordnen.vorschau") { [self] a in try await vorschau(a) }
        h.biete("ordnen.tu") { [self] a in
            let k = try a.pflicht("plan", "die Vorschau")
            guard let p = plaene.removeValue(forKey: k), p.zeit.timeIntervalSinceNow > -600 else { throw LeoFehler.nichtDa("Diese Vorschau gilt nicht mehr. Bitte noch einmal ansehen.") }
            let t = tagebuch, plan = p.plan
            letzter = plan
            let (e, dort) = try await Self.abseits { let w = Self.werk(t), e = try w.fuehreAus(plan); return (e, w.liegtDort(plan)) }
            return ["getan": .zahl(Double(e.getan)), "geblieben": .zahl(Double(e.geblieben)), "zurueck": .ja(e.getan > 0), "dort": .liste(dort.map { .ja($0) })]
        }
        h.biete("ordner.anlegen") { [self] a in
            let name = try a.pflicht("name", "wie der Ordner heißen soll"), zuhause = NSHomeDirectory()
            let ort = try await Self.ort(a.feld("ordner") ?? "Schreibtisch", zuhause: zuhause).path(percentEncoded: false)
            let p = try await Self.abseits { try Ordnerwahl.anlegen(name, in: ort, zuhause: zuhause) }
            angelegt = p
            return ["name": .text((p as NSString).lastPathComponent), "wo": .text(((p as NSString).deletingLastPathComponent as NSString).lastPathComponent)]
        }
        // Zurück geht nur der zuletzt selbst angelegte, und nur leer.
        h.biete("ordner.weg") { [self] _ in
            guard let p = angelegt else { throw LeoFehler.nichtDa("Es gibt keinen Ordner, den ich gerade angelegt hätte.") }
            try await Self.abseits { try Ordnerwahl.nimmLeerenWeg(p) }
            angelegt = nil
            return [:]
        }
        h.biete("ordnen.zurueck") { [self] _ in
            let t = tagebuch, plan = letzter
            let (e, dort) = try await Self.abseits { let w = Self.werk(t), e = try w.nimmZurueck(); return (e, plan.map { w.liegtDort($0) } ?? []) }
            return ["getan": .zahl(Double(e.getan)), "geblieben": .zahl(Double(e.geblieben)), "dort": .liste(dort.map { .ja($0) })]
        }
    }

    // MARK: Programme

    private static func offene() -> [NSRunningApplication] { NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular && $0 != .current && !$0.isTerminated } }
    static func finde(_ name: String) throws -> NSRunningApplication {
        let l = offene()
        if ["browser", "internet"].contains(name.lowercased()), let u = NSWorkspace.shared.urlForApplication(toOpen: URL(string: "https://example.org")!), let p = l.first(where: { $0.bundleURL == u }) { return p }
        guard let i = Namenssuche.beste(name, l.map { [$0.localizedName ?? "", $0.bundleURL?.deletingPathExtension().lastPathComponent ?? ""].filter { !$0.isEmpty } }) else { throw LeoFehler.nichtDa("„\(name)“ ist gerade nicht offen.") }
        return l[i]
    }
    /// Das genannte Programm, ohne Namen das vordere.
    private static func gemeint(_ a: Wert) throws -> NSRunningApplication {
        if let n = a.feld("name") { return try finde(n) }
        guard let p = Vordergrund.eins.programm else { throw LeoFehler.nichtDa("Es ist gerade kein anderes Programm offen.") }
        return p
    }

    // MARK: Fenster

    private func ordneFenster(_ a: Wert) async throws -> Wert {
        try Bedienung.verlange()
        let p = try Self.gemeint(a), name = p.localizedName ?? "", wohin = try a.pflicht("platz", "wohin das Fenster soll"), pid = p.processIdentifier
        let e = Bedienung.programm(pid)
        guard let f = Bedienung.teil(e, kAXFocusedWindowAttribute) ?? Bedienung.teil(e, kAXMainWindowAttribute) ?? (Bedienung.lies(e, kAXWindowsAttribute) as? [AXUIElement])?.first else { throw LeoFehler.nichtDa("\(name) hat gerade kein Fenster offen.") }

        switch wohin {
        case "zu":
            guard let knopf = Bedienung.teil(f, kAXCloseButtonAttribute), Bedienung.druecke(knopf) else { throw LeoFehler.fehler("\(name) lässt dieses Fenster nicht schließen.") }
            // Weg ist es, wenn sein Rahmen nicht mehr zu lesen ist. Fragt das Programm noch nach dem Sichern, bleibt es stehen.
            for _ in 0..<15 where Bedienung.rahmen(f) != nil { try await Task.sleep(for: .milliseconds(100)) }
            return ["name": .text(name), "platz": "zu", "genau": .ja(Bedienung.rahmen(f) == nil)]
        case "ablegen":
            guard Bedienung.setze(f, kAXMinimizedAttribute, kCFBooleanTrue) else { throw LeoFehler.fehler("\(name) lässt sein Fenster nicht ablegen.") }
            return ["name": .text(name), "platz": "ablegen", "genau": true]
        case "vollbild":
            guard Bedienung.setze(f, "AXFullScreen", kCFBooleanTrue) else { throw LeoFehler.fehler("\(name) kennt kein Vollbild.") }
            return ["name": .text(name), "platz": "vollbild", "genau": true]
        default: break
        }
        if Bedienung.lies(f, kAXMinimizedAttribute) as? Bool == true { _ = Bedienung.setze(f, kAXMinimizedAttribute, kCFBooleanFalse) }
        if Bedienung.lies(f, "AXFullScreen") as? Bool == true {
            _ = Bedienung.setze(f, "AXFullScreen", kCFBooleanFalse)
            // Der Übergang aus dem Vollbild dauert; vorher nimmt das Fenster keinen Platz an.
            try await Task.sleep(for: .milliseconds(1100))
        }
        guard let jetzt = Bedienung.rahmen(f), let hoehe = NSScreen.screens.first?.frame.height else { throw LeoFehler.fehler("\(name) verrät nicht, wo sein Fenster liegt.") }
        let ziel: CGRect, genannt: String
        if wohin == "zurueck" {
            guard let v = vorher[pid] else { throw LeoFehler.nichtDa("Dieses Fenster habe ich noch nicht bewegt.") }
            (ziel, genannt) = (v, "zurueck")
        } else {
            guard let q = Fensterplatz(rawValue: wohin) ?? Fensterplatz(gesagt: wohin) else { throw LeoFehler.fehler("Diesen Platz kenne ich nicht.") }
            let hier = Fensterplatz.gespiegelt(jetzt, hoehe: hoehe), mitte = NSPoint(x: hier.midX, y: hier.midY)
            guard let s = NSScreen.screens.first(where: { $0.frame.contains(mitte) }) ?? NSScreen.main else { throw LeoFehler.nichtDa("Ich finde keinen Bildschirm.") }
            (ziel, genannt) = (Fensterplatz.gespiegelt(q.rahmen(in: s.visibleFrame), hoehe: hoehe), q.rawValue)
        }
        Bedienung.setzeRahmen(f, ziel)
        try await Task.sleep(for: .milliseconds(120))
        guard let nun = Bedienung.rahmen(f), nun != jetzt || jetzt == ziel else { throw LeoFehler.fehler("\(name) lässt sein Fenster nicht bewegen.") }
        vorher[pid] = jetzt
        // Manche Programme haben eine Mindestgröße. Dann liegt das Fenster nur ungefähr dort.
        let genau = abs(nun.minX - ziel.minX) < 24 && abs(nun.minY - ziel.minY) < 24 && abs(nun.width - ziel.width) < 40 && abs(nun.height - ziel.height) < 40
        return ["name": .text(name), "platz": .text(genannt), "genau": .ja(genau)]
    }

    // MARK: Aufräumen

    nonisolated private static func werk(_ t: URL) -> Ordnungswerk {
        Ordnungswerk(tagebuch: t) { u in
            var wo: NSURL?
            try FileManager.default.trashItem(at: u, resultingItemURL: &wo)
            guard let wo = wo as URL? else { throw LeoFehler.fehler("Der Papierkorb nannte keinen Ort.") }
            return wo
        }
    }
    /// Dateien fasst er abseits der Oberfläche an. Beim ersten Mal fragt das System, ob Leo den Ordner sehen darf.
    nonisolated static func abseits<T: Sendable>(_ f: @escaping @Sendable () throws -> T) async throws -> T {
        do { return try await Task.detached(priority: .userInitiated, operation: f).value } catch let e as CocoaError where [.fileReadNoPermission, .fileWriteNoPermission].contains(e.code) {
            throw LeoFehler.nichtErlaubt("Diesen Ordner darf ich noch nicht anfassen. Bitte erlaub es in den Systemeinstellungen unter Datenschutz & Sicherheit, Dateien und Ordner.")
        }
    }

    /// Der gemeinte Ordner: einer der drei großen, ein genauer Pfad oder ein eigener beim Namen.
    static func ort(_ gesagt: String, zuhause: String) async throws -> URL {
        if let n = Ordnerwahl.name(gesagt) {
            return URL(filePath: zuhause).appending(path: n, directoryHint: .isDirectory)
        } else if gesagt.contains("/") {
            return URL(filePath: (gesagt as NSString).expandingTildeInPath, directoryHint: .isDirectory)
        } else {
            let l = try await Self.abseits { Ordnerwahl.finde(gesagt, zuhause: zuhause) }
            guard let o = l.first else { throw LeoFehler.nichtDa("Den Ordner „\(gesagt)“ finde ich nicht.") }
            guard l.count == 1 else { throw LeoFehler.nichtDa("„\(gesagt)“ gibt es mehrmals, in \(l.prefix(4).map { "„" + (($0 as NSString).deletingLastPathComponent as NSString).lastPathComponent + "“" }.joined(separator: " und in ")). Sagen Sie mir bitte den genauen Ort.") }
            return URL(filePath: o, directoryHint: .isDirectory)
        }
    }
    /// Ein Ordner, in den er etwas legen darf.
    static func ziel(_ gesagt: String, zuhause: String) async throws -> String {
        let o = try await ort(gesagt, zuhause: zuhause).standardizedFileURL.path(percentEncoded: false)
        let p = o.hasSuffix("/") ? String(o.dropLast()) : o
        guard Ordnerwahl.erlaubt(p, zuhause: zuhause) else { throw LeoFehler.nichtErlaubt("Dorthin lege ich nichts, nur in Ihre eigenen Ordner.") }
        return p
    }
    private func vorschau(_ a: Wert) async throws -> Wert {
        let zuhause = NSHomeDirectory(), p: Plan
        let l = a["papierkorb"].elemente
        if !l.isEmpty {
            // In den Papierkorb nur einzelne, genannte Dateien, nie Ordner oder Programme.
            let pfade = l.prefix(50).compactMap(\.alsText).map { URL(filePath: ($0 as NSString).expandingTildeInPath).standardizedFileURL.path(percentEncoded: false) }
            for q in pfade {
                var ordner: ObjCBool = false
                guard FileManager.default.fileExists(atPath: q, isDirectory: &ordner) else { throw LeoFehler.nichtDa("Diese Datei gibt es nicht mehr.") }
                guard !ordner.boolValue, Ordnerwahl.erlaubt(q, zuhause: zuhause) else { throw LeoFehler.nichtErlaubt("In den Papierkorb lege ich nur einzelne Dateien aus Ihren eigenen Ordnern.") }
            }
            guard let erste = pfade.first else { throw LeoFehler.fehler("Es fehlt: welche Datei.") }
            p = Plan(ordner: (erste as NSString).deletingLastPathComponent, zuege: pfade.map { Ordnen.Zug(von: $0, nach: "") }, papierkorb: true)
        } else if !a["dateien"].elemente.isEmpty {
            // Mehrere genannte Dateien, etwa die Auswahl im Finder: zusammen verschieben oder durchnummerieren.
            guard a["dateien"].elemente.count <= 200 else { throw LeoFehler.nichtErlaubt("Das sind über 200 Dateien. So viele auf einmal nehme ich nicht.") }
            let pfade = a["dateien"].elemente.compactMap(\.alsText).map { URL(filePath: ($0 as NSString).expandingTildeInPath).standardizedFileURL.path(percentEncoded: false) }
            for q in pfade {
                var ordner: ObjCBool = false
                guard FileManager.default.fileExists(atPath: q, isDirectory: &ordner) else { throw LeoFehler.nichtDa("„\((q as NSString).lastPathComponent)“ gibt es nicht mehr.") }
                guard !ordner.boolValue, Ordnerwahl.erlaubt(q, zuhause: zuhause) else { throw LeoFehler.nichtErlaubt("Das mache ich nur mit einzelnen Dateien aus Ihren eigenen Ordnern.") }
            }
            guard !pfade.isEmpty else { throw LeoFehler.fehler("Es fehlt: welche Datei.") }
            if let stamm = a.feld("stamm") {
                let t = tagebuch
                p = try await Self.abseits { try Self.werk(t).nummeriere(pfade, stamm: stamm) }
            } else {
                let ort = try await Self.ziel(try a.pflicht("ordner", "der neue Name oder ein Ordner"), zuhause: zuhause)
                p = try Ordnen.verschiebe(pfade, nach: ort) { FileManager.default.fileExists(atPath: $0) }
            }
        } else if let roh = a.feld("datei") {
            // Eine genannte Datei: neuer Name oder anderer Ordner.
            let q = URL(filePath: (roh as NSString).expandingTildeInPath).standardizedFileURL.path(percentEncoded: false)
            var istOrdner: ObjCBool = false
            guard FileManager.default.fileExists(atPath: q, isDirectory: &istOrdner) else { throw LeoFehler.nichtDa("Diese Datei gibt es nicht mehr.") }
            guard !istOrdner.boolValue, Ordnerwahl.erlaubt(q, zuhause: zuhause) else { throw LeoFehler.nichtErlaubt("Das mache ich nur mit einzelnen Dateien aus Ihren eigenen Ordnern.") }
            let da: (String) -> Bool = { FileManager.default.fileExists(atPath: $0) }
            if let neu = a.feld("name") {
                p = try Ordnen.umbenenne(q, in: neu, da: da)
            } else {
                let wohin = try a.pflicht("ordner", "der neue Name oder ein Ordner")
                guard let o = Ordnerwahl.name(wohin) else { throw LeoFehler.nichtDa("Den Ordner „\(wohin)“ kenne ich nicht. Verschieben kann ich nach Downloads, Schreibtisch und Dokumente.") }
                p = try Ordnen.verschiebe(q, nach: zuhause + "/" + o, da: da)
            }
        } else {
            let gesagt = try a.pflicht("ordner", "welcher Ordner"), nach = Ordnen.Nach(rawValue: a.feld("nach") ?? "art") ?? .art
            let ort = try await Self.ort(gesagt, zuhause: zuhause)
            guard Ordnerwahl.erlaubt(ort.path(percentEncoded: false), zuhause: zuhause) else { throw LeoFehler.nichtErlaubt("Dort räume ich nicht auf, nur in Ihren eigenen Ordnern.") }
            let t = tagebuch
            if let stamm = a.feld("stamm") {
                let art = a.feld("art").flatMap { Ordnen.gruppen.contains($0) ? $0 : nil }
                p = try await Self.abseits { try Self.werk(t).nummeriere(ort, stamm: stamm, gruppe: art) }
            } else {
                p = try await Self.abseits { try Self.werk(t).plane(ort, nach: nach) }
            }
        }
        plaene = plaene.filter { $0.value.zeit.timeIntervalSinceNow > -600 }
        let k = UUID().uuidString
        if !p.zuege.isEmpty { plaene[k] = (p, Date()) }
        var aenderungen: [Wert] = [], gruppen: [Wert] = []
        if p.worte != nil {
            for z in p.zuege.prefix(200) {
                let von = (z.von as NSString).lastPathComponent, nach = (z.nach as NSString).lastPathComponent
                aenderungen.append(["von": .text(von), "nach": .text(nach)])
            }
        } else if !p.papierkorb {
            for g in p.gruppen {
                let beispiele: [Wert] = g.beispiele.map { .text($0) }
                gruppen.append(["name": .text(g.name), "zahl": .zahl(Double(g.zahl)), "beispiele": .liste(beispiele)])
            }
        }
        let plan: Wert = p.zuege.isEmpty ? .nichts : .text(k), zuege: [Wert] = p.zeigbar().map { ["name": .text($0.name), "quelle": .text($0.quelle), "ziel": .text($0.ziel)] }
        return ["plan": plan, "satz": .text(p.satz), "zahl": .zahl(Double(p.zuege.count)), "papierkorb": .ja(p.papierkorb),
                "aenderungen": .liste(aenderungen), "gruppen": .liste(gruppen), "bleiben": .objekt(p.bleiben.mapValues { .zahl(Double($0)) }),
                "ordner": .text((p.ordner as NSString).lastPathComponent), "kennung": .text(p.kennung), "zuege": .liste(zuege)]
    }
}

extension Bedienung {
    static func setze(_ e: AXUIElement, _ was: String, _ w: CFTypeRef) -> Bool { AXUIElementSetAttributeValue(e, was as CFString, w) == .success }
    /// Ohne diese Erlaubnis bewegt macOS kein fremdes Fenster. Beim ersten Mal fragt das System.
    static func verlange() throws {
        guard !erlaubt else { return }
        Merker.setze("gefragt.bedienung", true)
        frage()
        throw LeoFehler.nichtErlaubt("Fenster anderer Programme darf ich erst bewegen, wenn Sie es erlauben: Systemeinstellungen, Datenschutz & Sicherheit, Bedienungshilfen, dort Leo einschalten.")
    }
    /// Lage eines Fensters, gezählt von oben links des ersten Bildschirms.
    /// Holt genau dieses Fenster vor die anderen desselben Programms.
    static func hebe(_ pid: pid_t, _ wo: CGRect) -> Bool {
        let l = (lies(programm(pid), kAXWindowsAttribute) as? [AXUIElement]) ?? []
        guard let f = l.first(where: { rahmen($0).map { abs($0.minX - wo.minX) < 3 && abs($0.minY - wo.minY) < 3 && abs($0.width - wo.width) < 3 && abs($0.height - wo.height) < 3 } == true }) else { return false }
        _ = setze(f, kAXMainAttribute, kCFBooleanTrue)
        return AXUIElementPerformAction(f, kAXRaiseAction as CFString) == .success
    }
    nonisolated static func rahmen(_ f: AXUIElement) -> CGRect? {
        guard let o = lies(f, kAXPositionAttribute), let g = lies(f, kAXSizeAttribute), CFGetTypeID(o) == AXValueGetTypeID(), CFGetTypeID(g) == AXValueGetTypeID() else { return nil }
        var ort = CGPoint.zero, groesse = CGSize.zero
        guard AXValueGetValue(o as! AXValue, .cgPoint, &ort), AXValueGetValue(g as! AXValue, .cgSize, &groesse) else { return nil }
        return CGRect(origin: ort, size: groesse)
    }
    /// Erst kleiner, dann hin, dann noch einmal die Größe: Am alten Ort könnte sie noch am Rand scheitern.
    static func setzeRahmen(_ f: AXUIElement, _ r: CGRect) {
        var ort = r.origin, groesse = r.size
        guard let o = AXValueCreate(.cgPoint, &ort), let g = AXValueCreate(.cgSize, &groesse) else { return }
        _ = setze(f, kAXSizeAttribute, g)
        _ = setze(f, kAXPositionAttribute, o)
        _ = setze(f, kAXSizeAttribute, g)
    }
}

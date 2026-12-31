import AppKit
import LeoGeraet
import LeoKern

/// Spielmodus und Aufräumen auf dem Mac, ohne Administratorrechte. Einen Energieplan wie Windows kennt macOS nicht, und seinen eigenen Spielmodus schaltet es selbst ein, sobald ein Spiel den ganzen Bildschirm füllt.
/// Schließen und Löschen geht nur für das, was vorher in einer Liste stand; die Seite nennt daraus Kennungen, nie Orte.
@MainActor
final class Leistungsdienst {
    private let spiele: Spieldienst
    private var offen: (id: String, liste: [String: NSRunningApplication]) = ("", [:])
    private var reste: (id: String, zeit: Date, liste: [Restplatz]) = ("", .distantPast, [])
    /// Was zuletzt in den Papierkorb kam: wo es jetzt liegt und wo es war.
    private var korb: [(ort: URL, alt: URL)] = []
    private var an: Date?
    private var wach: NSObjectProtocol?

    init(_ h: Huelle, _ sp: Spieldienst) {
        spiele = sp
        h.biete("leistung.stand") { [self] _ in try await stand() }
        h.biete("leistung.modus") { [self] a in
            if a["an"].alsJa ?? true {
                an = an ?? Date()
                // Mit dem Controller in der Hand bewegt niemand die Maus. Der Bildschirm soll trotzdem anbleiben.
                if a["ruhe"].alsJa ?? true, wach == nil { wach = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleDisplaySleepDisabled], reason: "Spielmodus") }
            } else {
                an = nil
                if let w = wach { ProcessInfo.processInfo.endActivity(w); wach = nil }
            }
            return try await stand()
        }
        h.biete("leistung.programme") { [self] _ in try await programme() }
        h.biete("leistung.schliessen") { [self] a in try await schliesse(a) }
        h.biete("leistung.reste") { [self] _ in try await zaehle() }
        h.biete("leistung.raeume") { [self] a in try await raeume(a) }
        h.biete("leistung.zurueck") { [self] _ in
            guard !korb.isEmpty else { throw LeoFehler.nichtDa("Es liegt nichts mehr bereit, was ich zurückholen könnte.") }
            let n = korb.filter { (try? FileManager.default.moveItem(at: $0.ort, to: $0.alt)) != nil }.count, rest = korb.count - n
            korb = []
            return ["zurueck": .zahl(Double(n)), "geblieben": .zahl(Double(rest))]
        }
        h.biete("leistung.autostart") { _ in
            .liste(try await Self.autostarts().map { s in .aus(["id": .text(s.id), "name": .text(s.name), "an": .ja(s.an), "darf": .ja(s.meins), "grund": s.meins ? nil : "gilt für alle Benutzer"]) })
        }
        h.biete("leistung.autostart.setze") { a in
            let id = try a.pflicht("id", "welcher Eintrag")
            guard let soll = a["an"].alsJa else { throw LeoFehler.fehler("Es fehlt: an oder aus.") }
            guard let s = try await Self.autostarts().first(where: { $0.id == id }) else { throw LeoFehler.nichtDa("Diesen Eintrag gibt es nicht mehr.") }
            guard s.meins else { throw LeoFehler.nichtErlaubt("\(s.name) gilt für alle Benutzer. Das geht in den Systemeinstellungen unter „Allgemein, Anmeldeobjekte“.") }
            _ = try await Programm.lauf("/bin/launchctl", [soll ? "enable" : "disable", "gui/\(getuid())/\(s.kennung)"], frist: 8)
            guard try await Self.autostarts().first(where: { $0.id == id })?.an == soll else { throw LeoFehler.fehler("macOS hat die Änderung an \(s.name) nicht angenommen.") }
            return ["name": .text(s.name), "an": .ja(soll)]
        }
        h.biete("leistung.einstellung") { a in
            let seiten = ["autostart": "com.apple.LoginItems-Settings.extension", "energie": "com.apple.Battery-Settings.extension", "speicher": "com.apple.settings.Storage"]
            guard let s = seiten[a["seite"].wort ?? ""], let u = URL(string: "x-apple.systempreferences:" + s), NSWorkspace.shared.open(u) else { throw LeoFehler.nichtDa("Diese Seite kenne ich nicht.") }
            return [:]
        }
    }

    // MARK: Stand

    private func stand() async throws -> Wert {
        let seit: Wert? = an.map { .zahl(($0.timeIntervalSince1970 * 1000).rounded()) }, spiel: Wert? = spiele.laeuft.map { .text($0.name) }
        let (ram, zahl, platten) = try await Abseits.tu { (Self.speicher(), Self.vorgaenge().count, Self.laufwerke()) }
        // Was einen Mac wirklich ausbremst: Hitze (0 kühl bis 3 kritisch), Speicherdruck (1 ruhig, 2 erhöht, 4 kritisch) und Ausgelagertes. Wenig „frei“ allein heißt bei macOS nichts.
        let waerme: Wert = .zahl(Double(ProcessInfo.processInfo.thermalState.rawValue))
        let druck: Wert? = Self.kernwert("kern.memorystatus_vm_pressure_level", Int32(0)).map { Wert.zahl(Double($0)) }
        let ausgelagert: Wert? = Self.kernwert("vm.swapusage", xsw_usage()).map { Wert.zahl(Double($0.xsu_used)) }
        let laeuft: Wert? = Self.kernwert("kern.boottime", timeval()).map { Wert.zahl((Date().timeIntervalSince1970 - Double($0.tv_sec)).rounded()) }
        return .aus(["an": .ja(an != nil), "seit": seit, "spiel": spiel, "wach": .ja(wach != nil), "sparsam": .ja(ProcessInfo.processInfo.isLowPowerModeEnabled), "ram": ram, "prozesse": .zahl(Double(zahl)), "laufwerke": .liste(platten),
            "waerme": waerme, "druck": druck, "ausgelagert": ausgelagert, "laeuft": laeuft])
    }
    nonisolated private static func kernwert<T>(_ name: String, _ leer: T) -> T? {
        var w = leer, n = MemoryLayout<T>.size
        return sysctlbyname(name, &w, &n, nil, 0) == 0 && n == MemoryLayout<T>.size ? w : nil
    }
    /// Rechenzeit aller Kerne seit dem Start: gearbeitet und insgesamt.
    nonisolated private static func takte() -> (arbeit: Double, ganz: Double)? {
        var s = host_cpu_load_info(), n = mach_msg_type_number_t(MemoryLayout<host_cpu_load_info>.stride / MemoryLayout<integer_t>.stride)
        let r = withUnsafeMutablePointer(to: &s) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(n)) { host_statistics(mach_host_self(), HOST_CPU_LOAD_INFO, $0, &n) } }
        guard r == KERN_SUCCESS else { return nil }
        let arbeit = Double(s.cpu_ticks.0) + Double(s.cpu_ticks.1) + Double(s.cpu_ticks.3)
        return (arbeit, arbeit + Double(s.cpu_ticks.2))
    }
    /// Frei ist, was macOS sofort hergeben kann, also auch der Zwischenspeicher für Dateien.
    nonisolated private static func speicher() -> Wert? {
        var s = vm_statistics64(), n = mach_msg_type_number_t(MemoryLayout<vm_statistics64>.stride / MemoryLayout<integer_t>.stride)
        let r = withUnsafeMutablePointer(to: &s) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(n)) { host_statistics64(mach_host_self(), HOST_VM_INFO64, $0, &n) } }
        guard r == KERN_SUCCESS else { return nil }
        let seiten = Double(s.free_count) + Double(s.inactive_count) + Double(s.purgeable_count)
        return ["frei": .zahl(seiten * Double(getpagesize())), "ganz": .zahl(Double(ProcessInfo.processInfo.physicalMemory))]
    }
    nonisolated private static func laufwerke() -> [Wert] {
        let k: Set<URLResourceKey> = [.volumeLocalizedNameKey, .volumeAvailableCapacityForImportantUsageKey, .volumeTotalCapacityKey, .volumeIsLocalKey, .volumeIsReadOnlyKey]
        return (FileManager.default.mountedVolumeURLs(includingResourceValuesForKeys: Array(k), options: .skipHiddenVolumes) ?? []).compactMap { u in
            guard let w = try? u.resourceValues(forKeys: k), w.volumeIsLocal == true, w.volumeIsReadOnly != true || u.path == "/", let ganz = w.volumeTotalCapacity, ganz > 0, let frei = w.volumeAvailableCapacityForImportantUsage else { return nil }
            return ["name": .text(w.volumeLocalizedName ?? u.lastPathComponent), "frei": .zahl(Double(frei)), "ganz": .zahl(Double(ganz))]
        }
    }

    // MARK: Programme

    private struct Vorgang: Sendable { var pfad: String; var speicher: Double; var zeit: Double }
    /// Alle Prozesse des Nutzers: wo sie liegen, wie viel Speicher ihnen gehört, wie lange sie gerechnet haben. Fremde gibt macOS nicht her.
    nonisolated private static func vorgaenge() -> [Int32: Vorgang] {
        var nrn = [Int32](repeating: 0, count: 8192), t = mach_timebase_info_data_t()
        let n = proc_listallpids(&nrn, Int32(nrn.count * MemoryLayout<Int32>.stride))
        mach_timebase_info(&t)
        let takt = Double(t.numer) / Double(max(1, t.denom)) / 1e9
        var r: [Int32: Vorgang] = [:]
        for p in nrn.prefix(Int(max(0, n))) where p > 0 {
            var i = rusage_info_v2(), pfad = [UInt8](repeating: 0, count: 4096)
            let gut = withUnsafeMutablePointer(to: &i) { $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(p, RUSAGE_INFO_V2, $0) } }
            let lang = proc_pidpath(p, &pfad, 4096)
            guard gut == 0, lang > 0 else { continue }
            r[p] = Vorgang(pfad: String(decoding: pfad.prefix(Int(lang)), as: UTF8.self), speicher: Double(i.ri_phys_footprint), zeit: Double(i.ri_user_time + i.ri_system_time) * takt)
        }
        return r
    }
    private func programme() async throws -> Wert {
        let alt = try await Abseits.tu { Self.vorgaenge() }, beginn = Date(), takt0 = Self.takte()
        try await Task.sleep(for: .milliseconds(800))
        let neu = try await Abseits.tu { Self.vorgaenge() }, sekunden = max(0.1, -beginn.timeIntervalSinceNow), kerne = Double(ProcessInfo.processInfo.activeProcessorCount), spiel = spiele.laeuft
        var liste: [String: NSRunningApplication] = [:], l: [(ram: Double, wert: Wert)] = []
        for p in NSWorkspace.shared.runningApplications where p.activationPolicy == .regular && p != .current {
            guard let k = p.bundleIdentifier, let ort = p.bundleURL?.path, liste[k] == nil else { continue }
            // Ein Browser hat Dutzende Prozesse. Gemeint ist alles, was im selben Programm liegt.
            let teile = neu.filter { Spielfund.drin(ort, $0.value.pfad) }
            let ram = teile.values.reduce(0) { $0 + $1.speicher }, zeit = teile.reduce(0) { $0 + max(0, $1.value.zeit - (alt[$1.key]?.zeit ?? $1.value.zeit)) }
            let grund: Wert? = k == "com.apple.finder" ? "gehört zu macOS" : spiel.map { Spielfund.drin($0.ordner, ort) } == true ? "das Spiel selbst" : nil
            liste[k] = p
            l.append((ram, .aus(["id": .text(k), "name": .text(p.localizedName ?? k), "ram": .zahl(ram), "cpu": .zahl((zeit / sekunden / kerne * 1000).rounded() / 10), "fenster": 1, "sperre": grund, "rolle": Self.rolle(k)])))
        }
        offen = (UUID().uuidString, liste)
        // Auch ohne Fenster kann etwas bremsen, etwa das Einordnen der Fotos. Vorgänge des Systems selbst gibt macOS nicht preis; in der Gesamtlast stecken sie mit drin.
        let orte = liste.values.compactMap { $0.bundleURL?.path }
        var dahinter: [(ram: Double, wert: Wert)] = []
        for (nr, v) in neu where nr != ProcessInfo.processInfo.processIdentifier && !orte.contains(where: { Spielfund.drin($0, v.pfad) }) {
            let anteil = max(0, v.zeit - (alt[nr]?.zeit ?? v.zeit)) / sekunden / kerne * 100
            guard anteil >= 5 || v.speicher > 400_000_000 else { continue }
            dahinter.append((v.speicher, .aus(["name": .text((v.pfad as NSString).lastPathComponent), "ram": .zahl(v.speicher), "cpu": .zahl((anteil * 10).rounded() / 10)])))
        }
        var last: Wert?
        if let a = takt0, let b = Self.takte(), b.ganz > a.ganz { last = .zahl(((b.arbeit - a.arbeit) / (b.ganz - a.ganz) * 100).rounded()) }
        return .aus(["stand": .text(offen.id), "programme": .liste(l.sorted { $0.ram > $1.ram }.map(\.wert)), "dahinter": .liste(dahinter.sorted { $0.ram > $1.ram }.prefix(6).map(\.wert)), "last": last])
    }
    /// Was beim Spielen vermutlich gebraucht wird. Das wird gezeigt, aber nicht vorgeschlagen.
    private static func rolle(_ k: String) -> Wert? {
        let s = k.lowercased()
        if ["com.valvesoftware.steam", "com.epicgames", "com.gog", "com.riotgames", "net.battle", "com.blizzard", "com.mojang"].contains(where: s.hasPrefix) { return "start" }
        if ["discord", "teamspeak", "mumble", "skype", "facetime", "us.zoom", "teams"].contains(where: s.contains) { return "sprache" }
        return s.contains("obsproject") ? "aufnahme" : nil
    }
    /// Wie „Beenden“ im Menü. Ungesichertes fragt das Programm selbst ab, und dann bleibt es offen. Erzwungen wird nichts.
    private func schliesse(_ a: Wert) async throws -> Wert {
        guard a["stand"].alsText == offen.id else { throw LeoFehler.nichtDa("Die Liste ist nicht mehr aktuell. Bitte noch einmal ansehen.") }
        let spiel = spiele.laeuft
        let l = a["ids"].elemente.compactMap { $0.alsText }.filter { $0 != "com.apple.finder" }.compactMap { offen.liste[$0] }.filter { p in spiel.map { s in p.bundleURL.map { !Spielfund.drin(s.ordner, $0.path) } ?? true } ?? true }
        l.forEach { $0.terminate() }
        for _ in 0..<60 where l.contains(where: { !$0.isTerminated }) { try? await Task.sleep(for: .milliseconds(100)) }
        func namen(_ zu: Bool) -> Wert { .liste(l.filter { $0.isTerminated == zu }.map { .text($0.localizedName ?? "Ein Programm") }) }
        return ["zu": namen(true), "offen": namen(false)]
    }

    // MARK: Aufräumen

    /// Zwischenspeicher fremder Programme, die gerade nicht laufen. Was Apple gehört, räumt macOS selbst auf.
    private static func plaetze(_ laufen: Set<String>) -> [Restplatz] {
        let lib = URL(fileURLWithPath: NSHomeDirectory() + "/Library"), browser = ["Google": "com.google.chrome", "Firefox": "org.mozilla.firefox", "Mozilla": "org.mozilla.firefox", "BraveSoftware": "com.brave.browser", "Microsoft Edge": "com.microsoft.edgemac"]
        let ich = Bundle.main.bundleIdentifier?.lowercased() ?? ""
        let speicher = ((try? FileManager.default.contentsOfDirectory(at: lib.appendingPathComponent("Caches"), includingPropertiesForKeys: nil, options: .skipsHiddenFiles)) ?? []).filter { u in
            let n = u.lastPathComponent, k = (browser[n] ?? n).lowercased()
            return !k.hasPrefix("com.apple.") && k != "cloudkit" && !k.hasPrefix(ich) && !laufen.contains { k.hasPrefix($0) }
        }
        var l = [
            Restplatz(id: "caches", name: "Zwischenspeicher der Programme", text: "seit einer Woche unberührt, ohne laufende Programme", ordner: speicher, tage: 7),
            Restplatz(id: "logs", name: "Alte Protokolle", text: "älter als 30 Tage", ordner: [lib.appendingPathComponent("Logs")], tage: 30)
        ]
        if let d = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first { l.append(Restplatz(id: "setup", name: "Alte Installationsdateien", text: "in Downloads, älter als 30 Tage", ordner: [d], tage: 30, endungen: ["dmg", "pkg"])) }
        return l
    }
    private func zaehle() async throws -> Wert {
        let jetzt = Date(), p = Self.plaetze(Set(NSWorkspace.shared.runningApplications.compactMap { $0.bundleIdentifier?.lowercased() }))
        let l = try await Abseits.tu { p.map { ($0, Reste.dateien($0, jetzt)) }.filter { !$0.1.isEmpty }.map { r, d in (r, d.count, d.reduce(0) { $0 + $1.groesse }) } }
        reste = (UUID().uuidString, jetzt, l.map(\.0))
        let zeilen: [Wert] = l.sorted { $0.2 > $1.2 }.map { r, zahl, groesse in ["id": .text(r.id), "name": .text(r.name), "text": .text(r.text), "groesse": .zahl(groesse), "zahl": .zahl(Double(zahl)), "wie": .text(r.endungen == nil ? "loeschen" : "korb")] }
        return ["stand": .text(reste.id), "reste": .liste(zeilen)]
    }
    private func raeume(_ a: Wert) async throws -> Wert {
        guard a["stand"].alsText == reste.id else { throw LeoFehler.nichtDa("Die Liste ist nicht mehr aktuell. Bitte noch einmal ansehen.") }
        let ids = Set(a["ids"].elemente.compactMap(\.alsText)), zeit = reste.zeit, l = reste.liste.filter { ids.contains($0.id) }
        let r = try await Abseits.tu { () -> (frei: Double, weg: Int, geblieben: Int, korb: [(ort: URL, alt: URL)]) in
            var e: (frei: Double, weg: Int, geblieben: Int, korb: [(ort: URL, alt: URL)]) = (0, 0, 0, [])
            for p in l {
                guard p.endungen != nil else {
                    let x = Reste.leere(p, zeit)
                    e.frei += x.frei; e.weg += x.weg; e.geblieben += x.geblieben
                    continue
                }
                for d in Reste.dateien(p, zeit) {
                    var ort: NSURL?
                    if (try? FileManager.default.trashItem(at: d.ort, resultingItemURL: &ort)) != nil, let o = ort as URL? { e.korb.append((o, d.ort)) } else { e.geblieben += 1 }
                }
            }
            return e
        }
        if l.contains(where: { $0.endungen != nil }) { korb = r.korb }
        return ["frei": .zahl(r.frei), "weg": .zahl(Double(r.weg)), "korb": .zahl(Double(r.korb.count)), "geblieben": .zahl(Double(r.geblieben))]
    }

    // MARK: Autostart

    /// Was Programme dem Mac zum Mitstarten eingetragen haben. Die Anmeldeobjekte selbst zeigt macOS nur in den Systemeinstellungen.
    private static func autostarts() async throws -> [(id: String, kennung: String, name: String, an: Bool, meins: Bool)] {
        let aus = Startliste.aus((try? await Programm.lauf("/bin/launchctl", ["print-disabled", "gui/\(getuid())"], frist: 8)) ?? "")
        let orte = [("ich", NSHomeDirectory() + "/Library/LaunchAgents"), ("alle", "/Library/LaunchAgents")]
        return orte.flatMap { kurz, o in
            ((try? FileManager.default.contentsOfDirectory(at: URL(fileURLWithPath: o), includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "plist" }.compactMap { u in
                (try? Data(contentsOf: u)).flatMap(Startliste.eintrag).map { (id: "\(kurz):\($0.kennung)", kennung: $0.kennung, name: $0.name, an: !aus.contains($0.kennung), meins: kurz == "ich") }
            }
        }.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }
}

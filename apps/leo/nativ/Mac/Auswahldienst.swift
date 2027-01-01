import AppKit
import LeoGeraet
import LeoKern

/// „Diese Datei“ ist die Auswahl im Finder. Dazu Kopieren, Packen und die Suche nach Doppelten und Großen.
/// Lesen darf die Seite nur, was gerade ausgewählt war: Sie bekommt dafür Marken, keine freie Wahl des Pfads.
@MainActor
final class Auswahldienst {
    nonisolated private static let hoechstensLesen = 40_000_000
    private var marken: [String: String] = [:], gewaehlt = Date.distantPast
    /// Was er zuletzt selbst hingelegt hat, mit Abdruck: Nur das nimmt „Rückgängig“ wieder weg, und nur, wenn seitdem niemand daran war.
    private var hingelegt: [(pfad: String, abdruck: String)] = []
    /// Bleibt gehalten, solange das Fenster von AirDrop offen ist.
    private var teiler: NSSharingService?

    init(_ h: Huelle) {
        let zuhause = NSHomeDirectory()
        h.biete("datei.auswahl") { [self] _ in
            let (pfade, zahl) = try await Self.auswahl()
            marken = [:]
            gewaehlt = Date()
            var l: [Wert] = []
            for p in pfade {
                let w = try? URL(filePath: p).resourceValues(forKeys: [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey])
                let id = UUID().uuidString, ordner = w?.isDirectory == true
                marken[id] = p
                let groesse = Double(w?.fileSize ?? 0), geaendert = Zeit.text(w?.contentModificationDate ?? .distantPast)
                l.append(["id": .text(id), "name": .text(Self.name(p)), "pfad": .text(p), "ordner": .ja(ordner), "groesse": .zahl(groesse), "geaendert": .text(geaendert), "eigen": .ja(Dateiwerk.erlaubt(p, zuhause: zuhause))])
            }
            let ort = pfade.first.map { Self.name(($0 as NSString).deletingLastPathComponent) } ?? ""
            return ["programm": "Finder", "ort": .text(ort), "zahl": .zahl(Double(zahl)), "dateien": .liste(l)]
        }
        h.biete("datei.holen") { [self] a in
            guard let p = marken[try a.pflicht("id", "welche Datei")], gewaehlt.timeIntervalSinceNow > -600 else { throw LeoFehler.nichtDa("Diese Auswahl gilt nicht mehr. Bitte wählen Sie die Datei noch einmal aus.") }
            guard Dateiwerk.erlaubt(p, zuhause: zuhause) else { throw LeoFehler.nichtErlaubt("Lesen darf ich nur Dateien aus Ihren eigenen Ordnern.") }
            let n = Self.name(p)
            return try await Bediendienst.abseits {
                guard let w = try? URL(filePath: p).resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey, .contentModificationDateKey]) else { throw LeoFehler.nichtDa("Diese Datei gibt es nicht mehr.") }
                guard w.isRegularFile == true else { throw LeoFehler.nichtErlaubt("Das ist ein Ordner oder ein Paket, keine einzelne Datei.") }
                guard (w.fileSize ?? 0) <= Self.hoechstensLesen else { throw LeoFehler.nichtErlaubt("„\(n)“ ist größer als 40 MB. So große Dateien lese ich nicht am Stück.") }
                let d = try Data(contentsOf: URL(filePath: p)), zeit = (w.contentModificationDate ?? Date()).timeIntervalSince1970 * 1000
                return ["name": .text(n), "daten": .text(d.base64EncodedString()), "geaendert": .zahl(zeit.rounded())]
            }
        }
        h.biete("datei.kopieren") { [self] a in
            let pfade = try await Self.quellen(a, zuhause), ziel = try await Self.ziel(a, pfade[0], zuhause)
            return merke(try await Bediendienst.abseits { try Dateiwerk.kopiere(pfade, nach: ziel, platz: Self.platz) })
        }
        h.biete("datei.packen") { [self] a in
            let pfade = try await Self.quellen(a, zuhause), ziel = try await Self.ziel(a, pfade[0], zuhause), name = a.feld("name")
            return merke(try await Bediendienst.abseits { try Dateiwerk.packe(pfade, nach: ziel, name: name, platz: Self.platz, probe: Self.probe) })
        }
        h.biete("datei.zurueck") { [self] _ in
            guard !hingelegt.isEmpty else { throw LeoFehler.nichtDa("Da ist nichts, was ich gerade hingelegt hätte.") }
            let l = hingelegt
            hingelegt = []
            let weg = try await Bediendienst.abseits { l.filter { Dateiwerk.abdruck($0.pfad) == $0.abdruck && (try? FileManager.default.trashItem(at: URL(filePath: $0.pfad), resultingItemURL: nil)) != nil }.count }
            return ["getan": .zahl(Double(weg)), "geblieben": .zahl(Double(l.count - weg))]
        }
        // AirDrop: Er öffnet nur das Fenster des Systems. Wem etwas geschickt wird, wählt der Nutzer dort selbst.
        h.biete("datei.teilen") { [self] a in
            let urls = try await Self.quellen(a, zuhause).map { URL(filePath: $0) }
            guard let d = NSSharingService(named: .sendViaAirDrop), d.canPerform(withItems: urls) else { throw LeoFehler.nichtDa("AirDrop ist auf diesem Mac gerade nicht möglich. Sind WLAN und Bluetooth an?") }
            teiler = d
            NSApp.activate()
            d.perform(withItems: urls)
            return ["stand": "offen", "zahl": .zahl(Double(urls.count))]
        }
        h.biete("datei.zeigen") { a in
            let p = try Self.genau(try a.pflicht("pfad", "welche Datei"))
            NSWorkspace.shared.activateFileViewerSelecting([URL(filePath: p)])
            return ["name": .text(Self.name(p))]
        }
        h.biete("datei.doppelte") { a in
            // Mit genauen Pfaden: noch einmal vergleichen, bevor etwas davon in den Papierkorb soll.
            let nur = a["pfade"].elemente.isEmpty ? nil : try await Self.quellen(a, zuhause), orte = nur == nil ? try await Self.orte(a, zuhause) : []
            let art = a.feld("art").flatMap { Ordnen.gruppen.contains($0) ? $0 : nil }
            return try await Bediendienst.abseits {
                let bis = Date().addingTimeInterval(45)
                let alle = nur.map { (liste: $0.compactMap(Self.stueck), alles: true, zu: []) } ?? Dateiwerk.durchsuche(orte, zuhause: zuhause, bis: bis, projekte: false, nurCloud: Self.nurCloud)
                let r = Dateiwerk.doppelte(Self.von(art, alle.liste), bis: bis)
                let gruppen: [Wert] = r.gruppen.prefix(200).map { g in ["groesse": .zahl(Double(g[0].bytes)), "dateien": .liste(g.map(Self.zeile))] }
                return ["gesehen": .zahl(Double(alle.liste.count)), "alles": .ja(alle.alles && r.alles), "ab": .zahl(Double(Dateiwerk.klein)), "zahl": .zahl(Double(r.gruppen.count)), "gruppen": .liste(gruppen), "zu": Self.namen(alle.zu)]
            }
        }
        h.biete("datei.grosse") { a in
            let orte = try await Self.orte(a, zuhause), monate = a["monate"].alsZahl ?? 0
            let art = a.feld("art").flatMap { Ordnen.gruppen.contains($0) ? $0 : nil }
            let vor = monate > 0 && monate < 600 ? Calendar.current.date(byAdding: .month, value: -Int(monate), to: Date()) : nil
            return try await Bediendienst.abseits {
                let alle = Dateiwerk.durchsuche(orte, zuhause: zuhause, bis: Date().addingTimeInterval(30), projekte: true, nurCloud: Self.nurCloud)
                let ganz = alle.liste.reduce(0) { $0 + $1.bytes }, dateien = Dateiwerk.grosse(Self.von(art, alle.liste), vor: vor).map(Self.zeile)
                return ["gesehen": .zahl(Double(alle.liste.count)), "alles": .ja(alle.alles), "ganz": .zahl(Double(ganz)), "dateien": .liste(dateien), "zu": Self.namen(alle.zu)]
            }
        }
    }

    // MARK: Helfer

    /// Zusammengesetzte Umlaute, wie die Seite sie schreibt.
    nonisolated private static func name(_ p: String) -> String { (p as NSString).lastPathComponent.precomposedStringWithCanonicalMapping }
    nonisolated private static func namen(_ l: [String]) -> Wert { .liste(l.prefix(6).map { .text($0.precomposedStringWithCanonicalMapping) }) }
    nonisolated private static func zeile(_ s: Dateiwerk.Stueck) -> Wert {
        let ordner = name((s.pfad as NSString).deletingLastPathComponent)
        return ["name": .text(name(s.pfad)), "pfad": .text(s.pfad), "ordner": .text(ordner), "groesse": .zahl(Double(s.bytes)), "geaendert": .text(Zeit.text(s.geaendert))]
    }
    nonisolated private static func stueck(_ p: String) -> Dateiwerk.Stueck? {
        guard let w = try? URL(filePath: p).resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey, .contentModificationDateKey]), w.isRegularFile == true else { return nil }
        return Dateiwerk.Stueck(p, w.fileSize ?? 0, w.contentModificationDate ?? .distantPast)
    }
    nonisolated private static func von(_ art: String?, _ l: [Dateiwerk.Stueck]) -> [Dateiwerk.Stueck] { art.map { x in l.filter { Ordnen.gruppe(($0.pfad as NSString).lastPathComponent) == x } } ?? l }
    nonisolated private static func platz(_ ordner: String) -> Int {
        let w = try? URL(filePath: ordner).resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
        return Int(w?.volumeAvailableCapacityForImportantUsage ?? 0)
    }
    /// Der Inhalt liegt nur in der Cloud (`SF_DATALESS`): Lesen lüde ihn herunter, und Platz belegt er hier keinen.
    nonisolated private static func nurCloud(_ u: URL) -> Bool {
        var s = stat()
        return lstat(u.path(percentEncoded: false), &s) == 0 && s.st_flags & 0x4000_0000 != 0
    }
    /// Das Entpackprogramm von macOS liest das neue Zip einmal ganz und vergleicht jede Prüfsumme.
    nonisolated private static func probe(_ zip: String) throws {
        let l = Process()
        l.executableURL = URL(filePath: "/usr/bin/unzip")
        l.arguments = ["-tqq", zip]
        l.standardOutput = FileHandle.nullDevice
        l.standardError = FileHandle.nullDevice
        let aufgehoert = DispatchSemaphore(value: 0)
        l.terminationHandler = { _ in aufgehoert.signal() }
        try l.run()
        aufgehoert.wait()
        guard l.terminationStatus <= 1 else { throw LeoFehler.fehler("Das Zip bestand die Probe nicht. Ich habe es wieder weggenommen.") }
    }
    private static func genau(_ roh: String) throws -> String {
        let p = URL(filePath: (roh as NSString).expandingTildeInPath).standardizedFileURL.path(percentEncoded: false)
        guard (try? FileManager.default.attributesOfItem(atPath: p)) != nil else { throw LeoFehler.nichtDa("„\(name(p))“ gibt es nicht mehr.") }
        return p.count > 1 && p.hasSuffix("/") ? String(p.dropLast()) : p
    }
    /// Welche Ordner er durchsieht: der genannte oder alle eigenen.
    private static func orte(_ a: Wert, _ zuhause: String) async throws -> [String] {
        if let o = a.feld("ordner") { return [try await Bediendienst.ziel(o, zuhause: zuhause)] }
        return ["Desktop", "Documents", "Downloads", "Pictures", "Music", "Movies"].map { zuhause + "/" + $0 }
    }
    /// Was kopiert oder gepackt wird: genaue Pfade oder ein Ordner beim Namen.
    private static func quellen(_ a: Wert, _ zuhause: String) async throws -> [String] {
        let l: [String]
        if let o = a.feld("ordner") { l = [try await Bediendienst.ziel(o, zuhause: zuhause)] } else { l = try a["pfade"].elemente.prefix(1000).compactMap(\.alsText).map { try genau($0) } }
        guard !l.isEmpty else { throw LeoFehler.fehler("Es fehlt: welche Datei.") }
        guard l.allSatisfy({ Dateiwerk.erlaubt($0, zuhause: zuhause) }) else { throw LeoFehler.nichtErlaubt("Das mache ich nur mit Dateien aus Ihren eigenen Ordnern.") }
        return l
    }
    /// Ohne Ziel bleibt es, wo die erste Datei liegt.
    private static func ziel(_ a: Wert, _ erste: String, _ zuhause: String) async throws -> String {
        if let n = a.feld("nach") { return try await Bediendienst.ziel(n, zuhause: zuhause) }
        return (erste as NSString).deletingLastPathComponent
    }
    private func merke(_ e: Dateiwerk.Ergebnis) -> Wert {
        hingelegt = e.neu.map { ($0, Dateiwerk.abdruck($0)) }
        let neu: [Wert] = e.neu.map { ["name": .text(Self.name($0)), "pfad": .text($0)] }
        let wo = Self.name(((e.neu.first ?? "") as NSString).deletingLastPathComponent)
        return ["neu": .liste(neu), "wo": .text(wo), "dateien": .zahl(Double(e.dateien)), "groesse": .zahl(Double(e.bytes)), "verweise": .zahl(Double(e.verweise))]
    }

    // MARK: Auswahl im Finder

    private static let skript = """
    set trenner to character id 1
    set aus to ""
    tell application "Finder"
        set l to selection
        set n to count of l
        repeat with i from 1 to n
            if i > 300 then exit repeat
            try
                set aus to aus & (POSIX path of ((item i of l) as alias)) & trenner
            end try
        end repeat
    end tell
    return (n as text) & trenner & aus
    """
    /// Auch wenn Leo vorn liegt, weiß der Finder noch, was in seinem vorderen Fenster oder auf dem Schreibtisch ausgewählt ist.
    private static func auswahl() async throws -> (pfade: [String], zahl: Int) {
        let t = try await Skript.lauf(skript, fuer: "Finder", frist: 20).split(separator: "\u{1}").map(String.init)
        let zahl = Int(t.first ?? "") ?? 0
        return (t.dropFirst().map { $0.count > 1 && $0.hasSuffix("/") ? String($0.dropLast()) : $0 }, zahl)
    }
}

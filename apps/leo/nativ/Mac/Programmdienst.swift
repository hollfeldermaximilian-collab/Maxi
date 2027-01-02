import AppKit
import LeoGeraet
import LeoKern

/// Öffnet Programme, Dateien und Adressen und startet Kurzbefehle.
@MainActor
final class Programmdienst {
    init(_ h: Huelle) {
        h.biete("programm.oeffnen") { [self] a in
            let name = try a.pflicht("name", "welches Programm"), p = try await finde(name)
            let k = NSWorkspace.OpenConfiguration()
            k.activates = true
            let r = try await NSWorkspace.shared.openApplication(at: p, configuration: k)
            return ["name": .text(r.localizedName ?? name)]
        }
        h.biete("datei.suchen") { a in
            let zeit = try Zeitspanne(a)
            return .liste(try await Self.suche(zeit == nil ? a.pflicht("frage", "wonach ich suchen soll") : a.feld("frage") ?? "", zeit))
        }
        h.biete("datei.oeffnen") { a in
            let u = URL(filePath: (try a.pflicht("pfad", "welche Datei") as NSString).expandingTildeInPath).standardizedFileURL
            guard FileManager.default.fileExists(atPath: u.path(percentEncoded: false)) else { throw LeoFehler.nichtDa("Diese Datei gibt es nicht mehr.") }
            // Was beim Öffnen etwas ausführt, zeigt Leo nur. Öffnen muss es der Nutzer selbst.
            if Dateifrage.fuehrtAus(u.lastPathComponent) || Self.ausfuehrbar(u) {
                NSWorkspace.shared.activateFileViewerSelecting([u])
                return ["name": .text(u.lastPathComponent), "gezeigt": true]
            }
            guard NSWorkspace.shared.open(u) else { throw LeoFehler.nichtDa("Dafür ist kein passendes Programm da.") }
            return ["name": .text(u.lastPathComponent)]
        }
        h.biete("adresse.oeffnen") { [self] a in
            let u = try Adressen.oeffenbar(try a.pflicht("url", "die Adresse"))
            // „Öffne Chrome und geh auf …“: in genau diesem Programm, nicht im eingestellten Browser.
            if let n = a.feld("programm"), ["http", "https"].contains(u.scheme?.lowercased() ?? "") {
                let p = try await finde(n), k = NSWorkspace.OpenConfiguration()
                k.activates = true
                let r = try await NSWorkspace.shared.open([u], withApplicationAt: p, configuration: k)
                return ["url": .text(u.absoluteString), "name": .text(r.localizedName ?? n)]
            }
            guard NSWorkspace.shared.open(u) else { throw LeoFehler.nichtDa("Dafür ist kein passendes Programm da.") }
            return ["url": .text(u.absoluteString)]
        }
        h.biete("kurzbefehl.starten") { a in
            let gesagt = try a.pflicht("name", "welcher Kurzbefehl")
            let namen = try await Programm.lauf("/usr/bin/shortcuts", ["list"], frist: 15).split(separator: "\n").map(String.init)
            guard let i = Namenssuche.beste(gesagt, namen.map { [$0] }) else { throw LeoFehler.nichtDa("Diesen Kurzbefehl gibt es hier nicht.") }
            var l = ["run", namen[i]]
            if a.feld("eingabe") != nil { l += ["--input-path", "-"] }
            l += ["--output-path", "-", "--output-type", "public.plain-text"]
            let aus = try await Programm.lauf("/usr/bin/shortcuts", l, eingabe: a.feld("eingabe"), frist: 120).trimmingCharacters(in: .whitespacesAndNewlines)
            return .aus(["stand": "fertig", "name": .text(namen[i]), "ausgabe": aus.isEmpty ? nil : .text(String(aus.prefix(4000)))])
        }
    }

    // MARK: Programme

    private var liste: (zeit: Date, programme: [(namen: [String], ort: URL)])?

    /// Alle Programme mit ihrem Namen auf der Platte und dem, den der Finder zeigt.
    private func programme() -> [(namen: [String], ort: URL)] {
        if let l = liste, l.zeit.timeIntervalSinceNow > -300 { return l.programme }
        var alle: [(namen: [String], ort: URL)] = []
        let fm = FileManager.default
        for o in ["/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities", "/System/Library/CoreServices/Applications", NSHomeDirectory() + "/Applications"] {
            for u in (try? fm.contentsOfDirectory(at: URL(filePath: o), includingPropertiesForKeys: nil, options: .skipsHiddenFiles)) ?? [] {
                let innen = u.pathExtension == "app" ? [u] : u.hasDirectoryPath && o == "/Applications" ? ((try? fm.contentsOfDirectory(at: u, includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "app" } : []
                for p in innen {
                    let datei = p.deletingPathExtension().lastPathComponent, gezeigt = fm.displayName(atPath: p.path(percentEncoded: false)).replacingOccurrences(of: ".app", with: "")
                    alle.append((datei == gezeigt ? [datei] : [gezeigt, datei], p))
                }
            }
        }
        alle.append((["Finder"], URL(filePath: "/System/Library/CoreServices/Finder.app")))
        liste = (Date(), alle)
        return alle
    }
    private func finde(_ name: String) async throws -> URL {
        if ["browser", "der browser", "internet"].contains(name.lowercased()), let u = NSWorkspace.shared.urlForApplication(toOpen: URL(string: "https://example.org")!) { return u }
        let l = programme()
        if let i = Namenssuche.beste(name, l.map(\.namen)) { return l[i].ort }
        // Programme an ungewöhnlichen Orten kennt die Dateisuche.
        let sauber = name.filter { $0.isLetter || $0.isNumber || $0 == " " || $0 == "-" }
        let aus = try await Programm.lauf("/usr/bin/mdfind", ["kMDItemContentType == \"com.apple.application-bundle\" && kMDItemDisplayName == \"*\(sauber)*\"cd"], frist: 6)
        let p = aus.split(separator: "\n").map { URL(filePath: String($0)) }.filter { !$0.path().contains("/Library/Developer/") }
        guard !sauber.isEmpty, let i = Namenssuche.beste(name, p.map { [$0.deletingPathExtension().lastPathComponent] }) else { throw LeoFehler.nichtDa("„\(name)“ finde ich auf diesem Mac nicht.") }
        return p[i]
    }

    // MARK: Dateien

    nonisolated private static func ausfuehrbar(_ u: URL) -> Bool {
        let w = try? u.resourceValues(forKeys: [.isExecutableKey, .isRegularFileKey, .isPackageKey])
        // Pakete wie Pages-Dokumente sind Ordner, Programme erkennt schon die Endung.
        return w?.isRegularFile == true && w?.isExecutable == true && u.pathExtension.isEmpty
    }

    /// - Parameter zeit: nur, was in dieser Zeit geändert oder geöffnet wurde; dann geht es auch ohne Wörter
    private static func suche(_ frage: String, _ zeit: Zeitspanne?) async throws -> [Wert] {
        guard let nachName = Dateifrage.spotlight(frage, zeit: zeit) else { return [] }
        var pfade = try await mdfind(nachName)
        if pfade.isEmpty, !frage.isEmpty, let auch = Dateifrage.spotlight(frage, inhalt: true, zeit: zeit) { pfade = try await mdfind(auch) }
        // Nur nach Zeit käme auch alles zurück, was Programme nebenbei schreiben.
        if frage.isEmpty { pfade = pfade.filter { Dateifrage.istDokument(($0 as NSString).lastPathComponent) } }
        let eigene = NSHomeDirectory() + "/Library/"
        let l = pfade.filter { !$0.hasPrefix(eigene) && !$0.contains("/node_modules/") && !$0.contains("/.") }.prefix(300).map { p -> (URL, Date) in
            let u = URL(filePath: p), w = try? u.resourceValues(forKeys: [.contentModificationDateKey, .contentAccessDateKey]), d = w?.contentModificationDate ?? .distantPast
            // In der Zeit nur geöffnet, nicht geändert: Dann zählt das.
            if let zeit, !zeit.trifft(d), let g = w?.contentAccessDate, zeit.trifft(g) { return (u, g) }
            return (u, d)
        }
        return l.sorted { $0.1 > $1.1 }.prefix(20).map { u, d in ["name": .text(u.lastPathComponent), "pfad": .text(u.path(percentEncoded: false)), "geaendert": .text(Zeit.text(d))] }
    }
    private static func mdfind(_ frage: String) async throws -> [String] {
        try await Programm.lauf("/usr/bin/mdfind", ["-onlyin", NSHomeDirectory(), frage], frist: 8).split(separator: "\n").map(String.init)
    }
}

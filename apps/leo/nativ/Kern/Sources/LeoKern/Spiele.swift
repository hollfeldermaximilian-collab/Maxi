import Foundation

/// Ein gefundenes Spiel. Wie es startet, steht im Fund selbst und kommt nie von der Seite.
public struct Spiel: Equatable, Sendable {
    public enum Startweg: Equatable, Sendable { case adresse(String), programm(URL) }
    /// Quelle und Kennung, etwa `steam:730`. Nur damit wird gestartet.
    public var id: String
    public var name: String
    public var quelle: String
    public var start: Startweg
    /// Worin das Spiel liegt. Daran ist zu erkennen, ob es läuft.
    public var ordner: String
    public var zuletzt: Date?
    public var groesse: Double?
    public var bild: URL?
}

/// Das Textformat, in dem Steam seine Bibliotheken beschreibt: Name und Wert oder Name und Klammer.
public enum Vdf {
    /// Namen kommen klein zurück. Unlesbares bleibt weg, ein Rest wird nicht geraten.
    public static func lies(_ t: String) -> Wert {
        var z = Array(t)[...]
        return block(&z, 0)
    }
    private enum Wort: Equatable { case auf, zu, text(String) }
    private static func block(_ z: inout ArraySlice<Character>, _ tief: Int) -> Wert {
        var o: [String: Wert] = [:]
        while case .text(let name)? = wort(&z), let w = wort(&z), w != .zu {
            switch w {
            case .text(let t): o[name.lowercased()] = .text(t)
            default:
                guard tief < 24 else { return .objekt(o) }
                o[name.lowercased()] = block(&z, tief + 1)
            }
        }
        return .objekt(o)
    }
    private static func wort(_ z: inout ArraySlice<Character>) -> Wort? {
        while let c = z.first {
            if c.isWhitespace { z.removeFirst(); continue }
            if c == "/", z.dropFirst().first == "/" { z = z.drop { !$0.isNewline }; continue }
            z.removeFirst()
            if c == "{" { return .auf }
            if c == "}" { return .zu }
            guard c == "\"" else {
                let rest = z.prefix { !$0.isWhitespace && $0 != "{" && $0 != "}" && $0 != "\"" }
                z = z.dropFirst(rest.count)
                return .text(String(c) + String(rest))
            }
            var t = ""
            while let d = z.popFirst(), d != "\"" {
                guard d == "\\", let e = z.popFirst() else { t.append(d); continue }
                t.append(e == "n" ? "\n" : e == "t" ? "\t" : e)
            }
            return .text(t)
        }
        return nil
    }
}

/// Findet installierte Spiele in den Angaben der Läden, ohne sie zu fragen und ohne Netz. Was unleserlich ist, fehlt in der Liste. Regeln wie in `Spiele.cs`.
public enum Spielfund {
    // MARK: Steam

    public static func steam(_ steam: URL) -> [Spiel] {
        var l: [Spiel] = []
        for b in bibliotheken(steam) {
            let apps = b.appendingPathComponent("steamapps")
            for d in inhalt(apps) where d.lastPathComponent.hasPrefix("appmanifest_") && d.pathExtension == "acf" {
                let a = text(d).map(Vdf.lies)?["appstate"] ?? .nichts
                guard let id = a["appid"].wort, id.allSatisfy({ $0.isASCII && $0.isNumber }), let name = a["name"].wort, !beiwerk(name) else { continue }
                // Bit 4 heißt: vollständig da. Ohne es lädt Steam noch.
                guard (a["stateflags"].alsGanz ?? 4) & 4 != 0 else { continue }
                let ort = a["installdir"].wort.map { apps.appendingPathComponent("common").appendingPathComponent($0).path } ?? ""
                let zuletzt = a["lastplayed"].alsZahl.flatMap { $0 > 1e9 && $0 < 1e11 ? Date(timeIntervalSince1970: $0) : nil }
                l.append(Spiel(id: "steam:" + id, name: name, quelle: "Steam", start: .adresse("steam://rungameid/" + id), ordner: ort, zuletzt: zuletzt, groesse: a["sizeondisk"].alsZahl.flatMap { $0 > 0 ? $0 : nil }, bild: steambild(steam, id)))
            }
        }
        return einmal(l)
    }
    /// Alle Orte, an denen Steam Spiele ablegt. Ältere Fassungen schrieben den Pfad ohne Klammer dahinter.
    static func bibliotheken(_ steam: URL) -> [URL] {
        let w = text(steam.appendingPathComponent("steamapps/libraryfolders.vdf")).map(Vdf.lies)?["libraryfolders"] ?? .nichts
        let andere = w.felder.filter { $0.key.allSatisfy(\.isNumber) }.compactMap { $0.value["path"].wort ?? $0.value.wort }.sorted()
        var da: Set<String> = []
        return ([steam.path] + andere).map { URL(fileURLWithPath: $0, isDirectory: true).standardizedFileURL }.filter { da.insert($0.path.lowercased()).inserted && ordner($0) }
    }
    /// Hochkant zuerst, sonst das breite Bild. Seit 2024 liegt je Spiel ein Ordner da, mitunter noch einer darin.
    private static func steambild(_ steam: URL, _ id: String) -> URL? {
        let lager = steam.appendingPathComponent("appcache/librarycache"), eigen = lager.appendingPathComponent(id)
        for n in ["library_600x900.jpg", "library_capsule.jpg", "header.jpg", "library_header.jpg"] {
            let l = [lager.appendingPathComponent("\(id)_\(n)"), eigen.appendingPathComponent(n)] + inhalt(eigen).map { $0.appendingPathComponent(n) }
            if let b = l.first(where: { FileManager.default.fileExists(atPath: $0.path) }) { return b }
        }
        return nil
    }
    /// Was Steam mitinstalliert, ohne dass jemand es spielt.
    private static func beiwerk(_ n: String) -> Bool { n.range(of: "^(?:Steamworks Common Redist|Proton\\b|Steam Linux Runtime|SteamVR\\b|Steam Controller)|\\bDedicated Server\\b|\\bSoundtrack$", options: [.regularExpression, .caseInsensitive]) != nil }

    // MARK: Epic

    /// - Parameter ort: worin je Spiel eine Datei `*.item` liegt
    public static func epic(_ ort: URL) -> [Spiel] {
        einmal(inhalt(ort).filter { $0.pathExtension == "item" }.compactMap { d in
            guard let a = text(d).flatMap({ try? Wert(json: $0) }), let app = a["AppName"].wort, let name = a["DisplayName"].wort, a["bIsIncompleteInstall"].alsJa != true else { return nil }
            // Erweiterungen und die Werkzeuge der Unreal Engine stehen als eigene Einträge da.
            if let haupt = a["MainGameAppName"].wort, haupt != app { return nil }
            let arten = a["AppCategories"].elemente
            guard arten.isEmpty || arten.contains("games"), let raum = a["CatalogNamespace"].wort, let nr = a["CatalogItemId"].wort else { return nil }
            let teile = [raum, nr, app]
            guard teile.allSatisfy({ $0.range(of: "^[A-Za-z0-9_.\\-]{1,200}$", options: .regularExpression) != nil }) else { return nil }
            return Spiel(id: "epic:" + app, name: name, quelle: "Epic", start: .adresse("com.epicgames.launcher://apps/\(teile.joined(separator: "%3A"))?action=launch&silent=true"), ordner: a["InstallLocation"].wort ?? "", groesse: a["InstallSize"].alsZahl.flatMap { $0 > 0 ? $0 : nil })
        })
    }

    // MARK: Programme

    /// Programme, die sich selbst als Spiel ausweisen, dazu die vom Nutzer genannten.
    /// - Parameter eigene: Kennungen, die der Nutzer selbst dazugenommen hat
    public static func programme(_ orte: [URL], eigene: Set<String> = []) -> [Spiel] {
        einmal(orte.flatMap(inhalt).flatMap { $0.pathExtension == "app" ? [$0] : ordner($0) ? inhalt($0).filter { $0.pathExtension == "app" } : [] }.compactMap { u in
            guard let d = try? Data(contentsOf: u.appendingPathComponent("Contents/Info.plist")), let p = (try? PropertyListSerialization.propertyList(from: d, format: nil)) as? [String: Any], let k = p["CFBundleIdentifier"] as? String else { return nil }
            let selbst = eigene.contains(k), art = p["LSApplicationCategoryType"] as? String ?? ""
            guard selbst || art == "public.app-category.games" || art.hasPrefix("public.app-category.") && art.hasSuffix("-games") else { return nil }
            return Spiel(id: "app:" + k, name: u.deletingPathExtension().lastPathComponent, quelle: selbst ? "Von Ihnen" : "Programme", start: .programm(u), ordner: u.path)
        })
    }

    /// Alles in eine Liste: Derselbe Titel zählt einmal, der Laden geht vor. Zuletzt Gespieltes steht vorn.
    public static func ordne(_ alle: [Spiel], gespielt: [String: Double] = [:]) -> [Spiel] {
        var da: Set<String> = []
        let l = alle.filter { da.insert(Namenssuche.woerter($0.name).joined()).inserted }.map { s in
            var s = s
            if let ms = gespielt[s.id], ms / 1000 > s.zuletzt?.timeIntervalSince1970 ?? 0 { s.zuletzt = Date(timeIntervalSince1970: ms / 1000) }
            return s
        }
        return l.sorted { a, b in
            let x = a.zuletzt ?? .distantPast, y = b.zuletzt ?? .distantPast
            return x != y ? x > y : a.name.localizedCaseInsensitiveCompare(b.name) == .orderedAscending
        }
    }

    /// Liegt das in diesem Ordner oder ist es er selbst?
    public static func drin(_ ordner: String, _ pfad: String) -> Bool {
        let o = ordner.hasSuffix("/") ? String(ordner.dropLast()) : ordner
        return o.count > 1 && (pfad == o || pfad.hasPrefix(o + "/"))
    }
    private static func einmal(_ l: [Spiel]) -> [Spiel] { var da: Set<String> = []; return l.filter { da.insert($0.id).inserted } }
    private static func inhalt(_ u: URL) -> [URL] { (try? FileManager.default.contentsOfDirectory(at: u, includingPropertiesForKeys: nil, options: .skipsHiddenFiles))?.sorted { $0.path < $1.path } ?? [] }
    private static func ordner(_ u: URL) -> Bool { var o: ObjCBool = false; return FileManager.default.fileExists(atPath: u.path, isDirectory: &o) && o.boolValue }
    private static func text(_ u: URL) -> String? { try? String(contentsOf: u, encoding: .utf8) }
}

/// Ein Zwischenspeicher, der sich leeren lässt.
public struct Restplatz: Sendable {
    public var id: String
    public var name: String
    public var text: String
    /// Es zählt, was darin liegt; der Ordner selbst bleibt.
    public var ordner: [URL]
    /// Nur was so lange niemand angefasst hat.
    public var tage = 0
    /// Nur Dateien mit diesen Endungen, die obenauf liegen. Sie kommen in den Papierkorb statt weg.
    public var endungen: Set<String>?
    public init(id: String, name: String, text: String, ordner: [URL], tage: Int = 0, endungen: Set<String>? = nil) { (self.id, self.name, self.text, self.ordner, self.tage, self.endungen) = (id, name, text, ordner, tage, endungen) }
}

/// Zählt und leert Zwischenspeicher. Verknüpfungen werden nie verfolgt, Gesperrtes bleibt liegen.
public enum Reste {
    private static let felder: Set<URLResourceKey> = [.isRegularFileKey, .isSymbolicLinkKey, .contentModificationDateKey, .creationDateKey, .fileSizeKey]
    /// - Parameter stand: Der Zeitpunkt der Anzeige. Gelöscht wird später genau das, was damals alt genug war, nichts Neues.
    public static func dateien(_ r: Restplatz, _ stand: Date) -> [(ort: URL, groesse: Double)] {
        let grenze = stand.addingTimeInterval(-Double(r.tage) * 86400)
        return r.ordner.filter { (try? $0.resourceValues(forKeys: [.isSymbolicLinkKey]))?.isSymbolicLink != true }.flatMap { o -> [(ort: URL, groesse: Double)] in
            let art: FileManager.DirectoryEnumerationOptions = r.endungen == nil ? [] : [.skipsSubdirectoryDescendants, .skipsHiddenFiles]
            guard let alle = FileManager.default.enumerator(at: o, includingPropertiesForKeys: Array(felder), options: art, errorHandler: { _, _ in true }) else { return [] }
            return alle.compactMap { x in
                guard let u = x as? URL, let w = try? u.resourceValues(forKeys: felder), w.isRegularFile == true, w.isSymbolicLink != true, r.endungen?.contains(u.pathExtension.lowercased()) ?? true else { return nil }
                let jung = max(w.contentModificationDate ?? .distantFuture, w.creationDate ?? .distantPast)
                return jung <= grenze ? (u, Double(w.fileSize ?? 0)) : nil
            }
        }
    }
    /// Löscht endgültig. Gibt zurück, wie viel wirklich frei wurde und wie viele Dateien liegen blieben.
    public static func leere(_ r: Restplatz, _ stand: Date) -> (frei: Double, weg: Int, geblieben: Int) {
        var frei = 0.0, weg = 0, da = 0, ordner: Set<String> = []
        for d in dateien(r, stand) {
            do { try FileManager.default.removeItem(at: d.ort); frei += d.groesse; weg += 1; ordner.insert(d.ort.deletingLastPathComponent().path) } catch { da += 1 }
        }
        // Leer gewordene Ordner gehen mit, die obersten bleiben.
        let oben = r.ordner.map(\.path)
        for o in ordner.sorted(by: { $0.count > $1.count }) {
            var p = o
            while !oben.contains(p), oben.contains(where: { Spielfund.drin($0, p) }), (try? FileManager.default.contentsOfDirectory(atPath: p))?.isEmpty == true, (try? FileManager.default.removeItem(atPath: p)) != nil { p = (p as NSString).deletingLastPathComponent }
        }
        return (frei, weg, da)
    }
}

/// Startprogramme des Macs, die ein Programm für den Nutzer eingetragen hat.
public enum Startliste {
    /// Welche Kennungen `launchctl print-disabled` als aus nennt. Ältere Systeme schreiben `true`, neuere `disabled`.
    public static func aus(_ ausgabe: String) -> Set<String> {
        Set(ausgabe.split(whereSeparator: \.isNewline).compactMap { z in
            let t = z.components(separatedBy: "=>")
            guard t.count == 2, ["disabled", "true"].contains(t[1].trimmingCharacters(in: .whitespaces)) else { return nil }
            return t[0].trimmingCharacters(in: CharacterSet(charactersIn: "\" \t"))
        })
    }
    /// Kennung und Name eines Eintrags: Genannt wird das Programm, in dem die Datei liegt, sonst die Datei selbst.
    public static func eintrag(_ plist: Data) -> (kennung: String, name: String)? {
        guard let p = (try? PropertyListSerialization.propertyList(from: plist, format: nil)) as? [String: Any], let k = p["Label"] as? String, k.range(of: "^[A-Za-z0-9_.\\-]{1,200}$", options: .regularExpression) != nil else { return nil }
        let datei = p["Program"] as? String ?? (p["ProgramArguments"] as? [String])?.first ?? k
        let app = datei.components(separatedBy: "/").first { $0.hasSuffix(".app") }.map { String($0.dropLast(4)) }
        return (k, app ?? (datei as NSString).lastPathComponent)
    }
}

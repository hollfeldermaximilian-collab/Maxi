import Foundation

/// Arbeitet in genau einem Ordner, den der Nutzer selbst gewählt hat: lesen, suchen, Änderungen vorschlagen, Prüfungen starten.
/// Geschrieben wird nur, was vorher als Vorschau zu sehen war, und jede Änderung lässt sich zurücknehmen. Schlüssel und Kennwörter bleiben zu.
public enum Projekt {
    /// Eine Stelle ersetzen (`alt` und `neu`) oder eine neue Datei anlegen (`alt` ist leer).
    public struct Aenderung: Equatable, Sendable {
        public let datei: String, alt: String, neu: String
        public init(_ datei: String, alt: String, neu: String) { (self.datei, self.alt, self.neu) = (datei, alt, neu) }
    }
    /// Eine geänderte Stelle zum Ansehen.
    public struct Stelle: Equatable, Sendable { public let datei: String, zeile: Int, weg: [String], dazu: [String], angelegt: Bool }
    public struct Vorschlag: Sendable {
        public let stellen: [Stelle]
        /// Datei, Inhalt vorher (`nil`: gab es nicht) und nachher. Genau das wird geschrieben, sonst nichts.
        let texte: [(datei: String, vorher: String?, nachher: String)]
        public var dateien: [String] { texte.map(\.datei) }
    }
    public struct Pruefung: Equatable, Sendable {
        public let name: String, befehl: [String]
        public init(_ name: String, _ befehl: [String]) { (self.name, self.befehl) = (name, befehl) }
    }

    static let ausgelassen: Set<String> = [".git", ".hg", ".svn", "node_modules", ".venv", "venv", "__pycache__", ".build", "build", "dist", "target", "bin", "obj", "Pods", "DerivedData", ".next", ".nuxt", ".gradle", ".idea", ".vs", ".cache", "coverage", "vendor"]
    static let hoechstens = 400_000

    /// Hier stehen üblicherweise Schlüssel und Kennwörter. Solche Dateien liest und ändert er nie.
    public static func geheim(_ pfad: String) -> Bool {
        let n = ((pfad as NSString).lastPathComponent).lowercased(), e = (n as NSString).pathExtension
        if n == ".env" || n.hasPrefix(".env.") { return !(n.hasSuffix(".example") || n.hasSuffix(".sample") || n.hasSuffix(".template")) }
        if ["pem", "key", "p12", "pfx", "keystore", "jks", "kdbx", "ppk", "mobileprovision", "keychain", "asc", "gpg"].contains(e) { return true }
        if ["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", ".npmrc", ".pypirc", ".netrc", ".git-credentials", ".htpasswd", "credentials", "credentials.json", "secrets.json", "local.settings.json"].contains(n) { return true }
        return (n.hasPrefix("secret") || n.hasPrefix("service-account")) && ["json", "yml", "yaml", "toml", "txt", "ini", "xml"].contains(e)
    }

    /// Der volle Pfad, wenn er wirklich im Ordner liegt. Verweise, die hinausführen, zählen nicht.
    static func pfad(_ wurzel: URL, _ datei: String) throws -> URL {
        let d = datei.replacingOccurrences(of: "\\", with: "/"), teile = d.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        guard !d.isEmpty, d.count < 400, !d.hasPrefix("/"), !d.hasPrefix("~"), !teile.contains(".."), !teile.contains(""), !d.contains(":"), !d.unicodeScalars.contains(where: { $0.value < 32 }) else { throw LeoFehler.nichtErlaubt("Ich arbeite nur im gewählten Ordner.") }
        guard !teile.contains(".git") else { throw LeoFehler.nichtErlaubt("Die Verwaltung von Git fasse ich nicht an.") }
        guard !geheim(d) else { throw LeoFehler.nichtErlaubt("„\((d as NSString).lastPathComponent)“ kann Schlüssel oder Kennwörter enthalten. Die lese und ändere ich nicht.") }
        let w = wurzel.resolvingSymlinksInPath().path
        // Bei einer neuen Datei gibt es das Ende noch nicht: Dann zählt der nächste Ordner darüber, den es gibt.
        var u = wurzel.appendingPathComponent(teile.filter { $0 != "." }.joined(separator: "/")), o = u
        while !FileManager.default.fileExists(atPath: o.path), o.path.count > w.count { o.deleteLastPathComponent() }
        let echt = o.resolvingSymlinksInPath().path
        guard echt == w || echt.hasPrefix(w + "/") else { throw LeoFehler.nichtErlaubt("Dieser Verweis führt aus dem Ordner hinaus.") }
        if FileManager.default.fileExists(atPath: u.path) { u = u.resolvingSymlinksInPath() }
        guard !geheim(u.path) else { throw LeoFehler.nichtErlaubt("Dahinter können Schlüssel oder Kennwörter stecken. Das lese ich nicht.") }
        return u
    }

    /// Vergleicht zwei Fassungen einer Stelle: Gleiche Zeilen am Anfang und Ende fallen weg.
    static func stelle(_ datei: String, _ text: String, _ ab: String.Index, _ alt: String, _ neu: String) -> Stelle {
        let anfang = text[..<ab].lastIndex(where: \.isNewline).map { text.index(after: $0) } ?? text.startIndex
        let bis = text.index(ab, offsetBy: alt.count), ende = text[bis...].firstIndex(where: \.isNewline) ?? text.endIndex
        var a = zeilen(String(text[anfang..<ende])), b = zeilen(String(text[anfang..<ab]) + neu + String(text[bis..<ende]))
        var z = 1 + text[..<anfang].reduce(0) { $0 + ($1.isNewline ? 1 : 0) }
        while let x = a.first, x == b.first { a.removeFirst(); b.removeFirst(); z += 1 }
        while let x = a.last, x == b.last { a.removeLast(); b.removeLast() }
        return Stelle(datei: datei, zeile: z, weg: a, dazu: b, angelegt: false)
    }
    static func zeilen(_ t: String) -> [String] { t.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).map(String.init) }

    /// Womit sich das Projekt prüfen lässt. Nur, was darin selbst so vorgesehen ist; nie veröffentlichen, ausliefern oder starten.
    static func pruefungen(_ da: (String) -> Bool, _ lies: (String) -> String?, _ namen: [String]) -> [Pruefung] {
        var l: [Pruefung] = []
        if let t = lies("package.json"), let s = (try? Wert(json: Data(t.utf8)))?["scripts"].felder, !s.isEmpty {
            let mit = da("pnpm-lock.yaml") ? "pnpm" : da("yarn.lock") ? "yarn" : da("bun.lockb") || da("bun.lock") ? "bun" : "npm"
            for (k, n) in [("test", "Tests"), ("typecheck", "Typen"), ("type-check", "Typen"), ("lint", "Stil"), ("check", "Prüfung"), ("build", "Bau")] where s[k] != nil && !(s[k]?.alsText ?? "").contains("no test specified") { l.append(Pruefung(n, [mit, "run", k])) }
        }
        if da("Package.swift") { l += [Pruefung("Tests", ["swift", "test"]), Pruefung("Bau", ["swift", "build"])] }
        if da("Cargo.toml") { l += [Pruefung("Tests", ["cargo", "test"]), Pruefung("Bau", ["cargo", "build"])] }
        if da("go.mod") { l += [Pruefung("Tests", ["go", "test", "./..."]), Pruefung("Bau", ["go", "build", "./..."])] }
        if namen.contains(where: { $0.hasSuffix(".sln") || $0.hasSuffix(".slnx") || $0.hasSuffix(".csproj") }) { l += [Pruefung("Tests", ["dotnet", "test"]), Pruefung("Bau", ["dotnet", "build"])] }
        if da("pytest.ini") || da("conftest.py") || da("tests") && (da("pyproject.toml") || da("requirements.txt") || da("setup.py") || da("setup.cfg")) { l.append(Pruefung("Tests", ["python3", "-m", "pytest", "-q"])) }
        if let m = lies("Makefile") { for (k, n) in [("test", "Tests"), ("check", "Prüfung")] where zeilen(m).contains(where: { $0.hasPrefix(k + ":") }) { l.append(Pruefung(n, ["make", k])) } }
        return l
    }

    static let sprachen: [String: String] = ["swift": "Swift", "ts": "TypeScript", "tsx": "TypeScript", "js": "JavaScript", "jsx": "JavaScript", "mjs": "JavaScript", "cjs": "JavaScript", "py": "Python", "cs": "C#", "java": "Java", "kt": "Kotlin", "go": "Go", "rs": "Rust", "rb": "Ruby", "php": "PHP", "c": "C", "h": "C", "cpp": "C++", "hpp": "C++", "cc": "C++", "dart": "Dart", "vue": "Vue", "svelte": "Svelte", "html": "HTML", "css": "CSS", "scss": "CSS", "sql": "SQL", "sh": "Shell", "lua": "Lua"]
}

/// Das geöffnete Projekt. Alles läuft auf derselben Platte, nichts geht von hier ins Netz.
public final class Projektwerk: @unchecked Sendable {
    private struct Sicherung: Codable { var ordner: String, zeit: Double, dateien: [Datei]; struct Datei: Codable { var datei: String, vorher: String?, nachher: String } }
    public let ordner: URL
    private let ablage: URL, git: String?, fm = FileManager.default

    /// - Parameters:
    ///   - ablage: Datei mit den Sicherungen, außerhalb des Projekts.
    ///   - git: Pfad zu Git, wenn eines da ist. Gefragt wird nur nach dem Zustand.
    public init(ordner: URL, ablage: URL, git: String?) throws {
        let o = ordner.resolvingSymlinksInPath(), heim = FileManager.default.homeDirectoryForCurrentUser.resolvingSymlinksInPath().path
        var ist: ObjCBool = false
        guard FileManager.default.fileExists(atPath: o.path, isDirectory: &ist), ist.boolValue else { throw LeoFehler.nichtDa("Diesen Ordner gibt es nicht mehr.") }
        guard o.path != "/", o.path != heim, !(heim + "/").hasPrefix(o.path + "/"), !o.path.hasPrefix(heim + "/Library"), !o.path.hasPrefix("/System"), !o.path.hasPrefix("/Library"), !o.path.hasPrefix("/usr"), !o.path.hasPrefix("/etc") else { throw LeoFehler.nichtErlaubt("Das ist zu viel auf einmal. Bitte wähle den Ordner eines einzelnen Projekts.") }
        (self.ordner, self.ablage, self.git) = (o, ablage, git)
    }
    public var name: String { ordner.lastPathComponent }

    /// Alle Dateien, die zum Projekt gehören, ohne Fremdes und Erzeugtes.
    func dateien(_ grenze: Int = 6000) -> [String] {
        var l: [String] = []
        guard let baum = fm.enumerator(at: ordner, includingPropertiesForKeys: [.isRegularFileKey, .isDirectoryKey, .isSymbolicLinkKey]) else { return [] }
        let w = ordner.path.count + 1
        for case let u as URL in baum {
            let r = try? u.resourceValues(forKeys: [.isRegularFileKey, .isDirectoryKey, .isSymbolicLinkKey])
            if r?.isDirectory == true { if Projekt.ausgelassen.contains(u.lastPathComponent) || r?.isSymbolicLink == true { baum.skipDescendants() }; continue }
            guard r?.isRegularFile == true, r?.isSymbolicLink != true else { continue }
            let p = u.path.count >= w ? u.path : u.resolvingSymlinksInPath().path
            l.append(String(p.dropFirst(w)))
            if l.count >= grenze { break }
        }
        return l.sorted()
    }

    private func text(_ u: URL) -> String? {
        guard let g = (try? fm.attributesOfItem(atPath: u.path))?[.size] as? Int, g <= Projekt.hoechstens, let d = try? Data(contentsOf: u), !d.prefix(4000).contains(0) else { return nil }
        return String(data: d, encoding: .utf8)
    }

    /// Dateien mit eigenen Änderungen, die noch nicht in Git stehen. `nil`: kein Git.
    public func offen() -> [String]? {
        guard let git, fm.fileExists(atPath: ordner.appendingPathComponent(".git").path) else { return nil }
        let e = Prueflauf.kurz([git, "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.quotePath=false", "status", "--porcelain", "-uall"], in: ordner, frist: 8)
        guard let e, e.code == 0 else { return nil }
        return e.aus.split(separator: "\n").map { z in
            let n = String(z.dropFirst(3)).components(separatedBy: " -> ").last ?? ""
            return n.hasPrefix("\"") ? String(n.dropFirst().dropLast()) : n
        }
    }
    private func zweig() -> String {
        guard let k = try? String(contentsOf: ordner.appendingPathComponent(".git/HEAD"), encoding: .utf8) else { return "" }
        return k.hasPrefix("ref: refs/heads/") ? String(k.dropFirst(16)).trimmingCharacters(in: .whitespacesAndNewlines) : ""
    }

    public func pruefungen() -> [Projekt.Pruefung] {
        Projekt.pruefungen({ self.fm.fileExists(atPath: self.ordner.appendingPathComponent($0).path) }, { self.text(self.ordner.appendingPathComponent($0)) }, (try? fm.contentsOfDirectory(atPath: ordner.path)) ?? [])
    }

    public func uebersicht() -> Wert {
        let l = dateien(), s = Dictionary(grouping: l.compactMap { Projekt.sprachen[($0 as NSString).pathExtension.lowercased()] }) { $0 }.mapValues(\.count).sorted { ($1.value, $0.key) < ($0.value, $1.key) }
        let regeln = ["CLAUDE.md", "AGENTS.md", "README.md", "readme.md", "CONTRIBUTING.md"].filter { l.contains($0) }, o = offen()
        return ["name": .text(name), "dateien": .zahl(Double(l.count)), "sprachen": .liste(s.prefix(3).map { .text($0.key) }), "zweig": .text(zweig()), "git": .ja(o != nil), "offen": .liste((o ?? []).prefix(60).map { .text($0) }),
                "anweisungen": .liste(regeln.map { .text($0) }), "pruefungen": .liste(pruefungen().map { ["name": .text($0.name), "befehl": .text($0.befehl.joined(separator: " "))] }), "liste": .liste(l.filter { !Projekt.geheim($0) }.prefix(700).map { .text($0) })]
    }

    public func lies(_ datei: String, von: Int = 1, bis: Int = 0) throws -> Wert {
        let u = try Projekt.pfad(ordner, datei)
        guard fm.fileExists(atPath: u.path) else { throw LeoFehler.nichtDa("„\(datei)“ gibt es nicht.") }
        guard let t = text(u) else { throw LeoFehler.fehler("„\(datei)“ ist zu groß oder kein Text.") }
        let z = Projekt.zeilen(t), a = max(1, von), b = min(z.count, bis > 0 ? bis : a + 599)
        guard a <= b else { throw LeoFehler.fehler("So viele Zeilen hat die Datei nicht, es sind \(z.count).") }
        return ["datei": .text(datei), "zeilen": .zahl(Double(z.count)), "von": .zahl(Double(a)), "bis": .zahl(Double(b)), "text": .text(z[(a - 1)..<b].joined(separator: "\n"))]
    }

    /// Findet Text in allen Dateien, ohne Groß und Klein.
    public func suche(_ was: String) throws -> Wert {
        let w = was.trimmingCharacters(in: .whitespacesAndNewlines)
        guard w.count > 1 else { throw LeoFehler.fehler("Danach kann ich nicht suchen.") }
        var l: [Wert] = [], n = 0
        for d in dateien() where !Projekt.geheim(d) {
            guard let t = text(ordner.appendingPathComponent(d)), t.range(of: w, options: .caseInsensitive) != nil else { continue }
            for (i, z) in Projekt.zeilen(t).enumerated() where z.range(of: w, options: .caseInsensitive) != nil {
                n += 1
                if l.count < 80 { l.append(["datei": .text(d), "zeile": .zahl(Double(i + 1)), "text": .text(String(z.trimmingCharacters(in: .whitespaces).prefix(200)))]) }
            }
        }
        return ["anzahl": .zahl(Double(n)), "stellen": .liste(l)]
    }

    /// Rechnet die Änderungen aus, ohne etwas zu schreiben.
    public func schlageVor(_ l: [Projekt.Aenderung]) throws -> Projekt.Vorschlag {
        guard !l.isEmpty, l.count <= 40 else { throw LeoFehler.fehler(l.isEmpty ? "Es steht keine Änderung darin." : "Das sind zu viele Änderungen auf einmal.") }
        var stand: [(datei: String, vorher: String?, nachher: String)] = [], stellen: [Projekt.Stelle] = []
        for a in l {
            let u = try Projekt.pfad(ordner, a.datei), i = stand.firstIndex { $0.datei == a.datei }, da = fm.fileExists(atPath: u.path)
            if a.alt.isEmpty {
                guard !da, i == nil else { throw LeoFehler.fehler("„\(a.datei)“ gibt es schon. Zum Ändern brauche ich die Stelle, die ersetzt wird.") }
                guard a.neu.utf8.count <= Projekt.hoechstens else { throw LeoFehler.fehler("Diese Datei wäre zu groß.") }
                stand.append((a.datei, nil, a.neu))
                stellen.append(.init(datei: a.datei, zeile: 1, weg: [], dazu: Projekt.zeilen(a.neu), angelegt: true))
                continue
            }
            guard i != nil || da else { throw LeoFehler.nichtDa("„\(a.datei)“ gibt es nicht.") }
            guard i != nil || fm.isWritableFile(atPath: u.path) else { throw LeoFehler.nichtErlaubt("„\(a.datei)“ ist schreibgeschützt.") }
            guard let jetzt = i.map({ stand[$0].nachher }) ?? text(u) else { throw LeoFehler.fehler("„\(a.datei)“ ist zu groß oder kein Text.") }
            // Zeilenenden bleiben, wie die Datei sie hat.
            let windows = jetzt.contains("\r\n"), um = { (s: String) in windows ? s.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\n", with: "\r\n") : s }
            let alt = um(a.alt), neu = um(a.neu)
            guard let r = jetzt.range(of: alt, options: .literal) else { throw LeoFehler.nichtDa("Die Stelle in „\(a.datei)“ finde ich nicht. Vielleicht wurde sie inzwischen geändert.") }
            guard jetzt.range(of: alt, options: .literal, range: jetzt.index(after: r.lowerBound)..<jetzt.endIndex) == nil else { throw LeoFehler.fehler("Diese Stelle gibt es in „\(a.datei)“ mehrmals. Sie muss eindeutig sein.") }
            guard alt != neu else { throw LeoFehler.fehler("Daran würde sich nichts ändern.") }
            stellen.append(Projekt.stelle(a.datei, jetzt, r.lowerBound, alt, neu))
            let danach = jetzt.replacingCharacters(in: r, with: neu)
            if let i { stand[i].nachher = danach } else { stand.append((a.datei, jetzt, danach)) }
        }
        return .init(stellen: stellen, texte: stand)
    }

    /// Schreibt genau die Vorschau, alles oder nichts. Hat sich eine Datei seitdem geändert, bleibt alles, wie es ist.
    public func schreibe(_ v: Projekt.Vorschlag) throws {
        for t in v.texte {
            let u = try Projekt.pfad(ordner, t.datei), jetzt = fm.fileExists(atPath: u.path) ? text(u) ?? "\u{0}" : nil
            guard jetzt == t.vorher else { throw LeoFehler.fehler("„\(t.datei)“ hat sich seit der Vorschau geändert. Ich habe nichts angefasst.") }
        }
        // Erst die Sicherung, dann die Dateien: So lässt sich auch nach einem Absturz alles zurücknehmen.
        var alle = sicherungen()
        alle.append(.init(ordner: ordner.path, zeit: Date().timeIntervalSince1970, dateien: v.texte.map { .init(datei: $0.datei, vorher: $0.vorher, nachher: $0.nachher) }))
        try sichere(Array(alle.suffix(20)))
        var fertig: [(URL, String?)] = []
        do {
            for t in v.texte {
                let u = try Projekt.pfad(ordner, t.datei)
                try fm.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
                try leg(t.nachher, u)
                fertig.append((u, t.vorher))
            }
        } catch {
            for (u, vorher) in fertig { if let vorher { try? leg(vorher, u) } else { try? fm.removeItem(at: u) } }
            try? sichere(Array(alle.dropLast()))
            throw LeoFehler.fehler("Das Schreiben gelang nicht. Alles ist wieder wie vorher.")
        }
    }
    /// Rechte wie das Ausführen dürfen bleiben erhalten.
    private func leg(_ t: String, _ u: URL) throws {
        let rechte = (try? fm.attributesOfItem(atPath: u.path))?[.posixPermissions]
        try Data(t.utf8).write(to: u, options: .atomic)
        if let rechte { try? fm.setAttributes([.posixPermissions: rechte], ofItemAtPath: u.path) }
    }

    /// Nimmt die letzte Änderung in diesem Projekt zurück. Was seither weiterbearbeitet wurde, bleibt stehen und wird genannt.
    public func nimmZurueck() throws -> (zurueck: [String], geblieben: [String]) {
        var alle = sicherungen()
        guard let i = alle.lastIndex(where: { $0.ordner == ordner.path }) else { throw LeoFehler.nichtDa("In diesem Projekt habe ich nichts zurückzunehmen.") }
        var gut: [String] = [], rest: [String] = []
        for d in alle[i].dateien {
            guard let u = try? Projekt.pfad(ordner, d.datei), fm.fileExists(atPath: u.path), text(u) == d.nachher else { rest.append(d.datei); continue }
            do { if let v = d.vorher { try leg(v, u) } else { try fm.removeItem(at: u) }; gut.append(d.datei) } catch { rest.append(d.datei) }
        }
        alle.remove(at: i)
        try sichere(alle)
        return (gut, rest)
    }
    private func sicherungen() -> [Sicherung] { (try? JSONDecoder().decode([Sicherung].self, from: Data(contentsOf: ablage))) ?? [] }
    private func sichere(_ l: [Sicherung]) throws {
        try JSONEncoder().encode(l).write(to: ablage, options: .atomic)
        try? fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: ablage.path)
    }
}

/// Ein Prüfbefehl im Projekt. Er läuft nur dort, bekommt keine Schlüssel mit und endet auf Zuruf samt allem, was er gestartet hat.
public final class Prueflauf: @unchecked Sendable {
    private let p = Process(), schloss = NSLock()
    private var angehalten = false

    public init() {}

    /// Umgebung ohne alles, was nach Schlüssel aussieht.
    static func umgebung(_ alt: [String: String] = ProcessInfo.processInfo.environment) -> [String: String] {
        var u = alt.filter { k, _ in !["KEY", "TOKEN", "SECRET", "PASS", "CREDENTIAL", "AUTH", "GIT_CONFIG"].contains { k.uppercased().contains($0) } }
        let heim = u["HOME"] ?? NSHomeDirectory()
        let mehr = ["/opt/homebrew/bin", "/usr/local/bin", heim + "/.cargo/bin", heim + "/.volta/bin", heim + "/.local/bin", heim + "/go/bin", "/usr/local/go/bin", "/usr/local/share/dotnet"] + knoten(heim)
        u["PATH"] = ((u["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin").split(separator: ":").map(String.init) + mehr.filter { FileManager.default.fileExists(atPath: $0) }).joined(separator: ":")
        // Prüfprogramme sollen einmal laufen und dann enden, ohne Farben und Rückfragen.
        u["CI"] = "1"; u["NO_COLOR"] = "1"; u["GIT_OPTIONAL_LOCKS"] = "0"; u["GIT_TERMINAL_PROMPT"] = "0"
        return u
    }
    /// Node über nvm liegt je Fassung in einem eigenen Ordner. Die neueste genügt.
    private static func knoten(_ heim: String) -> [String] {
        let o = heim + "/.nvm/versions/node"
        return ((try? FileManager.default.contentsOfDirectory(atPath: o)) ?? []).max { $0.compare($1, options: .numeric) == .orderedAscending }.map { [o + "/" + $0 + "/bin"] } ?? []
    }

    /// Kurzer Aufruf für eine Auskunft.
    static func kurz(_ b: [String], in ordner: URL, frist: TimeInterval) -> (code: Int32, aus: String)? {
        let l = Prueflauf()
        return try? l.laufe(b, in: ordner, frist: frist, nurAus: true)
    }

    /// Läuft bis zum Ende, höchstens `frist` Sekunden. Behalten wird der Anfang und vor allem das Ende der Ausgabe.
    public func laufe(_ b: [String], in ordner: URL, frist: TimeInterval = 600, nurAus: Bool = false) throws -> (code: Int32, aus: String) {
        guard let k = b.first else { throw LeoFehler.fehler("Es fehlt der Befehl.") }
        let u = Self.umgebung(), fm = FileManager.default
        guard let prog = k.hasPrefix("/") ? k : (u["PATH"] ?? "").split(separator: ":").map({ $0 + "/" + k }).first(where: { fm.isExecutableFile(atPath: $0) }) else { throw LeoFehler.nichtDa("„\(k)“ ist auf diesem Rechner nicht installiert.") }
        let aus = Pipe()
        p.executableURL = URL(fileURLWithPath: prog)
        p.arguments = Array(b.dropFirst())
        p.environment = u
        p.currentDirectoryURL = ordner
        p.standardInput = FileHandle.nullDevice
        p.standardOutput = aus
        p.standardError = nurAus ? FileHandle.nullDevice : aus
        // Das Ende kommt per Rückruf: waitUntilExit hängt an der Laufschleife des Fadens und kam auf dem Mac manchmal nie zurück.
        let aufgehoert = DispatchSemaphore(value: 0)
        p.terminationHandler = { _ in aufgehoert.signal() }
        schloss.lock()
        if angehalten { schloss.unlock(); throw LeoFehler.abgebrochen }
        do { try p.run() } catch { schloss.unlock(); throw LeoFehler.fehler("„\(k)“ ließ sich nicht starten.") }
        schloss.unlock()
        let abgelaufen = Merker(), ende = DispatchWorkItem { [weak self] in abgelaufen.an(); self?.toete() }
        DispatchQueue.global().asyncAfter(deadline: .now() + frist, execute: ende)
        var kopf = Data(), schluss = Data()
        while true {
            let d = aus.fileHandleForReading.availableData
            if d.isEmpty { break }
            if kopf.count < 20_000 { kopf.append(d) } else { schluss.append(d); if schluss.count > 400_000 { schluss = schluss.suffix(200_000) } }
        }
        aufgehoert.wait()
        ende.cancel()
        schloss.lock(); let halt = angehalten; schloss.unlock()
        if abgelaufen.wert { throw LeoFehler.fehler("Das dauerte länger als \(Int(frist / 60)) Minuten, ich habe es angehalten.") }
        if halt { throw LeoFehler.abgebrochen }
        return (p.terminationStatus, String(decoding: kopf + schluss, as: UTF8.self))
    }

    public func halt() { schloss.lock(); angehalten = true; schloss.unlock(); toete() }
    private func toete() {
        guard p.isRunning else { return }
        let n = p.processIdentifier
        // Prüfprogramme starten eigene: Hat der Lauf eine eigene Gruppe, endet sie ganz.
        let gruppe = getpgid(n) == n
        if gruppe { kill(-n, SIGTERM) } else { p.terminate() }
        // Wer dann noch da ist, hält sonst die Ausgabe offen.
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.8) { [p] in if gruppe { kill(-n, SIGKILL) } else if p.isRunning { kill(n, SIGKILL) } }
    }
    private final class Merker: @unchecked Sendable { private let s = NSLock(); private var w = false; func an() { s.lock(); w = true; s.unlock() }; var wert: Bool { s.lock(); defer { s.unlock() }; return w } }
}

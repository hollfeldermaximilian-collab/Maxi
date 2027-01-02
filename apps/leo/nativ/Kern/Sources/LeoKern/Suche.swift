import Foundation

/// Findet Programme und Kurzbefehle nach dem, was jemand sagt: „Word“ meint „Microsoft Word“, „whats app“ meint „WhatsApp“.
public enum Namenssuche {
    static func schlicht(_ t: String) -> String {
        let klein = t.lowercased().replacingOccurrences(of: "ß", with: "ss").folding(options: .diacriticInsensitive, locale: Locale(identifier: "de_DE"))
        return String(klein.map { $0.isLetter || $0.isNumber ? $0 : " " })
    }
    static func woerter(_ t: String) -> [String] { schlicht(t).split(separator: " ").map(String.init) }

    /// Stelle des besten Treffers. Jeder Kandidat darf mehrere Namen tragen, etwa den deutschen und den der Datei.
    public static func beste(_ frage: String, _ kandidaten: [[String]]) -> Int? {
        let f = woerter(frage), ohne = f.filter { !["die", "der", "das", "den", "dem", "app", "programm"].contains($0) }
        return beste(f, kandidaten) ?? (ohne.count < f.count ? beste(ohne, kandidaten) : nil)
    }
    private static func beste(_ f: [String], _ kandidaten: [[String]]) -> Int? {
        guard !f.isEmpty else { return nil }
        var bester: (stelle: Int, wert: Double)?
        for (i, namen) in kandidaten.enumerated() {
            for n in namen {
                guard let w = passt(f, woerter(n)) else { continue }
                if w > (bester?.wert ?? 0) { bester = (i, w) }
            }
        }
        return bester?.stelle
    }

    private static func passt(_ f: [String], _ n: [String]) -> Double? {
        guard !n.isEmpty else { return nil }
        let a = f.joined(), b = n.joined()
        if f == n { return 100 }
        if a == b { return 96 }
        let mehr = Double(max(0, b.count - a.count))
        if f.allSatisfy(n.contains) { return 85 - min(20, mehr) }
        guard a.count >= 3 else { return nil }
        if b.hasPrefix(a) { return 64 - min(20, mehr) }
        if f.allSatisfy({ w in n.contains { $0.hasPrefix(w) } }) { return 42 - min(10, mehr) }
        // Verhört: ein Buchstabe daneben, bei langen Namen zwei.
        let d = abstand(Array(a), Array(b))
        return a.count >= 5 && d <= (a.count >= 9 ? 2 : 1) ? 30 - Double(d) : nil
    }

    static func abstand(_ a: [Character], _ b: [Character]) -> Int {
        if abs(a.count - b.count) > 3 { return 9 }
        var z = Array(0...b.count)
        for i in a.indices {
            var schraeg = z[0]
            z[0] = i + 1
            for j in b.indices {
                let neu = min(z[j + 1] + 1, z[j] + 1, schraeg + (a[i] == b[j] ? 0 : 1))
                schraeg = z[j + 1]
                z[j + 1] = neu
            }
        }
        return z[b.count]
    }
}

/// Von wann bis wann, das Ende nicht mehr dabei.
public struct Zeitspanne: Equatable, Sendable {
    public var von: Date, bis: Date
    /// Aus der Seite: `von` und `bis` als Zeitpunkte. Unsinniges ist ein Fehler, keine Vermutung.
    public init?(_ a: Wert) throws {
        guard let v = a["von"].wort ?? a["bis"].wort else { return nil }
        guard let von = Zeit.lies(v), let bis = a["bis"].wort.map({ Zeit.lies($0) }) ?? Date(), a["von"].wort != nil, von < bis else { throw LeoFehler.fehler("Diesen Zeitraum verstehe ich nicht.") }
        (self.von, self.bis) = (von, bis)
    }
    public init(von: Date, bis: Date) { (self.von, self.bis) = (von, bis) }
    public func trifft(_ d: Date) -> Bool { d >= von && d < bis }
}

/// Anfragen an die Dateisuche des Macs.
public enum Dateifrage {
    private static let leer: Set<String> = ["die", "der", "das", "den", "dem", "ein", "eine", "einen", "mein", "meine", "meinen", "datei", "dateien", "dokument", "dokumente", "ordner", "von", "vom", "mit", "zu", "zum", "zur", "und", "nach", "namens"]
    static func teile(_ frage: String) -> [String] {
        let w = frage.lowercased().split { !($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }.map(String.init)
        let rest = w.filter { !leer.contains($0) }
        return Array((rest.isEmpty ? w : rest).prefix(6))
    }
    /// `inhalt`: auch im Text suchen, nicht nur im Namen. `zeit`: nur, was in dieser Spanne geändert oder geöffnet wurde; dann geht es auch ohne Wörter.
    public static func spotlight(_ frage: String, inhalt: Bool = false, zeit: Zeitspanne? = nil) -> String? {
        var t = teile(frage), nur = ""
        if t.count > 1 || zeit != nil, let i = t.firstIndex(of: "pdf") { t.remove(at: i); nur = "kMDItemContentType == \"com.adobe.pdf\"" }
        guard !t.isEmpty || zeit != nil else { return nil }
        var l = t.map { inhalt ? "(kMDItemDisplayName == \"*\($0)*\"cd || kMDItemTextContent == \"\($0)*\"cd)" : "kMDItemDisplayName == \"*\($0)*\"cd" }
        if let z = zeit {
            func in_(_ k: String) -> String { "(\(k) >= $time.iso(\(Self.utc(z.von))) && \(k) < $time.iso(\(Self.utc(z.bis))))" }
            l.append("(\(in_("kMDItemFSContentChangeDate")) || \(in_("kMDItemLastUsedDate")))")
        }
        if !nur.isEmpty { l.append(nur) }
        return l.joined(separator: " && ")
    }
    private static func utc(_ d: Date) -> String { Zeit.text(d, zone: TimeZone(identifier: "UTC") ?? .current) }
    /// Ohne Wörter, nur nach Zeit, käme auch alles zurück, was Programme nebenbei schreiben. Ein Dokument ist, was ein Mensch öffnet.
    public static func istDokument(_ name: String) -> Bool {
        guard !name.hasPrefix("."), !name.hasPrefix("~$"), !fuehrtAus(name) else { return false }
        let e = name.split(separator: ".").last.map { $0.lowercased() } ?? ""
        return name.contains(".") && !["tmp", "log", "lock", "cache", "db", "sqlite", "sqlite3", "db-wal", "db-shm", "plist", "ini", "dat", "bak", "part", "crdownload", "download", "ds_store", "o", "pyc", "class", "map", "localstorage", "ldb"].contains(e)
    }
    /// Diese Dateien führen etwas aus, sobald man sie öffnet. Leo zeigt sie nur im Finder.
    public static func fuehrtAus(_ name: String) -> Bool {
        let e = name.split(separator: ".").last.map { $0.lowercased() } ?? ""
        return ["app", "command", "tool", "sh", "zsh", "bash", "csh", "py", "rb", "pl", "js", "jar", "scpt", "scptd", "applescript", "workflow", "action", "pkg", "mpkg", "dmg", "terminal", "inetloc", "fileloc", "url", "webloc", "prefpane", "kext", "shortcut", "mobileconfig", "exe", "osax", "saver", "qlgenerator", "service"].contains(e)
    }
}

/// Macht aus Fehlern von AppleScript Sätze, die weiterhelfen.
public enum Skriptfehler {
    public static func nummer(_ roh: String) -> Int? {
        guard let r = roh.range(of: #"\(-?\d+\)\s*$"#, options: .regularExpression) else { return nil }
        return Int(roh[r].filter { $0.isNumber || $0 == "-" })
    }
    public static func deute(_ roh: String, _ programm: String) -> LeoFehler {
        switch nummer(roh) {
        case -1743: return .nichtErlaubt("macOS erlaubt mir noch nicht, \(programm) zu steuern. Einschalten lässt es sich in den Systemeinstellungen unter Datenschutz & Sicherheit, Automation.")
        case -1728, -1719, -1700: return .nichtDa("Das finde ich in \(programm) nicht.")
        case -600, -609, -10810, -10814: return .nichtDa("\(programm) ist nicht geöffnet.")
        case -1712: return .fehler("\(programm) antwortet nicht.")
        case -128: return .abgebrochen
        default: return .fehler("\(programm) hat das nicht angenommen.")
        }
    }
}

/// Eine Mail aus dem Eingang. `stelle` ist ihr Platz dort, die neueste zuerst.
public struct Brief: Equatable, Sendable {
    public let stelle: Int, id: String, betreff: String, von: String, gelesen: Bool, zeit: Date
    public var text = ""
    public init(stelle: Int, id: String, betreff: String, von: String, gelesen: Bool, zeit: Date) {
        (self.stelle, self.id, self.betreff, self.von, self.gelesen, self.zeit) = (stelle, id, betreff, von, gelesen, zeit)
    }
    public var wert: Wert {
        let t = Posteingang.glatt(text)
        return .aus(["id": .text(id), "von": .text(von), "betreff": .text(betreff), "zeit": .text(Zeit.text(zeit)), "ungelesen": .ja(!gelesen),
                     "auszug": .text(String(t.prefix(240))), "text": t.isEmpty ? nil : .text(String(t.prefix(8000)))])
    }
    /// Aus „Gesendet“: In `von` stehen dort die Empfänger.
    public var wertGesendet: Wert {
        let t = Posteingang.glatt(text)
        return .aus(["id": .text(id), "von": .text("Ich"), "an": .text(von), "betreff": .text(betreff), "zeit": .text(Zeit.text(zeit)), "ungelesen": .ja(false),
                     "gesendet": .ja(true), "auszug": .text(String(t.prefix(240))), "text": t.isEmpty ? nil : .text(String(t.prefix(8000)))])
    }
}

/// Liest, was das Skript aus Mail zurückgibt: ein Satz je Mail, Felder und Sätze durch Steuerzeichen getrennt.
public enum Posteingang {
    public static let feld: Character = "\u{1F}", satz: Character = "\u{1E}"

    public static func lies(_ roh: String, jetzt: Date = Date()) -> [Brief] {
        roh.split(separator: satz).enumerated().compactMap { i, z in
            let f = z.split(separator: feld, omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            guard f.count >= 5, !f[0].isEmpty, let s = Double(f[4].replacingOccurrences(of: ",", with: ".")) else { return nil }
            func ohne(_ t: String) -> String { t == "missing value" ? "" : t }
            return Brief(stelle: i + 1, id: f[0], betreff: ohne(f[1]), von: ohne(f[2]), gelesen: f[3] == "true", zeit: jetzt.addingTimeInterval(s))
        }
    }
    /// Die neuesten passenden zuerst.
    public static func waehle(_ l: [Brief], ungelesen: Bool, suche: String?, anzahl: Int) -> [Brief] {
        let w = suche.map(Namenssuche.woerter) ?? []
        let p = l.filter { b in
            if ungelesen && b.gelesen { return false }
            let t = Namenssuche.schlicht(b.von + " " + b.betreff)
            return w.allSatisfy { t.contains($0) }
        }
        return Array(p.sorted { $0.zeit > $1.zeit }.prefix(max(1, min(40, anzahl))))
    }
    static func glatt(_ t: String) -> String {
        t.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n").replacingOccurrences(of: "\u{FFFC}", with: "")
            .replacingOccurrences(of: #"[ \t\x{A0}]+"#, with: " ", options: .regularExpression)
            .replacingOccurrences(of: #" ?\n(?: ?\n)+ ?"#, with: "\n\n", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

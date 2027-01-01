import Foundation

/// Was L.E.O. darf, wenn er am Rechner mit Dateien und Befehlen arbeitet. Jeder einzelne Schritt kommt hier vorbei, bevor er geschieht.
///
/// Frei ist, was nur liest oder sich zurücknehmen lässt. Alles andere wartet auf ein Ja, und manches geht nie: Verwaltungsrechte, Kennwörter und Schlüssel,
/// endgültiges Löschen, alles außerhalb des Benutzerordners. Was sich nicht sicher lesen lässt, gilt als fraglich und nicht als harmlos.
public enum Werkregel {
    public enum Urteil: Equatable, Sendable {
        case frei
        case frage(String)
        case nie(String)
    }
    /// - Parameters:
    ///   - heim: Benutzerordner, Verweise aufgelöst
    ///   - ordner: worin gerade gearbeitet wird
    ///   - streng: „Erst fragen“: Auch Änderungen an Dateien warten auf ein Ja.
    public struct Lage: Sendable {
        public var heim: String, ordner: String, streng: Bool, netz: Bool
        public init(heim: String, ordner: String? = nil, streng: Bool = false, netz: Bool = false) {
            self.heim = (heim as NSString).standardizingPath
            self.ordner = ordner ?? self.heim
            (self.streng, self.netz) = (streng, netz)
        }
    }

    static let drinnen = "Ich arbeite nur in Ihrem Benutzerordner.", geheim = "Dort können Kennwörter oder Schlüssel liegen. Das lese und ändere ich nicht.",
               system = "Diesen Ordner brauchen macOS und Ihre Programme für sich. Den fasse ich nicht an.",
               papierkorb = "Endgültig gelöscht wird nichts. Nimm dafür das Werkzeug papierkorb.", umzug = "Nimm dafür das Werkzeug verschiebe, dann lässt es sich zurücknehmen.",
               zuGross = "Der ganze Benutzerordner ist dafür zu viel, und darin liegt auch Privates. Nenne einen Unterordner."

    // MARK: Pfade

    /// Der wirkliche Ort: Verweise aufgelöst, auch wenn es das Ende des Pfades noch nicht gibt.
    public static func echt(_ pfad: String, _ l: Lage) -> String {
        var p = pfad
        if p == "~" { p = l.heim } else if p.hasPrefix("~/") { p = l.heim + String(p.dropFirst()) } else if !p.hasPrefix("/") { p = l.ordner + "/" + p }
        p = (p as NSString).standardizingPath
        var da = p, rest: [String] = []
        while da != "/", !da.isEmpty, (try? FileManager.default.attributesOfItem(atPath: da)) == nil { rest.insert((da as NSString).lastPathComponent, at: 0); da = (da as NSString).deletingLastPathComponent }
        let fest = URL(fileURLWithPath: da).resolvingSymlinksInPath().path
        return rest.isEmpty ? fest : (fest == "/" ? "" : fest) + "/" + rest.joined(separator: "/")
    }
    /// Warum er dort nicht hin darf. `nil`: darf er.
    public static func verboten(_ pfad: String, _ l: Lage, schreiben: Bool) -> String? {
        if pfad.contains("\0") || pfad.hasPrefix("~") && pfad != "~" && !pfad.hasPrefix("~/") { return drinnen }
        let heim = URL(fileURLWithPath: l.heim).resolvingSymlinksInPath().path, p = echt(pfad, l)
        if p == heim { return schreiben ? drinnen : nil }
        guard p.hasPrefix(heim + "/") else { return drinnen }
        return innen(String(p.dropFirst(heim.count + 1)).split(separator: "/").map(String.init), schreiben: schreiben)
    }
    /// - Parameter teile: Weg ab dem Benutzerordner
    static func innen(_ teile: [String], schreiben: Bool) -> String? {
        guard let erster = teile.first else { return nil }
        if erster == "Library" || erster == "AppData" { return teile.count > 2 && ["Mobile Documents", "CloudStorage"].contains(teile[1]) ? geheimes(Array(teile.dropFirst(2)), schreiben) : system }
        // Verborgenes direkt im Benutzerordner gehört Programmen: Anmeldungen, Schlüssel, Startdateien.
        if erster.hasPrefix(".") { return erster == ".Trash" ? papierkorb : geheim }
        if schreiben, erster == "Applications" { return system }
        return geheimes(teile, schreiben)
    }
    private static func geheimes(_ teile: [String], _ schreiben: Bool) -> String? {
        for t in teile {
            let n = t.precomposedStringWithCanonicalMapping.lowercased()
            if [".ssh", ".gnupg", ".aws", ".azure", ".kube", ".docker", ".password-store"].contains(n) || n.range(of: "passw(?:or|ör)|kennw(?:or|ör)t|keychain|schlüsselbund|1password|bitwarden|keepass", options: .regularExpression) != nil { return geheim }
            if schreiben, n == ".git" { return "Die Verwaltung von Git fasse ich nicht an." }
        }
        return Projekt.geheim(teile.joined(separator: "/")) ? geheim : nil
    }

    // MARK: Werkzeuge

    /// Die eigenen Werkzeuge; sie prüfen ihre Pfade selbst.
    public static let eigene: Set<String> = ["verschiebe", "kopiere", "papierkorb", "ordner_anlegen", "frage_nutzer", "am_bildschirm", "oeffne"]

    public static func pruefe(_ werkzeug: String, _ e: Wert, _ l: Lage) -> Urteil {
        func ort(_ f: String...) -> String? { f.lazy.compactMap { e[$0].wort }.first }
        func lesen(_ p: String) -> Urteil { verboten(p, l, schreiben: false).map(Urteil.nie) ?? .frei }
        switch werkzeug {
        case "Read": return ort("file_path", "notebook_path").map(lesen) ?? .nie("Es fehlt der Pfad.")
        case "Glob":
            let m = e["pattern"].alsText ?? ""
            if m.hasPrefix("/") || m.hasPrefix("~") || m.split(separator: "/").contains("..") { return .nie(drinnen) }
            if m.split(separator: "/").contains(where: { $0.hasPrefix(".") && $0 != "." }), verboten(ort("path") ?? l.ordner, l, schreiben: false) != nil || istHeim(ort("path") ?? l.ordner, l) { return .nie(geheim) }
            return lesen(ort("path") ?? l.ordner)
        case "Grep":
            let p = ort("path") ?? l.ordner
            return istHeim(p, l) ? .nie(zuGross) : lesen(p)
        case "Write", "Edit", "MultiEdit", "NotebookEdit":
            guard let p = ort("file_path", "notebook_path") else { return .nie("Es fehlt der Pfad.") }
            if let n = verboten(p, l, schreiben: true) { return .nie(n) }
            let u = echt(p, l), da = FileManager.default.fileExists(atPath: u)
            return l.streng ? .frage("„\((u as NSString).lastPathComponent)“ in „\(((u as NSString).deletingLastPathComponent as NSString).lastPathComponent)“ \(da ? "ändern" : "anlegen")") : .frei
        case "Bash": return befehl(e["command"].alsText ?? "", l)
        case "PowerShell": return nieBefehl(e["command"].alsText ?? "") ?? .frage(kurz(e["command"].alsText ?? ""))
        case "WebSearch": return l.netz ? .frei : .nie("Ins Netz geht dieser Auftrag nicht.")
        default:
            let n = werkzeug.hasPrefix("mcp__ion__") ? String(werkzeug.dropFirst(10)) : werkzeug
            return eigene.contains(n) ? .frei : .nie("Dieses Werkzeug gibt es hier nicht.")
        }
    }
    private static func istHeim(_ p: String, _ l: Lage) -> Bool {
        let heim = URL(fileURLWithPath: l.heim).resolvingSymlinksInPath().path, u = echt(p, l)
        return u == heim || heim.hasPrefix(u == "/" ? "/" : u + "/")
    }
    static func kurz(_ t: String) -> String { let z = t.trimmingCharacters(in: .whitespacesAndNewlines); return z.count > 400 ? z.prefix(399) + "…" : z }

    // MARK: Befehle

    /// Diese Programme lesen nur. Alles andere ist fraglich.
    private static let liest: Set<String> = ["ls", "pwd", "cat", "head", "tail", "wc", "file", "stat", "du", "df", "find", "grep", "egrep", "fgrep", "rg", "sort", "uniq", "cut", "tr", "diff", "cmp", "basename", "dirname", "date", "which", "echo", "printf", "mdls", "mdfind", "sw_vers", "uname", "whoami", "md5", "shasum", "cd", "true", "mkdir", "open"]
    private static let nieProgramm = "sudo|su|doas|pkexec|runas|security|tccutil|csrutil|spctl|dscl|passwd|chpasswd|visudo|mkfs\\S*|newfs\\S*|dd|fdisk|diskutil|launchctl|crontab|nvram|systemsetup|shutdown|reboot|halt|fdesetup|profiles|reg|schtasks|bcdedit|vssadmin|cipher|net|netsh|sc|icacls|takeown|diskpart|format|Set-ExecutionPolicy|New-LocalUser|Start-BitsTransfer"
    private static let loescht = "rm|rmdir|unlink|shred|srm|del|erase|rd|Remove-Item|ri|Clear-RecycleBin"
    /// Hier beginnt in einer Befehlszeile ein Programm.
    private static let anfang = "(?:^|[;&|(\\n`{]|\\$\\(|\\b(?:then|do|else|exec|xargs|env|command|nohup|time|builtin|eval)\\s)\\s*(?:\\w+=\\S*\\s+)*[\"'\\\\]?(?:[\\w./~-]*/)?"

    /// Auch in einer Zeile, die er nicht zerlegen kann, erkennt er, was nie geht.
    static func nieBefehl(_ t: String) -> Urteil? {
        func hat(_ m: String) -> Bool { t.range(of: m, options: [.regularExpression, .caseInsensitive]) != nil }
        if hat(anfang + "(?:\(loescht))(?=[\\s;&|\"')]|$)") || hat("\\s-(?:delete|exec(?:dir)?\\s+\\S*rm)\\b") { return .nie(papierkorb) }
        if hat(anfang + "(?:\(nieProgramm))(?:\\.exe)?(?=[\\s;&|\"')]|$)") { return .nie("Das greift in das System ein. Das mache ich nicht.") }
        if hat("(?:curl|wget|iwr|Invoke-WebRequest|base64)\\b[^\\n]*\\|\\s*(?:\\S*/)?(?:ba|z|k|da|fi)?sh\\b") || hat("(?:curl|wget|iwr|base64)\\b[^\\n]*\\|\\s*(?:python\\S*|node|perl|ruby|osascript|iex|Invoke-Expression)\\b") || hat("(?:ba|z)?sh\\s+(?:-c\\s+)?[\"']?(?:<\\(|\\$\\()\\s*(?:curl|wget)") { return .nie("Fremdes aus dem Netz führe ich nicht ungesehen aus.") }
        if hat("(?:^|[\\s\"'=/~])(?:\\.ssh|\\.gnupg|\\.aws|\\.netrc|\\.git-credentials|\\.claude(?:\\.json)?|\\.config/gcloud|Library/(?:Keychains|Cookies|Application Support|LaunchAgents|Preferences)|AppData)(?:[/\\\\\\s\"']|$)") || hat("\\bid_(?:rsa|ed25519|ecdsa|dsa)\\b") { return .nie(geheim) }
        if hat(">\\s*/dev/(?:r?disk|sd|nvme)") || hat(":\\(\\)\\s*\\{") { return .nie("Das richtet Schaden an. Das mache ich nicht.") }
        return nil
    }

    public static func befehl(_ zeile: String, _ l: Lage) -> Urteil {
        let t = zeile.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return .nie("Es fehlt der Befehl.") }
        if let n = nieBefehl(t) { return n }
        guard let stuecke = zerlege(t) else { return .frage(kurz(t)) }
        var hier = l
        for s in stuecke {
            guard let roh = s.first else { continue }
            let p = (roh.text as NSString).lastPathComponent, rest = Array(s.dropFirst()), schalter = rest.filter { $0.text.hasPrefix("-") && $0.text.count > 1 }.map(\.text)
            if p == "mv" { return .nie(umzug) }
            guard liest.contains(p), !roh.text.contains("/") || roh.text.hasPrefix("/bin/") || roh.text.hasPrefix("/usr/bin/") else { return .frage(kurz(t)) }
            if p == "find", schalter.contains(where: { $0.range(of: "^-(?:exec|ok|delete|fprint|fls)", options: .regularExpression) != nil }) { return .frage(kurz(t)) }
            if p == "tail", schalter.contains(where: { !$0.hasPrefix("--") && ($0.contains("f") || $0.contains("F")) || $0.hasPrefix("--follow") }) { return .frage(kurz(t)) }
            if p == "sort", schalter.contains(where: { $0.hasPrefix("-o") || $0.hasPrefix("--output") || $0.hasPrefix("--compress") }) { return .frage(kurz(t)) }
            if p == "open", rest.count != 1 || rest[0].text.contains("://") || Dateifrage.fuehrtAus(rest[0].text) { return .frage(kurz(t)) }
            if p == "echo" || p == "printf" || p == "tr" || p == "date" || p == "which" || p == "true" { continue }
            var wege = rest.filter { !$0.text.hasPrefix("-") }
            let sucht = ["grep", "egrep", "fgrep", "rg"].contains(p)
            if sucht {
                if schalter.contains(where: { $0.hasPrefix("-f") || $0.hasPrefix("--file") || $0.hasPrefix("--pre") }) { return .frage(kurz(t)) }
                if !schalter.contains(where: { $0.hasPrefix("-e") || $0.hasPrefix("--regexp") }), !wege.isEmpty { wege.removeFirst() }
                let tief = p == "rg" || schalter.contains { $0.hasPrefix("--recursive") || !$0.hasPrefix("--") && ($0.contains("r") || $0.contains("R")) }
                // Nur das eigene Suchwerkzeug lässt Dateien mit Schlüsseln aus.
                if tief { return .nie("Nimm dafür das Werkzeug Grep.") }
            }
            for s in schalter { if let i = s.firstIndex(of: "="), s.hasPrefix("--") { wege.append((String(s[s.index(after: i)...]), false)) } }
            for w in wege {
                if w.muster, w.text.contains("/"), let i = w.text.firstIndex(where: { "*?[".contains($0) }) {
                    let bis = w.text[..<i].lastIndex(of: "/").map { String(w.text[...$0]) } ?? "."
                    if istHeim(bis, hier) { return w.text[..<i].split(separator: "/").last?.hasPrefix(".") == true || w.text.hasPrefix("L") ? .nie(geheim) : .frage(kurz(t)) }
                }
                if let n = verboten(w.text, hier, schreiben: p == "mkdir") { return .nie(n) }
                // Ein Muster könnte eine Datei mit Schlüsseln treffen.
                if w.muster, !["ls", "find", "stat", "du", "file"].contains(p), let l = try? FileManager.default.contentsOfDirectory(atPath: (echt(w.text, hier) as NSString).deletingLastPathComponent), l.contains(where: Projekt.geheim) { return .frage(kurz(t)) }
            }
            if p == "cd" { hier.ordner = wege.first.map { echt($0.text, hier) } ?? hier.heim }
        }
        return .frei
    }

    typealias Wort = (text: String, muster: Bool)
    /// Zerlegt eine einfache Befehlszeile. `nil`, wenn mehr darin steckt: Ersetzungen, Umleitungen in Dateien, Klammern, Hintergrund.
    static func zerlege(_ t: String) -> [[Wort]]? {
        var alle: [[Wort]] = [[]], w = "", da = false, muster = false, i = t.startIndex
        func fertig() { if da { alle[alle.count - 1].append((w, muster)) }; (w, da, muster) = ("", false, false) }
        func neu() { fertig(); if alle.last?.isEmpty == false { alle.append([]) } }
        while i < t.endIndex {
            let c = t[i], n = t.index(after: i)
            switch c {
            case "'":
                guard let e = t[n...].firstIndex(of: "'") else { return nil }
                w += t[n..<e]; da = true; i = t.index(after: e); continue
            case "\"":
                var k = n
                while k < t.endIndex, t[k] != "\"" {
                    if t[k] == "$" || t[k] == "`" { return nil }
                    if t[k] == "\\" { k = t.index(after: k); guard k < t.endIndex else { return nil } }
                    w.append(t[k]); k = t.index(after: k)
                }
                guard k < t.endIndex else { return nil }
                da = true; i = t.index(after: k); continue
            case "\\":
                guard n < t.endIndex, t[n] != "\n" else { return nil }
                w.append(t[n]); da = true; i = t.index(after: n); continue
            case " ", "\t": fertig()
            case "\n", ";": neu()
            case "|": neu(); if n < t.endIndex, t[n] == "|" { i = t.index(after: n); continue }; if n < t.endIndex, t[n] == "&" { return nil }
            case "&":
                guard n < t.endIndex, t[n] == "&" else { return nil }
                neu(); i = t.index(after: n); continue
            case ">":
                // Nur ins Leere oder zusammen mit der normalen Ausgabe.
                let rest = t[n...]
                guard let ziel = ["/dev/null", " /dev/null", "&1", "&2"].first(where: { rest.hasPrefix($0) }) else { return nil }
                if w == "1" || w == "2" { (w, da) = ("", false) }
                fertig()
                i = t.index(n, offsetBy: ziel.count); continue
            case "$", "`", "(", ")", "{", "}", "<", "#", "!": return nil
            case "*", "?", "[": muster = true; w.append(c); da = true
            default: w.append(c); da = true
            }
            i = n
        }
        fertig()
        return alle.filter { !$0.isEmpty }
    }
}

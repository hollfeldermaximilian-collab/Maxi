import AppKit
import LeoGeraet
import LeoKern

/// Mail auf dem Mac: lesen, entwerfen, senden, archivieren. Gesendet heißt, die Mail liegt wirklich unter „Gesendet“,
/// abgelegt, sie liegt unter „Entwürfe“, und archiviert, sie liegt nicht mehr im Eingang.
@MainActor
final class Postdienst {
    static let mail = "com.apple.mail", outlook = "com.microsoft.Outlook"

    init(_ h: Huelle) {
        h.biete("mail.lesen") { a in
            .liste(try await Self.briefe(a, kopf: Self.eingang, texte: Self.inhalte).map(\.wert))
        }
        // Der Ordner „Gesendet“: Wo sonst der Absender steht, stehen hier die Empfänger.
        h.biete("mail.gesendet") { a in
            .liste(try await Self.briefe(a, kopf: Self.ausgang, texte: Self.inhalteGesendet).map(\.wertGesendet))
        }
        h.biete("mail.entwurf") { a in
            let (an, betreff, text) = (try a.feld("an") == nil ? "" : Self.adresse(a), a.feld("betreff") ?? "", try a.pflicht("text", "der Text"))
            let vorher = await Self.zahlEntwuerfe(betreff)
            guard try await Skript.lauf(Self.entwurf, [an, betreff, text], fuer: "Mail", frist: 30) != "KEIN" else { throw LeoFehler.nichtDa("In Mail ist noch kein Konto eingerichtet.") }
            // Gegenprobe: Es muss danach ein Entwurf mehr mit diesem Betreff da sein.
            for _ in 0..<6 {
                try await Task.sleep(for: .seconds(1))
                if let v = vorher, let n = await Self.zahlEntwuerfe(betreff), n > v { return ["stand": "abgelegt"] }
            }
            return ["stand": "uebergeben"]
        }
        h.biete("mail.archivieren") { a in
            let id = try a.pflicht("id", "die Mail")
            guard !id.isEmpty, id.allSatisfy(\.isNumber) else { throw LeoFehler.fehler("Diese Mail kenne ich nicht.") }
            switch try await Skript.lauf(Self.archivieren, [id], fuer: "Mail", frist: 30) {
            case "WEG": throw LeoFehler.nichtDa("Die Mail liegt nicht mehr im Eingang.")
            case "KEINARCHIV": throw LeoFehler.nichtDa("In diesem Mailkonto finde ich keinen Archivordner.")
            default: break
            }
            for _ in 0..<6 {
                try await Task.sleep(for: .seconds(0.7))
                if (try? await Skript.lauf(Self.imEingang, [id], fuer: "Mail", frist: 12)) == "0" { return ["stand": "archiviert"] }
            }
            return ["stand": "uebergeben"]
        }
        h.biete("mail.senden") { a in
            let (an, betreff, text) = (try Self.adresse(a), a.feld("betreff") ?? "", try a.pflicht("text", "der Text"))
            let r = try await Skript.lauf(Self.senden, [an, betreff, text], fuer: "Mail", frist: 60)
            guard r != "KEIN" else { throw LeoFehler.nichtDa("In Mail ist noch kein Konto eingerichtet.") }
            guard r != "NEIN" else { throw LeoFehler.fehler("Mail hat das Senden abgelehnt.") }
            // Gegenprobe: Erst was dort liegt, ist hinausgegangen.
            for _ in 0..<8 {
                try await Task.sleep(for: .seconds(1.5))
                if (try? await Skript.lauf(Self.gesendet, [an, betreff], fuer: "Mail", frist: 12)) == "ja" { return ["stand": "gesendet"] }
            }
            return ["stand": "uebergeben"]
        }
        // Nur Namen und Größen, für den Satz beim Vorlesen. Die Mail wird dafür nicht geladen.
        h.biete("mail.anhaenge") { a in
            let roh = try await Skript.lauf(Self.anhaenge, [try Self.kennung(a)], fuer: "Mail", frist: 20)
            if roh == "WEG" { throw LeoFehler.nichtDa("Diese Mail liegt nicht mehr dort.") }
            return .liste(roh.split(separator: Posteingang.satz).enumerated().map { i, s -> Wert in
                let f = s.split(separator: Posteingang.feld, maxSplits: 1).map(String.init)
                return ["nr": .zahl(Double(i + 1)), "name": .text(Anhang.name(f.first, i + 1)), "groesse": .zahl(f.count == 2 ? Double(f[1]) ?? 0 : 0)]
            })
        }
        h.biete("mail.anhang") { a in
            let roh = try await Skript.lauf(Self.quelle, [try Self.kennung(a), String(Anhang.hoechstens * 3 / 2)], fuer: "Mail", frist: 120)
            if roh == "WEG" { throw LeoFehler.nichtDa("Diese Mail liegt nicht mehr dort.") }
            if roh == "GROSS" { throw LeoFehler.fehler("Diese Mail ist zu groß. Bis 25 MB hole ich Anhänge.") }
            let nr = a["nr"].alsGanz ?? 1, name = a.feld("name")
            let l = await Task.detached { Rohmail.anhaenge(roh) }.value
            // Mail zählt manchmal anders. Deshalb gilt zuerst der Name, dann die Stelle.
            let gleiche = l.filter { $0.name == name }
            guard let x = gleiche.count == 1 ? gleiche[0] : gleiche.first(where: { $0.nr == nr }) ?? gleiche.first ?? (name == nil ? l.first { $0.nr == nr } : nil), let d = x.daten, !d.isEmpty else { throw LeoFehler.nichtDa("Diesen Anhang finde ich nicht.") }
            guard d.count <= Anhang.hoechstens else { throw LeoFehler.fehler("Dieser Anhang ist zu groß. Bis 25 MB hole ich sie.") }
            guard let tun = a.feld("tun") else { return ["name": .text(x.name), "groesse": .zahl(Double(d.count)), "daten": .text(d.base64EncodedString())] }
            guard !Dateifrage.fuehrtAus(x.name) else { throw LeoFehler.nichtErlaubt("„\(x.name)“ ist ein Programm oder kann eines starten. So etwas sichere und öffne ich nicht aus einer Mail.") }
            switch tun {
            case "sichern": try await Dialoge.sichere(x.name, d, fremd: true)
            case "oeffnen":
                guard Anhang.oeffenbar(x.name) else { throw LeoFehler.nichtErlaubt("„\(x.name)“ öffne ich nicht direkt aus einer Mail. Sichern kann ich sie Ihnen.") }
                try Self.oeffne(x.name, d)
            default: throw LeoFehler.fehler("Das kann ich mit einem Anhang nicht tun.")
            }
            return ["name": .text(x.name)]
        }
    }

    private static func kennung(_ a: Wert) throws -> String {
        let id = try a.pflicht("id", "die Mail")
        guard !id.isEmpty, id.allSatisfy(\.isNumber) else { throw LeoFehler.fehler("Diese Mail kenne ich nicht.") }
        return id
    }
    /// Zum Ansehen genügt eine Kopie. Die vom letzten Mal räumt L.E.O. dabei weg.
    private static func oeffne(_ name: String, _ d: Data) throws {
        let o = FileManager.default.temporaryDirectory.appending(path: "Anhänge")
        try? FileManager.default.removeItem(at: o)
        let hier = o.appending(path: UUID().uuidString.prefix(8))
        try FileManager.default.createDirectory(at: hier, withIntermediateDirectories: true)
        let u = hier.appending(path: name)
        try d.write(to: u)
        Dialoge.vonFremden(u)
        guard NSWorkspace.shared.open(u) else { throw LeoFehler.nichtDa("Dafür ist kein passendes Programm da.") }
    }

    private static func zahlEntwuerfe(_ betreff: String) async -> Int? {
        guard let r = try? await Skript.lauf(entwuerfe, [betreff], fuer: "Mail", frist: 12) else { return nil }
        return Int(r.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    /// Kopfzeilen holen, die passenden wählen, dann nur deren Text.
    private static func briefe(_ a: Wert, kopf: String, texte skript: String) async throws -> [Brief] {
        let suche = a.feld("suche"), viele = suche == nil ? 60 : 300
        let roh = try await Skript.lauf(kopf, [String(viele)], fuer: "Mail", frist: 40)
        if roh == "KEIN" { throw LeoFehler.nichtDa("In Mail ist noch kein Konto eingerichtet.") }
        var l = Posteingang.waehle(Posteingang.lies(roh), ungelesen: a["ungelesen"].alsJa ?? false, suche: suche, anzahl: a["anzahl"].alsGanz ?? 10)
        let texte = l.isEmpty ? "" : (try? await Skript.lauf(skript, l.map { "\($0.stelle)|\($0.id)" }, fuer: "Mail", frist: 30)) ?? ""
        for s in texte.split(separator: Posteingang.satz) {
            let f = s.split(separator: Posteingang.feld, maxSplits: 1).map(String.init)
            if f.count == 2, let i = l.firstIndex(where: { $0.id == f[0] }) { l[i].text = f[1] }
        }
        return l
    }

    private static func adresse(_ a: Wert) throws -> String {
        let t = try a.pflicht("an", "die Adresse")
        guard t.range(of: #"^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$"#, options: .regularExpression) != nil else { throw LeoFehler.fehler("Das ist keine Mailadresse.") }
        return t
    }

    static let skripte = [("Eingang", mail, eingang), ("Inhalte", mail, inhalte), ("Senden", mail, senden), ("Gesendet", mail, gesendet),
                          ("Ausgang", mail, ausgang), ("Inhalte gesendet", mail, inhalteGesendet), ("Entwurf", mail, entwurf), ("Entwürfe", mail, entwuerfe),
                          ("Archivieren", mail, archivieren), ("Im Eingang", mail, imEingang), ("Anhänge", mail, anhaenge), ("Quelle", mail, quelle)]

    /// Kopfzeilen der neuesten Mails in einem Zug; einzeln gefragt dauerte es Sekunden.
    static let eingang = """
    on run argv
        set n to (item 1 of argv) as integer
        set jetzt to current date
        set f to character id 31
        set aus to {}
        tell application "Mail"
            if (count of accounts) is 0 then return "KEIN"
            set g to count of messages of inbox
            if g < n then set n to g
            if n is 0 then return ""
            set {a, b, c, d, e} to {id, subject, sender, read status, date received} of (messages 1 thru n of inbox)
        end tell
        repeat with i from 1 to n
            set s to (((item i of e) - jetzt) as integer) as text
            set end of aus to ((item i of a) as text) & f & (item i of b) & f & (item i of c) & f & ((item i of d) as text) & f & s
        end repeat
        set AppleScript's text item delimiters to character id 30
        return aus as text
    end run
    """
    /// Dasselbe für „Gesendet“, mit den Empfängern statt des Absenders.
    static let ausgang = """
    on run argv
        set n to (item 1 of argv) as integer
        set jetzt to current date
        set f to character id 31
        set aus to {}
        set c to {}
        tell application "Mail"
            if (count of accounts) is 0 then return "KEIN"
            set g to count of messages of sent mailbox
            if g < n then set n to g
            if n is 0 then return ""
            set {a, b, e} to {id, subject, date sent} of (messages 1 thru n of sent mailbox)
            repeat with i from 1 to n
                set z to ""
                try
                    repeat with r in to recipients of message i of sent mailbox
                        set w to address of r
                        try
                            if name of r is not missing value then set w to (name of r) & " <" & w & ">"
                        end try
                        if z is not "" then set z to z & ", "
                        set z to z & w
                    end repeat
                end try
                set end of c to z
            end repeat
        end tell
        repeat with i from 1 to n
            set s to (((item i of e) - jetzt) as integer) as text
            set end of aus to ((item i of a) as text) & f & (item i of b) & f & (item i of c) & f & "true" & f & s
        end repeat
        set AppleScript's text item delimiters to character id 30
        return aus as text
    end run
    """
    static let inhalte = texte("inbox"), inhalteGesendet = texte("sent mailbox")
    /// Text der ausgewählten Mails. Ist inzwischen Post gekommen, stimmt die Stelle nicht mehr; dann bleibt der Text leer.
    private static func texte(_ fach: String) -> String { """
    on run argv
        set aus to {}
        repeat with w in argv
            set AppleScript's text item delimiters to "|"
            set {s, k} to text items of (w as text)
            tell application "Mail"
                try
                    set m to message (s as integer) of \(fach)
                    if ((id of m) as text) is k then
                        set t to content of m
                        if (length of t) > 9000 then set t to text 1 thru 9000 of t
                        set end of aus to k & (character id 31) & t
                    end if
                end try
            end tell
        end repeat
        set AppleScript's text item delimiters to character id 30
        return aus as text
    end run
    """ }
    static let entwurf = """
    on run argv
        set {an, betreff, inhalt} to argv
        tell application "Mail"
            if (count of accounts) is 0 then return "KEIN"
            set m to make new outgoing message with properties {subject:betreff, content:inhalt, visible:false}
            if an is not "" then
                tell m to make new to recipient at end of to recipients with properties {address:an}
            end if
            save m
        end tell
        return "JA"
    end run
    """
    static let entwuerfe = """
    on run argv
        tell application "Mail" to return (count of (messages of drafts mailbox whose subject is (item 1 of argv))) as text
    end run
    """
    /// Einen Befehl zum Archivieren hat Mail nicht: Die Mail wandert in den Archivordner ihres Kontos, bei Gmail heißt er „Alle Nachrichten“.
    /// Sucht die Mail erst im Eingang, dann unter „Gesendet“.
    private static let suche = """
            set l to (messages of inbox whose id is k)
            if (count of l) is 0 then set l to (messages of sent mailbox whose id is k)
            if (count of l) is 0 then return "WEG"
            set m to item 1 of l
    """
    static let anhaenge = """
    on run argv
        set k to (item 1 of argv) as integer
        set aus to {}
        tell application "Mail"
    \(suche)
            repeat with a in mail attachments of m
                set g to 0
                try
                    set g to file size of a
                end try
                set end of aus to (name of a) & (character id 31) & (g as text)
            end repeat
        end tell
        set AppleScript's text item delimiters to character id 30
        return aus as text
    end run
    """
    static let quelle = """
    on run argv
        set k to (item 1 of argv) as integer
        set h to (item 2 of argv) as integer
        tell application "Mail"
    \(suche)
            if (message size of m) > h then return "GROSS"
            return source of m
        end tell
    end run
    """
    static let archivieren = """
    on run argv
        set k to (item 1 of argv) as integer
        tell application "Mail"
            set l to (messages of inbox whose id is k)
            if (count of l) is 0 then return "WEG"
            set m to item 1 of l
            set ko to account of mailbox of m
            set z to missing value
            repeat with n in {"Archive", "Archiv", "Archives", "[Gmail]/All Mail", "[Gmail]/Alle Nachrichten", "[Google Mail]/All Mail", "[Google Mail]/Alle Nachrichten", "All Mail", "Alle Nachrichten"}
                try
                    set z to mailbox (n as text) of ko
                    get name of z
                    exit repeat
                on error
                    set z to missing value
                end try
            end repeat
            if z is missing value then return "KEINARCHIV"
            move m to z
        end tell
        return "JA"
    end run
    """
    static let imEingang = """
    on run argv
        set k to (item 1 of argv) as integer
        tell application "Mail" to return (count of (messages of inbox whose id is k)) as text
    end run
    """
    static let senden = """
    on run argv
        set {an, betreff, inhalt} to argv
        tell application "Mail"
            if (count of accounts) is 0 then return "KEIN"
            set m to make new outgoing message with properties {subject:betreff, content:inhalt, visible:false}
            tell m to make new to recipient at end of to recipients with properties {address:an}
            if (send m) then return "JA"
            return "NEIN"
        end tell
    end run
    """
    static let gesendet = """
    on run argv
        set {an, betreff} to argv
        set ab to (current date) - 180
        tell application "Mail"
            set g to count of messages of sent mailbox
            if g > 8 then set g to 8
            repeat with i from 1 to g
                set m to message i of sent mailbox
                if (date sent of m) > ab and (subject of m) is betreff then
                    repeat with r in to recipients of m
                        if (address of r) is an then return "ja"
                    end repeat
                end if
            end repeat
        end tell
        return "nein"
    end run
    """
}

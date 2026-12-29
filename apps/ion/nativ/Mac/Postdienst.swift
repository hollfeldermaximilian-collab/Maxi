import AppKit
import IonGeraet
import IonKern

/// Mail auf dem Mac: lesen, entwerfen, senden. Gesendet heißt, die Mail liegt wirklich unter „Gesendet“.
@MainActor
final class Postdienst {
    static let mail = "com.apple.mail", outlook = "com.microsoft.Outlook"

    init(_ h: Huelle) {
        h.biete("mail.lesen") { a in
            let suche = a.feld("suche"), viele = suche == nil ? 60 : 300
            let roh = try await Skript.lauf(Self.eingang, [String(viele)], fuer: "Mail", frist: 40)
            if roh == "KEIN" { throw IonFehler.nichtDa("In Mail ist noch kein Konto eingerichtet.") }
            var l = Posteingang.waehle(Posteingang.lies(roh), ungelesen: a["ungelesen"].alsJa ?? false, suche: suche, anzahl: a["anzahl"].alsGanz ?? 10)
            let texte = l.isEmpty ? "" : (try? await Skript.lauf(Self.inhalte, l.map { "\($0.stelle)|\($0.id)" }, fuer: "Mail", frist: 30)) ?? ""
            for s in texte.split(separator: Posteingang.satz) {
                let f = s.split(separator: Posteingang.feld, maxSplits: 1).map(String.init)
                if f.count == 2, let i = l.firstIndex(where: { $0.id == f[0] }) { l[i].text = f[1] }
            }
            return .liste(l.map(\.wert))
        }
        h.biete("mail.senden") { a in
            let (an, betreff, text) = (try Self.adresse(a), a.feld("betreff") ?? "", try a.pflicht("text", "der Text"))
            let r = try await Skript.lauf(Self.senden, [an, betreff, text], fuer: "Mail", frist: 60)
            guard r != "KEIN" else { throw IonFehler.nichtDa("In Mail ist noch kein Konto eingerichtet.") }
            guard r != "NEIN" else { throw IonFehler.fehler("Mail hat das Senden abgelehnt.") }
            // Gegenprobe: Erst was dort liegt, ist hinausgegangen.
            for _ in 0..<8 {
                try await Task.sleep(for: .seconds(1.5))
                if (try? await Skript.lauf(Self.gesendet, [an, betreff], fuer: "Mail", frist: 12)) == "ja" { return ["stand": "gesendet"] }
            }
            return ["stand": "uebergeben"]
        }
        h.biete("mail.entwurf") { a in
            let (an, betreff, text) = (a.feld("an") ?? "", a.feld("betreff") ?? "", a.feld("text") ?? "")
            // Der Entwurf geht in das Programm, das auf diesem Mac für Mail zuständig ist. Dort drückt der Nutzer selbst auf Senden.
            var c = URLComponents()
            c.scheme = "mailto"
            c.path = an
            let ziel = (c.string ?? "mailto:") + "?subject=\(Adressen.kodiert(betreff))&body=\(Adressen.kodiert(text.replacingOccurrences(of: "\n", with: "\r\n")))"
            guard let u = URL(string: ziel), NSWorkspace.shared.open(u) else { throw IonFehler.nichtDa("Auf diesem Mac ist kein Mailprogramm eingerichtet.") }
            return ["stand": "tippen"]
        }
    }

    private static func adresse(_ a: Wert) throws -> String {
        let t = try a.pflicht("an", "die Adresse")
        guard t.range(of: #"^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$"#, options: .regularExpression) != nil else { throw IonFehler.fehler("Das ist keine Mailadresse.") }
        return t
    }

    static let skripte = [("Eingang", mail, eingang), ("Inhalte", mail, inhalte), ("Senden", mail, senden), ("Gesendet", mail, gesendet)]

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
    /// Text der ausgewählten Mails. Ist inzwischen Post gekommen, stimmt die Stelle nicht mehr; dann bleibt der Text leer.
    static let inhalte = """
    on run argv
        set aus to {}
        repeat with w in argv
            set AppleScript's text item delimiters to "|"
            set {s, k} to text items of (w as text)
            tell application "Mail"
                try
                    set m to message (s as integer) of inbox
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

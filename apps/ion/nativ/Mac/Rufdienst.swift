import AppKit
import IonGeraet
import IonKern

/// Anrufe und Nachrichten vom Mac aus, nur auf Befehl. Den letzten Klick macht Ion nur mit erlaubter Bedienungshilfe,
/// und „gesendet“ sagt er nur, wenn er es nachgesehen hat.
@MainActor
final class Rufdienst {
    private static let whatsapp = "net.whatsapp.WhatsApp", nachrichten = "com.apple.MobileSMS"

    init(_ h: Huelle, _ f: Freigaben) {
        h.biete("telefon.anrufen") { a in try await Self.rufe(a) }
        h.biete("nachricht.senden") { a in try await Self.sende(a) }
        f.nimm("bedienung", stand: { Bedienung.erlaubt ? "erlaubt" : Merker.ja("gefragt.bedienung") ? "abgelehnt" : "offen" }, frage: {
            Merker.setze("gefragt.bedienung", true)
            Bedienung.frage()
            return Bedienung.erlaubt ? "erlaubt" : "offen"
        })
    }

    // MARK: Anrufen

    private static func rufe(_ a: Wert) async throws -> Wert {
        let roh = try a.pflicht("nummer", "die Nummer"), weg = a.feld("weg") ?? "telefon"
        if weg == "whatsapp" {
            // Einen Anruf kann WhatsApp von außen nicht beginnen, nur das Gespräch öffnen.
            try oeffneWhatsapp(try Adressen.nummer(roh), "")
            return ["stand": "tippen"]
        }
        let u: URL
        var notruf = false
        if weg == "facetime" {
            u = try Adressen.facetime(roh.contains("@") ? roh : try Adressen.nummer(roh).waehlbar, bild: a["bild"].alsJa ?? true)
        } else {
            let n = try Adressen.nummer(roh)
            notruf = n.art == .notruf
            u = Adressen.telefon(n)
        }
        guard NSWorkspace.shared.open(u) else { throw IonFehler.nichtDa("Dieser Mac kann nicht telefonieren. Dafür muss Ihr iPhone Anrufe auf anderen Geräten erlauben.") }
        // Einen Notruf bestätigt immer der Mensch.
        guard Bedienung.erlaubt, !notruf else { return ["stand": "tippen"] }
        return ["stand": .text(await bestaetige() ? "laeuft" : "tippen")]
    }

    /// Das System fragt vor jedem Anruf nach. Ion drückt dort auf „Anrufen“ und prüft, ob danach ein Gespräch zum Auflegen da ist.
    private static func bestaetige() async -> Bool {
        let wer = ["com.apple.FaceTime", "com.apple.mobilephone", "com.apple.FaceTime.FTConversationService", "com.apple.notificationcenterui", "com.apple.UserNotificationCenter"]
        func knopf(_ namen: Set<String>) -> AXUIElement? {
            for k in wer {
                for p in NSRunningApplication.runningApplications(withBundleIdentifier: k) {
                    if let e = Bedienung.finde(Bedienung.programm(p.processIdentifier), { e in
                        Bedienung.text(e, kAXRoleAttribute) == kAXButtonRole && (namen.contains(Bedienung.text(e, kAXTitleAttribute).lowercased()) || namen.contains(Bedienung.text(e, kAXDescriptionAttribute).lowercased()))
                    }) { return e }
                }
            }
            return nil
        }
        for _ in 0..<12 {
            try? await Task.sleep(for: .milliseconds(400))
            if let k = knopf(["anrufen", "call"]) {
                guard Bedienung.druecke(k) else { return false }
                for _ in 0..<10 {
                    try? await Task.sleep(for: .milliseconds(500))
                    if knopf(["auflegen", "beenden", "anruf beenden", "end", "end call", "hang up"]) != nil { return true }
                }
                return false
            }
        }
        return false
    }

    static let skripte = [("Nachrichten", nachrichten, anGespraech)]

    // MARK: Schreiben

    private static func sende(_ a: Wert) async throws -> Wert {
        let n = try Adressen.nummer(try a.pflicht("nummer", "die Nummer")), text = try a.pflicht("text", "der Text")
        guard n.art == .normal else { throw IonFehler.nichtErlaubt("An diese Nummer schreibe ich nicht.") }
        if a.feld("weg") == "whatsapp" {
            try oeffneWhatsapp(n, text)
            return ["stand": .text(await schickeAb(whatsapp, text))]
        }
        let seit = Date()
        let r = try await Skript.lauf(anGespraech, [n.waehlbar, text], fuer: "Nachrichten", frist: 30)
        if r == "ja" {
            for _ in 0..<6 {
                try await Task.sleep(for: .seconds(1))
                switch await verzeichnis(n.ziffern, seit) {
                case "1|0": return ["stand": "gesendet"]
                case let s? where !s.isEmpty && !s.hasSuffix("|0"): throw IonFehler.fehler("Nachrichten konnte sie nicht zustellen.")
                case nil: return ["stand": "uebergeben"]
                default: break
                }
            }
            return ["stand": "uebergeben"]
        }
        // Noch nie geschrieben: Ob iMessage oder SMS, findet nur Nachrichten selbst heraus.
        guard let u = URL(string: "sms:\(n.waehlbar)&body=\(Adressen.kodiert(text))"), NSWorkspace.shared.open(u) else { throw IonFehler.nichtDa("Nachrichten ist auf diesem Mac nicht eingerichtet.") }
        return ["stand": .text(await schickeAb(nachrichten, text))]
    }

    private static func oeffneWhatsapp(_ n: Rufnummer, _ text: String) throws {
        let u = try Adressen.whatsapp(n, text)
        guard Skript.da(whatsapp), NSWorkspace.shared.open(u) else { throw IonFehler.nichtDa("WhatsApp ist auf diesem Mac nicht installiert.") }
    }

    /// Drückt die Eingabetaste erst, wenn der eigene Text wirklich im Eingabefeld steht, und sieht nach, ob er danach im Verlauf steht.
    private static func schickeAb(_ kennung: String, _ text: String) async -> String {
        guard Bedienung.erlaubt else { return "tippen" }
        func schlicht(_ t: String) -> String { String(t.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }) }
        let soll = schlicht(text)
        guard soll.count > 1 else { return "tippen" }
        func feld() -> (pid_t, String)? {
            guard let p = NSRunningApplication.runningApplications(withBundleIdentifier: kennung).first, let e = Bedienung.teil(Bedienung.programm(p.processIdentifier), kAXFocusedUIElementAttribute) else { return nil }
            return (p.processIdentifier, schlicht(Bedienung.text(e, kAXValueAttribute)))
        }
        for _ in 0..<20 {
            try? await Task.sleep(for: .milliseconds(450))
            guard let (pid, drin) = feld(), drin == soll else { continue }
            Bedienung.eingabetaste(pid)
            for _ in 0..<8 {
                try? await Task.sleep(for: .milliseconds(400))
                guard let (_, rest) = feld(), rest != soll else { continue }
                let steht = Bedienung.finde(Bedienung.programm(pid)) { e in
                    [kAXValueAttribute, kAXDescriptionAttribute, kAXTitleAttribute].contains { schlicht(Bedienung.text(e, $0)).contains(soll) }
                }
                return steht != nil ? "gesendet" : "uebergeben"
            }
            return "tippen"
        }
        return "tippen"
    }

    /// Schreibt in ein Gespräch, das es schon gibt. Dort steht fest, ob iMessage oder SMS.
    static let anGespraech = """
    on run argv
        set {k, inhalt} to argv
        tell application "Messages"
            try
                set ziel to first chat whose id ends with (";-;" & k)
            on error
                return "neu"
            end try
            send inhalt to ziel
        end tell
        return "ja"
    end run
    """

    /// Verlauf von Nachrichten, nur mit Festplattenvollzugriff lesbar; danach gefragt wird nicht. Liefert „verschickt|Fehler“, leer, solange nichts da ist, und nil ohne Zugriff.
    private static func verzeichnis(_ ziffern: String, _ seit: Date) async -> String? {
        let db = NSHomeDirectory() + "/Library/Messages/chat.db"
        guard let h = FileHandle(forReadingAtPath: db) else { return nil }
        try? h.close()
        let ab = Int64(seit.timeIntervalSinceReferenceDate * 1e9), z = ziffern.filter(\.isNumber)
        let frage = "select m.is_sent, m.error from message m join handle h on h.ROWID = m.handle_id where m.is_from_me = 1 and h.id like '%\(z)' and m.date >= \(ab) order by m.ROWID desc limit 1;"
        return (try? await Programm.lauf("/usr/bin/sqlite3", ["-readonly", "-separator", "|", db, frage], frist: 5))?.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

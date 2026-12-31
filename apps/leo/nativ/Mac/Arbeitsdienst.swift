import AppKit
import LeoGeraet
import LeoKern
import LocalAuthentication

/// Was gerade offen ist, für „Wo war ich?“, und die Frage des Systems, ob wirklich der Besitzer am Mac sitzt.
/// Gemerkt wird hier nichts: Die Seite fragt in Abständen, wenn der Nutzer das eingeschaltet hat. Was heikel ist, kommt gar nicht erst bis zu ihr.
@MainActor
final class Arbeitsdienst {
    init(_ h: Huelle) {
        h.biete("arbeit.lesen") { _ in
            let vorn = Vordergrund.eins.programm?.processIdentifier
            var l: [Wert] = [], tabs = false
            for p in NSWorkspace.shared.runningApplications where p.activationPolicy == .regular && p != .current && !p.isTerminated {
                let kennung = p.bundleIdentifier ?? "", name = p.localizedName ?? "", da = p.processIdentifier == vorn
                func nimm(_ e: Arbeitsstand.Eintrag?) {
                    guard let e else { return }
                    l.append(["programm": .text(e.programm), "titel": .text(e.titel), "datei": .text(e.datei), "adresse": .text(e.adresse), "vorn": .ja(da)])
                }
                let vorher = l.count
                // Tabs nur dort, wo Leo den Browser schon steuern darf und wo er sagt, ob ein Fenster privat ist. Gefragt wird dafür nicht.
                if Arbeitsstand.mitTabs.contains(kennung), Skript.darf(kennung), let t = try? await Self.tabs(kennung) {
                    tabs = true
                    for (adresse, titel) in t { nimm(Arbeitsstand.aus(kennung: kennung, programm: name, titel: titel, adresse: adresse)) }
                } else if !Arbeitsstand.istBrowser(kennung), Bedienung.erlaubt {
                    for f in ((Bedienung.lies(Bedienung.programm(p.processIdentifier), kAXWindowsAttribute) as? [AXUIElement]) ?? []).prefix(8) {
                        let titel = Bedienung.text(f, kAXTitleAttribute), u = URL(string: Bedienung.text(f, kAXDocumentAttribute))
                        if titel.isEmpty { continue }
                        nimm(Arbeitsstand.aus(kennung: kennung, programm: name, titel: titel, datei: u?.isFileURL == true ? u!.path(percentEncoded: false) : ""))
                    }
                }
                // Ohne Fenster oder ohne Erlaubnis bleibt der Name. Der Finder läuft immer und sagt so nichts.
                if l.count == vorher, kennung != "com.apple.finder" { nimm(Arbeitsstand.aus(kennung: kennung, programm: name, titel: "")) }
            }
            return ["eintraege": .liste(l), "tabs": .ja(tabs), "titel": .ja(Bedienung.erlaubt)]
        }
        h.biete("besitzer.stand") { _ in
            let c = LAContext()
            let finger = c.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
            return ["da": .ja(c.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)), "art": .text(finger ? "Touch ID" : "dein Anmeldekennwort")]
        }
        h.biete("besitzer.pruefen") { a in
            let c = LAContext(), grund = a.feld("grund") ?? "zu prüfen, ob du es bist"
            guard c.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else { throw LeoFehler.nichtDa("Auf diesem Mac ist weder Touch ID noch ein Anmeldekennwort eingerichtet.") }
            let art = c.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) ? "Touch ID" : "dein Anmeldekennwort"
            // Abgebrochen oder nicht erkannt heißt nein, nie Fehler.
            let ok = (try? await c.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: grund)) ?? false
            return ["ok": .ja(ok), "art": .text(art)]
        }
    }

    /// Adresse und Titel der offenen Tabs, private Fenster ausgenommen. Die Kennung stammt aus der festen Liste.
    private static func tabs(_ kennung: String) async throws -> [(String, String)] {
        let r = try await Skript.lauf("""
        on run
          set T to character id 9
          set Z to character id 10
          set aus to ""
          set n to 0
          tell application id "\(kennung)"
            repeat with w in windows
              if mode of w is "normal" then
                repeat with r in tabs of w
                  if n < 30 then set aus to aus & (URL of r) & T & (title of r) & Z
                  set n to n + 1
                end repeat
              end if
            end repeat
          end tell
          return aus
        end run
        """, fuer: "Browser", frist: 6)
        return r.split(separator: "\n").compactMap { z in
            let t = z.split(separator: "\t", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
            return t.count == 2 && !t[0].isEmpty ? (t[0], t[1]) : nil
        }
    }
}

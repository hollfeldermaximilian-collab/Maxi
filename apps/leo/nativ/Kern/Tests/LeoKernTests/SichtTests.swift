import Foundation
import Testing
@testable import LeoKern

/// Was beim Hinsehen wegbleibt und worauf er achtet. Die Fälle stehen in `sichtregel.json`, dieselben gelten für Windows.
struct SichtTests {
    private func tafel(_ n: String) throws -> [Wert] {
        let l = try Wert(json: String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("sichtregel.json"), encoding: .utf8))[n].elemente
        #expect(!l.isEmpty)
        return l
    }
    private func feld(_ w: Wert) -> CGRect { let z = w.elemente.compactMap(\.alsZahl); return z.count == 4 ? CGRect(x: z[0], y: z[1], width: z[2], height: z[3]) : .null }

    @Test func geheimesImText() throws {
        for f in try tafel("geheim") { #expect(Geheimtext.drin(f[0].alsText ?? "") == f[1].alsJa, "\(f[0].alsText ?? "")") }
        let t = "Bitte auf DE89 3704 0044 0532 0130 00 bis Freitag, sonst mit 4111 1111 1111 1111."
        #expect(Geheimtext.stellen(t).map { (t as NSString).substring(with: $0) } == ["DE89 3704 0044 0532 0130 00", "4111 1111 1111 1111"])
    }
    @Test func elementeVerratenNichts() {
        let bild = Schirmbild(schirm: CGRect(x: 100, y: 100, width: 400, height: 200), breite: 800, hoehe: 400)
        // Der Schlüssel steht erst hinter der Kürzung. Geprüft wird vorher.
        let lang = Steuern.Teil(.text, String(repeating: "wort ", count: 20) + "sk-test-AAAAAAAAAAAAAAAAAAAA", rahmen: CGRect(x: 110, y: 110, width: 100, height: 20))
        #expect(lang.verdeckt && lang.name == Geheimtext.ersatz && lang.alsWert(bild)["verdeckt"] == true)
        let feld = Steuern.Teil(.textfeld, "Notiz", wert: "Meine Karte: 4111 1111 1111 1111")
        #expect(feld.verdeckt && feld.name == "Notiz" && feld.wert.isEmpty && !feld.geheim)
        let pass = Steuern.Teil(.kennwort, "Passwort", wert: "falsch123")
        #expect(pass.geheim && !pass.verdeckt && pass.wert.isEmpty)
        let gut = Steuern.Teil(.knopf, "Weiter", rahmen: CGRect(x: 110, y: 20, width: 40, height: 20)).alsWert(bild)
        #expect(gut["verdeckt"].istNichts && gut["draussen"] == true)
        // Auf dem Ausschnitt stimmt die Stelle hin und zurück.
        let r = CGRect(x: 150, y: 140, width: 60, height: 30), b = bild.imBild(r), p = bild.punkt(b.midX, b.midY)
        #expect(p == CGPoint(x: 180, y: 155) && bild.zeigt(r))
    }
    @Test func dialoge() throws {
        for f in try tafel("dialog") {
            let d = Dialog(titel: f[0].alsText ?? "", texte: f[1].elemente.compactMap(\.alsText), knoepfe: f[2].elemente.compactMap(\.alsText), sicher: f[3].alsJa == true)
            #expect(d?.art.rawValue == f[4].alsText, "\(f.json())")
        }
        #expect(Dialog(titel: "Fehler", texte: ["Kaputt.", "Kaputt.", "Fehler"], knoepfe: ["OK"], sicher: true)?.text == "Kaputt.")
        #expect(Steuern.systemfrage(kennung: "com.apple.SecurityAgent", programm: "SecurityAgent") && !Steuern.systemfrage(kennung: "com.apple.Safari", programm: "Safari"))
    }
    @Test func dasGemeinteFenster() throws {
        for f in try tafel("fenster") { #expect(Fensterwahl.finde(f[0].alsText ?? "", f[1].elemente.compactMap(\.alsText)) == f[2].elemente.compactMap(\.alsGanz), "\(f.json())") }
    }
    @Test func derNoetigeAusschnitt() throws {
        for f in try tafel("ausschnitt") {
            let a = Ausschnitt.waehle(feld(f[0]), feld(f[1]), davor: f[2].elemente.map(feld))
            #expect(a == (f[3].istNichts ? nil : feld(f[3])), "\(f.json()) → \(String(describing: a))")
        }
    }
    @Test func dateienNachZeit() throws {
        let z = try #require(try Zeitspanne(["von": "2026-12-31T00:00:00+01:00", "bis": "2027-01-01T00:00:00+01:00"]))
        let zeit = "((kMDItemFSContentChangeDate >= $time.iso(2026-12-30T23:00:00Z) && kMDItemFSContentChangeDate < $time.iso(2026-12-31T23:00:00Z)) || (kMDItemLastUsedDate >= $time.iso(2026-12-30T23:00:00Z) && kMDItemLastUsedDate < $time.iso(2026-12-31T23:00:00Z)))"
        #expect(Dateifrage.spotlight("", zeit: z) == zeit)
        #expect(Dateifrage.spotlight("Referat", zeit: z) == "kMDItemDisplayName == \"*referat*\"cd && " + zeit)
        #expect(Dateifrage.spotlight("pdf", zeit: z) == zeit + " && kMDItemContentType == \"com.adobe.pdf\"")
        #expect(Dateifrage.spotlight("") == nil)
        #expect(z.trifft(z.von) && !z.trifft(z.bis))
        #expect(try Zeitspanne(["frage": "x"]) == nil)
        #expect(throws: LeoFehler.self) { try Zeitspanne(["von": "2027-01-02", "bis": "2027-01-01"]) }
        #expect(throws: LeoFehler.self) { try Zeitspanne(["bis": "2027-01-01"]) }
        #expect(throws: LeoFehler.self) { try Zeitspanne(["von": "irgendwann"]) }
        for n in ["Brief.docx", "Foto.HEIC", "plan.xlsx"] { #expect(Dateifrage.istDokument(n), "\(n)") }
        for n in [".DS_Store", "~$Brief.docx", "x.log", "los.command", "ohne", "a.sqlite"] { #expect(!Dateifrage.istDokument(n), "\(n)") }
    }
}

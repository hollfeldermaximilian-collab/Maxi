import XCTest
@testable import LeoKern

final class SucheTests: XCTestCase {
    func testProgramme() {
        let l = [["Rechner", "Calculator"], ["Kalender", "Calendar"], ["Google Chrome"], ["Microsoft Word"], ["WhatsApp"], ["Systemeinstellungen", "System Settings"], ["Musik", "Music"], ["Notizen", "Notes"], ["App Store"], ["Xcode"], ["TextEdit"], ["Übersetzer", "Translate"]]
        for (frage, soll) in [("rechner", 0), ("Calculator", 0), ("Chrome", 2), ("Word", 3), ("Microsoft Word", 3), ("whats app", 4), ("Whatsapp", 4), ("Systemeinstellung", 5), ("die Musik", 6), ("App Store", 8), ("den App Store", 8), ("Musik", 6), ("notiz", 7), ("übersetzer", 11), ("Ubersetzer", 11), ("Kalendar", 1), ("xx", nil), ("", nil), ("Photoshop", nil)] as [(String, Int?)] {
            XCTAssertEqual(Namenssuche.beste(frage, l), soll, frage)
        }
        XCTAssertEqual(Namenssuche.abstand(Array("kalender"), Array("kalendar")), 1)
    }
    func testDateifrage() {
        XCTAssertEqual(Dateifrage.spotlight("die Datei Referat Klima"), #"kMDItemDisplayName == "*referat*"cd && kMDItemDisplayName == "*klima*"cd"#)
        XCTAssertEqual(Dateifrage.spotlight("Rechnung pdf"), #"kMDItemDisplayName == "*rechnung*"cd && kMDItemContentType == "com.adobe.pdf""#)
        XCTAssertEqual(Dateifrage.spotlight("Klima", inhalt: true), #"(kMDItemDisplayName == "*klima*"cd || kMDItemTextContent == "klima*"cd)"#)
        XCTAssertEqual(Dateifrage.spotlight(#"a" || kMDItemFSName == "*"#), #"kMDItemDisplayName == "*a*"cd && kMDItemDisplayName == "*kmditemfsname*"cd"#, "Zeichen der Abfragesprache kommen nicht durch")
        XCTAssertNil(Dateifrage.spotlight(" \" "))
        for n in ["los.command", "Setup.PKG", "x.app", "a.b.terminal"] { XCTAssertTrue(Dateifrage.fuehrtAus(n), n) }
        for n in ["Referat.pdf", "Tabelle.xlsx", "Notiz", "app"] where n != "app" { XCTAssertFalse(Dateifrage.fuehrtAus(n), n) }
    }
    func testSkriptfehler() {
        XCTAssertEqual(Skriptfehler.deute("28:60: execution error: Not authorized to send Apple events to Mail. (-1743)\n", "Mail").code, "nicht_erlaubt")
        XCTAssertEqual(Skriptfehler.deute("0:5: execution error: „Musik“ hat einen Fehler erhalten: „track 1“ kann nicht gelesen werden. (-1728)", "Musik").code, "nicht_da")
        XCTAssertEqual(Skriptfehler.deute("abgebrochen (-128)", "Mail"), .abgebrochen)
        XCTAssertEqual(Skriptfehler.deute("irgendwas", "Mail"), .fehler("Mail hat das nicht angenommen."))
    }
    func testPosteingang() {
        let jetzt = Date(timeIntervalSince1970: 1_800_000_000)
        let roh = ["11\u{1F}Angebot für die Küche\u{1F}Möbel Beispiel <info@example.org>\u{1F}false\u{1F}-3600",
                   "12\u{1F}Klassenfahrt\u{1F}Schule <schule@example.org>\u{1F}true\u{1F}-7200",
                   "13\u{1F}missing value\u{1F}Werbung <w@example.org>\u{1F}false\u{1F}-60,0",
                   "kaputt"].joined(separator: "\u{1E}") + "\n"
        let l = Posteingang.lies(roh, jetzt: jetzt)
        XCTAssertEqual(l.map(\.id), ["11", "12", "13"])
        XCTAssertEqual(l.map(\.stelle), [1, 2, 3])
        XCTAssertEqual(l[2].betreff, "")
        XCTAssertEqual(l[0].zeit, jetzt.addingTimeInterval(-3600))
        XCTAssertEqual(Posteingang.waehle(l, ungelesen: true, suche: nil, anzahl: 5).map(\.id), ["13", "11"])
        XCTAssertEqual(Posteingang.waehle(l, ungelesen: false, suche: "mobel kuche", anzahl: 5).map(\.id), ["11"])
        XCTAssertEqual(Posteingang.waehle(l, ungelesen: false, suche: nil, anzahl: 1).map(\.id), ["13"])
        var b = l[0]
        b.text = "Hallo,\r\n\r\n\r\n  hier   das\tAngebot.\u{FFFC}\n"
        XCTAssertEqual(b.wert["text"], "Hallo,\n\nhier das Angebot.")
        XCTAssertEqual(b.wert["ungelesen"], true)
    }
}

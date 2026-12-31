import XCTest
#if canImport(CoreGraphics)
import CoreGraphics
#endif
@testable import LeoKern

final class SteuernTests: XCTestCase {
    typealias U = Steuern.Umstand
    typealias T = Steuern.Teil

    private func frei(_ h: Steuern.Handlung, _ u: U, _ was: String = "", zeile: UInt = #line) { XCTAssertEqual(Steuern.pruefe(h, u), .frei, was, line: zeile) }
    private func frage(_ h: Steuern.Handlung, _ u: U, _ name: String, zeile: UInt = #line) { XCTAssertEqual(Steuern.pruefe(h, u), .frage(name), line: zeile) }
    private func nie(_ h: Steuern.Handlung, _ u: U, _ was: String = "", zeile: UInt = #line) {
        if case .nie(let s) = Steuern.pruefe(h, u) { XCTAssertFalse(s.isEmpty) } else { XCTFail("nicht gesperrt: \(was)", line: zeile) }
    }
    private let klick = Steuern.Handlung.klick(.einfach, .nr(1))
    private func auf(_ name: String, _ r: Steuern.Rolle = .knopf, _ kennung: String = "com.apple.TextEdit", titel: String = "", adresse: String = "", ja: String? = nil) -> U {
        U(kennung: kennung, programm: "Probe", titel: titel, adresse: adresse, ziel: T(r, name), ja: ja)
    }

    // MARK: Handlungen lesen

    func testHandlungAusDerSeite() throws {
        XCTAssertEqual(try Steuern.handlung(["tun": "klick", "nr": 7]), .klick(.einfach, .nr(7)))
        XCTAssertEqual(try Steuern.handlung(["tun": "doppelklick", "x": 12.5, "y": 0]), .klick(.doppelt, .punkt(12.5, 0)))
        XCTAssertEqual(try Steuern.handlung(["tun": "rechtsklick", "nr": "3"]), .klick(.rechts, .nr(3)))
        XCTAssertEqual(try Steuern.handlung(["tun": "ziehen", "nr": 1, "nachX": 40, "nachY": 50]), .ziehen(.nr(1), nach: .punkt(40, 50)))
        XCTAssertEqual(try Steuern.handlung(["tun": "scrollen"]), .scrollen(.runter, menge: 8, nil))
        XCTAssertEqual(try Steuern.handlung(["tun": "scrollen", "richtung": "hoch", "menge": 9000]), .scrollen(.hoch, menge: 60, nil))
        XCTAssertEqual(try Steuern.handlung(["tun": "tippen", "zurueck": " Satz."]), .tippen("", in: nil, ersetzen: false, zurueck: " Satz."))
        XCTAssertThrowsError(try Steuern.handlung(["tun": "tippen"]))
        XCTAssertThrowsError(try Steuern.handlung(["tun": "tippen", "zurueck": "a", "nr": 2]))
        XCTAssertTrue(Steuern.stehtDavor("Er sagte „Hallo“.\r\nBis bald.", "\"Hallo\".\nBis bald."))
        XCTAssertFalse(Steuern.stehtDavor("Bis bald. Gruß", "Bis bald."))
        XCTAssertFalse(Steuern.stehtDavor("irgendwas", ""))
        XCTAssertEqual(Steuern.rueckschritte("ä\r\nß."), 4)
        XCTAssertEqual(try Steuern.handlung(["tun": "tippen", "text": " Hallo ", "nr": 2, "ersetzen": true]), .tippen(" Hallo ", in: .nr(2), ersetzen: true))
        XCTAssertEqual(try Steuern.handlung(["tun": "programm", "name": "Notizen"]), .programm("Notizen"))
        XCTAssertEqual(try Steuern.handlung(["tun": "warten", "sekunden": 99]), .warten(5))
    }
    func testUnsinnWirdKeineVermutung() {
        let schlecht: [Wert] = [[:], ["tun": "klick"], ["tun": "klick", "x": 4], ["tun": "klick", "x": -4, "y": 3], ["tun": "klick", "nr": 0], ["tun": "ziehen", "nr": 1], ["tun": "scrollen", "richtung": "schräg"],
                                ["tun": "tippen"], ["tun": "tippen", "text": ""], ["tun": "tippen", "text": .text(String(repeating: "a", count: 2001))], ["tun": "taste", "taste": "Quark"], ["tun": "programm"], ["tun": "löschen", "nr": 1]]
        for w in schlecht { XCTAssertThrowsError(try Steuern.handlung(w), w.json()) }
    }

    // MARK: Tasten

    func testTastenAufDeutschUndWieSieHeissen() {
        func t(_ s: String) -> Tastendruck? { Tastendruck(gesagt: s) }
        XCTAssertEqual(t("Eingabe"), Tastendruck(nummer: 36))
        XCTAssertEqual(t("Enter"), t("die Eingabetaste"))
        XCTAssertEqual(t("Escape")?.nummer, 53)
        XCTAssertEqual(t("Pfeil nach unten")?.nummer, 125)
        XCTAssertEqual(t("Pfeiltaste links")?.nummer ?? t("Pfeil links")?.nummer, 123)
        XCTAssertEqual(t("Bild auf")?.nummer, 116)
        XCTAssertEqual(t("F5")?.nummer, 96)
        XCTAssertEqual(t("Befehl S"), Tastendruck(zeichen: "s", [.befehl]))
        XCTAssertEqual(t("cmd+shift+z"), Tastendruck(zeichen: "z", [.befehl, .umschalt]))
        XCTAssertEqual(t("⌘⇧Z"), t("Befehl Umschalt Z"))
        XCTAssertEqual(t("Strg-Tab"), Tastendruck(nummer: 48, [.ctrl]))
        XCTAssertEqual(t("cmd++"), Tastendruck(zeichen: "+", [.befehl]))
        XCTAssertEqual(t("Befehl Minus"), Tastendruck(zeichen: "-", [.befehl]))
        XCTAssertNil(t("Befehl"))
        XCTAssertNil(t(""))
        XCTAssertNil(t("irgendwas"))
    }

    func testTastenMitFolgen() {
        func k(_ s: String) -> Steuern.Handlung { .taste(Tastendruck(gesagt: s)!) }
        let text = U(kennung: "com.apple.TextEdit", fokus: T(.textfeld, "")), finder = U(kennung: "com.apple.finder"), suche = U(kennung: "com.apple.Safari", fokus: T(.feld, "Adress- und Suchleiste"))
        let formular = U(kennung: "com.apple.Safari", adresse: "https://beispiel.test/kontakt", fokus: T(.feld, "Adresse")), chat = U(kennung: "net.whatsapp.WhatsApp", fokus: T(.textfeld, "Nachricht"))
        for s in ["Tab", "Escape", "Pfeil runter", "Befehl C", "Befehl T", "Befehl Z", "Befehl Q", "Rücktaste"] { frei(k(s), text, s) }
        frei(k("Eingabe"), text, "neue Zeile im eigenen Text")
        frei(k("Eingabe"), suche, "suchen")
        frage(k("Eingabe"), formular, "Absenden")
        frage(k("Eingabe"), chat, "Absenden")
        frei(k("Umschalt Eingabe"), chat)
        frage(k("Befehl Eingabe"), chat, "Absenden")
        frage(k("Rücktaste"), finder, "Löschen")
        frage(k("Befehl Rücktaste"), finder, "Löschen")
        frei(k("Befehl Rücktaste"), text)
        nie(k("Befehl Wahl Rücktaste"), finder, "sofort löschen")
        nie(k("Befehl Umschalt Rücktaste"), finder, "Papierkorb leeren")
        nie(k("Befehl Umschalt Q"), text, "abmelden")
        nie(k("Befehl Wahl Escape"), text, "sofort beenden")
        nie(k("Befehl V"), U(kennung: "com.apple.TextEdit", fokus: T(.kennwort, "")), "in ein Kennwortfeld einsetzen")
        // Die Eingabetaste drückt den Knopf, der im Fenster vorgegeben ist.
        frage(k("Eingabe"), U(kennung: "com.apple.finder", standard: "Papierkorb löschen"), "Papierkorb löschen")
        nie(k("Eingabe"), U(kennung: "com.apple.AppStore", standard: "Kaufen"), "vorgegebener Kaufknopf")
        nie(k("Eingabe"), U(kennung: "com.apple.AppStore", fokus: T(.feld, "Menge"), standard: "Jetzt kaufen"), "Kaufknopf hinter einem Feld")
        frage(k("Leertaste"), U(kennung: "com.apple.TextEdit", fokus: T(.knopf, "Senden")), "Senden")
    }

    // MARK: Knöpfe

    func testGeldNie() {
        for n in ["Kaufen", "Jetzt kaufen", "Zahlungspflichtig bestellen", "Zur Kasse", "Mit PayPal", "Bezahlen", "4,99 €", "€ 12", "Überweisen", "Buy now", "Kostenpflichtig buchen"] {
            nie(klick, auf(n), n)
            nie(klick, auf(n, ja: n), "\(n), auch nicht mit Ja")
        }
        frei(klick, auf("Warum Sie jetzt lieber kein Gold kaufen sollten", .link), "eine Überschrift ist kein Kaufknopf")
        frei(klick, auf("Verkaufszahlen"))
    }
    func testFolgenBrauchenEinJa() {
        for n in ["Senden", "Löschen", "Veröffentlichen", "Installieren", "Laden", "Abmelden", "Teilen …", "In den Papierkorb legen", "Nicht sichern", "Alle akzeptieren", "Neu starten …", "Konto erstellen"] { frage(klick, auf(n), n) }
        for n in ["Weiter", "Neu laden", "Öffnen", "Suchen", "Anmelden", "Abbrechen", "Bluetooth", "Ablehnen", "Nur notwendige"] { frei(klick, auf(n), n) }
        frei(klick, auf("Senden", ja: "senden"), "das Ja gilt")
        frage(klick, auf("Löschen", ja: "Senden"), "Löschen")
        nie(klick, auf("Papierkorb entleeren", ja: "Papierkorb entleeren"), "endgültig")
        nie(klick, auf("Endgültig löschen"), "endgültig")
        frage(klick, auf("Ablehnen", .knopf, "com.apple.iCal"), "Ablehnen")
        frage(klick, auf("", .knopf, "com.apple.Safari"), "einen Knopf ohne Beschriftung")
        frei(klick, auf(""))
        frei(.klick(.rechts, .nr(1)), auf("Senden"), "ein Menü öffnen ist noch nichts")
    }

    // MARK: Gesperrtes

    func testGesperrteProgramme() {
        for (k, n) in [("com.apple.keychainaccess", "Schlüsselbundverwaltung"), ("com.apple.Passwords", "Passwörter"), ("com.1password.1password", "1Password"), ("com.bitwarden.desktop", "Bitwarden"), ("com.moneymoney-app.retail", "MoneyMoney"), ("com.apple.Terminal", "Terminal"), ("com.apple.SecurityAgent", "SecurityAgent"), ("com.apple.UserNotificationCenter", ""), ("app.ion.mac", "Leo")] {
            XCTAssertNotNil(Steuern.gesperrt(kennung: k, programm: ""), k)
            nie(.warten(1), U(kennung: k, programm: n), k)
            if !n.isEmpty { nie(.programm(n), U(), n) }
        }
        nie(.programm("die Passwörter App"), U())
        XCTAssertTrue(Steuern.unsichtbar(kennung: "com.bitwarden.desktop", programm: "Bitwarden"))
        XCTAssertFalse(Steuern.unsichtbar(kennung: "com.apple.Safari", programm: "Safari"))
        for n in ["Safari", "Notizen", "Systemeinstellungen", "Mail", "Finder", "Vorschau"] { XCTAssertNil(Steuern.gesperrt(kennung: "com.apple.x", programm: n), n); frei(.programm(n), U(), n) }
        nie(klick, U(eigenes: true, ziel: T(.knopf, "Weiter")), "das eigene Fenster")
    }
    func testGesperrteSeiten() {
        func s(_ a: String, _ t: String = "") -> String? { Steuern.gesperrteSeite(titel: t, adresse: a) }
        for a in ["https://www.deutsche-bank.de/konto", "https://banking.dkb.de/", "https://www.sparkasse-musterstadt.de/", "https://www.paypal.com/myaccount", "https://vault.bitwarden.com/", "https://shop.beispiel.test/checkout/step1", "https://shop.beispiel.test/de/kasse", "https://meine.ing.de/"] { XCTAssertNotNil(s(a), a) }
        for a in ["https://www.wikipedia.org/wiki/Bank", "https://www.datenbank.de/", "https://github.com/actions/checkout", "https://shopping.de/", "https://de.wikipedia.org/wiki/Zahlung_(Begriff)x", "about:blank", ""] where !a.contains("Zahlung") { XCTAssertNil(s(a), a) }
        XCTAssertNotNil(s("", "Online-Banking – Musterbank"))
        XCTAssertNil(s("", "Bankverbindung suchen"))
    }
    func testEigeneFreigabenBleibenUnberuehrt() {
        let e = "com.apple.systempreferences"
        frei(klick, auf("Bluetooth", .zeile, e, titel: "WLAN"))
        frage(klick, auf("Bluetooth", .schalter, e, titel: "Bluetooth"), "Bluetooth")
        frei(klick, auf("Bluetooth", .schalter, e, titel: "Bluetooth", ja: "Bluetooth"))
        frage(klick, auf("WLAN", .schalter, "com.apple.controlcenter"), "WLAN")
        frei(klick, auf("Bedienungshilfen", .knopf, e, titel: "Datenschutz & Sicherheit"), "ansehen darf er")
        nie(klick, auf("Safari", .schalter, e, titel: "Bedienungshilfen", ja: "Safari"), "Freigabe anderer")
        nie(klick, auf("Leo", .schalter, e, titel: "Mitteilungen"), "eigene Freigabe")
        nie(klick, auf("Hinzufügen", .knopf, e, titel: "Bildschirm- & Systemaudioaufnahme"), "Freigabe hinzufügen")
        nie(.ziehen(.nr(1), nach: .nr(2)), auf("Safari", .zeile, e, titel: "Bedienungshilfen"), "hineinziehen")
        frei(.tippen("Ton", in: nil, ersetzen: false), U(kennung: e, titel: "Datenschutz & Sicherheit", fokus: T(.suchfeld, "Suchen")))
    }

    // MARK: Tippen

    func testGeheimesTipptErNicht() {
        let t = Steuern.Handlung.tippen("Hallo", in: nil, ersetzen: false)
        frei(t, U(fokus: T(.feld, "Vorname")))
        for n in ["Passwort", "Neues Kennwort", "PIN", "TAN eingeben", "IBAN", "Kartennummer", "CVC / CVV", "Sicherheitscode", "Password", "Kreditkarte"] { nie(t, U(fokus: T(.feld, n)), n) }
        nie(t, U(fokus: T(.kennwort, "")), "Kennwortfeld")
        // Der Fokus zählt auch, wenn das Ziel harmlos aussieht.
        nie(.tippen("Hallo", in: .nr(1), ersetzen: false), U(ziel: T(.feld, "Name"), fokus: T(.kennwort, "")), "falscher Fokus")
        for s in ["4111 1111 1111 1111", "meine Karte 5500-0000-0000-0004 bitte", "DE89 3704 0044 0532 0130 00", "IBAN: de89370400440532013000"] { nie(.tippen(s, in: nil, ersetzen: false), U(fokus: T(.feld, "Notiz")), s) }
        for s in ["Treffen um 15 Uhr in Raum 1204", "+49 30 5550112", "Artikel 1234567890123", "Grüße aus Köln"] { frei(.tippen(s, in: nil, ersetzen: false), U(fokus: T(.feld, "Notiz")), s) }
    }
    func testZeilenumbruchSchicktNichtsAb() {
        XCTAssertEqual(Steuern.tippbar("a\nb\u{7}", U(kennung: "com.apple.TextEdit", fokus: T(.textfeld, ""))), "a\nb")
        XCTAssertEqual(Steuern.tippbar("a\r\nb", U(kennung: "net.whatsapp.WhatsApp", fokus: T(.textfeld, ""))), "a b")
        XCTAssertEqual(Steuern.tippbar("a\nb", U(kennung: "com.apple.Safari", fokus: T(.textfeld, ""))), "a b")
        XCTAssertEqual(Steuern.tippbar("a\tb", U(fokus: T(.feld, ""))), "a b")
    }

    // MARK: Elemente

    func testElementeVerratenKeineKennwoerter() {
        XCTAssertEqual(T(.kennwort, "Passwort", wert: "geheim1").wert, "")
        XCTAssertEqual(T(.feld, "PIN", wert: "1234").wert, "")
        XCTAssertTrue(T(.feld, "PIN").geheim)
        let w = T(nr: 2, .feld, "IBAN", wert: "DE89", rahmen: CGRect(x: 10, y: 10, width: 20, height: 20)).alsWert(Schirmbild(schirm: CGRect(x: 0, y: 0, width: 100, height: 100), breite: 200, hoehe: 200))
        XCTAssertEqual(w["geheim"].alsJa, true)
        XCTAssertTrue(w["wert"].istNichts)
        XCTAssertEqual(w["x"].alsGanz, 40)
        XCTAssertEqual(w["b"].alsGanz, 40)
    }
    func testElementeInLeserichtungOhneDoppelte() {
        func r(_ x: Double, _ y: Double, _ b: Double = 100, _ h: Double = 24) -> CGRect { CGRect(x: x, y: y, width: b, height: h) }
        let l = Steuern.ordne([T(.knopf, "Unten", rahmen: r(0, 400)), T(.zeile, "Bluetooth", rahmen: r(0, 100, 200)), T(.text, "Bluetooth", rahmen: r(30, 102, 60, 18)), T(.bild, "", rahmen: r(4, 102, 18, 18)),
                               T(.knopf, "Rechts", rahmen: r(300, 14)), T(.knopf, "Links", rahmen: r(0, 10)), T(.text, "Hinweis", rahmen: r(0, 200)), T(.knopf, "Punkt", rahmen: r(0, 0, 2, 2))])
        XCTAssertEqual(l.map(\.name), ["Links", "Rechts", "Bluetooth", "Hinweis", "Unten"])
        XCTAssertEqual(l.map(\.nr), [1, 2, 3, 4, 5])
        XCTAssertEqual(Steuern.ordne((0..<400).map { T(.knopf, "K\($0)", rahmen: r(0, Double($0) * 30)) }).count, Steuern.teileHoechstens)
        XCTAssertEqual(Steuern.kurz("Zeile\n  zwei\u{0}"), "Zeile zwei")
        XCTAssertEqual(Steuern.kurz(String(repeating: "ä", count: 200)).count, 90)
    }
    func testRollen() {
        XCTAssertEqual(Steuern.rolle("AXTextField", "AXSecureTextField"), .kennwort)
        XCTAssertEqual(Steuern.rolle("AXTextField", "AXSearchField"), .suchfeld)
        XCTAssertEqual(Steuern.rolle("AXCheckBox", "AXSwitch"), .schalter)
        XCTAssertEqual(Steuern.rolle("AXButton"), .knopf)
        XCTAssertNil(Steuern.rolle("AXGroup"))
    }

    // MARK: Koordinaten

    func testZweiterBildschirmLinksUndHoheAufloesung() {
        let b = Schirmbild(schirm: CGRect(x: -1920, y: 200, width: 1920, height: 1080), breite: 1568, hoehe: 882)
        XCTAssertEqual(b.punkt(0, 0), CGPoint(x: -1920, y: 200))
        XCTAssertEqual(b.punkt(784, 441)?.x ?? 0, -960, accuracy: 0.01)
        XCTAssertEqual(b.punkt(1568, 882), CGPoint(x: -1, y: 1279), "der Rand bleibt auf dem Schirm")
        XCTAssertNil(b.punkt(1569, 10))
        XCTAssertNil(b.punkt(.nan, 10))
        let r = CGRect(x: -960, y: 740, width: 192, height: 108), i = b.imBild(r)
        XCTAssertEqual(i.minX, 784, accuracy: 0.01)
        XCTAssertEqual(i.width, 156.8, accuracy: 0.01)
        let z = b.punkt(i.midX, i.midY)
        XCTAssertEqual(z?.x ?? 0, r.midX, accuracy: 0.01)
        XCTAssertEqual(z?.y ?? 0, r.midY, accuracy: 0.01)
    }

    // MARK: Anhalten

    func testUebernahmeEndetWirklich() throws {
        let t = Date(timeIntervalSince1970: 1000)
        var u = Uebernahme("a", t)
        try u.weiter("a", t + 1, tut: true)
        XCTAssertThrowsError(try u.weiter("b", t + 1, tut: true), "fremde Kennung")
        XCTAssertThrowsError(try u.weiter(nil, t + 1, tut: false))
        u.halt("nutzer")
        XCTAssertThrowsError(try u.weiter("a", t + 2, tut: false)) { XCTAssertEqual(($0 as? LeoFehler)?.code, "abgebrochen") }
        var still = Uebernahme("a", t)
        XCTAssertThrowsError(try still.weiter("a", t + 121, tut: false), "nach langer Stille")
        var viel = Uebernahme("a", t)
        for _ in 0..<Uebernahme.schritte { try viel.weiter("a", t + 1, tut: true) }
        XCTAssertThrowsError(try viel.weiter("a", t + 1, tut: true), "zu viele Schritte")
    }
    func testNutzerGreiftEin() {
        var e = Eingriff(10)
        XCTAssertFalse(e.maus(500, 0, 10.3), "Schonzeit nach dem Befehl")
        XCTAssertFalse(e.maus(3, 1, 11), "ein Stoß gegen den Tisch")
        XCTAssertFalse(e.maus(3, 1, 12), "und noch einer, eine Sekunde später")
        XCTAssertFalse(e.maus(5, 1, 12.1))
        XCTAssertTrue(e.maus(4, 4, 12.2), "eine Bewegung")
        XCTAssertTrue(e.taste(esc: true, 10.1), "Escape gilt sofort")
        XCTAssertFalse(e.taste(esc: false, 10.1))
        XCTAssertTrue(e.taste(esc: false, 11))
    }
}

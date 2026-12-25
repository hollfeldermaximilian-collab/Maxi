import XCTest
@testable import JarvisKern

final class RufnummernTests: XCTestCase {
    private func n(_ s: String, _ land: String = "DE") -> Rufnummer? { Rufnummern.lies(s, land: land) }

    func testSchreibweisen() {
        for s in ["0171 1234567", "+49 171 1234567", "0049171/1234567", "+49 (0)171 123-4567", "+490171 1234567", "0171.1234567,,99#"] {
            XCTAssertEqual(n(s), Rufnummer(waehlbar: "+491711234567", art: .normal), s)
        }
        XCTAssertEqual(n("0171 1234567")?.whatsapp("Bis 8 & 1+1? 👍")?.absoluteString,
                       "https://wa.me/491711234567?text=Bis%208%20%26%201%2B1?%20%F0%9F%91%8D")
        XCTAssertEqual(n("0664 1234567", "AT")?.waehlbar, "+436641234567")
        XCTAssertEqual(n("079 123 45 67", "CH")?.waehlbar, "+41791234567")
        XCTAssertNil(n("Papa"))
        XCTAssertNil(n(""))
        XCTAssertNil(n("+49"))
    }

    func testNotrufBleibtErreichbar() {
        XCTAssertEqual(n("112"), Rufnummer(waehlbar: "112", art: .notruf))
        XCTAssertEqual(n("116 117")?.art, .notruf)
        XCTAssertNil(n("112")?.whatsapp("x"))
    }

    func testTeureNummern() {
        for s in ["0900 1234567", "0137 1234567", "+49 180 5123456", "11833", "+8821234567", "+41 900 123456"] {
            XCTAssertEqual(n(s)?.art, .kostenpflichtig, s)
        }
        XCTAssertEqual(n("0800 1234567")?.art, .normal)
        XCTAssertEqual(n("089 1234567")?.art, .normal)
        XCTAssertEqual(n("22833")?.art, .kurzwahl)
    }
}

final class KontakteTests: XCTestCase {
    private let papa = Kontakt(id: "1", vorname: "Papa ❤️", nummern: [.init("Privat", "089 1"), .init("Mobil", "0171 1")])
    private let anna = Kontakt(id: "2", vorname: "Anna", nachname: "Berger", nummern: [.init("Mobil", "0171 2")])
    private let anna2 = Kontakt(id: "3", vorname: "Anna", nachname: "Schulz", nummern: [.init("Mobil", "0171 3")])
    private let maier = Kontakt(id: "4", vorname: "Jörg", nachname: "Maier", nummern: [.init("Arbeit", "089 4")])
    private let thomas = Kontakt(id: "5", vorname: "Thomas", nachname: "Berger", spitzname: "", nummern: [.init("Mobil", "0171 5")])
    private var alle: [Kontakt] { [papa, anna, anna2, maier, thomas] }

    func testPapa() {
        for s in ["Papa", "papa", "meinen Papa", "Vater", "Dad"] { XCTAssertEqual(Kontaktsuche.suche(s, in: alle), .einer(papa), s) }
        XCTAssertEqual(papa.besteNummer(mobil: false)?.nummer, "0171 1")
        XCTAssertEqual(Kontaktsuche.suche("Papa", in: [anna, thomas]), .keiner)
        // Gemerkte Anrede geht vor und gilt auch für Synonyme.
        XCTAssertEqual(Kontaktsuche.suche("Vater", in: alle, spitznamen: ["papa": "5"]), .einer(thomas))
        // Eine Nichte namens Papadopoulos ist nicht Papa.
        XCTAssertEqual(Kontaktsuche.suche("Papa", in: [Kontakt(id: "9", nachname: "Papadopoulos")]), .keiner)
    }

    func testMehrdeutigUndVerhoert() {
        XCTAssertEqual(Kontaktsuche.suche("Anna", in: alle), .mehrere([anna, anna2]))
        XCTAssertEqual(Kontaktsuche.suche("Anna Berger", in: alle), .einer(anna))
        XCTAssertEqual(Kontaktsuche.suche("Berger Anna", in: alle), .einer(anna))
        XCTAssertEqual(Kontaktsuche.suche("Joerg", in: alle), .einer(maier))
        XCTAssertEqual(Kontaktsuche.suche("Meier", in: alle), .einer(maier))
        XCTAssertEqual(Kontaktsuche.suche("Xaver", in: alle), .keiner)
        XCTAssertEqual(Kontaktsuche.suche("❤️", in: alle), .keiner)
    }

    func testDoppelterEintrag() {
        var kopie = anna; kopie.id = "2b"; kopie.nummern = [.init("iPhone", "0171-2")]
        XCTAssertEqual(Kontaktsuche.suche("Anna Berger", in: [anna, kopie]), .einer(anna))
    }
}

final class SpracheTests: XCTestCase {
    func testWeckwort() {
        XCTAssertEqual(Weckwort.befehl(in: "Hey Jarvis, wie wird das Wetter"), "wie wird das Wetter")
        XCTAssertEqual(Weckwort.befehl(in: "blabla javis ruf papa an"), "ruf papa an")
        XCTAssertEqual(Weckwort.befehl(in: "Jarvis"), "")
        XCTAssertEqual(Weckwort.befehl(in: "Jarvis hallo Jarvis Lagebericht"), "Lagebericht")
        XCTAssertNil(Weckwort.befehl(in: "Der Service war gut"))
        XCTAssertTrue(Weckwort.istStopp("Stopp."))
        XCTAssertFalse(Weckwort.istStopp("Stopp die Musik im Bad"))
    }

    func testSatzteiler() {
        var s = Satzteiler(), saetze: [String] = []
        for c in "Guten Morgen, Sir. Es ist der 25. Dezember, z. B. 3.5 Grad. Mehr weiß ich nicht. Ende" { saetze += s.fuege(String(c)) }
        XCTAssertEqual(saetze, ["Guten Morgen, Sir.", "Es ist der 25. Dezember, z. B. 3.5 Grad.", "Mehr weiß ich nicht."])
        XCTAssertEqual(s.rest(), "Ende")
        XCTAssertNil(s.rest())
    }

    func testVorlesbar() {
        XCTAssertEqual(Satzteiler.vorlesbar("**Heute** 4 °C, siehe [Quelle](https://x.de) ☀️"), "Heute 4 Grad, siehe Quelle")
        XCTAssertEqual(Satzteiler.vorlesbar("- Punkt 1"), "Punkt 1")
    }
}

final class ZeitTests: XCTestCase {
    private let berlin = TimeZone(identifier: "Europe/Berlin")!

    func testLesen() throws {
        let d = try XCTUnwrap(Zeit.lies("2026-12-25T18:00", berlin))
        XCTAssertEqual(d.timeIntervalSince1970, 1_798_218_000)
        XCTAssertEqual(Zeit.lies("2026-12-25T18:00:00", berlin), d)
        XCTAssertEqual(Zeit.lies("2026-12-25T18:00:00+01:00", berlin), d)
        XCTAssertNil(Zeit.lies("2026-02-30T18:00", berlin))
        XCTAssertNil(Zeit.lies("morgen", berlin))
        XCTAssertEqual(Zeit.nah(d, jetzt: d.addingTimeInterval(-3600), berlin), "heute um 18:00")
        XCTAssertEqual(Zeit.nah(d, jetzt: d.addingTimeInterval(-86400), berlin), "morgen um 18:00")
        XCTAssertEqual(Zeit.lang(d, berlin), "Freitag, 25. Dezember 2026, 18:00 Uhr")
    }
}

final class GesundheitUndWetterTests: XCTestCase {
    func testSchlafUeberlappt() {
        let t = Date(timeIntervalSince1970: 0)
        func m(_ a: Double, _ b: Double) -> (von: Date, bis: Date) { (t.addingTimeInterval(a * 60), t.addingTimeInterval(b * 60)) }
        XCTAssertEqual(Gesundheitswerte.schlafMinuten([m(0, 120), m(60, 180), m(70, 90), m(300, 360)]), 240)
        XCTAssertEqual(Gesundheitswerte.schlafMinuten([]), 0)
    }

    func testBerichtNenntLuecken() {
        var g = Gesundheitswerte()
        g.schritte = 8431.2; g.schlafMinuten = 402
        let b = g.bericht("heute")
        XCTAssertTrue(b.contains("Schritte: 8.431 gesamt"), b)
        XCTAssertTrue(b.contains("Schlaf: 6 h 42 min"), b)
        XCTAssertTrue(b.contains("Keine Daten oder nicht freigegeben: Strecke"), b)
    }

    func testWetter() throws {
        let j = try JSONWert.lesen(#"{"current":{"temperature_2m":3.6,"apparent_temperature":-0.4,"weather_code":71,"wind_speed_10m":12.0,"relative_humidity_2m":88},"daily":{"time":["2026-12-25"],"weather_code":[71],"temperature_2m_max":[4.2],"temperature_2m_min":[-2.0],"precipitation_probability_max":[80],"precipitation_sum":[1.4],"sunrise":["2026-12-25T08:03"],"sunset":["2026-12-25T16:24"]}}"#)
        let b = Wetter.bericht(j, ort: "München")
        XCTAssertTrue(b.contains("Jetzt: 4 °C"), b)
        XCTAssertTrue(b.contains("Heute (2026-12-25): -2 bis 4 °C, leichter Schneefall, Regenrisiko 80 %, Niederschlag 1,4 mm, Sonne 08:03 bis 16:24"), b)
        XCTAssertTrue(Wetter.bericht([:], ort: "X").contains("unbekannt"))
    }
}

final class WerkzeugTests: XCTestCase {
    func testPruefung() throws {
        let w = try XCTUnwrap(Werkzeuge.alle.first { $0.name == "nachricht_schreiben" })
        XCTAssertNil(w.pruefe(["name": "Papa", "text": "Bin gleich da"]))
        XCTAssertNotNil(w.pruefe(["name": "Papa"]))
        XCTAssertNotNil(w.pruefe(["text": "  "]))
        XCTAssertNotNil(w.pruefe(["text": "x", "weg": "telegramm"]))
        XCTAssertNotNil(w.pruefe(["text": "x", "unsinn": 1]))
        let e = try XCTUnwrap(Werkzeuge.alle.first { $0.name == "erinnerung_stellen" })
        XCTAssertNotNil(e.pruefe(["text": "x", "in_minuten": 0]))
        XCTAssertNotNil(e.pruefe(["text": "x", "in_minuten": "zehn"]))
        XCTAssertEqual(Werkzeuge.knapp.count, 7)
        for w in Werkzeuge.alle { XCTAssertNotNil(w.name.range(of: "^[a-z_]{1,64}$", options: .regularExpression)) }
    }
}

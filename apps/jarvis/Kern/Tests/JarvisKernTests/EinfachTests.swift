import XCTest
@testable import JarvisKern

final class EinfachTests: XCTestCase {
    private let g = Einfachgehirn(jetzt: { Date(timeIntervalSince1970: 1_798_218_000) }, zone: TimeZone(identifier: "Europe/Berlin")!)

    func testBefehle() {
        let faelle: [(String, String)] = [
            ("Ruf Papa an", #"anrufen {"name":"Papa"}"#),
            ("Jarvis, ruf bitte meinen Papa sofort an.", #"anrufen {"name":"bitte meinen Papa"}"#),
            ("Rufe Anna Berger per FaceTime an", #"anrufen {"name":"Anna Berger","weg":"facetime"}"#),
            ("Ruf 0171 1234567 an", #"anrufen {"nummer":"0171 1234567"}"#),
            ("Papa anrufen", #"anrufen {"name":"Papa"}"#),
            ("Schreib Papa: bin gleich da", #"nachricht_schreiben {"name":"Papa","text":"Bin gleich da","weg":"sms"}"#),
            ("Schreib Papa per WhatsApp, dass ich später komme", #"nachricht_schreiben {"name":"Papa","text":"Ich wollte dir sagen, dass ich später komme.","weg":"whatsapp"}"#),
            ("Schick eine WhatsApp an Anna: Hallo", #"nachricht_schreiben {"name":"Anna","text":"Hallo","weg":"whatsapp"}"#),
            ("Wie wird das Wetter in Bad Tölz morgen?", #"wetter {"ort":"Bad Tölz"}"#),
            ("Regnet es heute?", "wetter {}"),
            ("Wie viele Schritte hatte ich gestern?", #"gesundheit {"zeitraum":"gestern"}"#),
            ("Erinnere mich in zehn Minuten an die Pizza", #"erinnerung_stellen {"in_minuten":10,"text":"die Pizza"}"#),
            ("Stell einen Timer auf 5 Minuten", #"erinnerung_stellen {"in_minuten":5,"text":"Timer abgelaufen"}"#),
            ("Was habe ich morgen für Termine?", #"termine {"von":"2026-12-26"}"#),
            ("Navigiere nach Hamburg", #"navigieren {"ziel":"Hamburg"}"#),
            ("Merk dir, dass ich Nüsse nicht vertrage", #"merken {"tatsache":"ich Nüsse nicht vertrage"}"#)
        ]
        for (frage, soll) in faelle {
            guard case .werkzeuge(let w) = g.verstehe(frage) else { XCTFail(frage); continue }
            XCTAssertEqual(w.map { $0.0 + " " + $0.1.alsJSONText() }, [soll], frage)
            for (name, eingabe) in w { XCTAssertNil(Werkzeuge.alle.first { $0.name == name }?.pruefe(eingabe) ?? nil, frage) }
        }
        XCTAssertEqual(Kontaktsuche.anfrage("bitte meinen Papa"), "papa")
    }

    func testOhneBefehl() {
        for (frage, soll) in [("Wie spät ist es?", "Es ist Freitag, 25. Dezember 2026, 18:00 Uhr."), ("Erkläre mir Quantenphysik", Einfachgehirn.nichtVerstanden)] {
            guard case .antwort(let t) = g.verstehe(frage) else { XCTFail(frage); continue }
            XCTAssertEqual(t, soll)
        }
    }

    func testRundeMitErgebnis() async throws {
        let k = Kasten(); k.ausgabe = WerkzeugAusgabe("Der Anruf an Papa liegt bereit.")
        let gespraech = Gespraech(system: "", werkzeuge: Werkzeuge.alle, gehirn: g, kasten: k)
        let t = try await gespraech.frage("Ruf Papa an", lage: "x") { _ in }
        XCTAssertEqual(t, "Der Anruf an Papa liegt bereit.")
        let u = try await gespraech.frage("Lagebericht", lage: "x") { _ in }
        XCTAssertEqual(k.rufe.count, 5)
        XCTAssertTrue(u.hasPrefix("Der Anruf"))
    }

    func testBerichteSprechenDenNutzerAn() throws {
        let e = Einfachgehirn(zone: TimeZone(identifier: "Europe/Berlin")!)
        XCTAssertEqual(e.anSie("Der Anruf an Papa liegt bereit. Der Nutzer muss ihn nur noch bestätigen."), "Der Anruf an Papa liegt bereit. Sie müssen ihn nur noch bestätigen.")
        XCTAssertEqual(e.anSie("Wetter für München\nJetzt: 8 °C\nHeute (2026-12-25): 5 bis 8 °C\nÜbermorgen (2026-12-27): 2 °C"), "München\nJetzt: 8 °C\nHeute: 5 bis 8 °C")
        XCTAssertEqual(e.anSie("2026-12-26 09:00–10:00: Zahnarzt"), "Samstag, 26. Dezember 09:00–10:00: Zahnarzt")
        // Kein Satz der App darf im Bordwissen „der Nutzer“ sagen.
        let app = URL(fileURLWithPath: #filePath).appendingPathComponent("../../../../App/Handgriffe.swift").standardized
        for zeile in try String(contentsOf: app, encoding: .utf8).components(separatedBy: "\n") where zeile.contains("Nutzer") && zeile.contains("\"") && !zeile.contains("///") && !zeile.contains("Bildschirm des Nutzers") {
            let satz = zeile.components(separatedBy: "\"").enumerated().filter { $0.offset % 2 == 1 }.map(\.element).joined(separator: " ")
            XCTAssertFalse(e.anSie(satz).contains("Nutzer"), e.anSie(satz))
        }
    }
}

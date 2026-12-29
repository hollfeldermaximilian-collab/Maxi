import XCTest
@testable import IonKern

final class WertTests: XCTestCase {
    func testLesenUndSchreiben() throws {
        let t = #"{"a":[1,-2.5,1e3,true,false,null],"b":{"c":"Grüße \"Ion\"\n\u00e4\ud83d\ude00\/"},"l":[],"o":{}}"#
        let w = try Wert(json: t)
        XCTAssertEqual(w["a"][0], 1)
        XCTAssertEqual(w["a"][1].alsZahl, -2.5)
        XCTAssertEqual(w["a"][2].alsGanz, 1000)
        XCTAssertEqual(w["a"][3].alsJa, true)
        XCTAssertNil(w["a"][0].alsJa, "Zahlen sind keine Wahrheitswerte")
        XCTAssertTrue(w["a"][5].istNichts)
        XCTAssertEqual(w["b"]["c"].alsText, "Grüße \"Ion\"\nä😀/")
        XCTAssertEqual(try Wert(json: w.json()), w)
        XCTAssertEqual(try Wert(json: w.daten(geordnet: true)), w)
    }
    func testGrosseZeitstempelBleibenGanz() throws {
        XCTAssertEqual(Wert.zahl(1_798_567_890_123).json(), "1798567890123")
        XCTAssertEqual(try Wert(json: "1798567890123").alsGanz, 1_798_567_890_123)
        XCTAssertEqual(Wert.zahl(.nan).json(), "null")
        XCTAssertEqual(Wert.zahl(0.25).json(), "0.25")
    }
    func testKaputtesWirdAbgelehnt() {
        for t in ["", "{", "[1,]", "{\"a\"}", "01", "1.", "\"a", "\"\u{1}\"", "nul", "[1] x", "{a:1}", "\"\\x\"", "-", "+1", "[1 2]"] { XCTAssertThrowsError(try Wert(json: t), t) }
        XCTAssertThrowsError(try Wert(json: String(repeating: "[", count: 5000)), "zu tief verschachtelt")
    }
    func testKeineMarkierungInDerSeite() {
        XCTAssertFalse(Wert.text("</script><b>").json().contains("<"))
        XCTAssertEqual(try Wert(json: Wert.text("</script>").json()).alsText, "</script>")
    }
    func testEinsameErsatzzeichenStuerzenNicht() throws {
        XCTAssertEqual(try Wert(json: #""\ud800x""#).alsText, "\u{FFFD}x")
        XCTAssertEqual(try Wert(json: #""\ud800\u0041""#).alsText, "\u{FFFD}A")
    }
    func testAusLaesstLeeresWeg() {
        XCTAssertEqual(Wert.aus(["a": 1, "b": nil, "c": .nichts]), ["a": 1])
        var w: Wert = [:]; w["x"] = "y"; w["z"] = .nichts
        XCTAssertEqual(w, ["x": "y"])
    }
}

final class ZeitTests: XCTestCase {
    var k: Calendar { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "Europe/Berlin")!; return c }
    func testLesen() {
        let soll = Date(timeIntervalSince1970: 1_798_531_200)          // 2026-12-29T08:00:00Z
        XCTAssertEqual(Zeit.lies("2026-12-29T09:00:00+01:00"), soll)
        XCTAssertEqual(Zeit.lies("2026-12-29T08:00:00.000Z"), soll)
        XCTAssertEqual(Zeit.lies("2026-12-29T09:00", kalender: k), soll)
        XCTAssertEqual(Zeit.lies(.zahl(1_798_531_200_000)), soll)
        XCTAssertEqual(Zeit.lies("2026-12-29", kalender: k), Date(timeIntervalSince1970: 1_798_498_800))
        for t in ["2026-02-30", "morgen", "2026-13-01", "2026-12-29T25:00", "", "12"] { XCTAssertNil(Zeit.lies(t, kalender: k), t) }
    }
    func testSchreiben() {
        XCTAssertEqual(Zeit.text(Date(timeIntervalSince1970: 1_798_531_200), zone: TimeZone(identifier: "Europe/Berlin")!), "2026-12-29T09:00:00+01:00")
        XCTAssertEqual(Zeit.tag(Date(timeIntervalSince1970: 1_798_498_800), kalender: k), "2026-12-29")
    }
}

final class NetzhelferTests: XCTestCase {
    func testZeilenUeberPaketgrenzen() {
        var r = Data("data: a\r\n\r\ndata: gr".utf8)
        XCTAssertEqual(Zeilen.trenne(&r), ["data: a", ""])
        r.append(Data("ün\ndata: ".utf8))
        XCTAssertEqual(Zeilen.trenne(&r), ["data: grün"])
        XCTAssertEqual(String(decoding: r, as: UTF8.self), "data: ")
        XCTAssertEqual(Zeilen.nutzlast("data: x y"), "x y")
        XCTAssertNil(Zeilen.nutzlast("event: x"))
    }
}

final class RufnummernTests: XCTestCase {
    func testSchreibweisen() {
        for t in ["0171 5550123", "+49 171 5550123", "0049 (0)171/555-0123", "+49 0171 5550123"] { XCTAssertEqual(Rufnummern.lies(t, land: "DE")?.waehlbar, "+491715550123", t) }
        XCTAssertEqual(Rufnummern.lies("112", land: "DE")?.art, .notruf)
        XCTAssertEqual(Rufnummern.lies("0900 123456", land: "DE")?.art, .kostenpflichtig)
        XCTAssertNil(Rufnummern.lies("Papa", land: "DE"))
        XCTAssertTrue(Rufnummer.gleich("0171 5550123", "+491715550123"))
        XCTAssertFalse(Rufnummer.gleich("0171 5550123", "+491715550124"))
    }
    func testAdressen() throws {
        let n = try Adressen.nummer("0171 5550123", land: "DE")
        XCTAssertEqual(Adressen.telefon(n).absoluteString, "tel:+491715550123")
        XCTAssertEqual(try Adressen.whatsapp(n, "Bin um 8 da & bringe 1+1 mit").absoluteString, "whatsapp://send?phone=491715550123&text=Bin%20um%208%20da%20%26%20bringe%201%2B1%20mit")
        XCTAssertThrowsError(try Adressen.nummer("0900 1234567", land: "DE")) { XCTAssertEqual(($0 as? IonFehler)?.code, "nicht_erlaubt") }
        XCTAssertThrowsError(try Adressen.whatsapp(Rufnummern.lies("112", land: "DE")!, "x"))
        XCTAssertEqual(try Adressen.facetime("lena@example.org", bild: true).absoluteString, "facetime://lena@example.org")
        for t in ["file:///etc/passwd", "javascript:alert(1)", "https://", "vbscript:x"] { XCTAssertThrowsError(try Adressen.oeffenbar(t), t) }
        XCTAssertEqual(try Adressen.oeffenbar("example.org/a").absoluteString, "https://example.org/a")
    }
    func testKurzbefehlHinUndZurueck() throws {
        let u = Adressen.kurzbefehl("Ion", eingabe: #"{"tun":"anrufen"}"#, schema: "ion", kennung: "7")
        XCTAssertTrue(u.absoluteString.hasPrefix("shortcuts://x-callback-url/run-shortcut?name=Ion&input=text&text=%7B%22tun%22"))
        XCTAssertTrue(u.absoluteString.contains("x-success=ion%3A%2F%2Fkurzbefehl%2Ffertig%3Flauf%3D7"))
        let r = Adressen.rueckkehr(URL(string: "ion://kurzbefehl/fertig?lauf=7&result=gesendet")!)
        XCTAssertEqual(r?.lauf, "7"); XCTAssertEqual(r?.ende, "fertig"); XCTAssertEqual(r?.ergebnis, "gesendet")
        XCTAssertNil(Adressen.rueckkehr(URL(string: "ion://anderes/fertig")!))
    }
}

final class SaetzeTests: XCTestCase {
    func testTeilen() {
        let t = "Guten Abend. Morgen, am 3. Mai, steht z. B. Dr. Berger an! Um 9. Dann nichts?\nZweiter Absatz"
        let s = Saetze.teile(t)
        XCTAssertEqual(s.map(\.text), ["Guten Abend.", "Morgen, am 3. Mai, steht z. B. Dr. Berger an!", "Um 9.", "Dann nichts?", "Zweiter Absatz"])
        for x in s { XCTAssertEqual(String(decoding: Array(t.utf16)[x.von..<x.bis], as: UTF16.self), x.text) }
    }
    func testLangesWirdGetrenntOhneVerlust() {
        let t = String(repeating: "Das ist ein sehr langer Satz, der kein Ende nimmt, ", count: 20)
        let s = Saetze.teile(t)
        XCTAssertGreaterThan(s.count, 3)
        XCTAssertTrue(s.allSatisfy { $0.text.utf16.count <= 221 })
        XCTAssertEqual(s.map(\.text).joined(separator: " "), t.trimmingCharacters(in: .whitespaces))
        XCTAssertEqual(Saetze.teile(String(repeating: "x", count: 1000)).map(\.text).joined().count, 1000)
    }
    func testNurZeichenWirdNichtGesprochen() {
        XCTAssertEqual(Saetze.teile("."), [])
        XCTAssertEqual(Saetze.teile(""), [])
    }
    func testStelleSpringtAufWortgrenzen() {
        let s = Saetze.teile("Äpfel 😀 und Birnen.")[0]
        XCTAssertEqual(Saetze.stelle(s, anteil: 0), 0)
        XCTAssertEqual(Saetze.stelle(s, anteil: 1), s.bis)
        for i in 0...20 {
            let n = Saetze.stelle(s, anteil: Double(i) / 20)
            XCTAssertTrue(n == 0 || n == s.bis || Array("Äpfel 😀 und Birnen.".utf16)[n - 1] == 0x20)
        }
    }
}

final class ZuhoerenTests: XCTestCase {
    func testRufwort() {
        XCTAssertEqual(Rufwort.rest("Hey Ion, wie wird das Wetter?"), "wie wird das Wetter?")
        XCTAssertEqual(Rufwort.rest("hey jon"), "")
        XCTAssertEqual(Rufwort.rest("Hallo I-on ruf Papa an"), "ruf Papa an")
        for t in ["Die Ionen sind geladen", "Hey Ionas, komm mal", "Ich sagte hey Ion", "Ion ist ein Teilchen", "Hey Leute", ""] { XCTAssertNil(Rufwort.rest(t), t) }
        XCTAssertTrue(Rufwort.moeglich("He")); XCTAssertTrue(Rufwort.moeglich("Hey I")); XCTAssertFalse(Rufwort.moeglich("Guten Morgen"))
    }
    func testSprechpause() {
        var s = Sprechpause(beginn: 0.06, ende: 0.5)
        func lauf(_ db: Double, _ sek: Double) -> [Sprechpause.Meldung] { (0..<Int((sek / 0.02).rounded())).compactMap { _ in s.nimm(db, dauer: 0.02) } }
        XCTAssertEqual(lauf(-60, 1), [])
        XCTAssertEqual(lauf(-30, 0.6), [.beginnt])
        XCTAssertEqual(lauf(-60, 0.3), [], "kurze Pause im Satz")
        XCTAssertEqual(lauf(-30, 0.3), [])
        XCTAssertEqual(lauf(-60, 0.7), [.endet])
        XCTAssertEqual(lauf(-30, 0.02), [], "ein Klicken ist kein Satz")
        _ = lauf(-60, 0.6)
        XCTAssertEqual(lauf(-40, 30).first, .beginnt)
    }
    func testDauerlaermWirdGrundrauschen() {
        var s = Sprechpause()
        for _ in 0..<2000 { _ = s.nimm(-45, dauer: 0.02) }           // Lüfter, unter der Schwelle nach Anpassung
        XCTAssertLessThan(abs(s.grund + 45), 12)
    }
    func testRingpuffer() {
        var r = Ringpuffer(anzahl: 4)
        [Float(1), 2, 3].withUnsafeBufferPointer { r.nimm($0) }
        XCTAssertEqual(r.inhalt, [1, 2, 3])
        [Float(4), 5, 6].withUnsafeBufferPointer { r.nimm($0) }
        XCTAssertEqual(r.inhalt, [3, 4, 5, 6])
        r.leere(); XCTAssertEqual(r.inhalt, [])
    }
}

final class TagTests: XCTestCase {
    var k: Calendar { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "Europe/Berlin")!; return c }
    func d(_ t: String) -> Date { Zeit.lies(t, kalender: k)! }
    func testEinmalAmTag() {
        var w = Tagwaechter()
        XCTAssertTrue(w.beginnt(d("2026-12-29T07:10"), kalender: k) { _ in false })
        XCTAssertFalse(w.beginnt(d("2026-12-29T18:00"), kalender: k) { _ in false })
        XCTAssertFalse(w.beginnt(d("2026-12-30T00:30"), kalender: k) { _ in false }, "wer noch wach ist, bekommt ihn erst morgens")
        XCTAssertTrue(w.beginnt(d("2026-12-30T06:00"), kalender: k) { _ in false })
        XCTAssertFalse(w.beginnt(d("2026-12-31T06:00"), kalender: k) { $0 == "2026-12-31" }, "das andere Gerät war schneller")
    }
    func testGruende() {
        XCTAssertNil(Tagwaechter.grund(fokus: nil, tonAus: false, mikrofonBelegt: nil, termin: nil))
        XCTAssertEqual(Tagwaechter.grund(fokus: true, tonAus: true, mikrofonBelegt: true, termin: true), "fokus")
        XCTAssertEqual(Tagwaechter.grund(fokus: false, tonAus: true, mikrofonBelegt: false, termin: true), "termin")
    }
    func testPlanung() throws {
        let a = Ablage(ordner: nil)
        let jetzt = d("2026-12-29T12:00")
        try a.setze("erinnerungen", "e1", ["text": "Nudeln", "art": "timer", "faellig": .zahl(Zeit.ms(d("2026-12-29T12:09")))])
        try a.setze("erinnerungen", "e2", ["text": "Vorbei", "art": "erinnerung", "faellig": .zahl(Zeit.ms(d("2026-12-29T11:00")))])
        try a.setze("erinnerungen", "e3", ["text": "Pause", "art": "timer", "pausiert": 5000, "faellig": .zahl(Zeit.ms(d("2026-12-29T13:00")))])
        try a.setze("fristen", "f1", ["art": "Vertrag", "name": "Handyvertrag", "datum": "2027-01-20"])
        try a.setze("fristen", "f2", ["art": "Geburtstag", "name": "Oma", "datum": "1950-01-02"])
        try a.setze("fristen", "f3", ["art": "Termin", "name": "Zahnarzt", "datum": "2026-12-30T09:30"])
        let p = Planung.aus(a, ab: jetzt, kalender: k)
        XCTAssertEqual(p.map(\.id), ["erinnerungen-e1", "fristen-f3", "fristen-f2", "fristen-f1"])
        XCTAssertEqual(p[1].zeit, d("2026-12-30T08:30")); XCTAssertEqual(p[1].text, "Zahnarzt um 09:30 Uhr")
        XCTAssertEqual(p[2].zeit, d("2027-01-02T09:00"))
        XCTAssertEqual(p[3].zeit, d("2027-01-06T09:00")); XCTAssertEqual(p[3].text, "Handyvertrag, Frist am 20.1.")
    }
}

final class WetterTests: XCTestCase {
    func testForm() throws {
        let j = try Wert(json: #"{"utc_offset_seconds":3600,"current":{"time":"2026-12-29T09:15","temperature_2m":4.4,"apparent_temperature":0.6,"weather_code":61,"wind_speed_10m":17.3},"daily":{"time":["2026-12-29","2026-12-30"],"weather_code":[61,777],"temperature_2m_max":[7.2,8],"temperature_2m_min":[3.6,2],"precipitation_probability_max":[80,null]}}"#)
        let w = Wetter.wert(j, ort: "Musterstadt")
        XCTAssertEqual(w["jetzt"], ["grad": 4, "gefuehlt": 1, "lage": "leichter Regen", "wind": 17])
        XCTAssertEqual(w["stand"], "2026-12-29T09:15:00+01:00")
        XCTAssertEqual(w["tage"][0], ["tag": "2026-12-29", "min": 4, "max": 7, "lage": "leichter Regen", "regen": 80])
        XCTAssertEqual(w["tage"][1], ["tag": "2026-12-30", "min": 2, "max": 8], "was fehlt, fehlt")
    }
}

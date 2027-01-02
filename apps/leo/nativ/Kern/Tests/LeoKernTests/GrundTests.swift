import XCTest
@testable import LeoKern

final class WertTests: XCTestCase {
    func testLesenUndSchreiben() throws {
        let t = #"{"a":[1,-2.5,1e3,true,false,null],"b":{"c":"Grüße \"Leo\"\n\u00e4\ud83d\ude00\/"},"l":[],"o":{}}"#
        let w = try Wert(json: t)
        XCTAssertEqual(w["a"][0], 1)
        XCTAssertEqual(w["a"][1].alsZahl, -2.5)
        XCTAssertEqual(w["a"][2].alsGanz, 1000)
        XCTAssertEqual(w["a"][3].alsJa, true)
        XCTAssertNil(w["a"][0].alsJa, "Zahlen sind keine Wahrheitswerte")
        XCTAssertTrue(w["a"][5].istNichts)
        XCTAssertEqual(w["b"]["c"].alsText, "Grüße \"Leo\"\nä😀/")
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
        XCTAssertThrowsError(try Adressen.nummer("0900 1234567", land: "DE")) { XCTAssertEqual(($0 as? LeoFehler)?.code, "nicht_erlaubt") }
        XCTAssertThrowsError(try Adressen.whatsapp(Rufnummern.lies("112", land: "DE")!, "x"))
        XCTAssertEqual(try Adressen.facetime("lena@example.org", bild: true).absoluteString, "facetime://lena@example.org")
        for t in ["file:///etc/passwd", "javascript:alert(1)", "https://", "vbscript:x"] { XCTAssertThrowsError(try Adressen.oeffenbar(t), t) }
        XCTAssertEqual(try Adressen.oeffenbar("example.org/a").absoluteString, "https://example.org/a")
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

final class FlussTests: XCTestCase {
    func testPausenPassenZumSatzzeichen() {
        XCTAssertEqual(Saetze.teile("Guten Abend. Wie geht es? „Gut!“ Ein Absatz\nund Schluss").map { ($0.pause * 1000).rounded() / 1000 }, [0.407, 0.453, 0.377, 0.64, 0.2])
        let lang = Saetze.teile("Wir fahren am Morgen los, damit wir den Zug noch erreichen, der um halb neun am Gleis vier abfährt.", hoechstens: 60)
        XCTAssertEqual(lang.map(\.text), ["Wir fahren am Morgen los, damit wir den Zug noch erreichen,", "der um halb neun am Gleis vier abfährt."])
        XCTAssertEqual(lang[0].pause, 0.18)
        XCTAssertFalse(Fluss.satz(Fluss.pause(0.18, tempo: 0.6))); XCTAssertTrue(Fluss.satz(Fluss.pause(0.3, tempo: 1.4)))
        XCTAssertEqual(Fluss.pause(0.5, tempo: 1.12), 0.4, accuracy: 1e-9, "die stillen Ränder der Stücke zählen mit")
        XCTAssertEqual(Saetze.teile("Das Wetter ist heute wirklich schön, Sörr, aber am Abend ziehen Wolken auf und es regnet.", hoechstens: 45).first?.text, "Das Wetter ist heute wirklich schön, Sörr,", "die Anrede steht nie allein")
        // Ohne Komma trennt ein Bindewort, und die Ränder greifen ineinander.
        let ohne = Saetze.teile("Der Techniker prüft heute die Heizung im Keller und danach schaut er sich noch die Lüftung an.", hoechstens: 70)
        XCTAssertEqual(ohne.map(\.text), ["Der Techniker prüft heute die Heizung im Keller", "und danach schaut er sich noch die Lüftung an."])
        XCTAssertLessThan(ohne[0].pause, 0)
    }
    func testNurDasErsteStueckIstKurz() {
        let satz = "Der Zug fährt um acht Uhr zehn am Gleis vier ab, er hält unterwegs in drei Städten, und er kommt gegen elf Uhr in Berlin an, wo Sie bequem umsteigen können."
        let s = Saetze.teile(satz + " " + satz, zuerst: 110)
        XCTAssertEqual(s.count, 3)
        XCTAssertLessThanOrEqual(s[0].text.utf16.count, 111)
        XCTAssertEqual(s[2].text, satz, "danach bleiben Sätze ganz")
    }
    func testNaht() {
        let t = [Float](repeating: 0.5, count: 44_100)
        let p = Klang.naht(t, pause: 0.26, rate: 44_100)
        XCTAssertEqual(p.ton.count, 44_100 + 11_466); XCTAssertEqual(p.pause, 11_466); XCTAssertEqual(p.ton.last, 0)
        let k = Klang.naht(t, pause: -0.055, rate: 44_100)
        XCTAssertEqual(k.ton.count, 44_100 - 2426); XCTAssertEqual(k.pause, 0); XCTAssertEqual(k.ton.last!, 0, accuracy: 0.001)
        XCTAssertEqual(Klang.naht([], pause: -0.055, rate: 44_100).ton, [])
    }
    func testGleichesTempo() {
        let satz = "Morgen um halb zehn ist noch nichts eingetragen."
        XCTAssertEqual(Fluss.takt(satz, dauer: 3.41), 1, accuracy: 0.01)
        XCTAssertEqual(Fluss.takt(satz, dauer: 3.8), 0.937, accuracy: 0.01, "gedehnt: wird kürzer")
        XCTAssertGreaterThan(Fluss.takt(satz, dauer: 3), 1.05)
        XCTAssertEqual(Fluss.takt(satz, dauer: 1), 1.15); XCTAssertEqual(Fluss.takt(satz, dauer: 30), 0.88); XCTAssertEqual(Fluss.takt(satz, dauer: 0), 1)
        XCTAssertEqual(Fluss.raum(1.8), 0.3, accuracy: 1e-9); XCTAssertEqual(Fluss.raum(3.4), 0)
    }
    func testSatzzeichenSindZuHoeren() {
        func pausen(_ t: String) -> [Double] { Satzzeichen.lies(t).luft.map { ($0.pause * 100).rounded() / 100 } }
        XCTAssertEqual(pausen("Ja. Geht das? Gut: Morgen kommt er, und dann reden wir."), [0.37, 0.45, 0.3, 0.18])
        XCTAssertEqual(pausen("Guten Tag, Sürr."), [0.04], "vor der Anrede fast keine"); XCTAssertEqual(Satzzeichen.lies("Guten Tag, Sürr.").text, "Guten Tag, Sürr.")
        XCTAssertEqual(pausen("Auf der Liste stehen Brot, Milch, Eier und Käse."), [0.12, 0.12])
        XCTAssertGreaterThan(Satzzeichen.ruhe(".", satz: 80), Satzzeichen.ruhe(".", satz: 12) + 0.08, "nach einem langen Satz länger")
        XCTAssertEqual(Satzzeichen.lies("Morgen kommt er, und dann reden wir.").text, "Morgen kommt er;, und dann reden wir.")
        XCTAssertEqual(Satzzeichen.lies("Kurz gesagt: Es lohnt sich.").text, "Kurz gesagt:. Es lohnt sich.")
        XCTAssertEqual(Satzzeichen.lies("Auf der Liste stehen Brot, Milch, Eier und Käse.").text.replacingOccurrences(of: ";,", with: ","), "Auf der Liste stehen Brot, Milch, Eier und Käse.")
        for t in ["Das sind 3,5 Prozent.", "Nur ein Satz.", "Das ist z. B. heute so.", "Guten Tag Dr. Berger."] { XCTAssertEqual(pausen(t), [], t) }
        XCTAssertGreaterThan(Satzzeichen.lies("Morgen kommt er, und dann reden wir. Gut.", tempo: 1.6).luft[0].pause, 0.14, "auch schnell gesprochen hörbar")
        let m = Satzzeichen.zuordnen([(0.5, 0.57), (1.5, 1.9), (2.6, 2.67)], [.init(15, 0.33)], laenge: 3.4, buchstaben: 32)
        XCTAssertEqual(m, [1: 0], "die Pause gehört zum Zeichen und nicht zum Knacken eines Mitlauts")
        let rate = 44_100, laut = [Float](repeating: 0.5, count: rate), ton = laut + [Float](repeating: 0, count: rate * 15 / 100) + laut
        func atme(_ x: [Float], _ pause: Double?) -> Double { Double(Satzzeichen.atme(x, rate: 44_100, luft: pause.map { [.init(10, $0)] } ?? [], buchstaben: 20).count) / 44_100 }
        XCTAssertEqual(atme(ton, 0.6), 2.515, accuracy: 0.006, "zu kurz: wird länger")
        XCTAssertEqual(atme(ton, 0.1), 2.12, accuracy: 0.006, "zu lang: wird kürzer")
        XCTAssertEqual(atme(ton, nil), 2.075, accuracy: 0.006, "ohne Zeichen höchstens ein Verschlusslaut")
        XCTAssertEqual(Satzzeichen.atme(ton, rate: 44_100, luft: [.init(10, 0.6)], buchstaben: 20).filter { $0 == 0.5 }.count, 2 * rate, "der Ton bleibt unverändert")
        // Ein Satzende ganz ohne Stille bekommt seine Pause an der leisesten Stelle, ein Komma nicht, und mitten im lauten Ton geschieht nichts.
        let fast = laut + [Float](repeating: 0.01, count: 1323) + laut
        XCTAssertEqual(atme(fast, 0.5), 2.525, accuracy: 0.006); XCTAssertEqual(atme(fast, 0.18), 2.03, accuracy: 0.001); XCTAssertEqual(atme(laut + laut, 0.5), 2)
    }
    /// Spielt eine Rede nach: ein Rechner, der `je` Sekunden je Sekunde Ton braucht, und ein Band. Liefert den Beginn und jede Stille zwischen zwei Stücken.
    private func spiele(_ dauern: [Double], je: Double, pause: Double = 0.44) -> (beginn: Double, still: [Double]) {
        var uhr = 0.0, da: [Double] = [], bandEnde = -1.0, beginn = -1.0, still: [Double] = [], naechstes = 0
        for d in dauern { uhr += je * (d + Fluss.rand); da.append(uhr) }
        var t = 0.0
        while naechstes < dauern.count, t < 200 {
            while naechstes < dauern.count, da[naechstes] <= t {
                let steht = bandEnde < t + 0.03, offen = da.firstIndex { $0 > t }, seit = offen.map { $0 == 0 ? 0 : da[$0 - 1] } ?? t
                let l = (naechstes..<dauern.count).map { Fluss.Stueck(dauer: dauern[$0], pause: pause, fertig: da[$0] <= t) }
                let p = Fluss.plan(l, je: je, gerechnet: t - seit, ab: steht ? 0 : bandEnde - t, nachSatz: !steht && beginn >= 0)
                if steht, p.warte > 0.04 { break }
                let von = steht ? t : bandEnde + p.atem
                if beginn < 0 { beginn = von } else { still.append(von - bandEnde + pause) }
                bandEnde = von + dauern[naechstes] + pause
                naechstes += 1
            }
            t += 0.02
        }
        return (beginn, still)
    }
    func testKeinHaken() {
        let rede = [1.8, 3.2, 2.4, 4.1, 2.9, 3.6]
        for je in [0.1, 0.2, 0.4] {
            let r = spiele(rede, je: je)
            XCTAssertLessThan(r.beginn, je * (rede[0] + Fluss.rand) + 0.05, "sofort, sobald das erste Stück fertig ist")
            XCTAssertEqual(r.still.count, 5); XCTAssertLessThan(r.still.max()!, 0.45)
        }
        var vorher = 0.0
        for je in [0.8, 0.9, 1, 1.15, 1.3] {
            let r = spiele(rede, je: je)
            XCTAssertEqual(r.still.count, 5, "\(je)")
            // Vier Hundertstel sind im Plan erlaubt, zwei misst diese Uhr ungenau.
            XCTAssertLessThan(r.still.max()!, 0.44 + Fluss.atem + 0.061, "keine Lücke bei Faktor \(je)")
            XCTAssertGreaterThanOrEqual(r.beginn, vorher); vorher = r.beginn
            XCTAssertLessThan(r.beginn, je * rede.reduce(0) { $0 + $1 + Fluss.rand }, "nicht erst, wenn alles gerechnet ist")
        }
    }
    func testPlanOhneOffenes() {
        let p = Fluss.plan([.init(dauer: 2, pause: 0.44, fertig: true)], je: 2)
        XCTAssertEqual(p.warte, 0); XCTAssertEqual(p.atem, 0)
        XCTAssertEqual(Fluss.plan([], je: 1).warte, 0)
    }
}

final class ZuhoerenTests: XCTestCase {
    func testRufwort() {
        XCTAssertEqual(Rufwort.rest("Hey Leo, wie wird das Wetter?"), "wie wird das Wetter?")
        XCTAssertEqual(Rufwort.rest("hey lio"), "")
        XCTAssertEqual(Rufwort.rest("Helio ruf Papa an"), "ruf Papa an")
        for t in ["Leonie ist geladen", "Hey Leon, komm mal", "Hey Leonie", "Ich sagte hey Leo", "Leo ist ein Sternzeichen", "Hey Leute", ""] { XCTAssertNil(Rufwort.rest(t), t) }
        XCTAssertTrue(Rufwort.enthalten("und dann hey Leo wie spät")); XCTAssertFalse(Rufwort.enthalten("Die Aktion läuft, hey Leute")); XCTAssertFalse(Rufwort.enthalten("Hey Leonie"))
        // Verhört zählt nur, wenn der Baustein den Ruf schon gehört hat.
        XCTAssertTrue(Rufwort.enthalten("Hey Lia, wie spät ist es")); XCTAssertNil(Rufwort.imText("Hey Lia, wie spät ist es")); XCTAssertEqual(Rufwort.ohne("Hey Lia, wie spät ist es"), "wie spät ist es")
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
        XCTAssertFalse(w.beginnt(d("2026-12-31T06:00"), kalender: k) { $0 == "2026-12-31" }, "die Seite war schneller")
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
        XCTAssertEqual(p.map(\.id), ["ee1", "fristen-f3", "fristen-f2", "fristen-f1"])
        XCTAssertEqual(p[1].zeit, d("2026-12-30T08:30")); XCTAssertEqual(p[1].text, "Zahnarzt um 09:30 Uhr")
        XCTAssertEqual(p[2].zeit, d("2027-01-02T09:00"))
        XCTAssertEqual(p[3].zeit, d("2027-01-06T09:00")); XCTAssertEqual(p[3].text, "Handyvertrag, Frist am 20.1.")
    }
}

final class SprachenTests: XCTestCase {
    func testKuerzel() {
        for (k, s) in ["de-DE": "de", "nb-NO": "no", "fil-PH": "tl", "fi-FI": "fi", "zh-CN": "zh", "zh-Hant-TW": "zh", "zh-HK": "yue", "he-IL": "he", "th": "th", "": ""] { XCTAssertEqual(Sprachen.kuerzel(k), s, k) }
        XCTAssertFalse(Sprachen.eigene.contains("tl"))
        XCTAssertFalse(Sprachen.eigene.contains("zh"))
    }
    func testChinesischTeiltSich() {
        XCTAssertEqual(Saetze.teile("你好。请给我一杯水！谢谢").map(\.text), ["你好。", "请给我一杯水！", "谢谢"])
        let lang = String(repeating: "我想要一杯水，", count: 50), l = Saetze.teile(lang)
        XCTAssertGreaterThan(l.count, 1)
        XCTAssertEqual(l.map(\.text).joined(), lang, "nichts geht verloren")
    }
}

final class WetterTests: XCTestCase {
    func testForm() throws {
        let j = try Wert(json: #"{"utc_offset_seconds":3600,"current":{"time":"2026-12-29T09:15","temperature_2m":4.4,"apparent_temperature":0.6,"weather_code":61,"wind_speed_10m":17.3},"daily":{"time":["2026-12-29","2026-12-30"],"weather_code":[61,777],"temperature_2m_max":[7.2,8],"temperature_2m_min":[3.6,2],"precipitation_probability_max":[80,null]}}"#)
        let w = Wetter.wert(j, ort: .init(name: "Musterstadt", breite: 50.123456, laenge: 10.987654))
        XCTAssertEqual([w["ort"], w["breite"], w["laenge"]], ["Musterstadt", 50.12, 10.99], "der Ort nur auf einen Kilometer genau")
        XCTAssertEqual(w["jetzt"], ["grad": 4, "gefuehlt": 1, "lage": "leichter Regen", "wind": 17])
        XCTAssertEqual(w["stand"], "2026-12-29T09:15:00+01:00")
        XCTAssertEqual(w["tage"][0], ["tag": "2026-12-29", "min": 4, "max": 7, "lage": "leichter Regen", "regen": 80])
        XCTAssertEqual(w["tage"][1], ["tag": "2026-12-30", "min": 2, "max": 8], "was fehlt, fehlt")
    }
}

final class StimmwahlTests: XCTestCase {
    /// Drei Sprecher, Tabellen 2×2 und 1×2, Werte zum Nachrechnen.
    private func datei() -> Data {
        var d = Data()
        for v in [3, 2, 2, 3, 1, 2] { withUnsafeBytes(of: Int64(v).littleEndian) { d.append(contentsOf: $0) } }
        let z: [Float] = [1, 2, 3, 4, 10, 20, 30, 40, 100, 200, 300, 400, 5, 6, 50, 60, 500, 600]
        for v in z { withUnsafeBytes(of: v.bitPattern.littleEndian) { d.append(contentsOf: $0) } }
        return d
    }
    private func zahlen(_ d: Data) -> [Float] { let b = Data(d.dropFirst(48)); return (0..<b.count / 4).map { i in b.withUnsafeBytes { Float(bitPattern: UInt32(littleEndian: $0.loadUnaligned(fromByteOffset: i * 4, as: UInt32.self))) } } }

    func testMischen() throws {
        let w = try Stimmwahl(try Wert(json: #"{"stimmen":[{"name":"Leo","klang":{"0":0.5,"2":0.5}},{"name":"Tiefer","klang":{"1":1}}],"rechnen":{"app":{"schritte":6}}}"#))
        XCTAssertEqual(w.schritte, 6)
        XCTAssertEqual(w.tempo, 1)
        let neu = try w.datei(datei())
        XCTAssertEqual(neu.prefix(8), Data([2, 0, 0, 0, 0, 0, 0, 0]))
        XCTAssertEqual(zahlen(neu), [50.5, 101, 151.5, 202, 10, 20, 30, 40, 252.5, 303, 50, 60])
        XCTAssertEqual(w.nummer("tiefer"), 1)
        XCTAssertEqual(w.nummer(7), 0)
        XCTAssertEqual(w.nummer(.nichts), 0)
    }
    func testKaputteDateienWerdenAbgelehnt() throws {
        let w = try Stimmwahl(["stimmen": [["name": "Leo", "klang": ["9": 1]]]])
        XCTAssertThrowsError(try w.datei(datei()), "Sprecher 9 gibt es nicht")
        let gut = try Stimmwahl(["stimmen": [["klang": ["0": 1]]]])
        XCTAssertThrowsError(try gut.datei(datei().dropLast()))
        XCTAssertThrowsError(try gut.datei(Data(repeating: 255, count: 400)))
        XCTAssertThrowsError(try Stimmwahl(["stimmen": []]))
    }
}

final class KlangTests: XCTestCase {
    func testHoeherUndKuerzer() {
        let rate = 44_100.0, t = (0..<44_100).map { Float(sin(2 * Double.pi * 200 * Double($0) / rate)) }
        for h in [0.88, 1.16] {
            let k = Klang.hoeher(t, h)
            XCTAssertEqual(Double(k.count), 44_100 / h, accuracy: 2)
            let nullen = zip(k, k.dropFirst()).filter { $0 < 0 && $1 >= 0 }.count
            XCTAssertEqual(Double(nullen) / (Double(k.count) / rate), 200 * h, accuracy: 1.5, "Ton um den Faktor höher")
            XCTAssertEqual(k.map(abs).max()!, 1, accuracy: 0.01)
        }
        XCTAssertEqual(Klang.hoeher(t, 1), t)
    }
    private func welle(_ f: Double, _ n: Int = 44_100, _ staerke: Double = 0.2) -> [Float] { (0..<n).map { Float(staerke * sin(2 * Double.pi * f * Double($0) / 44_100)) } }
    private func pegel(_ x: ArraySlice<Float>) -> Double { let q = x.reduce(0.0) { $0 + Double($1 * $1) }; return (q / Double(x.count)).squareRoot() }
    func testRegler() {
        for (f, hoch, db, soll) in [(60.0, false, 3.0, 3.0), (6000.0, false, 3.0, 0.0), (12_000.0, true, -4.0, -4.0), (300.0, true, -4.0, 0.0)] {
            var x = welle(f)
            let vor = pegel(x[8000...])
            Klang.regler(&x, 44_100, hoch ? 4500 : 250, db, hoch: hoch)
            XCTAssertEqual(20 * log10(pegel(x[8000...]) / vor), soll, accuracy: 0.35, "\(f) Hz")
        }
    }
    func testSchliff() {
        let still = [Float](repeating: 0, count: 22_050)
        // Verstärkt wird höchstens dreifach, gesenkt höchstens auf sechs Zehntel: Leise und laut rücken zusammen, ohne dass Rauschen hochkommt.
        for (staerke, soll) in [(0.05, 0.106), (0.2, 0.176), (0.9, 0.382)] {
            let t = Klang.schliff(still + welle(200, 44_100, staerke) + still, rate: 44_100)
            XCTAssertEqual(Double(t.count), 44_100, accuracy: 5000, "Stille am Rand ist weg")
            XCTAssertLessThan(t.map(abs).max()!, 0.95)
            XCTAssertEqual(pegel(t[4000..<40_000]), soll, accuracy: 0.01)
            XCTAssertEqual(t.first!, 0); XCTAssertEqual(t.last!, 0)
        }
        XCTAssertEqual(Klang.schliff(still, rate: 44_100), [])
        XCTAssertEqual(Klang.schliff([], rate: 44_100), [])
        XCTAssertEqual(Double(Klang.schliff(welle(200), rate: 44_100, hoehe: 0.9, waerme: [2.5, -2]).count), 49_000, accuracy: 300)
    }
    func testZuKurz() {
        XCTAssertEqual(Klang.hoeher([1, 2], 1.1), [1, 2])
    }
}

final class GespraechTests: XCTestCase {
    func testGeduld() {
        for t in ["Stopp", "Hey Leo, mach das Licht an", "Wie wird das Wetter morgen?", "Stell einen Timer auf zehn Minuten", "Ja."] { XCTAssertLessThan(Geduld.sekunden(t), 0.6, t) }
        for t in ["Erinnere mich daran, dass", "Ruf mal bitte die", "Schreib Mama, ich komme später und", "Hey Leo, stell"] { XCTAssertGreaterThan(Geduld.sekunden(t), 1.2, t) }
        XCTAssertEqual(Geduld.sekunden("Hey Leo"), 0.7)
        XCTAssertEqual(Geduld.sekunden("Was hältst du von der Idee"), 0.7)
    }
    func testEcho() {
        let gesagt = "Morgen wird es in München sonnig, bei höchstens zweiundzwanzig Grad. Abends ziehen Wolken auf."
        XCTAssertTrue(Echo.istEigenes("wird es in München sonnig bei höchstens", gesagt))
        XCTAssertTrue(Echo.istEigenes("Es in München sonnig bei höchsten zweiundzwanzig gerade", gesagt), "Hörfehler zählen nicht")
        XCTAssertFalse(Echo.istEigenes("Stopp", gesagt))
        XCTAssertFalse(Echo.istEigenes("Nein, ich meinte Hamburg", gesagt))
        XCTAssertFalse(Echo.istEigenes("Und in Berlin?", gesagt))
        XCTAssertFalse(Echo.istEigenes("Wie wird es denn morgen in Hamburg", gesagt))
        XCTAssertFalse(Echo.istEigenes("", gesagt))
        XCTAssertFalse(Echo.istEigenes("Hallo", ""))
    }
    func testPauseLaesstSichVerlaengern() {
        var p = Sprechpause(ende: 0.5)
        for _ in 0..<30 { _ = p.nimm(-60, dauer: 0.02) }
        var beginn = false
        for _ in 0..<30 { if p.nimm(-20, dauer: 0.02) == .beginnt { beginn = true } }
        XCTAssertTrue(beginn)
        p.ende = 1.5
        for _ in 0..<50 { XCTAssertNil(p.nimm(-60, dauer: 0.02)) }
        p.ende = 0.5
        XCTAssertEqual(p.nimm(-60, dauer: 0.02), .endet)
    }
}

final class KopfhoererTests: XCTestCase {
    func testSchwaechereSeiteZaehlt() throws {
        let w = try Wert(json: #"{"SPBluetoothDataType":[{"device_connected":[{"Ohrstöpsel":{"device_batteryLevelCase":"3 %","device_batteryLevelLeft":"82%","device_batteryLevelRight":"15 %","device_minorType":"Headphones"}},{"Maus":{"device_batteryLevelMain":"50 %","device_minorType":"Mouse"}},{"Alt":{"device_minorType":"Headset"}}],"device_not_connected":[{"Weg":{"device_minorType":"Headphones"}}]}]}"#)
        XCTAssertEqual(Kopfhoerer.lies(w), [.init(name: "Alt", akku: nil), .init(name: "Ohrstöpsel", akku: 15)])
        XCTAssertEqual(Kopfhoerer.lies(.nichts), [])
    }
}
final class RingTests: XCTestCase {
    func testBehaeltDasEnde() {
        var r = Ringpuffer(anzahl: 5)
        [1, 2, 3, 4, 5, 6, 7].withUnsafeBufferPointer { r.nimm($0) }
        XCTAssertEqual(r.inhalt, [3, 4, 5, 6, 7])
        r.behalte(2); XCTAssertEqual(r.inhalt, [6, 7])
        [8].withUnsafeBufferPointer { r.nimm($0) }; XCTAssertEqual(r.inhalt, [6, 7, 8])
        r.behalte(9); XCTAssertEqual(r.inhalt, [6, 7, 8])
        r.leere(); XCTAssertEqual(r.inhalt, [])
    }
    func testVonVornKenntDasRauschen() {
        var p = Sprechpause(ende: 0.5)
        for _ in 0..<400 { _ = p.nimm(-44, dauer: 0.02) }
        XCTAssertFalse(p.spricht); XCTAssertEqual(p.grund, -44, accuracy: 1)
        XCTAssertNil(p.nimm(-20, dauer: 0.02)); XCTAssertNil(p.nimm(-20, dauer: 0.02)); XCTAssertEqual(p.nimm(-20, dauer: 0.02), .beginnt)
        p.vonVorn(ende: 0.5)
        XCTAssertFalse(p.spricht); XCTAssertEqual(p.grund, -44, accuracy: 1)
        for _ in 0..<50 { XCTAssertNil(p.nimm(-44, dauer: 0.02)) }
    }
}

final class RufImTextTests: XCTestCase {
    func testNurAmSatzanfang() {
        XCTAssertEqual(Rufwort.imText("Moment. Hey Leo, wie spät ist es?"), "wie spät ist es?")
        XCTAssertEqual(Rufwort.imText("Ja! Hey, Lio"), "")
        XCTAssertNil(Rufwort.imText("Dann sage ich hey Leo und er antwortet."))
        XCTAssertNil(Rufwort.imText("Das ist gut. Er heißt Leo."))
        XCTAssertNil(Rufwort.imText(""))
    }
    /// Wenn der sparsame Baustein den Ruf gehört hat, zählt nur noch, was danach kam.
    func testOhneRuf() {
        XCTAssertEqual(Rufwort.ohne("Hey Leo, wie ist das Wetter?"), "wie ist das Wetter?")
        XCTAssertEqual(Rufwort.ohne("und so weiter hey Leo stell einen Timer"), "stell einen Timer")
        XCTAssertEqual(Rufwort.ohne("Heile, ruf Papa an"), "ruf Papa an")
        XCTAssertEqual(Rufwort.ohne("Hey, leg, was steht heute an?"), "was steht heute an?")
        XCTAssertEqual(Rufwort.ohne("Hey"), "")
        XCTAssertEqual(Rufwort.ohne("Wie spät ist es?"), "Wie spät ist es?")
        XCTAssertEqual(Rufwort.ohne("Ihr Termin um neun"), "Ihr Termin um neun")
        // Der Baustein allein genügt nur, wenn nicht gerade ein anderer Satz läuft.
        for w in ["und dann sind wir gestern noch", "Die Regierung hat heute beschlossen dass", "das haben wir hier hin gestellt"] { XCTAssertTrue(Rufwort.mitten(w), w) }
        for w in ["", "Hey", "Hey Leo", "wie bitte", "und so weiter hey Leo", "ich komme gleich hey", "ja gut bis dann hei lio"] { XCTAssertFalse(Rufwort.mitten(w), w) }
    }
}

final class NachrichtentextTests: XCTestCase {
    /// Aufbau wie in der Ablage von Nachrichten, Inhalt erfunden.
    private func eintrag(_ text: String, _ art: [UInt8] = [0x01, 0x94, 0x84, 0x01, 0x2B]) -> [UInt8] {
        let t: [UInt8] = Array(text.utf8)
        let n: Int = t.count
        // Schritt für Schritt: Eine lange Kette mit „+“ schafft der Übersetzer auf Linux nicht in vertretbarer Zeit.
        var l: [UInt8] = []
        if n < 0x80 { l = [UInt8(n)] }
        else if n < 0x8000 { l = [0x81, UInt8(n & 255), UInt8(n >> 8)] }
        else { l = [0x82, UInt8(n & 255), UInt8((n >> 8) & 255), UInt8((n >> 16) & 255), 0] }
        var d: [UInt8] = [0x04, 0x0B]
        d += Array("streamtyped".utf8)
        d += [0x81, 0xE8, 0x03, 0x84, 0x01, 0x40, 0x84, 0x84, 0x84, 0x12] as [UInt8]
        d += Array("NSAttributedString".utf8)
        d += [0x00, 0x84, 0x84, 0x08] as [UInt8]
        d += Array("NSObject".utf8)
        d += [0x00, 0x85, 0x92, 0x84, 0x84, 0x84, 0x08] as [UInt8]
        d += Array("NSString".utf8)
        d += art
        d += l
        d += t
        d += [0x86, 0x84, 0x02, 0x69, 0x49, 0x01] as [UInt8]
        return d
    }
    func testLaengen() {
        for t in ["Bin gleich da.", "Kommst du? 😀 Größe passt", String(repeating: "ä", count: 90), String(repeating: "lang ", count: 9000)] { XCTAssertEqual(Nachrichtentext.aus(eintrag(t)), t) }
        XCTAssertEqual(Nachrichtentext.aus(eintrag("Hallo", [0x01, 0x95, 0x84, 0x01, 0x2B])), "Hallo")
    }
    func testKaputt() {
        XCTAssertNil(Nachrichtentext.aus([]))
        XCTAssertNil(Nachrichtentext.aus([1, 2, 3]))
        let marke: [UInt8] = Array("NSString".utf8)
        let rest: [[UInt8]] = [[], [0x2B], [0x2B, 0x40, 65], [0x2B, 0x81, 0xFF], [0x2B, 0x82, 0xFF, 0xFF, 0xFF, 0xFF], [0x2B, 0x90, 65]]
        for r in rest { XCTAssertNil(Nachrichtentext.aus(marke + r)) }
        XCTAssertNil(Nachrichtentext.ausHex("0g")); XCTAssertNil(Nachrichtentext.ausHex("abc")); XCTAssertNil(Nachrichtentext.ausHex(""))
    }
    func testLesbar() {
        let hex = eintrag("Bis morgen").map { String(format: "%02X", $0) }.joined()
        XCTAssertEqual(Nachrichtentext.lesbar(nil, hex), "Bis morgen"); XCTAssertEqual(Nachrichtentext.lesbar("", hex), "Bis morgen"); XCTAssertEqual(Nachrichtentext.lesbar("Alt", hex), "Alt")
        XCTAssertEqual(Nachrichtentext.lesbar("\u{FFFC}", ""), "(Bild oder Anhang)"); XCTAssertEqual(Nachrichtentext.lesbar("\u{FFFC}Schau mal", nil), "Schau mal"); XCTAssertEqual(Nachrichtentext.lesbar(nil, nil), "(Bild oder Anhang)")
    }

    func testLinkZurBesprechung() {
        XCTAssertNil(Treffpunkt.link(nil, "", "Raum 3"))
        XCTAssertEqual(Treffpunkt.link(nil, "Raum 3", "Jetzt teilnehmen<https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=%7b%7d>"), "https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=%7b%7d")
        XCTAssertEqual(Treffpunkt.link("https://eu01web.zoom.us/j/123?pwd=a.1."), "https://eu01web.zoom.us/j/123?pwd=a.1")
        for u in ["https://teams.microsoft.com.boese.example/l", "https://boese.example/zoom.us/j/1", "http://zoom.us/j/1", "https://nichtzoom.us/j/1", "https://zoom.us@boese.example/j/1"] { XCTAssertNil(Treffpunkt.link(u), u) }
    }
}

import XCTest
@testable import IonKern

final class BerichtTests: XCTestCase {
    private var k: Calendar { var k = Calendar(identifier: .gregorian); k.timeZone = TimeZone(identifier: "Europe/Berlin")!; return k }
    private func d(_ t: String) -> Date { Zeit.lies(t, kalender: k)! }

    func testGanz() {
        let listen: [String: [Wert]] = [
            "einst": [["id": "haupt", "anrede": "Sir", "name": "Muster"]],
            "fristen": [["art": "Rechnung", "name": "Strom", "datum": "2026-12-28"], ["art": "Vertrag", "name": "Handy", "datum": "2027-02-01"], ["art": "Geburtstag", "name": "Oma", "datum": "1950-12-29"], ["art": "Termin", "name": "Zahnarzt", "datum": "2026-12-29T15:30"]],
            "aufgaben": [["text": "Referat abgeben", "frist": "2026-12-29"], ["text": "Zimmer aufräumen"], ["text": "Erledigtes", "frist": "2026-12-29", "fertig": true]]]
        let wetter: Wert = ["ort": "Köln", "jetzt": ["grad": 4, "lage": "bedeckt"], "tage": [["tag": "2026-12-29", "max": 8, "regen": 70]]]
        let termine: [Wert] = [["titel": "Mathe", "beginn": "2026-12-29T08:00:00+01:00"], ["titel": "Ferien", "beginn": "2026-12-29T00:00:00+01:00", "ganztaegig": true], ["titel": "Frühsport", "beginn": "2026-12-29T06:00:00+01:00"]]
        XCTAssertEqual(Bericht.text(jetzt: d("2026-12-29T07:05"), kalender: k, wetter: wetter, termine: termine) { listen[$0] ?? [] },
                       "Guten Morgen, Sir. Es ist Dienstag, 29. Dezember. In Köln sind es gerade 4 Grad, bedeckt, heute werden es bis zu 8, mit 70 Prozent Regenwahrscheinlichkeit. Auf dem Plan stehen Ferien, Mathe um 8 Uhr und Zahnarzt um 15 Uhr 30. Fällig sind Strom und Referat abgeben. Oma hat heute Geburtstag.")
    }
    func testNurWasBekanntIst() {
        XCTAssertEqual(Bericht.text(jetzt: d("2026-12-29T19:00"), kalender: k, wetter: .nichts, termine: nil) { _ in [] }, "Guten Abend. Es ist Dienstag, 29. Dezember.")
        XCTAssertTrue(Bericht.text(jetzt: d("2026-12-29T12:00"), kalender: k, wetter: .nichts, termine: []) { _ in [] }.hasSuffix("Termine gibt es heute keine."))
        XCTAssertEqual(Bericht.wettersatz(["jetzt": ["grad": -1], "tage": [["tag": "x", "max": -3]]], tag: "x"), "Draußen ist es gerade minus 1 Grad, wärmer wird es heute nicht.")
    }
    func testSchlaf() {
        let a = Date(timeIntervalSince1970: 1_800_000_000)
        func m(_ von: Double, _ bis: Double) -> (von: Date, bis: Date) { (a.addingTimeInterval(von * 60), a.addingTimeInterval(bis * 60)) }
        XCTAssertEqual(Schlaf.stunden([m(0, 120), m(30, 90), m(100, 180), m(200, 260)]), 4)
        XCTAssertEqual(Schlaf.stunden([]), 0)
        XCTAssertEqual(Schlaf.nacht(d("2026-12-28T23:10"), kalender: k), "2026-12-29")
        XCTAssertEqual(Schlaf.nacht(d("2026-12-29T06:40"), kalender: k), "2026-12-29")
    }
}

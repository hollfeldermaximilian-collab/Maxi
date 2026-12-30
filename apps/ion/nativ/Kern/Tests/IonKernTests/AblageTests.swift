import XCTest
@testable import IonKern

final class AblageTests: XCTestCase {
    final class Uhr: @unchecked Sendable { var t = 1_798_000_000_000.0; @Sendable func jetzt() -> Double { t } }

    func testSchreibenLesenLoeschen() throws {
        let u = Uhr(), a = Ablage(ordner: nil, jetzt: u.jetzt)
        try a.setze("aufgaben", "a1", ["text": "Milch", "id": "egal", "weg": true])
        XCTAssertEqual(a.lies("aufgaben"), [["id": "a1", "text": "Milch", "geaendert": .zahl(u.t)]])
        try a.setze("aufgaben", "a1", ["text": "Butter"])
        XCTAssertEqual(a.lies("aufgaben")[0]["geaendert"].alsZahl, u.t + 1, "neue Fassung ist immer jünger")
        a.loesche("aufgaben", "a1")
        XCTAssertEqual(a.lies("aufgaben"), [])
        XCTAssertThrowsError(try a.setze("../boese", "x", [:]))
        XCTAssertThrowsError(try a.setze("a", "", [:]))
    }

    func testDateienUeberleben() throws {
        let o = FileManager.default.temporaryDirectory.appendingPathComponent("ion-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: o) }
        let a = Ablage(ordner: o)
        try a.setze("kontakte", "k1", ["name": "Lena „B“"])
        a.sichere()
        XCTAssertEqual(Ablage(ordner: o).lies("kontakte")[0]["name"], "Lena „B“")
        try Data("{kaputt".utf8).write(to: o.appendingPathComponent("fristen.json"))
        XCTAssertEqual(Ablage(ordner: o).lies("fristen"), [])
        XCTAssertTrue(try FileManager.default.contentsOfDirectory(atPath: o.path).contains { $0.hasPrefix("fristen.beschaedigt") }, "Beschädigtes wird aufgehoben, nicht überschrieben")
    }

    func testGeloeschtesBleibtWeg() throws {
        let o = FileManager.default.temporaryDirectory.appendingPathComponent("ion-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: o) }
        let a = Ablage(ordner: o)
        try a.setze("l", "x", ["t": 1]); try a.setze("l", "y", ["t": 2]); a.sichere()
        a.loesche("l", "x"); a.sichere()
        XCTAssertEqual(Ablage(ordner: o).lies("l").map { $0["id"] }, ["y"])
        // Frühere Fassungen schrieben statt dessen eine Marke in die Datei.
        try Data(#"{"alt":{"weg":true,"geaendert":5},"neu":{"t":3,"geaendert":6}}"#.utf8).write(to: o.appendingPathComponent("l.json"))
        XCTAssertEqual(Ablage(ordner: o).lies("l").map { $0["id"] }, ["neu"])
    }

    func testMeldetNurWirklicheAenderungen() throws {
        final class Buch: @unchecked Sendable { var zeilen: [String] = [] }
        let a = Ablage(ordner: nil), b = Buch()
        a.beiAenderung = { b.zeilen.append("\($0) \($1)") }
        try a.setze("l", "x", ["t": 1]); a.loesche("l", "x"); a.loesche("l", "x"); a.loesche("fehlt", "x")
        _ = try a.uebernimm(["ion": ["l": [["id": "z"], ["id": "w", "weg": true]]]])
        XCTAssertEqual(b.zeilen, ["l false", "l false", "l true"], "nur die Übernahme ist der Seite neu")
        XCTAssertEqual(a.lies("l").map { $0["id"] }, ["z"], "Marken aus einer Sicherung sind keine Einträge")
    }

    func testUebernahmeAusSicherung() throws {
        let u = Uhr(), a = Ablage(ordner: nil, jetzt: u.jetzt)
        try a.setze("aufgaben", "a2", ["text": "neuer auf dem Gerät"])
        let s = try Wert(json: #"{"ion":{"aufgaben":[{"id":"a1","text":"Milch","zeit":1700000000000},{"id":"a2","text":"älter","zeit":1700000000000},{"text":"ohne Kennung"}],"kontakte":[{"id":"k","name":"Lena"}]},"einstellungen":{"name":"Test"}}"#)
        let r = try a.uebernimm(s)
        XCTAssertEqual(r.eintraege, 2); XCTAssertEqual(r.listen, 2)
        XCTAssertEqual(a.lies("aufgaben").compactMap { $0["text"].alsText }, ["Milch", "neuer auf dem Gerät"])
        XCTAssertThrowsError(try a.uebernimm(["foo": 1]))
        XCTAssertEqual(try Ablage(ordner: nil).uebernimm(["orion": ["aufgaben": [["id": "x"]]]]).eintraege, 1, "ältere Sicherungen gehen auch")
    }
}

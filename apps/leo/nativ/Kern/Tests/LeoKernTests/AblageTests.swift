import XCTest
@testable import LeoKern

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

    // MARK: Abgleich mit dem zweiten Gerät

    func testZweiGeraeteWerdenGleich() throws {
        let u = Uhr(), a = Ablage(ordner: nil, jetzt: u.jetzt), b = Ablage(ordner: nil, jetzt: u.jetzt)
        try a.setze("fakten", "1", ["text": "trinkt Tee"])
        u.t += 1000; try b.setze("fakten", "2", ["text": "mag Berge"]); try b.setze("kopplung", "mac", ["code": "geheim"])
        XCTAssertFalse(b.gesamt()["kopplung"].istObjekt, "was nur hier gilt, geht nicht mit")
        XCTAssertEqual(a.mische(b.gesamt()).neu, 1); XCTAssertEqual(b.mische(a.gesamt()).neu, 1)
        XCTAssertEqual(a.lies("fakten"), b.lies("fakten")); XCTAssertEqual(a.lies("fakten").count, 2)
        XCTAssertEqual(a.mische(b.gesamt()).neu, 0, "ein zweites Mal ändert nichts")
        u.t += 1000; a.loesche("fakten", "2")
        XCTAssertEqual(a.mische(b.gesamt()).neu, 0, "Gelöschtes kommt nicht zurück")
        XCTAssertEqual(b.mische(a.gesamt()).neu, 1); XCTAssertEqual(b.lies("fakten").map { $0["id"] }, ["1"])
    }

    func testBeideGeaendertNichtsGehtVerloren() throws {
        let u = Uhr(), a = Ablage(ordner: nil, jetzt: u.jetzt), b = Ablage(ordner: nil, jetzt: u.jetzt)
        try a.setze("notizen", "n", ["text": "alt"]); _ = b.mische(a.gesamt())
        let seit = u.t
        u.t += 1000; try a.setze("notizen", "n", ["text": "vom Mac"])
        u.t += 1000; try b.setze("notizen", "n", ["text": "vom PC"])
        let r = a.mische(b.gesamt(), seit: seit)
        XCTAssertEqual(r.neu, 1); XCTAssertEqual(r.doppelt, 1)
        XCTAssertEqual(a.lies("notizen")[0]["text"], "vom PC"); XCTAssertEqual(a.lies("ueberholt")[0]["alt"]["text"], "vom Mac")
        XCTAssertEqual(b.mische(a.gesamt(), seit: seit).neu, 0, "die jüngere Fassung bleibt")
    }

    func testEinFrischesGeraetUeberschreibtKeineEinstellungen() throws {
        let u = Uhr(), mac = Ablage(ordner: nil, jetzt: u.jetzt), pc = Ablage(ordner: nil, jetzt: u.jetzt)
        try mac.setze("einst", "haupt", ["name": "Erika", "humor": "trocken", "interessen": "", "freigaben": ["kalender": "immer"], "stand": .zahl(u.t)])
        u.t += 9000; try pc.setze("einst", "haupt", ["name": "", "humor": "aus", "interessen": "Rudern", "freigaben": ["mail": "frage"], "stand": .zahl(u.t)])
        u.t += 1000; XCTAssertEqual(pc.mische(mac.gesamt(), seit: 0).neu, 1)
        let e = pc.lies("einst")[0]
        XCTAssertEqual(e["name"], "Erika"); XCTAssertEqual(e["humor"], "trocken"); XCTAssertEqual(e["interessen"], "Rudern")
        XCTAssertEqual(e["freigaben"], ["mail": "frage"], "was auf dem Mac erlaubt ist, ist es deshalb nicht auf dem PC"); XCTAssertEqual(e["stand"].alsZahl, u.t)
        XCTAssertEqual(pc.lies("ueberholt")[0]["alt"]["humor"], "aus")
        XCTAssertEqual(mac.mische(pc.gesamt(), seit: u.t - 5000).neu, 1)
        XCTAssertEqual(mac.lies("einst")[0]["interessen"], "Rudern"); XCTAssertEqual(mac.lies("einst")[0]["freigaben"], ["kalender": "immer"])
        XCTAssertEqual(pc.mische(mac.gesamt(), seit: u.t).neu, 0, "danach ist Ruhe")
    }

    func testFremdeUhrUndFremderUnsinn() throws {
        let u = Uhr(), a = Ablage(ordner: nil, jetzt: u.jetzt)
        XCTAssertEqual(a.mische(["l": ["x": ["t": 1, "geaendert": .zahl(u.t + 9e9)]], "../boese": ["x": ["t": 1]], "kopplung": ["mac": ["code": "fremd"]], "m": ["y": 5, "z": ["weg": true, "geaendert": .zahl(u.t)]]]).neu, 1)
        XCTAssertEqual(a.lies("l")[0]["geaendert"].alsZahl, u.t, "eine vorgehende Uhr gewinnt nicht auf Dauer")
        XCTAssertEqual(a.namen, ["l"])
    }

    func testMarkenBleibenUndEineSicherungHoltZurueck() throws {
        let o = FileManager.default.temporaryDirectory.appendingPathComponent("ion-\(UUID().uuidString)"), u = Uhr()
        defer { try? FileManager.default.removeItem(at: o) }
        let a = Ablage(ordner: o, jetzt: u.jetzt)
        try a.setze("l", "x", ["t": 1]); a.loesche("l", "x"); a.sichere()
        XCTAssertEqual(Ablage(ordner: o, jetzt: u.jetzt).gesamt()["l"]["x"]["weg"].alsJa, true)
        u.t += Ablage.haltbar + 2
        XCTAssertFalse(Ablage(ordner: o, jetzt: u.jetzt).gesamt()["l"]["x"].istObjekt, "nach 90 Tagen ist die Marke weg")
        XCTAssertEqual(try a.uebernimm(["ion": ["l": [["id": "x", "t": 1, "geaendert": 5]]]]).eintraege, 1)
        XCTAssertEqual(a.lies("l")[0]["geaendert"].alsZahl, u.t)
    }
}

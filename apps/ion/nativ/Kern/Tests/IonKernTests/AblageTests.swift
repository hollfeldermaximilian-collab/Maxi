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
        XCTAssertEqual(a.stand()["aufgaben"]["a1"].alsZahl, u.t + 2, "Löschmarke bleibt")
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

    func testAlteLoeschmarkenVerschwinden() throws {
        let o = FileManager.default.temporaryDirectory.appendingPathComponent("ion-\(UUID().uuidString)"), u = Uhr()
        defer { try? FileManager.default.removeItem(at: o) }
        let a = Ablage(ordner: o, jetzt: u.jetzt)
        try a.setze("l", "x", ["t": 1]); a.loesche("l", "x"); a.sichere()
        XCTAssertFalse(Ablage(ordner: o, jetzt: u.jetzt).stand()["l"]["x"].istNichts)
        u.t += 91 * 86_400_000
        XCTAssertTrue(Ablage(ordner: o, jetzt: u.jetzt).stand()["l"]["x"].istNichts)
    }

    /// Zwei Geräte ändern getrennt voneinander, danach wissen beide dasselbe.
    func testAbgleichBeiderSeiten() throws {
        let u = Uhr(), mac = Ablage(ordner: nil, jetzt: u.jetzt), handy = Ablage(ordner: nil, jetzt: u.jetzt)
        func gleiche() { let m = mac.stand(), h = handy.stand(); let ausMac = mac.neuerAls(h), ausHandy = handy.neuerAls(m); handy.mische(ausMac, seit: u.t - 1000); mac.mische(ausHandy, seit: u.t - 1000) }
        try mac.setze("aufgaben", "gleich", ["text": "alt"]); gleiche()
        XCTAssertEqual(handy.lies("aufgaben").count, 1)
        u.t += 5000
        try mac.setze("aufgaben", "vomMac", ["text": "M"]); try handy.setze("aufgaben", "vomHandy", ["text": "H"])
        try mac.setze("aufgaben", "gleich", ["text": "Mac zuerst"]); u.t += 10; try handy.setze("aufgaben", "gleich", ["text": "Handy später"])
        gleiche()
        for a in [mac, handy] { XCTAssertEqual(Set(a.lies("aufgaben").compactMap { $0["text"].alsText }), ["M", "H", "Handy später"]) }
        XCTAssertEqual(mac.lies("verdraengt").map { $0["daten"]["text"] }, ["Mac zuerst"], "Verdrängtes geht nicht verloren")
        u.t += 5000; handy.loesche("aufgaben", "vomMac"); gleiche()
        XCTAssertEqual(mac.lies("aufgaben").count, 2, "Löschen kommt an")
        XCTAssertEqual(mac.neuerAls(handy.stand()).felder.filter { $0.key != "verdraengt" }, [:], "danach ist nichts mehr offen")
    }

    func testGleicheZeitGleicheWahl() throws {
        let u = Uhr(), a = Ablage(ordner: nil, jetzt: u.jetzt), b = Ablage(ordner: nil, jetzt: u.jetzt)
        try a.setze("l", "x", ["t": "eins"]); try b.setze("l", "x", ["t": "zwei"])
        let ausA: Wert = ["l": ["x": ["t": "eins", "geaendert": .zahl(u.t)]]], ausB: Wert = ["l": ["x": ["t": "zwei", "geaendert": .zahl(u.t)]]]
        a.mische(ausB); b.mische(ausA)
        XCTAssertEqual(a.lies("l"), b.lies("l"))
    }

    func testFremdesWirdGeprueft() {
        let u = Uhr(), a = Ablage(ordner: nil, jetzt: u.jetzt)
        XCTAssertEqual(a.mische(["../x": ["a": ["geaendert": 1]], "l": ["ohneZeit": ["t": 1], "zukunft": ["geaendert": .zahl(u.t * 2)], "text": "kein Objekt"], "verdraengt": ["a": ["geaendert": 5]]]), [])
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

final class VerbundTests: XCTestCase {
    func testKopplungUndSitzung() throws {
        let handy = Verbund.Bittsteller(ich: "h1", name: "iPhone")
        let mac = try Verbund.Gastgeber(bitte: handy.bitte, ich: "m1", name: "Mac")
        var (offen, kh) = try handy.weiter(mac.antwort)
        var km = try mac.fertig(offen)
        XCTAssertEqual(kh.zahl, km.zahl); XCTAssertEqual(kh.zahl.count, 6)
        XCTAssertEqual(kh.geheimnis, km.geheimnis); XCTAssertEqual(kh.wer, "m1"); XCTAssertEqual(km.name, "iPhone")
        XCTAssertEqual(try km.leitung.her.oeffne(kh.leitung.hin.verschliesse(Data("stimmt".utf8))), Data("stimmt".utf8))

        let ruf = Verbund.Anrufer(ich: "h1", geheimnis: kh.geheimnis)
        var ab = try Verbund.nimmAb(ruf.gruss) { $0 == "h1" ? km.geheimnis : nil }
        var l = try ruf.fertig(ab.antwort)
        for i in 0..<3 {
            XCTAssertEqual(try ab.leitung.her.oeffne(l.hin.verschliesse(Data("hin \(i)".utf8))), Data("hin \(i)".utf8))
            XCTAssertEqual(try l.her.oeffne(ab.leitung.hin.verschliesse(Data("her \(i)".utf8))), Data("her \(i)".utf8))
        }
        let einmal = try l.hin.verschliesse(Data("x".utf8))
        _ = try ab.leitung.her.oeffne(einmal)
        XCTAssertThrowsError(try ab.leitung.her.oeffne(einmal), "Wiederholtes wird abgelehnt")
    }
    func testFremdesGeraetUndFalschesGeheimnis() throws {
        let ruf = Verbund.Anrufer(ich: "fremd", geheimnis: Data(count: 32))
        XCTAssertThrowsError(try Verbund.nimmAb(ruf.gruss) { _ in nil })
        var ab = try Verbund.nimmAb(ruf.gruss) { _ in Data(repeating: 1, count: 32) }
        var l = try ruf.fertig(ab.antwort)
        XCTAssertThrowsError(try ab.leitung.her.oeffne(l.hin.verschliesse(Data("x".utf8))))
    }
    /// Wer sich dazwischensetzt, sieht zwei verschiedene Zahlen; wer sich umentscheidet, fliegt auf.
    func testDazwischen() throws {
        let handy = Verbund.Bittsteller(ich: "h", name: "iPhone"), boese = Verbund.Bittsteller(ich: "h", name: "iPhone")
        let falscherMac = try Verbund.Gastgeber(bitte: handy.bitte, ich: "m", name: "Mac"), mac = try Verbund.Gastgeber(bitte: boese.bitte, ich: "m", name: "Mac")
        let (_, a) = try handy.weiter(falscherMac.antwort)
        let (offenB, _) = try boese.weiter(mac.antwort)
        XCTAssertNotEqual(a.zahl, try mac.fertig(offenB).zahl)
        let (offenH, _) = try handy.weiter(mac.antwort)
        XCTAssertThrowsError(try mac.fertig(offenH), "Festlegung passt nicht")
    }
    func testRahmen() throws {
        var p = Verbund.rahmen(Data("ab".utf8)) + Verbund.rahmen(Data()) + Data([0, 0])
        XCTAssertEqual(try Verbund.entnimm(&p), Data("ab".utf8))
        XCTAssertEqual(try Verbund.entnimm(&p), Data())
        XCTAssertNil(try Verbund.entnimm(&p))
        var zuGross = Data([0x7F, 0, 0, 0])
        XCTAssertThrowsError(try Verbund.entnimm(&zuGross))
    }

    func testStandWirdErgaenzt() throws {
        let a = Ablage(ordner: nil, jetzt: { 1000 }), b = Ablage(ordner: nil, jetzt: { 2000 })
        try a.setze("aufgaben", "1", ["text": "Brot"])
        try b.setze("aufgaben", "2", ["text": "Milch"])
        let zuB = a.neuerAls(b.stand())
        b.mische(zuB)
        let stand = Ablage.ergaenze(b.stand(), um: zuB)
        XCTAssertEqual(a.neuerAls(stand), [:], "Schon Übertragenes geht nicht noch einmal hinaus")
        XCTAssertEqual(Ablage.ergaenze(.nichts, um: zuB)["aufgaben"]["1"], 1000)
    }
}

import XCTest
@testable import IonKern

final class StandTests: XCTestCase {
    private let t0 = Date(timeIntervalSince1970: 1_800_000_000)
    private func s(_ x: Double) -> Date { t0.addingTimeInterval(x) }
    private let still: Wert = ["offen": true, "modus": "bereit", "alles": false], ganz: Wert = ["offen": true, "modus": "bereit", "alles": true]

    func testEinGespraechVonAnfangBisEnde() {
        var g = Gespraechsstand()
        XCTAssertEqual(g.lage, .zu)
        XCTAssertTrue(g.nimm("ohr.stand", still, s(0)))
        XCTAssertEqual(g.lage, .bereit)
        XCTAssertFalse(g.nimm("ohr.pegel", ["wert": 0.4], s(0)))
        g.nimm("ohr.ruf", [:], s(1))
        XCTAssertEqual(g.lage, .hoert)
        g.nimm("ohr.stand", ganz, s(1.1))
        XCTAssertEqual(g.lage, .hoert)
        // Begrüßung
        g.nimm("stimme.beginnt", ["id": "a"], s(1.8))
        g.nimm("stimme.satz", ["text": "Guten Tag, Sir. Wie kann ich helfen?"], s(1.8))
        XCTAssertEqual(g.lage, .spricht)
        XCTAssertEqual(g.satz, "Guten Tag, Sir. Wie kann ich helfen?")
        XCTAssertFalse(g.vonIhnen)
        g.nimm("stimme.ende", ["id": "a"], s(4))
        XCTAssertEqual(g.lage, .hoert, "danach hört er weiter zu")
        g.nimm("ohr.text", ["text": "Wie wird das Wetter", "fertig": false], s(5))
        XCTAssertEqual([g.satz, g.lage.rawValue], ["Wie wird das Wetter", "hoert"])
        g.nimm("ohr.text", ["text": "Wie wird das Wetter?", "fertig": true], s(6))
        g.nimm("ohr.stand", still, s(6.1))
        XCTAssertEqual(g.lage, .denkt, "das Ohr geht zu, gedacht wird weiter")
        XCTAssertTrue(g.imGespraech)
        g.nimm("stimme.beginnt", ["id": "b"], s(8))
        XCTAssertEqual(g.satz, "", "nicht die Frage als Antwort zeigen")
        g.nimm("stimme.satz", ["text": "Sonnig, bei achtzehn Grad."], s(8))
        g.nimm("stimme.ende", ["id": "b"], s(10))
        XCTAssertEqual(g.lage, .bereit)
        XCTAssertEqual(g.satz, "Sonnig, bei achtzehn Grad.")
        XCTAssertFalse(g.raeume(s(20)))
        XCTAssertTrue(g.raeume(s(41)))
        XCTAssertEqual(g.satz, "")
    }
    func testStummUndZu() {
        var g = Gespraechsstand()
        g.nimm("ohr.stand", still, s(0))
        g.nimm("ohr.text", ["text": "Geheimes", "fertig": true], s(1))
        g.nimm("ohr.stand", ["offen": false, "modus": "stumm", "alles": false], s(2))
        XCTAssertEqual(g.lage, .stumm)
        XCTAssertEqual(g.satz, "", "stumm heißt auch: nichts mehr auf dem Sperrbildschirm")
        XCTAssertFalse(g.nimm("ohr.ruf", [:], s(3)))
        g.nimm("ohr.stand", ["offen": false, "modus": "bereit", "alles": false], s(4))
        XCTAssertEqual(g.lage, .zu)
        // Bleibt eine Antwort aus, denkt er nicht ewig.
        g.nimm("ohr.stand", still, s(5))
        g.nimm("ohr.text", ["text": "Hallo", "fertig": true], s(6))
        XCTAssertFalse(g.raeume(s(60)))
        XCTAssertTrue(g.raeume(s(97)))
        XCTAssertEqual(g.lage, .bereit)
    }
    func testKurz() {
        let l = (1...60).map { "Wort\($0)" }.joined(separator: " ")
        let a = Gespraechsstand.kurz(l), e = Gespraechsstand.kurz(l, hinten: true)
        XCTAssertTrue(a.hasPrefix("Wort1 ") && a.hasSuffix(" …") && a.count <= 140, a)
        XCTAssertTrue(e.hasPrefix("… Wort") && e.hasSuffix("Wort60") && e.count <= 140, e)
        XCTAssertEqual(Gespraechsstand.kurz("  kurz\n und gut "), "kurz und gut")
    }
    func testTeilstueck() throws {
        XCTAssertNil(try Teilstueck.lies(nil, von: 100))
        XCTAssertNil(try Teilstueck.lies("Quatsch", von: 100))
        XCTAssertNil(try Teilstueck.lies("bytes=9-3", von: 100))
        XCTAssertEqual(try Teilstueck.lies("bytes=0-", von: 100), 0..<100)
        XCTAssertEqual(try Teilstueck.lies("bytes=0-1", von: 100), 0..<2)
        XCTAssertEqual(try Teilstueck.lies("bytes=90-500", von: 100), 90..<100)
        XCTAssertEqual(try Teilstueck.lies("bytes=-10", von: 100), 90..<100)
        XCTAssertEqual(try Teilstueck.lies("bytes=-1000", von: 100), 0..<100)
        XCTAssertThrowsError(try Teilstueck.lies("bytes=100-", von: 100))
        XCTAssertThrowsError(try Teilstueck.lies("bytes=0-", von: 0))
    }
    func testHologrammMaltUndUnterscheidetLagen() throws {
        let n = 240, hoch = 300, zeile = n * 4 + 16
        func bild(_ l: Gespraechsstand.Lage, _ pegel: Double) -> [UInt8] {
            var h = Hologramm()
            for _ in 0..<40 { h.geh(0.1, l, pegel: pegel) }
            var b = [UInt8](repeating: 0, count: zeile * hoch)
            b.withUnsafeMutableBytes { h.male($0, breit: n, hoch: hoch, zeile: zeile) }
            if let ort = ProcessInfo.processInfo.environment["ION_BILDER"] {
                var p = Data("P6\n\(n) \(hoch)\n255\n".utf8)
                for y in 0..<hoch { for x in 0..<n { let i = y * zeile + x * 4; p.append(contentsOf: [b[i + 2], b[i + 1], b[i]]) } }
                try? p.write(to: URL(fileURLWithPath: ort + "/holo-\(l.rawValue).ppm"))
            }
            return b
        }
        func helle(_ b: [UInt8]) -> Double { Double(b.reduce(0) { $0 + Int($1) }) / Double(b.count) }
        let ruhig = bild(.bereit, 0), laut = bild(.spricht, 0.8), stumm = bild(.stumm, 0)
        XCTAssertGreaterThan(helle(laut), helle(ruhig))
        XCTAssertGreaterThan(helle(ruhig), helle(stumm))
        let mitte = (n / 2) * zeile + (n / 2) * 4
        XCTAssertGreaterThan(ruhig[mitte], 180, "heller Kern")
        XCTAssertLessThan(ruhig[0], 40, "dunkler Rand")
        XCTAssertLessThan(Int(ruhig[(hoch - 4) * zeile + 40]), 40, "unten ist Platz für Schrift")
        XCTAssertEqual(ruhig[n * 4], 0, "Zeilenrest bleibt unberührt")
        var h = Hologramm(), puffer = [UInt8](repeating: 0, count: 320 * 4 * 400)
        let von = Date()
        for _ in 0..<10 { h.geh(0.05, .hoert, pegel: 0.3); puffer.withUnsafeMutableBytes { h.male($0, breit: 320, hoch: 400, zeile: 320 * 4) } }
        print("Hologramm: \(Int(-von.timeIntervalSinceNow * 100)) ms je Bild, ungebremst übersetzt weit weniger")
    }
}

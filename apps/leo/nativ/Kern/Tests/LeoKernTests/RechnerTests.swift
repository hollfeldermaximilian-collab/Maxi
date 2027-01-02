@testable import LeoKern
import XCTest

final class RechnerTests: XCTestCase {
    func testLageZaehltNurFremdes() {
        XCTAssertEqual(Lage.aus(randlos: true, selbst: false, mikrofon: false).vollbild, true)
        // Leos eigenes großes Fenster bringt ihn nicht zum Schweigen.
        XCTAssertEqual(Lage.aus(randlos: true, selbst: true, mikrofon: true).vollbild, false)
        let w = Lage.aus(randlos: false, selbst: false, mikrofon: nil).wert
        XCTAssertEqual(w["vollbild"].alsJa, false)
        XCTAssertTrue(w["mikrofon"].istNichts && w["kamera"].istNichts)
    }
}

extension RechnerTests {
    func testAnordnung() throws {
        let links = CGRect(x: 0, y: 25, width: 1500, height: 900), rechts = CGRect(x: 1500, y: 0, width: 2560, height: 1400)
        let f = CGRect(x: 1700, y: 140, width: 1280, height: 700), a = Anordnung.anteil(f, rechts)
        XCTAssertEqual(a, CGRect(x: 0.0781, y: 0.1, width: 0.5, height: 0.5))
        XCTAssertEqual(Anordnung.rahmen(a, rechts), f)
        // Auf dem kleineren Bildschirm bleibt alles sichtbar.
        for a in [a, CGRect(x: 0.9, y: 0.9, width: 0.8, height: 0.8), CGRect(x: -0.5, y: -1, width: 0.01, height: 2)] {
            let r = Anordnung.rahmen(a, links)
            XCTAssertTrue(links.insetBy(dx: -1, dy: -1).contains(r) && r.width >= 200 && r.height >= 120, "\(r)")
        }
        XCTAssertEqual(Anordnung.schirm(CGRect(x: 1400, y: 100, width: 800, height: 600), [links, rechts]), 1)
        XCTAssertEqual(Anordnung.schirm(CGRect(x: -900, y: 100, width: 300, height: 300), [links, rechts]), 0)
        XCTAssertEqual([Anordnung.gibt(3, 2), Anordnung.gibt(-1, 2), Anordnung.gibt(1, 2)], [1, 0, 1])
        let e = try Anordnung.Eintrag(["programm": "app.eins", "nr": 1, "schirm": 1, "wie": "normal", "x": 0, "y": 0, "b": 0.5, "h": 1])
        XCTAssertEqual(e.anteil, CGRect(x: 0, y: 0, width: 0.5, height: 1))
        XCTAssertEqual(try Anordnung.Eintrag(["programm": "app.eins", "wie": "gross"]).nr, 0)
        for w: Wert in [["programm": "a"], ["wie": "gross"], ["programm": "a", "wie": "schräg"], ["programm": "a", "x": 0, "y": 0, "b": 9, "h": 1]] { XCTAssertThrowsError(try Anordnung.Eintrag(w)) }
    }
}

extension RechnerTests {
    func testSpielstaendeFindenSichernUndZurueckholen() throws {
        let fm = FileManager.default, o = fm.temporaryDirectory.appendingPathComponent("stand-\(UUID().uuidString)").path
        defer { try? fm.removeItem(atPath: o) }
        func lege(_ p: String, _ t: String) throws {
            try fm.createDirectory(atPath: (o + "/" + p as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
            try t.write(toFile: o + "/" + p, atomically: true, encoding: .utf8)
        }
        func lies(_ p: String) -> String? { try? String(contentsOfFile: p, encoding: .utf8) }
        for (p, t) in [("Eigene/Studio/Wildwald/Saves/eins.dat", "Stufe 3"), ("Eigene/Studio/Wildwald/Saves/bilder/a.png", "x"), ("Eigene/Studio/Wildwald/grafik.ini", "hoch"), ("Eigene/Wild/anderes.sav", "n"), ("Daten/Wildwald/Cache/gross.bin", String(repeating: "c", count: 5000)),
                       ("Daten/Sternfahrt/lauf.sav", "Mond"), ("Daten/Notizen/plan.txt", "geheim"), ("Steam/userdata/77/4711/remote/wolke.dat", "auch"), ("Steam/userdata/77/9/remote/fremd.dat", "fremd")] { try lege(p, t) }
        let w = [Spielstand.Ort(o + "/Eigene", "Meine Spiele"), Spielstand.Ort(o + "/Daten", "Programmdaten", rein: false)], ziel = o + "/Daten/" + Spielstand.haus, stand = o + "/Eigene/Studio/Wildwald/Saves", spiel = "Wildwald: Ferne Pfade"
        let orte = Spielstand.suche("Wildwald™: Ferne Pfade - Deluxe Edition", steamNr: "4711", wurzeln: w, steam: o + "/Steam", spielordner: "")
        XCTAssertEqual(orte.map(\.pfad), [stand, o + "/Steam/userdata/77/4711/remote"])
        XCTAssertEqual(Spielstand.suche("Sternfahrt", steamNr: nil, wurzeln: w, steam: nil, spielordner: "").map(\.pfad), [o + "/Daten/Sternfahrt"])
        XCTAssertEqual(Spielstand.suche("Notizen", steamNr: nil, wurzeln: w, steam: nil, spielordner: "") + Spielstand.suche("Unbekannt", steamNr: "1", wurzeln: w, steam: o + "/Steam", spielordner: ""), [])

        let t = Date(timeIntervalSince1970: 1_798_729_440.7), k = try Spielstand.sichere(ziel, spiel, orte, t)
        XCTAssertEqual(k.zahl, 3)
        XCTAssertFalse(Spielstand.gleich(k, Spielstand.miss(orte)) && k.zeit < Date())
        XCTAssertEqual(Spielstand.suche(spiel, steamNr: "4711", wurzeln: w, steam: o + "/Steam", spielordner: ""), orte)
        try lege("Eigene/Studio/Wildwald/Saves/eins.dat", "verloren")
        try lege("Eigene/Studio/Wildwald/Saves/zwei.dat", "neu")
        XCTAssertThrowsError(try Spielstand.holZurueck(k) { $0 == stand })
        XCTAssertEqual(lies(stand + "/eins.dat"), "verloren")
        let l1 = Spielstand.liste(ziel, spiel)
        XCTAssertEqual(l1.count, 1)
        XCTAssertEqual(try Spielstand.holZurueck(l1[0]) { p in orte.contains { $0.pfad == p } }, 3)
        XCTAssertEqual(lies(stand + "/eins.dat"), "Stufe 3")
        XCTAssertNil(lies(stand + "/zwei.dat"))
        XCTAssertEqual(try fm.contentsOfDirectory(atPath: o + "/Eigene/Studio/Wildwald").filter { $0.contains(".leo-") }, [])

        for i in 1..<8 { _ = try Spielstand.sichere(ziel, spiel, orte, t + Double(i) * 3600, von: "selbst") }
        Spielstand.raeume(ziel, spiel)
        let l = Spielstand.liste(ziel, spiel)
        XCTAssertEqual([l.count, l.filter { $0.von == "selbst" }.count], [6, 5])
        XCTAssertEqual(l.last?.kennung, k.kennung)
        try fm.removeItem(atPath: l[0].ordner + "/1/eins.dat")
        XCTAssertThrowsError(try Spielstand.holZurueck(l[0]) { _ in true }) { XCTAssertTrue("\($0.localizedDescription)".contains("nicht mehr vollständig")) }
    }
}

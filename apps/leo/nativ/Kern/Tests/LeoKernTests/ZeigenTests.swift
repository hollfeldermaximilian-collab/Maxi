import XCTest
#if canImport(CoreGraphics)
import CoreGraphics
#endif
@testable import LeoKern

/// Dieselben Fälle wie `ZeigenProben.cs`.
final class ZeigenTests: XCTestCase {
    private let schirm = CGRect(x: 0, y: 0, width: 1440, height: 900)
    private func r(_ x: Double, _ y: Double, _ b: Double, _ h: Double) -> CGRect { CGRect(x: x, y: y, width: b, height: h) }
    private func drin(_ a: CGRect, _ b: CGRect) -> Bool { a.minX >= b.minX - 0.6 && a.minY >= b.minY - 0.6 && a.maxX <= b.maxX + 0.6 && a.maxY <= b.maxY + 0.6 }
    private func ueber(_ a: CGRect, _ b: CGRect) -> Bool { a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY }

    func testRundOderEckig() {
        XCTAssertTrue(Zeigen.lege(r(700, 400, 24, 24), schirm, 200, 40).rund)
        XCTAssertFalse(Zeigen.lege(r(600, 400, 220, 32), schirm, 200, 40).rund)
        XCTAssertTrue(Zeigen.lege(r(600, 400, 220, 32), schirm, 200, 40, art: "kreis").rund)
        XCTAssertFalse(Zeigen.lege(r(700, 400, 24, 24), schirm, 200, 40, art: "rahmen").rund)
        XCTAssertEqual(Zeigen.lege(r(600, 400, 220, 32), schirm, 200, 40).ring, r(593, 393, 234, 46))
        XCTAssertEqual(Zeigen.lege(r(700, 400, 10, 10), schirm, 0, 0).ring.width, 44)
    }

    func testNotizVerdecktNieDasZiel() {
        for s in [schirm, r(-1920, 0, 1920, 1080)] {
            for fx in stride(from: 0.0, through: 1, by: 0.125) { for fy in stride(from: 0.0, through: 1, by: 0.125) { for (b, h) in [(18.0, 18.0), (120.0, 28.0), (320.0, 44.0), (30.0, 300.0)] {
                let ziel = r(s.minX + fx * (s.width - b), s.minY + fy * (s.height - h), b, h), z = Zeigen.lege(ziel, s, 240, 60)
                XCTAssertTrue(z.pfeil, "ohne Pfeil: \(ziel)")
                XCTAssertTrue(drin(z.notiz, s), "Notiz draußen: \(ziel)")
                XCTAssertFalse(ueber(z.notiz, z.ring), "Notiz auf dem Ziel: \(ziel)")
                XCTAssertFalse(ueber(z.kreuz, ziel), "X auf dem Ziel: \(ziel)")
                XCTAssertTrue(drin(z.kreuz, s) && drin(z.flaeche, s), "außerhalb: \(ziel)")
                let lx = min(z.ring.maxX, max(z.ring.minX, z.nach.x)) - z.nach.x, ly = min(z.ring.maxY, max(z.ring.minY, z.nach.y)) - z.nach.y
                XCTAssertLessThanOrEqual((lx * lx + ly * ly).squareRoot(), 7)
            } } }
        }
    }

    func testEinZielSoGrossWieDerBildschirm() {
        let z = Zeigen.lege(r(10, 10, 1420, 880), schirm, 240, 60)
        XCTAssertFalse(z.pfeil)
        XCTAssertTrue(drin(z.notiz, schirm) && drin(z.ring, schirm))
    }

    func testOhneNotizNurDerRing() {
        let z = Zeigen.lege(r(700, 400, 30, 30), schirm, 0, 0)
        XCTAssertFalse(z.pfeil)
        XCTAssertFalse(ueber(z.kreuz, r(700, 400, 30, 30)))
        XCTAssertTrue(Zeigen.darauf(z, CGPoint(x: 715, y: 415)))
        XCTAssertFalse(Zeigen.darauf(z, CGPoint(x: 300, y: 300)))
        XCTAssertTrue(Zeigen.trifft(z, CGPoint(x: 715, y: 415)))
        XCTAssertFalse(Zeigen.trifft(z, CGPoint(x: 760, y: 415)))
    }

    func testNachziehenOderWeg() {
        let a = r(100, 100, 80, 24)
        XCTAssertEqual(Zeigen.danach(a, a), .bleibt)
        XCTAssertEqual(Zeigen.danach(a, r(100, 300, 80, 24)), .nachziehen)
        XCTAssertEqual(Zeigen.danach(a, .zero), .weg)
        XCTAssertEqual(Zeigen.danach(a, r(100, 100, 400, 24)), .weg)
    }

    func testFarben() {
        XCTAssertEqual(Zeigen.farbe("#72d0ff"), [0x72, 0xd0, 0xff])
        for t in [nil, "", "gelb", "#12", "#zzzzzz", "#+12345", "72d0ff0"] { XCTAssertNil(Zeigen.farbe(t)) }
    }

    func testTempoDesZeigers() {
        XCTAssertEqual(Tempo.gesagt(nil), .ausgewogen)
        XCTAssertEqual(Tempo.gesagt("sofort"), .ausgewogen)
        XCTAssertEqual(Tempo.gesagt("bedächtig"), .bedaechtig)
        XCTAssertEqual(Tempo.schnell.dauer(1), 0)
        for w in [40.0, 300, 900, 3000] { XCTAssertTrue(Tempo.schnell.dauer(w) < Tempo.ausgewogen.dauer(w) && Tempo.ausgewogen.dauer(w) < Tempo.bedaechtig.dauer(w)) }
        XCTAssertLessThan(Tempo.ausgewogen.dauer(100), Tempo.ausgewogen.dauer(1000))
        XCTAssertEqual(Tempo.bahn(0), 0)
        XCTAssertEqual(Tempo.bahn(1), 1, accuracy: 1e-9)
        XCTAssertEqual(Tempo.bahn(0.5), 0.5, accuracy: 1e-9)
    }

    func testInnehaltenUndWeitermachen() {
        var i = Innehalten(0)
        // Schonzeit nach dem Befehl, dann zählt ein echtes Stück Weg
        XCTAssertEqual(i.taste(esc: false, 0.3), .nichts)
        XCTAssertEqual(i.maus(3, 2, 1), .nichts)
        XCTAssertEqual(i.maus(20, 0, 1.1), .anhalten)
        XCTAssertTrue(i.haelt)
        XCTAssertFalse(i.weiter(2))
        XCTAssertEqual(i.taste(esc: false, 2.2), .nichts)       // tippt noch: Die Zeit beginnt von vorn
        XCTAssertFalse(i.weiter(3.6))
        i.ruehrt(3.65)
        XCTAssertFalse(i.weiter(5))
        XCTAssertTrue(i.weiter(5.2))
        XCTAssertFalse(i.haelt)
        XCTAssertFalse(i.weiter(9))
        // Gleich danach gilt jeder Eingriff wieder sofort
        XCTAssertEqual(i.taste(esc: false, 5.3), .anhalten)
        // Escape beendet, auch mitten in der Pause und in der Schonzeit
        XCTAssertEqual(i.taste(esc: true, 5.4), .ende)
        var j = Innehalten(0)
        XCTAssertEqual(j.taste(esc: true, 0.1), .ende)
        XCTAssertFalse(i.zuLang(100))
        XCTAssertTrue(i.zuLang(126))
    }

    func testWannDasFensterSteht() {
        let a = [UInt8](repeating: 0, count: 64), b = [UInt8](repeating: 90, count: 64)
        var marke = a; marke[7] = 200; marke[8] = 200
        var m = Ruhemesser(a)
        // Es tut sich nichts, nur die Schreibmarke blinkt
        XCTAssertFalse(m.steht(a, 60)); XCTAssertFalse(m.steht(marke, 200)); XCTAssertTrue(m.steht(a, 330))
        // Es bewegt sich: erst zwei gleiche Bilder danach
        m = Ruhemesser(a)
        XCTAssertFalse(m.steht(a, 60)); XCTAssertFalse(m.steht(b, 100)); XCTAssertFalse(m.steht(b, 150)); XCTAssertTrue(m.steht(b, 200))
        // Ein Film kommt nie zur Ruhe
        m = Ruhemesser(a)
        for t in stride(from: 50, to: 1200, by: 50) { XCTAssertFalse(m.steht(t % 100 == 0 ? a : b, t)) }
        XCTAssertTrue(m.steht(b, 1200))
    }

    func testArbeitsformObenInDerMitte() {
        // Der Mac zählt von unten: Oben ist die größere Zahl.
        let f = r(-1920, 30, 1920, 1000), m = Arbeitsform.lage(Arbeitsform.gemerkt(nil), f)
        XCTAssertEqual(m.midX, -960); XCTAssertEqual(m.maxY, 1020)
        XCTAssertEqual(Arbeitsform.lage("links", f).minX, -1910)
        XCTAssertEqual(Arbeitsform.lage("rechts", f).maxX, -10)
        XCTAssertEqual(Arbeitsform.naechste(m.offsetBy(dx: -510, dy: 0), f), "links")
        XCTAssertEqual(Arbeitsform.naechste(m.offsetBy(dx: 590, dy: -300), f), "rechts")
        XCTAssertEqual(Arbeitsform.naechste(m.offsetBy(dx: 90, dy: 0), f), "mitte")
        XCTAssertEqual(Arbeitsform.gemerkt("unten"), "mitte")
        XCTAssertLessThanOrEqual(Arbeitsform.lage("mitte", r(0, 0, 300, 400)).width, 280)
    }

    func testVorbedingungBlickUndFenster() {
        XCTAssertNil(Steuern.ueberholt(7, letzter: 7, selbesFenster: true, vorn: "Editor"))
        XCTAssertNil(Steuern.ueberholt(nil, letzter: 7, selbesFenster: true, vorn: "Editor"))
        XCTAssertTrue(Steuern.ueberholt(6, letzter: 7, selbesFenster: true, vorn: "Editor")!.contains("nicht mehr aktuell"))
        XCTAssertTrue(Steuern.ueberholt(8, letzter: 7, selbesFenster: true, vorn: "Editor")!.contains("nicht mehr aktuell"))
        XCTAssertTrue(Steuern.ueberholt(7, letzter: 7, selbesFenster: false, vorn: "Editor")!.contains("Editor"))
        XCTAssertTrue(Steuern.ueberholt(7, letzter: 7, selbesFenster: false, vorn: "")!.contains("etwas anderes"))
    }
}

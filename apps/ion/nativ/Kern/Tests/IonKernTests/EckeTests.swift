import XCTest
#if canImport(CoreGraphics)
import CoreGraphics
#endif
@testable import IonKern

final class EckeTests: XCTestCase {
    private let schirm = CGRect(x: 0, y: 70, width: 1512, height: 875), zweiter = CGRect(x: -1920, y: 200, width: 1920, height: 1055)

    func testPlatzGehtAufJedenBildschirm() {
        let g = Kleinform.kern
        for e in Platz.Ecke.allCases {
            for f in [schirm, zweiter] {
                let r = Platz(e).rahmen(g, in: f)
                XCTAssertTrue(f.contains(r), e.rawValue)
                XCTAssertEqual(Platz(r, in: f), Platz(e), e.rawValue)
            }
        }
        XCTAssertEqual(Platz().rahmen(g, in: schirm), CGRect(x: 1512 - 18 - 132, y: 88, width: 132, height: 132), "Vorgabe unten rechts")
        // Hingelegt auf dem einen, gleicher Abstand auf dem anderen.
        let gelegt = CGRect(x: 1200, y: 400, width: 132, height: 132), p = Platz(gelegt, in: schirm)
        XCTAssertEqual(p.ecke, .untenRechts)
        XCTAssertEqual(p.rahmen(g, in: zweiter), CGRect(x: -180 - 132, y: 530, width: 132, height: 132))
        XCTAssertEqual(Platz(gemerkt: p.merken), p)
        XCTAssertNil(Platz(gemerkt: "1200.0|88.0"), "die alte Fassung merkte sich nur einen Punkt")
        XCTAssertTrue(schirm.contains(Platz(.obenLinks, dx: 5000, dy: -900).rahmen(g, in: schirm)))
    }
    func testEckeGesagt() {
        for (t, e) in [("unten rechts", .untenRechts), ("rechts oben", .obenRechts), ("nach oben links", .obenLinks), ("links", .untenLinks), ("oben", .obenRechts), ("in die Ecke unten links", .untenLinks)] as [(String, Platz.Ecke)] { XCTAssertEqual(Platz.Ecke(gesagt: t), e, t) }
        for t in ["", "irgendwo", "links rechts", "oben unten"] { XCTAssertNil(Platz.Ecke(gesagt: t), t) }
    }
    func testKernBleibtStehen() {
        for f in [schirm, zweiter] {
            for e in Platz.Ecke.allCases {
                for k in [Kleinform.besuch(Platz(e), in: f), Platz(e).rahmen(Kleinform.kern, in: f)] {
                    let a = Kleinform(kern: k, blase: false, in: f), b = Kleinform(kern: k, blase: true, in: f)
                    XCTAssertEqual(a.fenster, k)
                    XCTAssertTrue(f.insetBy(dx: -1, dy: -1).contains(b.fenster), e.rawValue)
                    // Kern im Fenster, zurückgerechnet auf den Bildschirm
                    XCTAssertEqual(b.fenster.minX + b.kernX, k.minX)
                    XCTAssertEqual(b.fenster.maxY - b.kernY - k.height, k.minY)
                    XCTAssertEqual(b.rechts, e.rechts)
                }
                XCTAssertTrue(Kleinform(kern: Kleinform.besuch(Platz(e), in: f), blase: true, in: f).unten, "auf Zuruf steht die Sprechblase immer darunter")
            }
        }
        XCTAssertFalse(Kleinform(kern: Platz().rahmen(Kleinform.kern, in: schirm), blase: true, in: schirm).unten, "ganz unten ist nur darüber Platz")
    }
    func testGehtErstNachDemGespraech() {
        let t = Date(timeIntervalSince1970: 1_800_000_000)
        func s(_ x: Double) -> Date { t.addingTimeInterval(x) }
        var a = Auftritt(t)
        XCTAssertFalse(a.sollGehen(s(30)), "hört noch zu")
        a.lage("denkt", dabei: true, wartet: false, s(5))
        a.lage("spricht", dabei: false, wartet: false, s(8))
        XCTAssertFalse(a.sollGehen(s(20)))
        a.lage("ruhe", dabei: false, wartet: false, s(21))
        XCTAssertFalse(a.sollGehen(s(24)))
        a.lage("ruhe", dabei: false, wartet: false, s(25))
        XCTAssertTrue(a.sollGehen(s(26)), "gezählt wird ab der ersten Ruhe")
        XCTAssertFalse(a.sollGehen(s(26), spricht: true))
        a.nah = true
        XCTAssertFalse(a.sollGehen(s(60)), "nicht unter dem Mauszeiger weg")
        a.nah = false
        a.lage("ruhe", dabei: false, wartet: true, s(27))
        XCTAssertFalse(a.sollGehen(s(40)), "ein Knopf liegt bereit")
        XCTAssertTrue(a.sollGehen(s(47)))
        a.ruf(s(50))
        XCTAssertFalse(a.sollGehen(s(58)), "wieder gerufen")
        a.lage("ruhe", dabei: true, wartet: false, s(59))
        XCTAssertFalse(a.sollGehen(s(90)), "freies Gespräch")
        XCTAssertTrue(a.sollGehen(s(250)), "eine verstummte Seite hält ihn nicht fest")
        // Verhört und gleich wieder still: trotzdem nicht aufblitzen.
        var b = Auftritt(t)
        b.lage("ruhe", dabei: false, wartet: false, s(-9))
        XCTAssertFalse(b.sollGehen(s(2)))
    }
    func testFensterplatz() {
        XCTAssertEqual(Fensterplatz.links.rahmen(in: schirm), CGRect(x: 0, y: 70, width: 756, height: 875))
        XCTAssertEqual(Fensterplatz.rechts.rahmen(in: schirm).maxX, 1512)
        XCTAssertEqual(Fensterplatz.gross.rahmen(in: zweiter), zweiter)
        for p in Fensterplatz.allCases { for f in [schirm, zweiter] { XCTAssertTrue(f.contains(p.rahmen(in: f)), p.rawValue) } }
        XCTAssertEqual(Fensterplatz.oben.rahmen(in: schirm).minY, Fensterplatz.unten.rahmen(in: schirm).maxY + 1, "ungerade Höhe, kein Überlappen")
        for (t, p) in [("nach links", .links), ("rechte Hälfte", .rechts), ("ganz groß", .gross), ("oben rechts", .obenRechts), ("in die Mitte", .mitte), ("unten", .unten), ("maximieren", .gross)] as [(String, Fensterplatz)] { XCTAssertEqual(Fensterplatz(gesagt: t), p, t) }
        XCTAssertNil(Fensterplatz(gesagt: "irgendwohin"))
        let r = CGRect(x: 10, y: 100, width: 300, height: 200)
        XCTAssertEqual(Fensterplatz.gespiegelt(r, hoehe: 982), CGRect(x: 10, y: 682, width: 300, height: 200))
        XCTAssertEqual(Fensterplatz.gespiegelt(Fensterplatz.gespiegelt(r, hoehe: 982), hoehe: 982), r)
    }
}

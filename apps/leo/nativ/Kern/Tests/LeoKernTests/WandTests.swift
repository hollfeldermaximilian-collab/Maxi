@testable import LeoKern
import XCTest

final class WandTests: XCTestCase {
    private func schirm(_ nr: UInt32, _ x: Double, _ y: Double, _ b: Double, _ h: Double, haupt: Bool = false) -> Bildflaeche {
        Bildflaeche(nummer: nr, ganz: CGRect(x: x, y: y, width: b, height: h), frei: CGRect(x: x, y: y + 30, width: b, height: h - 30 - 70), haupt: haupt)
    }

    func testReihenfolge() {
        let a = schirm(1, 0, 0, 1512, 982, haupt: true), b = schirm(2, -1920, -200, 1920, 1080), c = schirm(3, 1512, 0, 2560, 1440)
        let l = Wand.ordne([a, c, b])
        XCTAssertEqual(l.map(\.schirm.nummer), [2, 1, 3])
        XCTAssertEqual(l.map(\.frage), ["?hintergrund=0&von=3", "?hintergrund=1&von=3", "?hintergrund=2&von=3"])
        XCTAssertEqual(l.map(\.schirm.haupt), [false, true, false])
        // Gespiegelt zählt einmal, und ohne Angabe ist der am Nullpunkt der Hauptbildschirm.
        XCTAssertEqual(Wand.ordne([a, schirm(9, 0, 0, 1512, 982)]).map(\.schirm.nummer), [1])
        XCTAssertEqual(Wand.ordne([b, schirm(4, 0, 0, 800, 600)]).map(\.schirm.haupt), [false, true])
        XCTAssertTrue(Wand.ordne([]).isEmpty)
        XCTAssertTrue(Wand.ordne([schirm(1, 0, 0, 0, 0)]).isEmpty)
    }

    func testRandUndSymbole() {
        let p = Wand.ordne([schirm(1, 100, 50, 1000, 800)])[0]
        XCTAssertEqual(p.rand, ["l": 0, "o": 30, "r": 0, "u": 70])
        XCTAssertEqual(p.stand["name"].alsText, "Bildschirm 1")
        let l = p.symbole([CGRect(x: 110, y: 60, width: 80, height: 90), CGRect(x: 5000, y: 0, width: 80, height: 90), CGRect(x: 200, y: 200, width: 0, height: 10)])
        XCTAssertEqual(l, .liste([.liste([10, 10, 80, 90])]))
    }

    func testVerdeckung() {
        let s = schirm(1, 0, 0, 1500, 1000)
        XCTAssertEqual(Wand.verdeckt(s, []), .frei)
        XCTAssertEqual(Wand.verdeckt(s, [CGRect(x: 100, y: 100, width: 900, height: 700)]), .frei)
        // Ein Vollbild deckt alles, ein ausgefülltes Fenster lässt Menüleiste und Dock.
        XCTAssertEqual(Wand.verdeckt(s, [s.ganz]), .ganz)
        XCTAssertEqual(Wand.verdeckt(s, [s.frei]), .arbeitsflaeche)
        // Zwei Hälften nebeneinander zusammen, eine allein nicht.
        let links = CGRect(x: 0, y: 30, width: 748, height: 900), rechts = CGRect(x: 752, y: 30, width: 748, height: 900)
        XCTAssertEqual(Wand.verdeckt(s, [links, rechts]), .arbeitsflaeche)
        XCTAssertEqual(Wand.verdeckt(s, [links]), .frei)
        XCTAssertEqual(Wand.verdeckt(s, [CGRect(x: 2000, y: 0, width: 1500, height: 1000)]), .frei)
    }

    func testWasAufDemSchreibtischLiegt() {
        let s = schirm(1, 0, 0, 1500, 1000), w = CGRect(x: 20, y: 40, width: 170, height: 170)
        XCTAssertEqual(Wand.liegt([w, s.ganz, CGRect(x: 0, y: 0, width: 5, height: 5), CGRect(x: 3000, y: 0, width: 170, height: 170)], auf: s), [w])
    }

    func testAnzeigenRueckenErstNachZweiGleichenBlicken() {
        let uhr = CGRect(x: 20, y: 40, width: 170, height: 170), wetter = CGRect(x: 20, y: 230, width: 360, height: 170)
        var l = Ausweichlage()
        XCTAssertEqual(l.sieh([wetter, uhr])?.count, 2)
        XCTAssertNil(l.sieh([uhr, wetter]))
        // Einmal fehlt eines, weil es gerade blendet: Nichts rückt.
        XCTAssertNil(l.sieh([uhr]))
        XCTAssertTrue(l.unsicher)
        XCTAssertNil(l.sieh([uhr, wetter]))
        XCTAssertFalse(l.unsicher)
        // Zweimal verschiedenes zählt auch nicht, zweimal dasselbe schon.
        XCTAssertNil(l.sieh([]))
        XCTAssertNil(l.sieh([uhr]))
        XCTAssertEqual(l.sieh([uhr]), [uhr])
        XCTAssertFalse(l.unsicher)
        // Unter der Maus wird es ein wenig größer, verschoben wird es nicht.
        XCTAssertNil(l.sieh([uhr.insetBy(dx: -4, dy: -4)]))
        XCTAssertFalse(l.unsicher)
        XCTAssertNil(l.sieh([uhr.offsetBy(dx: 60, dy: 0)]))
        XCTAssertEqual(l.sieh([uhr.offsetBy(dx: 60, dy: 0)])?.first?.minX, 80)
        // Ein leerer Schreibtisch ist auch eine Lage.
        var leer = Ausweichlage()
        XCTAssertEqual(leer.sieh([]), [])
        XCTAssertNil(leer.sieh([]))
    }

    func testDasBildDesNutzersGehtNieVerloren() throws {
        let heim = "/Users/probe", dunkel = heim + "/Library/Application Support/Leo/dunkel.png"
        let see = Bildtausch.Lage(bild: heim + "/Pictures/See.heic", mass: 3, beschnitten: true, farbe: [0, 0.1, 0.2, 1]), wald = Bildtausch.Lage(bild: "/Library/Desktop Pictures/Wald.jpg")
        var t = Bildtausch()
        XCTAssertFalse(t.gebraucht)
        XCTAssertTrue(t.tausche("A", da: see, dunkel: dunkel, neu: true, heim: heim))
        // Das eigene dunkle Bild wird nie gemerkt, auch nicht nach einem Absturz und neuem Start.
        t = try JSONDecoder().decode(Bildtausch.self, from: JSONEncoder().encode(t))
        XCTAssertFalse(t.tausche("A", da: .init(bild: dunkel), dunkel: dunkel, neu: true, heim: heim))
        XCTAssertEqual(t.zurueck("A", da: dunkel, dunkel: dunkel), see)
        // Ein anderer Space: dasselbe Bild darf, ein anderes bleibt liegen.
        XCTAssertTrue(t.tausche("A", da: see, dunkel: dunkel, neu: false, heim: heim))
        XCTAssertFalse(t.tausche("A", da: wald, dunkel: dunkel, neu: false, heim: heim))
        XCTAssertEqual(t.zurueck("A", da: dunkel, dunkel: dunkel), see)
        // Hat der Nutzer selbst etwas anderes gewählt, bleibt das, und beim nächsten Mal gilt es.
        XCTAssertNil(t.zurueck("A", da: wald.bild, dunkel: dunkel))
        XCTAssertTrue(t.tausche("A", da: wald, dunkel: dunkel, neu: true, heim: heim))
        XCTAssertEqual(t.zurueck("A", da: dunkel, dunkel: dunkel), wald)
        XCTAssertNil(t.zurueck("B", da: dunkel, dunkel: dunkel))
        XCTAssertTrue(t.gebraucht)
    }

    func testWasSichNichtZuruecklegenLaesstBleibtLiegen() {
        let heim = "/Users/probe"
        for p in ["/System/Library/CoreServices/DefaultDesktop.heic", heim + "/Downloads/a.png", heim + "/Desktop/a.jpg", "/Volumes/Stick/a.png", heim + "/Pictures", heim + "/Movies/a.mov", ""] { XCTAssertFalse(Bildtausch.geeignet(p, heim: heim), p) }
        for p in [heim + "/Pictures/a.PNG", "/System/Library/Desktop Pictures/Sonoma.heic", heim + "/Downloadsliste/a.jpg"] { XCTAssertTrue(Bildtausch.geeignet(p, heim: heim), p) }
    }

    func testRuhe() {
        var r = Wandruhe()
        let t = Date(timeIntervalSince1970: 1_800_000_000)
        XCTAssertEqual(r.pruefe(.arbeitsflaeche, unsichtbar: false, sparsam: false, t).ruhe, false)
        XCTAssertEqual(r.pruefe(.arbeitsflaeche, unsichtbar: false, sparsam: false, t + 0.5).ruhe, false)
        var x = r.pruefe(.arbeitsflaeche, unsichtbar: false, sparsam: false, t + 1)
        XCTAssertTrue(x.ruhe && !x.schlaf && !r.sichtbar)
        // Von der Arbeitsfläche zum Vollbild gilt wieder die Bedenkzeit, zurück geht es sofort.
        XCTAssertFalse(r.pruefe(.ganz, unsichtbar: false, sparsam: false, t + 1.1).schlaf)
        XCTAssertTrue(r.pruefe(.ganz, unsichtbar: false, sparsam: false, t + 2).schlaf)
        XCTAssertFalse(r.pruefe(.frei, unsichtbar: false, sparsam: false, t + 2.1).ruhe)
        x = r.pruefe(.frei, unsichtbar: true, sparsam: false, t + 3)
        XCTAssertTrue(x.ruhe && x.schlaf && !r.sichtbar)
        x = r.pruefe(.frei, unsichtbar: false, sparsam: true, t + 4)
        XCTAssertTrue(x.ruhe && !x.schlaf && r.sichtbar)
    }

    func testVerpasst() {
        var v = Verpasst()
        v.merke(["zustand": "hoert"]); v.merke(["art": "rechner", "cpu": 3]); v.merke(["zustand": "ruhe"]); v.merke(["art": "rechner", "cpu": 9])
        XCTAssertEqual(v.alle, [["zustand": "ruhe"], ["art": "rechner", "cpu": 9]])
        XCTAssertEqual(v.nimm().count, 2)
        XCTAssertTrue(v.alle.isEmpty)
        for i in 0..<60 { v.merke(.objekt(["f\(i)": 1])) }
        XCTAssertEqual(v.alle.count, 40)
    }

    func testBedarf() {
        let a = Bedarf(["rechner": true, "maus": false]), b = Bedarf(["musik": true])
        XCTAssertEqual(a.und(b), Bedarf(["rechner": true, "musik": true]))
        XCTAssertEqual(Bedarf(.nichts), Bedarf())
    }

    func testKerne() {
        XCTAssertEqual(Auslastung.kerne([(100, 200), (0, 100)], [(150, 300), (100, 200)]), [50, 0])
        XCTAssertNil(Auslastung.kerne(nil, [(1, 2)]))
        XCTAssertNil(Auslastung.kerne([(1, 2)], [(1, 2), (1, 2)]))
        // Der Zähler fing zwischendurch von vorn an.
        XCTAssertEqual(Auslastung.kerne([(UInt32.max - 9, UInt32.max - 19)], [(15, 80)])?.first ?? -1, 75, accuracy: 0.01)
        XCTAssertEqual(Auslastung.kerne([(5, 5)], [(5, 5)]), [0])
    }

    func testJeSekunde() {
        XCTAssertEqual(Auslastung.jeSekunde(1000, 3000, 2), 1000)
        XCTAssertNil(Auslastung.jeSekunde(3000, 1000, 2))
        XCTAssertNil(Auslastung.jeSekunde(nil, 1000, 2))
        XCTAssertNil(Auslastung.jeSekunde(0, 1000, 0.01))
    }

    func testProgrammeZusammen() {
        let netz = "/Applications/Netz.app/Contents/MacOS/Netz", helfer = "/Applications/Netz.app/Contents/Frameworks/Netz Helfer.app/Contents/MacOS/Netz Helfer"
        let alt: [Int32: Prozesslast] = [1: .init(pfad: netz, speicher: 10, zeit: 5), 2: .init(pfad: helfer, speicher: 20, zeit: 1), 3: .init(pfad: "/usr/libexec/dienst", speicher: 500, zeit: 9)]
        let neu: [Int32: Prozesslast] = [1: .init(pfad: netz, speicher: 10, zeit: 6), 2: .init(pfad: helfer, speicher: 20, zeit: 2), 3: .init(pfad: "/usr/libexec/dienst", speicher: 500, zeit: 9)]
        XCTAssertEqual(Auslastung.hungrige(alt, neu, 1, kerne: 4, zahl: 5), [.init(name: "Netz", anteil: 50, speicher: 30), .init(name: "dienst", anteil: 0, speicher: 500)])
        XCTAssertEqual(Auslastung.grosse(neu, zahl: 1).map(\.name), ["dienst"])
        // Dieselbe Nummer, anderer Ort: ein neuer Prozess, seine ganze Zeit zählt.
        XCTAssertEqual(Auslastung.hungrige([1: .init(pfad: "/bin/a", speicher: 1, zeit: 100)], [1: .init(pfad: "/bin/b", speicher: 1, zeit: 1)], 1, kerne: 1, zahl: 1).first?.anteil, 100)
        XCTAssertEqual(Auslastung.programm("/System/Library/Frameworks/WebKit.framework/XPCServices/com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent"), "Webseiten")
    }

    func testBausteinname() {
        XCTAssertEqual(Auslastung.name("Apple M4 Pro"), "Apple M4 Pro")
        XCTAssertEqual(Auslastung.name("Intel(R) Core(TM) i7-9750H CPU @ 2.60GHz"), "Intel Core i7-9750H")
    }

    func testAnmeldestart() {
        XCTAssertTrue(Anmeldestart.war(gesagt: true, angemeldet: false, seit: nil))
        XCTAssertTrue(Anmeldestart.war(gesagt: false, angemeldet: true, seit: 20))
        XCTAssertFalse(Anmeldestart.war(gesagt: false, angemeldet: true, seit: 600))
        XCTAssertFalse(Anmeldestart.war(gesagt: false, angemeldet: false, seit: 20))
        XCTAssertFalse(Anmeldestart.war(gesagt: false, angemeldet: true, seit: nil))
        XCTAssertFalse(Anmeldestart.war(gesagt: false, angemeldet: true, seit: -5))
    }

    func testStartbildBleibtNieStehen() {
        let t = Date(timeIntervalSince1970: 1_800_000_000)
        var u = Startuhr(t)
        XCTAssertNil(u.schluss(t + 7))
        XCTAssertNotNil(u.schluss(t + 8.5))
        u.lebenszeichen(t + 3)
        XCTAssertNil(u.schluss(t + 8.5))
        XCTAssertNotNil(u.schluss(t + 9.5))
        u.intro(t + 4)
        u.intro(t + 20)
        XCTAssertNil(u.schluss(t + 25))
        XCTAssertNotNil(u.schluss(t + 31))
        // Auch wenn alles nacheinander trödelt, ist irgendwann Schluss.
        var l = Startuhr(t)
        l.lebenszeichen(t + 7.9)
        l.intro(t + 13.8)
        XCTAssertNotNil(l.schluss(t + 36.1))
    }
}

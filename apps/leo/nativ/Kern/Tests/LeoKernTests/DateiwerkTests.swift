import XCTest
@testable import LeoKern

final class DateiwerkTests: XCTestCase {
    private var ort: String!, a = "", b = ""
    private let fm = FileManager.default
    private var bald: Date { Date().addingTimeInterval(20) }
    private let platz: (String) -> Int = { _ in Int.max / 2 }

    override func setUpWithError() throws {
        ort = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("leo-dateien-\(UUID().uuidString)").standardizedFileURL.path
        (a, b) = (ort + "/Downloads", ort + "/Documents")
        for o in [a, b] { try fm.createDirectory(atPath: o, withIntermediateDirectories: true) }
    }
    override func tearDownWithError() throws { try? fm.removeItem(atPath: ort) }
    @discardableResult private func lege(_ n: String, _ d: Data = Data("x".utf8), tage: Double = 1) throws -> String {
        let p = ort + "/" + n
        try fm.createDirectory(atPath: (p as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
        try d.write(to: URL(fileURLWithPath: p))
        try fm.setAttributes([.modificationDate: Date().addingTimeInterval(-tage * 86400)], ofItemAtPath: p)
        return p
    }
    private func text(_ p: String) -> String? { fm.contents(atPath: p).map { String(decoding: $0, as: UTF8.self) } }
    private func name(_ p: String?) -> String { ((p ?? "") as NSString).lastPathComponent }
    private func satz(_ f: () throws -> Void) -> String { do { try f(); return "" } catch let e as LeoFehler { return e.satz } catch { return "\(error)" } }

    func testKopierenUeberschreibtNie() throws {
        let p = try lege("Downloads/Plan.pdf", Data("neu".utf8))
        try lege("Documents/Plan.pdf", Data("alt".utf8)); try lege("Downloads/Reise/Tag 1/a.txt", Data("1".utf8)); try lege("Downloads/Reise/b.txt", Data("22".utf8))
        let e = try Dateiwerk.kopiere([p, a + "/Reise"], nach: b, platz: platz)
        XCTAssertEqual(e.neu.map { name($0) }, ["Plan 2.pdf", "Reise"])
        XCTAssertEqual([e.dateien, e.bytes], [3, 6])
        XCTAssertEqual([text(b + "/Plan.pdf"), text(b + "/Plan 2.pdf"), text(b + "/Reise/Tag 1/a.txt"), text(p)], ["alt", "neu", "1", "neu"])
        XCTAssertEqual(name(try Dateiwerk.kopiere([p], nach: a, platz: platz).neu.first), "Plan 2.pdf")
        try lege("Downloads/Fotos 2.2026/x")
        XCTAssertEqual(name(try Dateiwerk.kopiere([a + "/Fotos 2.2026"], nach: a, platz: platz).neu.first), "Fotos 2.2026 2")
    }
    func testKopierenHaeltGrenzenEin() throws {
        try lege("Downloads/Reise/b.txt")
        let r = a + "/Reise", vorher = try fm.subpathsOfDirectory(atPath: ort).sorted()
        XCTAssertTrue(satz { _ = try Dateiwerk.kopiere([r], nach: r, platz: platz) }.contains("nicht in sich selbst"))
        XCTAssertTrue(satz { _ = try Dateiwerk.kopiere([r], nach: b, platz: { _ in 100 }) }.contains("zu wenig Platz"))
        XCTAssertTrue(satz { _ = try Dateiwerk.kopiere([a + "/weg.txt"], nach: b, platz: platz) }.contains("gibt es nicht mehr"))
        XCTAssertEqual(try fm.subpathsOfDirectory(atPath: ort).sorted(), vorher)
        for (p, ja) in [("/Library/x", false), ("/Downloads/.geheim", false), ("/Downloads/x.pdf", true), ("/Downloads/Brief.pages", true), ("/Downloads/Ding.app", false), ("/Downloads/../../x", false), ("/x.txt", true)] { XCTAssertEqual(Dateiwerk.erlaubt(ort + p, zuhause: ort), ja, p) }
        XCTAssertFalse(Dateiwerk.erlaubt("/etc/passwd", zuhause: ort))
    }
    /// Geprüft mit fremdem Werkzeug: `python3` kennt die Regeln für Zip und liest Namen, Inhalt und Prüfsumme.
    func testPacken() throws {
        let gross = Data((0..<3_000_000).map { UInt8(truncatingIfNeeded: $0 &* 31 >> 3) })
        let p = try lege("Downloads/U\u{308}bung größer.txt", Data(String(repeating: "ä", count: 5000).utf8))
        try lege("Downloads/Reise/Tag 1/a.bin", gross); try fm.createDirectory(atPath: a + "/Reise/leer", withIntermediateDirectories: true); try lege("Documents/U\u{308}bung größer.txt", Data("zweite".utf8))
        try fm.createSymbolicLink(atPath: a + "/Reise/hin", withDestinationPath: "/etc")
        var geprueft = 0
        let e = try Dateiwerk.packe([p, a + "/Reise", b + "/U\u{308}bung größer.txt"], nach: a, name: nil, platz: platz) { _ in geprueft += 1 }
        XCTAssertEqual([name(e.neu.first), "\(e.dateien)", "\(e.verweise)", "\(geprueft)"], ["Dateien.zip", "3", "1", "1"])
        let python = "/usr/bin/python3"
        if fm.isExecutableFile(atPath: python) {
            let l = Process(), r = Pipe()
            l.executableURL = URL(fileURLWithPath: python)
            l.arguments = ["-I", "-c", "import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None\nfor i in sorted(z.infolist(),key=lambda i:i.filename):print(ascii(i.filename),i.file_size,i.is_dir(),i.date_time[0]>2000,i.external_attr>>16&0o777==(0o755 if i.is_dir() else 0o644),bool(i.flag_bits&0x800))", e.neu[0]]
            l.standardOutput = r
            try l.run()
            let t = String(decoding: r.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
            l.waitUntilExit()
            XCTAssertEqual(l.terminationStatus, 0)
            XCTAssertEqual(t, "'Reise/' 0 True True True True\n'Reise/Tag 1/' 0 True True True True\n'Reise/Tag 1/a.bin' 3000000 False True True True\n'Reise/leer/' 0 True True True True\n'\\xdcbung gr\\xf6\\xdfer 2.txt' 6 False True True True\n'\\xdcbung gr\\xf6\\xdfer.txt' 10000 False True True True\n")
        }
        XCTAssertEqual(name(try Dateiwerk.packe([a + "/Reise/Tag 1/a.bin"], nach: a, name: "Für: Oma.zip", platz: platz).neu.first), "Für Oma.zip")
        // Fällt die Probe durch, bleibt nichts liegen.
        XCTAssertEqual(satz { _ = try Dateiwerk.packe([p], nach: a, name: "x", platz: platz) { _ in throw LeoFehler.fehler("kaputt") } }, "kaputt")
        XCTAssertFalse(try fm.contentsOfDirectory(atPath: a).contains { $0.hasPrefix("x") || $0.hasSuffix(".teil") })
    }
    func testAbdruckMerktAenderungen() throws {
        let p = try lege("Downloads/a.txt"), o = a + "/O"
        try lege("Downloads/O/b.txt")
        let x = Dateiwerk.abdruck(p), y = Dateiwerk.abdruck(o)
        XCTAssertEqual([x, y], [Dateiwerk.abdruck(p), Dateiwerk.abdruck(o)])
        try lege("Downloads/a.txt", Data("12".utf8)); try lege("Downloads/O/c.txt")
        XCTAssertNotEqual(x, Dateiwerk.abdruck(p)); XCTAssertNotEqual(y, Dateiwerk.abdruck(o)); XCTAssertEqual(Dateiwerk.abdruck(a + "/weg"), "")
    }
    func testDoppelteNachInhaltNichtNachName() throws {
        let n = 300_000, x = Data(repeating: 97, count: n), f = Data(repeating: 102, count: n * 2)
        for p in ["Downloads/Urlaub.jpg", "Documents/anders.jpg", "Downloads/Reise/Urlaub (1).jpg", "Downloads/.verborgen", "Documents/code/p1.bin", "Documents/Lied.band/x.bin"] { try lege(p, x) }
        try lege("Documents/code/package.json")
        try lege("Downloads/gleich lang.jpg", x.dropLast() + Data([98]))                                       // Erst das letzte Byte ist anders.
        try lege("Downloads/Kopf anders.jpg", Data(repeating: 99, count: n)); try lege("Downloads/klein1.txt"); try lege("Downloads/klein2.txt")
        try lege("Downloads/Film.mp4", f); try lege("Documents/Film.mp4", f)
        let s = Dateiwerk.durchsuche([a, b, a], zuhause: ort, bis: bald, projekte: false)
        XCTAssertTrue(s.alles); XCTAssertEqual(s.liste.count, 9)
        let r = Dateiwerk.doppelte(s.liste, bis: bald)
        XCTAssertTrue(r.alles)
        XCTAssertEqual(r.gruppen.map { $0.map { name($0.pfad) }.sorted() }, [["Film.mp4", "Film.mp4"], ["Urlaub (1).jpg", "Urlaub.jpg", "anders.jpg"]])
        // Ohne Zeit behauptet er nichts.
        let knapp = Dateiwerk.doppelte(s.liste, bis: Date().addingTimeInterval(-1))
        XCTAssertFalse(knapp.alles); XCTAssertTrue(knapp.gruppen.isEmpty)
        XCTAssertEqual(Dateiwerk.durchsuche([a], zuhause: ort, bis: bald, projekte: true) { $0.lastPathComponent.hasPrefix("Film") }.liste.count, 6)
    }
    func testGrosseUndAlte() throws {
        try lege("Downloads/a.iso", Data(count: 3_000_000), tage: 400); try lege("Documents/b.mov", Data(count: 5_000_000)); try lege("Documents/c.txt")
        let s = Dateiwerk.durchsuche([a, b], zuhause: ort, bis: bald, projekte: true).liste
        XCTAssertEqual(Dateiwerk.grosse(s, vor: nil).map { name($0.pfad) }, ["b.mov", "a.iso"])
        XCTAssertEqual(Dateiwerk.grosse(s, vor: Date().addingTimeInterval(-180 * 86400)).map { name($0.pfad) }, ["a.iso"])
    }
    func testMehrereVerschiebenUndUmbenennen() throws {
        let da: (String) -> Bool = { self.fm.fileExists(atPath: $0) }, w = Ordnungswerk(tagebuch: URL(fileURLWithPath: ort + "/t.json")) { $0 }
        let x = try lege("Downloads/a.pdf", tage: 3), y = try lege("Downloads/b.pdf", tage: 0), z = try lege("Documents/b.pdf")
        let p = try Ordnen.verschiebe([x, y, z], nach: b, da: da)
        XCTAssertEqual(p.satz, "2 Dateien kämen nach „Documents“, eine davon mit neuer Nummer, weil es den Namen dort schon gibt. Eine liegt schon dort.")
        XCTAssertEqual(p.zuege.map { name($0.nach) }, ["a.pdf", "b 2.pdf"])
        XCTAssertEqual(satz { _ = try Ordnen.verschiebe([z, z], nach: b, da: da) }, "Sie liegen schon dort."); XCTAssertEqual(satz { _ = try Ordnen.verschiebe([z], nach: b, da: da) }, "Sie liegt schon dort.")
        XCTAssertEqual(try w.nummeriere([y, x], stamm: "Brief").zuege.map { name($0.von) + ">" + name($0.nach) }, ["a.pdf>Brief 1.pdf", "b.pdf>Brief 2.pdf"])
        XCTAssertTrue(satz { _ = try w.nummeriere([x, z], stamm: "Brief") }.contains("verschiedenen Ordnern"))
    }
}

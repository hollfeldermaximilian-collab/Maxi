import XCTest
@testable import IonKern

final class OrdnenTests: XCTestCase {
    private var ort: URL!, werk: Ordnungswerk!
    private let fm = FileManager.default
    private let alt = Date().addingTimeInterval(-90_000)

    override func setUpWithError() throws {
        ort = fm.temporaryDirectory.appendingPathComponent("ion-ordnen-\(UUID().uuidString)")
        try fm.createDirectory(at: ort.appendingPathComponent("Downloads"), withIntermediateDirectories: true)
        try fm.createDirectory(at: ort.appendingPathComponent("Papierkorb"), withIntermediateDirectories: true)
        werk = Ordnungswerk(tagebuch: ort.appendingPathComponent("daten/ordnen.json")) { [ort, fm] u in
            let z = ort!.appendingPathComponent("Papierkorb/" + u.lastPathComponent)
            try fm.moveItem(at: u, to: z)
            return z
        }
    }
    override func tearDownWithError() throws { try? fm.removeItem(at: ort) }

    private var downloads: URL { ort.appendingPathComponent("Downloads") }
    private func lege(_ n: String, _ inhalt: String = "x", alt a: Date? = nil) throws {
        let u = downloads.appendingPathComponent(n)
        try fm.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(inhalt.utf8).write(to: u)
        try fm.setAttributes([.modificationDate: a ?? alt], ofItemAtPath: u.path)
    }
    private func alle() -> [String: String] {
        var o: [String: String] = [:]
        for case let p as String in fm.enumerator(atPath: downloads.path)! { if let d = fm.contents(atPath: downloads.appendingPathComponent(p).path) { o[p] = String(decoding: d, as: UTF8.self) } }
        return o
    }

    func testPlanAendertNichts() throws {
        for n in ["Urlaub.JPG", "Rechnung.pdf", "Musik.mp3", "Projekt/tief.txt", ".versteckt", "Film.mp4.crdownload"] { try lege(n) }
        try lege("gerade.docx", alt: Date())
        let vorher = alle(), p = try werk.plane(downloads, nach: .art)
        XCTAssertEqual(alle(), vorher)
        XCTAssertFalse(fm.fileExists(atPath: downloads.appendingPathComponent("Bilder").path))
        XCTAssertEqual(p.zuege.count, 3)
        XCTAssertEqual(p.bleiben, ["ordner": 1, "laedt": 1, "frisch": 1])
        XCTAssertEqual(p.satz, "In „Downloads“ würde ich 3 Dateien einräumen: 1 nach Bilder, 1 nach Dokumente und 1 nach Musik. Gelöscht wird nichts.")
    }
    func testHinUndZurueck() throws {
        for (n, i) in [("a.jpg", "1"), ("b.pdf", "2"), ("c", "3"), ("Bilder/a.jpg", "schon da")] { try lege(n, i) }
        let vorher = alle(), e = try werk.fuehreAus(werk.plane(downloads, nach: .art))
        XCTAssertEqual(e.getan, 3)
        XCTAssertEqual(e.geblieben, 0)
        XCTAssertEqual(alle(), ["Bilder/a.jpg": "schon da", "Bilder/a 2.jpg": "1", "Dokumente/b.pdf": "2", "Sonstiges/c": "3"], "nichts überschrieben, nichts verloren")
        XCTAssertEqual(werk.laesstSichZuruecknehmen, 3)
        XCTAssertEqual(try werk.nimmZurueck().getan, 3)
        XCTAssertEqual(alle(), vorher)
        XCTAssertTrue(fm.fileExists(atPath: downloads.appendingPathComponent("Bilder").path), "den gab es schon vorher")
        XCTAssertFalse(fm.fileExists(atPath: downloads.appendingPathComponent("Dokumente").path), "selbst angelegt und wieder leer")
        XCTAssertThrowsError(try werk.nimmZurueck())
    }
    func testInzwischenVeraendert() throws {
        for n in ["a.jpg", "b.jpg", "c.jpg"] { try lege(n, n) }
        let p = try werk.plane(downloads, nach: .art)
        try fm.removeItem(at: downloads.appendingPathComponent("a.jpg"))
        try lege("Bilder/b.jpg", "neu")
        let e = try werk.fuehreAus(p)
        XCTAssertEqual(e.getan, 1)
        XCTAssertEqual(e.geblieben, 2)
        XCTAssertEqual(alle(), ["b.jpg": "b.jpg", "Bilder/b.jpg": "neu", "Bilder/c.jpg": "c.jpg"])
        // Am alten Platz liegt jetzt etwas anderes: nicht überschreiben.
        try lege("c.jpg", "anders")
        let z = try werk.nimmZurueck()
        XCTAssertEqual(z.getan, 0)
        XCTAssertEqual(z.geblieben, 1)
        XCTAssertEqual(alle()["c.jpg"], "anders")
        XCTAssertEqual(alle()["Bilder/c.jpg"], "c.jpg")
    }
    func testPapierkorbUndZurueck() throws {
        try lege("weg.txt", "Text")
        let von = downloads.appendingPathComponent("weg.txt").path
        let p = Plan(ordner: downloads.path, zuege: [.init(von: von, nach: "")], papierkorb: true)
        XCTAssertEqual(p.satz, "„weg.txt“ käme in den Papierkorb.")
        XCTAssertEqual(try werk.fuehreAus(p).getan, 1)
        XCTAssertFalse(fm.fileExists(atPath: von))
        XCTAssertTrue(fm.fileExists(atPath: ort.appendingPathComponent("Papierkorb/weg.txt").path))
        XCTAssertEqual(try werk.nimmZurueck().getan, 1)
        XCTAssertEqual(alle(), ["weg.txt": "Text"])
    }
    func testNachMonatUndNamen() {
        let k = Calendar.current, d = k.date(from: DateComponents(year: 2025, month: 3, day: 9, hour: 12))!
        let p = Ordnen.plane([.init("a.pdf", geaendert: d), .init("A.pdf", geaendert: d)], in: "/x", nach: .monat) { _ in false }
        XCTAssertEqual(p.zuege.count, 2)
        XCTAssertEqual(Set(p.zuege.map { $0.nach.lowercased() }), ["/x/2025-03/a.pdf", "/x/2025-03/a 2.pdf"], "groß und klein zählt nicht als verschieden")
        for (n, g) in [("x.HEIC", "Bilder"), ("x.tar.gz", "Archive"), ("x", "Sonstiges"), (".zshrc", "Sonstiges"), ("Setup.dmg", "Installer"), ("a.key", "Präsentationen")] { XCTAssertEqual(Ordnen.gruppe(n), g, n) }
        XCTAssertEqual(Ordnen.frei("a.tar", { ["a.tar", "a 2.tar"].contains($0) }), "a 3.tar")
    }
    func testWasErAnfassenDarf() {
        for (p, gut) in [("/Users/x/Downloads", true), ("/Users/x/Documents/Schule", true), ("/Users/x", false), ("/Users/x/", false), ("/Users/x/Library/Mail", false), ("/Users/x/.ssh", false), ("/Users/xy/Downloads", false), ("/Users/x/Downloads/../../y", false),
                         ("/etc", false), ("/Users/x/Downloads/Ion.app", false), ("/Users/x/Pictures/Fotos.photoslibrary/originals", false)] { XCTAssertEqual(Ordnerwahl.erlaubt(p, zuhause: "/Users/x"), gut, p) }
        for (t, n) in [("Räum meinen Schreibtisch auf", "Desktop"), ("den Download-Ordner", "Downloads"), ("Dokumente", "Documents"), ("Garage", nil)] as [(String, String?)] { XCTAssertEqual(Ordnerwahl.name(t), n, t) }
    }
}

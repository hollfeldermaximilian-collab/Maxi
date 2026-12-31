import XCTest
@testable import LeoKern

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
    func testUmbenennenUndZurueck() throws {
        try lege("IMG_1.JPG", "1"); try lege("Da.pdf", "2")
        let von = downloads.appendingPathComponent("IMG_1.JPG").path, da: (String) -> Bool = { self.fm.fileExists(atPath: $0) }
        let p = try Ordnen.umbenenne(von, in: "Am: Strand.jpg", da: da)
        XCTAssertEqual(p.satz, "„IMG_1.JPG“ hieße dann „Am Strand.JPG“.")
        XCTAssertEqual(try werk.fuehreAus(p).getan, 1)
        XCTAssertEqual(alle(), ["Am Strand.JPG": "1", "Da.pdf": "2"])
        XCTAssertEqual(try werk.nimmZurueck().getan, 1)
        XCTAssertEqual(alle(), ["IMG_1.JPG": "1", "Da.pdf": "2"])
        XCTAssertThrowsError(try Ordnen.umbenenne(von, in: " ./. ", da: da), "kein Name übrig")
        XCTAssertThrowsError(try Ordnen.umbenenne(von, in: "IMG_1", da: da), "heißt schon so")
        try lege("Neu.JPG", "3")
        XCTAssertThrowsError(try Ordnen.umbenenne(von, in: "neu", da: { $0.lowercased().hasSuffix("/neu.jpg") }), "gibt es schon")
    }
    func testOrdnerAnlegen() throws {
        let p = try Ordnerwahl.anlegen("Neue Reise", in: downloads.path, zuhause: ort.path)
        XCTAssertTrue(p.hasSuffix("/Neue Reise")); XCTAssertTrue(FileManager.default.fileExists(atPath: p))
        XCTAssertThrowsError(try Ordnerwahl.anlegen("Neue Reise", in: downloads.path, zuhause: ort.path), "schon da")
        XCTAssertThrowsError(try Ordnerwahl.anlegen("x", in: ort.path + "/Library", zuhause: ort.path), "nie in der Bibliothek")
        try Data("x".utf8).write(to: URL(fileURLWithPath: p + "/a.txt"))
        XCTAssertThrowsError(try Ordnerwahl.nimmLeerenWeg(p), "mit Inhalt bleibt er stehen")
        try FileManager.default.removeItem(atPath: p + "/a.txt"); try Ordnerwahl.nimmLeerenWeg(p)
        XCTAssertFalse(FileManager.default.fileExists(atPath: p))
    }
    func testDurchnummerieren() throws {
        for (n, t) in [("c.jpg", 1.0), ("a.png", 2), ("b.JPG", 3)] { try lege(n, n, alt: Date(timeIntervalSinceNow: -864_000 + t * 1000)) }
        try lege("Brief.pdf"); try lege("Urlaub 2.png", "schon da", alt: Date()); try lege(".versteckt.jpg")
        let vorher = alle(), p = try werk.nummeriere(downloads, stamm: "Urlaub", gruppe: "Bilder")
        XCTAssertEqual(p.satz, "In „Downloads“ bekämen 3 Dateien neue Namen, von „Urlaub 1.jpg“ bis „Urlaub 4.JPG“, die älteste zuerst.")
        XCTAssertEqual(p.bleiben, ["frisch": 1])
        XCTAssertEqual(alle(), vorher, "der Plan ändert nichts")
        XCTAssertEqual(try werk.fuehreAus(p).getan, 3)
        XCTAssertEqual(alle()["Urlaub 3.png"], "a.png", "die 2 gab es schon")
        XCTAssertEqual(alle()["Brief.pdf"], "x")
        XCTAssertEqual(try werk.nimmZurueck().getan, 3)
        XCTAssertEqual(alle(), vorher)
    }
    func testVerschiebenEinerDatei() throws {
        try lege("Plan.pdf", "neu"); try lege("Ablage/Plan.pdf", "alt")
        let da: (String) -> Bool = { self.fm.fileExists(atPath: $0) }, ziel = downloads.appendingPathComponent("Ablage").path
        let p = try Ordnen.verschiebe(downloads.appendingPathComponent("Plan.pdf").path, nach: ziel, da: da)
        XCTAssertEqual(p.satz, "„Plan.pdf“ käme nach „Ablage“, dort als „Plan 2.pdf“.")
        XCTAssertEqual(try werk.fuehreAus(p).getan, 1)
        XCTAssertEqual(alle(), ["Ablage/Plan.pdf": "alt", "Ablage/Plan 2.pdf": "neu"])
        XCTAssertThrowsError(try Ordnen.verschiebe(ziel + "/Plan.pdf", nach: ziel, da: da), "liegt schon dort")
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
                         ("/etc", false), ("/Users/x/Downloads/Leo.app", false), ("/Users/x/Pictures/Fotos.photoslibrary/originals", false)] { XCTAssertEqual(Ordnerwahl.erlaubt(p, zuhause: "/Users/x"), gut, p) }
        for (t, n) in [("Räum meinen Schreibtisch auf", "Desktop"), ("den Download-Ordner", "Downloads"), ("Dokumente", "Documents"), ("Garage", nil)] as [(String, String?)] { XCTAssertEqual(Ordnerwahl.name(t), n, t) }
    }
    /// Das Ja gilt nur für den gezeigten Plan, und das Ergebnis kommt von der Platte.
    func testKennungUndNachsehen() throws {
        for n in ["a.jpg", "b.pdf", "c.zip"] { try lege(n) }
        let p = try werk.plane(downloads, nach: .art)
        XCTAssertEqual(p.kennung, try werk.plane(downloads, nach: .art).kennung, "nichts geändert, gleicher Plan")
        XCTAssertEqual(p.zeigbar().map { $0.name + ">" + $0.ziel }, ["a.jpg>Bilder", "b.pdf>Dokumente", "c.zip>Archive"])
        XCTAssertEqual(p.zeigbar(2).count, 2)
        try lege("d.mp3")
        XCTAssertNotEqual(p.kennung, try werk.plane(downloads, nach: .art).kennung, "eine Datei mehr ist ein anderer Plan")
        XCTAssertEqual(werk.liegtDort(p), [false, false, false])
        try fm.removeItem(at: downloads.appendingPathComponent("b.pdf"))
        XCTAssertEqual(try werk.fuehreAus(p).getan, 2)
        XCTAssertEqual(werk.liegtDort(p), [true, false, true], "was inzwischen fehlte, zählt nicht als eingeräumt")
        _ = try werk.nimmZurueck()
        XCTAssertEqual(werk.liegtDort(p), [false, false, false])
        XCTAssertNotEqual(Plan(ordner: "/x", zuege: [.init(von: "/x/a", nach: "")], papierkorb: true).kennung, Plan(ordner: "/x", zuege: [.init(von: "/x/a", nach: "")]).kennung)
    }
    func testOrdnerBeimNamen() throws {
        let z = downloads.deletingLastPathComponent().path, da = downloads.lastPathComponent
        try lege("Urlaub/x.jpg"); try lege("Schule 2025/y.pdf"); try lege("Kurs.app/z")
        XCTAssertEqual(Ordnerwahl.finde("den Ordner Urlaub", zuhause: z).map { String($0.dropFirst(z.count + 1)) }, [da + "/Urlaub"])
        XCTAssertEqual(Ordnerwahl.finde("schule 2025", zuhause: z).count, 1)
        XCTAssertEqual(Ordnerwahl.finde("Garage", zuhause: z), [])
        XCTAssertEqual(Ordnerwahl.finde("der Ordner", zuhause: z), [])
        XCTAssertEqual(Ordnerwahl.finde("Kurs.app", zuhause: z), [], "ein Paket ist kein Ordner")
        try lege("Foto Ordner/a.jpg"); try lege("Mein Ordner/b.txt"); try lege("Urlaub Ordner/c.txt")
        for (gesagt, name) in [("Foto Ordner", "Foto Ordner"), ("den Foto-Ordner", "Foto Ordner"), ("foto", "Foto Ordner"), ("mein Ordner", "Mein Ordner"), ("Urlaub", "Urlaub"), ("den Ordner Urlaub", "Urlaub"), ("Urlaub Ordner", "Urlaub Ordner")] {
            XCTAssertEqual(Ordnerwahl.finde(gesagt, zuhause: z).map { ($0 as NSString).lastPathComponent }, [name], gesagt)
        }
    }
}

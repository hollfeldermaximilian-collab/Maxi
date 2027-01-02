import XCTest
@testable import LeoKern

/// Zwei Geräte und ein echter Ordner. Das Verschlüsseln selbst prüft der Selbsttest der App, hier steht dafür eine einfache Attrappe.
final class WolkeTests: XCTestCase {
    final class Uhr: @unchecked Sendable { var t = 1_798_000_000_000.0; @Sendable func jetzt() -> Double { t } }
    private var ordner: URL!, u = Uhr()

    override func setUpWithError() throws {
        ordner = FileManager.default.temporaryDirectory.appendingPathComponent("leo-wolke-\(UUID().uuidString)").appendingPathComponent(Wolke.ordnername)
        try FileManager.default.createDirectory(at: ordner, withIntermediateDirectories: true)
        u = Uhr()
    }
    override func tearDown() { try? FileManager.default.removeItem(at: ordner.deletingLastPathComponent()) }

    private func geraet(_ name: String, _ kennung: String, wort: String = "a", zettel: Wolke.Merkzettel = .init(), ablage: Ablage? = nil, geladen: @escaping @Sendable (URL) -> Bool = { _ in true }) -> (Ablage, Wolke) {
        let a = ablage ?? Ablage(ordner: nil, jetzt: u.jetzt)
        return (a, Wolke(ordner: ordner, kennung: kennung, geraet: name, ablage: a, zettel: zettel, zu: { d, n in Data("\(wort)|\(n)|".utf8) + d }, auf: { d, n in
            let kopf = Data("\(wort)|\(n)|".utf8)
            return d.starts(with: kopf) ? Data(d.dropFirst(kopf.count)) : nil
        }, geladen: geladen, jetzt: u.jetzt))
    }

    func testZweiGeraeteWissenDasselbe() throws {
        let (mac, m) = geraet("MacBook", "aaaaaa"), (pc, p) = geraet("PC", "bbbbbb")
        try mac.setze("gedaechtnis", "1", ["text": "trinkt morgens Tee"])
        XCTAssertTrue(try m.gleiche().geschrieben); XCTAssertFalse(try m.gleiche().geschrieben)
        u.t += 5000; try pc.setze("gedaechtnis", "2", ["text": "fährt im Mai nach Rom"])
        let l = try p.gleiche()
        XCTAssertEqual(l, .init(neu: 1, geschrieben: true, andere: [.init(name: "MacBook", stand: u.t - 5000)]))
        XCTAssertEqual(try m.gleiche().neu, 1); XCTAssertEqual(mac.lies("gedaechtnis"), pc.lies("gedaechtnis"))
        _ = try p.gleiche(); _ = try m.gleiche()
        XCTAssertFalse(try p.gleiche().geschrieben); XCTAssertFalse(try m.gleiche().geschrieben, "danach wird es still")
        u.t += 5000; mac.loesche("gedaechtnis", "2"); _ = try m.gleiche(); _ = try p.gleiche()
        XCTAssertEqual(pc.lies("gedaechtnis").map { $0["id"] }, ["1"])
    }

    func testFremdesKennwortFremderNameUndNochNichtGeladen() throws {
        let (a, m) = geraet("MacBook", "aaaaaa"), (b, p) = geraet("PC", "bbbbbb", wort: "b")
        try a.setze("gedaechtnis", "1", ["text": "x"]); _ = try m.gleiche()
        var l = try p.gleiche()
        XCTAssertEqual(l.fremd, 1); XCTAssertEqual(l.andere, []); XCTAssertEqual(b.lies("gedaechtnis"), [])
        try FileManager.default.copyItem(at: ordner.appendingPathComponent(m.eigene), to: ordner.appendingPathComponent("gedaechtnis-dddddd.leo"))
        let (c, q) = geraet("PC", "cccccc")
        l = try q.gleiche()
        XCTAssertEqual(l.neu, 1); XCTAssertEqual(l.fremd, 2, "unter fremdem Namen geht die Datei nicht auf"); XCTAssertEqual(c.lies("gedaechtnis").count, 1)
        let (d, r) = geraet("PC", "ffffff", geladen: { _ in false })
        XCTAssertEqual(try r.gleiche().wartet, 4); XCTAssertEqual(d.lies("gedaechtnis"), [])
    }

    func testOhneOrdnerUndNachNeustart() throws {
        let (a, w) = geraet("PC", "aaaaaa")
        try a.setze("aufgaben", "1", ["text": "Milch"]); _ = try w.gleiche()
        let (_, n) = geraet("PC", "aaaaaa", zettel: w.zettel, ablage: a)
        XCTAssertFalse(try n.gleiche().geschrieben)
        try FileManager.default.removeItem(at: ordner.appendingPathComponent(n.eigene)); XCTAssertTrue(try n.gleiche().geschrieben)
        try FileManager.default.removeItem(at: ordner)
        XCTAssertThrowsError(try n.gleiche()); XCTAssertFalse(FileManager.default.fileExists(atPath: ordner.path), "ein verschwundener Ordner wird nicht neu angelegt")
    }

    func testNamenKennwortPlatz() {
        for (n, gut) in [("gedaechtnis-abc123.leo", true), ("gedaechtnis-abc123 (2).leo", false), ("../gedaechtnis-abc123.leo", false), ("gedaechtnis-ABC123.leo", false), (".gedaechtnis-abc123.leo.icloud", false)] { XCTAssertEqual(Wolke.istDatei(n), gut, n) }
        XCTAssertNotNil(Wolke.kennwort().range(of: #"\A[2-9a-hjkmnp-z]{4}(?:-[2-9a-hjkmnp-z]{4}){3}\z"#, options: .regularExpression)); XCTAssertNotEqual(Wolke.kennwort(), Wolke.kennwort())
        XCTAssertEqual(Wolke.sauber(" K7MN-p2qr "), Array("k7mnp2qr".utf8))
        let p = Wolke.platz(URL(fileURLWithPath: "/a/iCloud")); XCTAssertEqual(p.lastPathComponent, Wolke.ordnername); XCTAssertEqual(Wolke.platz(p), p)
        XCTAssertEqual(Wolke.abdruck(Data("Leo".utf8)), "3-25158b19b8a2105f")
    }
}

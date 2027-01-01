import XCTest
@testable import LeoKern

final class BlickTests: XCTestCase {
    override func tearDown() { Blickschutz.setze([]); Blickschutz.privatErlaubt = false }

    func testPrivateFensterBleibenUngesehen() {
        func g(_ k: String, _ n: String, _ t: String...) -> String? { Blickschutz.grund(kennung: k, programm: n, titel: t) }
        for t in ["Neuer Tab – Google Chrome (Inkognito)", "Start – [InPrivate] – Microsoft Edge", "Mozilla Firefox Privater Modus", "Privates Surfen"] { XCTAssertEqual(g("com.google.Chrome", "Google Chrome", t), Blickschutz.privatSatz, t) }
        XCTAssertEqual(g("com.google.Chrome", "Google Chrome", "Neuer Tab", "Neuer Tab – Google Chrome (Inkognito)"), Blickschutz.privatSatz)
        XCTAssertEqual(g("org.torproject.torbrowser", "Tor Browser", "Tor Browser"), Blickschutz.privatSatz)
        XCTAssertNil(g("com.apple.Safari", "Safari", "Private Krankenversicherung im Vergleich"))
        XCTAssertNil(g("com.apple.Pages", "Pages", "Inkognito"))
        Blickschutz.privatErlaubt = true
        XCTAssertNil(g("com.google.Chrome", "Google Chrome", "Neuer Tab – Google Chrome (Inkognito)"))
        XCTAssertNotNil(g("com.google.Chrome", "Google Chrome", "Online-Banking – Musterbank"))
    }
    func testEigeneSperrenGeltenUeberall() {
        XCTAssertTrue(Blickschutz.merke("whats app", gesperrt: true))
        XCTAssertFalse(Blickschutz.merke("WhatsApp", gesperrt: true))
        XCTAssertTrue(Blickschutz.merke("Word", gesperrt: true))
        XCTAssertFalse(Blickschutz.merke("Leo", gesperrt: true))
        XCTAssertEqual(Blickschutz.eigene, ["whats app", "Word"])
        XCTAssertEqual(Steuern.gesperrt(kennung: "net.whatsapp.WhatsApp", programm: "WhatsApp"), "„WhatsApp“ haben Sie für mich gesperrt.")
        XCTAssertTrue(Steuern.unsichtbar(kennung: "com.microsoft.Word", programm: "Microsoft Word"))
        XCTAssertNotNil(Blickschutz.grund(kennung: "com.microsoft.Word", programm: "Microsoft Word", titel: ["Brief"]))
        XCTAssertNil(Steuern.gesperrt(kennung: "org.wordpress.desktop", programm: "WordPress"))
        XCTAssertNil(Arbeitsstand.aus(kennung: "com.microsoft.Word", programm: "Microsoft Word", titel: "Brief"))
        XCTAssertTrue(Blickschutz.merke("Microsoft Word", gesperrt: false))
        XCTAssertNil(Steuern.gesperrt(kennung: "com.microsoft.Word", programm: "Microsoft Word"))
        // Leos feste Sperren kann niemand auf diesem Weg aufheben.
        XCTAssertFalse(Blickschutz.merke("Bitwarden", gesperrt: false))
        XCTAssertNotNil(Blickschutz.grund(kennung: "com.bitwarden.desktop", programm: "Bitwarden", titel: []))
        Blickschutz.setze(["", "  ", "leo", String(repeating: "x", count: 90), "Spotify  Musik"])
        XCTAssertEqual(Blickschutz.eigene, ["Spotify Musik"])
    }
    func testDerGemeinteBildschirm() {
        let zwei = [(x: 2880.0, y: 540.0), (x: 960.0, y: 540.0)], drei = [(x: 960.0, y: 540.0), (x: 4800.0, y: 540.0), (x: 2880.0, y: 540.0)], hoch = [(x: 960.0, y: 540.0), (x: 980.0, y: -540.0)]
        func f(_ w: String, _ m: [(x: Double, y: Double)], _ jetzt: Int = 0) -> Int? { Schirmwahl.finde(w, m, haupt: 0, jetzt: jetzt) }
        XCTAssertEqual(f("links", zwei), 1); XCTAssertEqual(f("rechts", zwei), 0); XCTAssertEqual(f("anderer", zwei), 1); XCTAssertEqual(f("anderer", zwei, 1), 0); XCTAssertEqual(f("2", zwei), 0)
        XCTAssertNil(f("mitte", zwei)); XCTAssertNil(f("oben", zwei)); XCTAssertEqual(f("mitte", drei), 2); XCTAssertNil(f("anderer", drei)); XCTAssertNil(f("4", drei))
        XCTAssertEqual(f("oben", hoch), 1); XCTAssertEqual(f("unten", hoch), 0); XCTAssertNil(f("links", hoch)); XCTAssertNil(f("rechts", [(x: 1.0, y: 1.0)])); XCTAssertEqual(f("haupt", [(x: 1.0, y: 1.0)]), 0)
    }
}

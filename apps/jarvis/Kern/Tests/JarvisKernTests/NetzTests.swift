import XCTest
@testable import JarvisKern

/// Über eine echte Verbindung, nur mit laufendem `Tests/testserver.py`.
final class NetzTests: XCTestCase {
    private func gehirn(_ weg: String, leerlauf: Double = 5) throws -> ClaudeGehirn {
        guard let s = ProcessInfo.processInfo.environment["JARVIS_TESTSERVER"] else { throw XCTSkip("Testserver läuft nicht") }
        return ClaudeGehirn(schluessel: "k", adresse: URL(string: "\(s)/\(weg)")!, transport: NetzTransport(leerlauf: leerlauf), wartezeit: { _ in })
    }
    private let frage = GehirnAnfrage(system: "S", verlauf: [.text(.user, "Hallo")], werkzeuge: [])

    func testUmlauteUeberPaketgrenzen() async throws {
        let s = Sammler()
        let a = try await gehirn("gut").antworte(frage) { s.plus(.text($0)) }
        XCTAssertEqual(Nachricht(.assistant, a.bloecke).text, "Grüße, Sir 🎩")
        XCTAssertEqual(s.text, "Grüße, Sir 🎩")
    }

    func testAbrissFalscherSchluesselUndOffline() async throws {
        for (g, soll) in [(try gehirn("abriss"), JarvisFehler.unlesbar), (try gehirn("falsch"), .schluesselFalsch),
                          (ClaudeGehirn(schluessel: "k", adresse: URL(string: "http://127.0.0.1:9")!, wartezeit: { _ in }), .offline)] {
            do { _ = try await g.antworte(frage) { _ in }; XCTFail("\(soll)") } catch { XCTAssertEqual(error as? JarvisFehler, soll) }
        }
    }

    func testAbbruchWirktSofort() async throws {
        let g = try gehirn("langsam")
        let f = frage
        let t = Task { try await g.antworte(f) { _ in } }
        try await Task.sleep(nanoseconds: 300_000_000)
        let beginn = Date()
        t.cancel()
        do { _ = try await t.value; XCTFail() } catch { XCTAssertTrue(error is CancellationError, "\(error)") }
        XCTAssertLessThan(Date().timeIntervalSince(beginn), 0.5)
    }
}

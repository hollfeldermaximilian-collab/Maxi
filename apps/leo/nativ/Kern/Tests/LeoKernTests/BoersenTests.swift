import XCTest
@testable import LeoKern

/// Hinaus geht nur, was auf der Liste steht; Pausen der Quelle kommen als Zahl zurück. Dieselben Fälle wie in `BoersenProben.cs`.
final class BoersenTests: XCTestCase {
    func testVorgesehenes() {
        for p in ["/v7/finance/spark?symbols=%5EGDAXI,SAP.DE&range=1d&interval=15m", "/v8/finance/chart/%5EGDAXI?range=1y&interval=1d", "/v8/finance/chart/GC%3DF?range=5d&interval=1d",
                  "/v1/finance/search?q=M%C3%BCnchener%20R%C3%BCck&quotesCount=6", "/ws/fundamentals-timeseries/v1/finance/timeseries/AAPL?symbol=AAPL&type=annualTotalRevenue&period1=1&period2=2"] {
            XCTAssertEqual(Boerse.adresse(p)?.absoluteString, "https://query1.finance.yahoo.com" + p)
        }
    }
    func testAllesAndereBleibtHier() async {
        let t = FalscherTransport([.init(zeilen: ["{}"])])
        for p in [nil, "", "/v1/test/getcrumb", "/v7/finance/quote?symbols=AAPL", "/v8/finance/chart/../../v1/test/getcrumb", "/v8/finance/chart/%2e%2E/x", "https://example.com/v8/finance/chart/AAPL",
                  "@example.com/v8/finance/chart/AAPL", ".example.com/v8/finance/chart/AAPL", ":8080/v8/finance/chart/AAPL", "//example.com/v8/finance/chart/AAPL", "/v8/finance/chart/AAPL\r\nX: y",
                  "/v8/finance/chart/AAPL\n", "/v8/finance/chart/AA PL", "/v8/finance/chart/a@b", "/v8/finance/chart/a#b", "/v8/finance/chart/a\\b", "/v8/finance/chart/" + String(repeating: "A", count: 4000)] as [String?] {
            XCTAssertNil(Boerse.adresse(p), p ?? "")
            do { _ = try await Boerse(transport: t).lies(p); XCTFail(p ?? "") } catch { XCTAssertEqual((error as? LeoFehler)?.code, "nicht_erlaubt") }
        }
        XCTAssertTrue(t.anfragen.isEmpty)
    }
    func testGibtWeiterWasKommt() async throws {
        let w = try await Boerse(transport: FalscherTransport([.init(zeilen: [#"{"a":1}"#])])).lies("/v7/finance/spark?symbols=SAP.DE")
        XCTAssertEqual(w, ["status": 200, "text": #"{"a":1}"#])
        let z = try await Boerse(transport: FalscherTransport([.init(status: 429, kopf: ["retry-after": "90"], zeilen: ["Too Many Requests"])])).lies("/v7/finance/spark?symbols=SAP.DE")
        XCTAssertEqual(z, ["status": 429, "text": "", "warte": 90])
    }
}

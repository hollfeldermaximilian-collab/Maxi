import XCTest
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import LeoKern

/// Welcher Ort ist gemeint, wenn es mehrere gibt, und was geht dabei hinaus?
final class OrtswahlTests: XCTestCase {
    private let kaltenbach = #"{"results":[{"name":"Kaltenbach","country_code":"FR","country":"Frankreich","admin1":"Elsass","population":900,"latitude":48.1,"longitude":7.2},{"name":"Kaltenbach","country_code":"AT","country":"Österreich","admin1":"Tirol","population":1200,"latitude":47.28,"longitude":11.87}]}"#
    private let paris = #"{"results":[{"name":"Paris","country_code":"FR","country":"Frankreich","admin1":"Île-de-France","population":2138551,"latitude":48.85,"longitude":2.35},{"name":"Paris","country_code":"US","country":"Vereinigte Staaten","admin1":"Texas","population":24000,"latitude":33.66,"longitude":-95.55}]}"#
    private func namen(_ t: FalscherTransport) -> [String] { t.anfragen.compactMap { URLComponents(url: $0.url!, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "name" }?.value } }

    func testMehrereOrteNennenIhreGegend() async throws {
        let o = try await Wetter(transport: FalscherTransport([.init(zeilen: [kaltenbach])])).suche("Kaltenbach")
        XCTAssertEqual(o, .init(name: "Kaltenbach", breite: 47.28, laenge: 11.87, region: "Tirol"))
    }
    func testGrossstadtOhneZusatz() async throws {
        let o = try await Wetter(transport: FalscherTransport([.init(zeilen: [paris])])).suche("Paris")
        XCTAssertEqual(o, .init(name: "Paris", breite: 48.85, laenge: 2.35))
    }
    func testZusatzEntscheidet() async throws {
        let t = FalscherTransport([.init(zeilen: ["{}"]), .init(zeilen: [paris])]), o = try await Wetter(transport: t).suche("Paris in Texas")
        XCTAssertEqual(o.breite, 33.66); XCTAssertEqual(namen(t), ["Paris in Texas", "Paris"])
        let u = FalscherTransport([.init(zeilen: ["{}"]), .init(zeilen: [kaltenbach])]), k = try await Wetter(transport: u).suche("Kaltenbach im Zillertal")
        XCTAssertEqual(k.region, "Tirol"); XCTAssertEqual(namen(u), ["Kaltenbach im Zillertal", "Kaltenbach"])
    }
    func testUnbekanntBleibtUnbekannt() async {
        do { _ = try await Wetter(transport: FalscherTransport([.init(zeilen: ["{}"])])).suche("Xyzzy"); XCTFail("erfunden") } catch { XCTAssertTrue("\(error)".contains("kenne ich nicht"), "\(error)") }
    }
    func testBerichtNenntGegendUndRundet() {
        let j: Wert = ["current": ["temperature_2m": 3.6, "weather_code": 3, "time": "2026-12-30T10:00"], "daily": ["time": ["2026-12-30"], "temperature_2m_max": [5.2]], "utc_offset_seconds": 3600]
        let w = Wetter.wert(j, ort: .init(name: "Kaltenbach", breite: 47.2845, laenge: 11.8712, region: "Tirol"))
        XCTAssertEqual(w["region"], "Tirol"); XCTAssertEqual(w["breite"], 47.28); XCTAssertEqual(w["jetzt"]["grad"], 4); XCTAssertEqual(w["stand"], "2026-12-30T10:00:00+01:00")
    }
}

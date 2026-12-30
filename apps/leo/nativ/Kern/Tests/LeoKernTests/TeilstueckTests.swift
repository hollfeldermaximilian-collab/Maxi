import XCTest
@testable import LeoKern

final class TeilstueckTests: XCTestCase {
    func testTeilstueck() throws {
        XCTAssertNil(try Teilstueck.lies(nil, von: 100))
        XCTAssertNil(try Teilstueck.lies("Quatsch", von: 100))
        XCTAssertNil(try Teilstueck.lies("bytes=9-3", von: 100))
        XCTAssertEqual(try Teilstueck.lies("bytes=0-", von: 100), 0..<100)
        XCTAssertEqual(try Teilstueck.lies("bytes=0-1", von: 100), 0..<2)
        XCTAssertEqual(try Teilstueck.lies("bytes=90-500", von: 100), 90..<100)
        XCTAssertEqual(try Teilstueck.lies("bytes=-10", von: 100), 90..<100)
        XCTAssertEqual(try Teilstueck.lies("bytes=-1000", von: 100), 0..<100)
        XCTAssertThrowsError(try Teilstueck.lies("bytes=100-", von: 100))
        XCTAssertThrowsError(try Teilstueck.lies("bytes=0-", von: 0))
    }
}

import XCTest
@testable import LeoKern

final class LiedwahlTests: XCTestCase {
    private func b(_ p: String...) -> String? { Liedwahl.beste(p.map { ($0, nil) }) }

    func testFindetDasLied() {
        XCTAssertEqual(b("/u/Musik/06 Back In Black.mp3"), "/u/Musik/06 Back In Black.mp3")
        XCTAssertEqual(b("/u/Downloads/ACDC_-_Back_in_Black.m4a"), "/u/Downloads/ACDC_-_Back_in_Black.m4a")
        XCTAssertEqual(Liedwahl.beste([("/u/Musik/track6.flac", "Back in Black")]), "/u/Musik/track6.flac")
    }

    func testAlbumordnerGenuegtNicht() {
        XCTAssertNil(b("/u/Musik/AC-DC/Back in Black/01 Hells Bells.mp3", "/u/Bilder/Back in Black.jpg", "/u/Musik/Paint It Black.mp3"))
        XCTAssertEqual(b("/u/Musik/AC-DC/Back in Black/01 Hells Bells.mp3", "/u/Musik/AC-DC/Back in Black/06 Back in Black.mp3"), "/u/Musik/AC-DC/Back in Black/06 Back in Black.mp3")
    }

    func testDasOriginalGehtVor() {
        XCTAssertEqual(b("/u/a/Back in Black (Live at Donington).mp3", "/u/a/Back in Black Karaoke.mp3", "/u/Musik/AC DC - Back in Black.mp3"), "/u/Musik/AC DC - Back in Black.mp3")
        XCTAssertEqual(b("/u/a/Back in Black (Live).mp3"), "/u/a/Back in Black (Live).mp3", "ist es die einzige, dann die")
        XCTAssertNil(b())
    }
}

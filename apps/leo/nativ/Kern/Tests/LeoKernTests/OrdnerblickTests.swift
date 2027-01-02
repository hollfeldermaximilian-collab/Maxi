import XCTest
@testable import LeoKern

final class OrdnerblickTests: XCTestCase {
    typealias D = Ordnerblick.Datei
    func testMeldetErstFertiges() {
        var b = Ordnerblick()
        XCTAssertTrue(b.sieh([D("alt.pdf", 5), D("leer.zip", 0)]).isEmpty)
        XCTAssertTrue(b.sieh([D("alt.pdf", 9), D("leer.zip", 0), D("neu.pdf.crdownload", 3), D(".DS_Store", 1), D("~$brief.docx", 1)]).isEmpty)
        XCTAssertTrue(b.sieh([D("alt.pdf", 9), D("leer.zip", 40), D("neu.pdf", 7)]).isEmpty)
        XCTAssertTrue(b.sieh([D("alt.pdf", 9), D("leer.zip", 60), D("neu.pdf", 7)]) == [D("neu.pdf", 7)])
        XCTAssertTrue(b.sieh([D("leer.zip", 60), D("neu.pdf", 7)]) == [D("leer.zip", 60)])
        XCTAssertTrue(b.sieh([D("alt.pdf", 9), D("leer.zip", 60), D("neu.pdf", 7)]).isEmpty)
        XCTAssertTrue(b.sieh([D("alt.pdf", 9), D("leer.zip", 60), D("neu.pdf", 7)]) == [D("alt.pdf", 9)])
    }
    func testKenntHalbes() {
        XCTAssertTrue(Ordnerblick.unfertig("Film.mp4.CRDOWNLOAD") && Ordnerblick.unfertig("Unbestätigt 12.part") && !Ordnerblick.unfertig("part.pdf"))
    }
}

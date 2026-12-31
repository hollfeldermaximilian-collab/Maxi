@testable import LeoKern
import XCTest

final class RohmailTests: XCTestCase {
    private func mail(_ ende: String) -> String {
        let bild = Data(repeating: 7, count: 900).base64EncodedString(), foto = Data(repeating: 9, count: 90_000).base64EncodedString(options: .lineLength76Characters)
        return """
        From: Lena <lena@beispiel.example>
        Subject: Rechnung
        MIME-Version: 1.0
        Content-Type: multipart/mixed;
         boundary="aussen"

        Vorspann
        --aussen
        Content-Type: multipart/related; boundary=innen

        --innen
        Content-Type: text/html; charset=utf-8

        <p>Anbei die Rechnung.</p>
        --innen
        Content-Type: image/png; name=logo.png
        Content-Disposition: inline; filename=logo.png
        Content-ID: <logo@beispiel>
        Content-Transfer-Encoding: base64

        \(bild)
        --innen--
        --aussen
        Content-Type: application/pdf; name="=?utf-8?Q?Rechnung_M=C3=A4rz.pdf?="
        Content-Disposition: attachment;
         filename*0*=utf-8''Rechnung%20M%C3%A4;
         filename*1="rz.pdf"
        Content-Transfer-Encoding: base64

        SGFsbG8s
        IFdlbHQ=
        --aussen
        Content-Type: image/jpeg
        Content-Disposition: inline; filename="urlaub.jpg"
        Content-Id: <foto@beispiel>
        Content-Transfer-Encoding: BASE64

        \(foto.replacingOccurrences(of: "\r\n", with: "\n"))
        --aussen
        Content-Type: text/plain; charset=utf-8
        Content-Disposition: attachment; filename="a\\"b.txt"
        Content-Transfer-Encoding: quoted-printable

        Gr=C3=BC=
        =C3=9Fe
        --aussen
        Content-Type: application/octet-stream
        Content-Disposition: attachment

        --aussen-nicht
        roh
        --aussen--
        Nachspann
        """.replacingOccurrences(of: "\n", with: ende)
    }
    func testAnhaenge() {
        for ende in ["\n", "\r\n", "\r"] {
            let l = Rohmail.anhaenge(mail(ende))
            XCTAssertEqual(l.map(\.name), ["logo.png", "Rechnung März.pdf", "urlaub.jpg", "a\"b.txt", "Anhang 5"])
            XCTAssertEqual(l.map(\.zier), [true, false, false, false, false])
            XCTAssertEqual(l.map(\.nr), [1, 2, 3, 4, 5])
            XCTAssertEqual(l[1].daten.map { String(decoding: $0, as: UTF8.self) }, "Hallo, Welt")
            XCTAssertEqual(l[2].daten?.count, 90_000)
            XCTAssertTrue((85_000...95_000).contains(l[2].groesse), "\(l[2].groesse)")
            XCTAssertEqual(l[3].daten.map { String(decoding: $0, as: UTF8.self) }, "Grüße")
            XCTAssertEqual(l[4].daten.map { String(decoding: $0, as: UTF8.self) }, "--aussen-nicht\(ende)roh")
        }
    }
    func testOhneAnhang() {
        XCTAssertTrue(Rohmail.anhaenge("").isEmpty)
        XCTAssertTrue(Rohmail.anhaenge("Subject: x\n\nnur Text\n").isEmpty)
        XCTAssertTrue(Rohmail.anhaenge("Content-Type: multipart/mixed; boundary=\"\"\n\n--\n").isEmpty)
        // Eine Mail, die selbst ein PDF ist
        XCTAssertEqual(Rohmail.anhaenge("Content-Type: application/pdf; name=a.pdf\nContent-Transfer-Encoding: base64\n\nSGFsbG8=\n").first?.daten, Data("Hallo".utf8))
        // Immer tiefer verschachtelt: hört auf
        XCTAssertTrue(Rohmail.anhaenge(String(repeating: "Content-Type: multipart/mixed; boundary=a\n\n--a\n", count: 200)).isEmpty)
    }
    func testNamen() {
        XCTAssertEqual(Rohmail.entschluessle("=?UTF-8?B?UmVjaG51bmcg?= =?utf-8?B?TcOkcnoucGRm?="), "Rechnung März.pdf")
        XCTAssertEqual(Rohmail.entschluessle("=?iso-8859-1?Q?Gr=FC=DFe?= an alle =? nicht"), "Grüße an alle =? nicht")
        XCTAssertEqual(Rohmail.zerlege("attachment; filename*=iso-8859-1'de'M%E4rz.pdf").1["filename"], "März.pdf")
        for (a, b) in [("../../los.txt", "los.txt"), ("C:\\x\\los.txt", "los.txt"), ("rechnung\u{202E}fdp.app", "rechnungfdp.app"), (".versteckt", "versteckt"), ("..", "Anhang 3"), (" ", "Anhang 3"), ("a:b.pdf", "a-b.pdf")] { XCTAssertEqual(Anhang.name(a, 3), b) }
        XCTAssertEqual(Anhang.name(nil, 3), "Anhang 3")
        XCTAssertEqual(Anhang.name(String(repeating: "x", count: 400) + ".pdf", 1).count, 120)
        for n in ["a.pdf", "A.DOCX", "foto.jpeg"] { XCTAssertTrue(Anhang.oeffenbar(n), n) }
        for n in ["a.app", "a.command", "a.html", "a.zip", "a", "a.pdf.webloc", "a.svg", "a.docm"] { XCTAssertFalse(Anhang.oeffenbar(n), n) }
    }
    func testTempo() {
        let gross = "Content-Type: multipart/mixed; boundary=g\n\n--g\nContent-Disposition: attachment; filename=a.bin\nContent-Transfer-Encoding: base64\n\n" + Data(repeating: 3, count: 8_000_000).base64EncodedString(options: [.lineLength76Characters, .endLineWithLineFeed]) + "\n--g--\n"
        let von = Date()
        XCTAssertEqual(Rohmail.anhaenge(gross).first?.daten?.count, 8_000_000)
        XCTAssertLessThan(Date().timeIntervalSince(von), 20)
    }
}

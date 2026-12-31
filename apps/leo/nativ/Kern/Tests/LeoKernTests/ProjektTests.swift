import Foundation
import Testing
@testable import LeoKern

/// Alles in frischen Ordnern mit erfundenem Inhalt.
struct ProjektTests {
    private static let git = ["/usr/bin/git", "/opt/homebrew/bin/git", "/usr/local/bin/git"].first { FileManager.default.isExecutableFile(atPath: $0) }
    private func neu(_ dateien: [String: String] = [:]) throws -> (Projektwerk, URL) {
        let o = FileManager.default.temporaryDirectory.appendingPathComponent("projekt-" + UUID().uuidString)
        for (n, t) in dateien { let u = o.appendingPathComponent("p/" + n); try FileManager.default.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true); try Data(t.utf8).write(to: u) }
        try FileManager.default.createDirectory(at: o.appendingPathComponent("p"), withIntermediateDirectories: true)
        return (try Projektwerk(ordner: o.appendingPathComponent("p"), ablage: o.appendingPathComponent("sicherung.json"), git: Self.git), o.appendingPathComponent("p"))
    }
    private static func lauf(_ b: [String], in o: URL, frist: TimeInterval = 60) throws -> (code: Int32, aus: String) { let l = Prueflauf(); return try l.laufe(b, in: o, frist: frist) }
    private func inhalt(_ o: URL, _ n: String) -> String? { try? String(contentsOf: o.appendingPathComponent(n), encoding: .utf8) }
    private func satz(_ f: () throws -> Void) -> String { do { try f(); return "" } catch { return (error as? LeoFehler)?.satz ?? "\(error)" } }

    @Test func bleibtImOrdner() throws {
        let (w, o) = try neu(["a.txt": "eins"])
        defer { try? FileManager.default.removeItem(at: o.deletingLastPathComponent()) }
        try Data("fremd".utf8).write(to: o.deletingLastPathComponent().appendingPathComponent("fremd.txt"))
        try FileManager.default.createSymbolicLink(at: o.appendingPathComponent("tuer"), withDestinationURL: o.deletingLastPathComponent())
        for n in ["../fremd.txt", "/etc/passwd", "~/x", "a/../../fremd.txt", "tuer/fremd.txt", "tuer/neu.txt", ".git/config", "C:\\x", "..\\fremd.txt", ""] {
            #expect(satz { _ = try w.lies(n) } != "", "\(n)")
            #expect(satz { _ = try w.schlageVor([.init(n, alt: "", neu: "x")]) } != "", "\(n)")
        }
        #expect(satz { _ = try Projektwerk(ordner: URL(fileURLWithPath: "/"), ablage: o, git: nil) }.contains("zu viel"))
        #expect(satz { _ = try Projektwerk(ordner: FileManager.default.homeDirectoryForCurrentUser, ablage: o, git: nil) }.contains("zu viel"))
    }

    @Test func schluesselBleibenZu() throws {
        let (w, o) = try neu([".env": "GEHEIM=1234567", ".env.local": "GEHEIM=1234567", "keys/server.pem": "GEHEIM=1234567", "secrets.yml": "GEHEIM=1234567", ".env.example": "GEHEIM=", "app.js": "const GEHEIM = lies()"])
        defer { try? FileManager.default.removeItem(at: o.deletingLastPathComponent()) }
        for n in [".env", ".env.local", "keys/server.pem", "secrets.yml"] {
            #expect(satz { _ = try w.lies(n) }.contains("Schlüssel"))
            #expect(satz { _ = try w.schlageVor([.init(n, alt: "GEHEIM", neu: "X")]) }.contains("Schlüssel"))
        }
        // Auch auf einem Umweg nicht: über einen Verweis, die Suche oder die Liste.
        try FileManager.default.createSymbolicLink(at: o.appendingPathComponent("harmlos.txt"), withDestinationURL: o.appendingPathComponent(".env"))
        #expect(satz { _ = try w.lies("harmlos.txt") } != "")
        let s = try w.suche("geheim").json(geordnet: true)
        #expect(!s.contains("1234567") && s.contains("app.js") && s.contains(".env.example"))
        #expect(!w.uebersicht().json(geordnet: true).contains("server.pem"))
        #expect(!Prueflauf.umgebung(["PATH": "/bin", "HOME": "/x", "OPENAI_API_KEY": "a", "GH_TOKEN": "b", "DB_PASSWORD": "c", "LANG": "de"]).keys.contains { $0.contains("KEY") || $0.contains("TOKEN") || $0.contains("PASS") })
    }

    @Test func aendertNurDieGezeigteStelle() throws {
        let (w, o) = try neu(["a.js": "eins\nzwei\ndrei\n", "win.txt": "eins\r\nzwei\r\ndrei\r\n"])
        defer { try? FileManager.default.removeItem(at: o.deletingLastPathComponent()) }
        let v = try w.schlageVor([.init("a.js", alt: "zwei\ndrei", neu: "zwei\nvier"), .init("neu/b.js", alt: "", neu: "x\n"), .init("win.txt", alt: "eins\nzwei", neu: "eins\nfünf")])
        #expect(inhalt(o, "a.js") == "eins\nzwei\ndrei\n" && inhalt(o, "neu/b.js") == nil)
        #expect(v.stellen[0] == .init(datei: "a.js", zeile: 3, weg: ["drei"], dazu: ["vier"], angelegt: false))
        try w.schreibe(v)
        #expect(inhalt(o, "a.js") == "eins\nzwei\nvier\n" && inhalt(o, "neu/b.js") == "x\n" && inhalt(o, "win.txt") == "eins\r\nfünf\r\ndrei\r\n")
        let r = try w.nimmZurueck()
        #expect(r.zurueck.count == 3 && r.geblieben.isEmpty && inhalt(o, "a.js") == "eins\nzwei\ndrei\n" && inhalt(o, "neu/b.js") == nil && inhalt(o, "win.txt") == "eins\r\nzwei\r\ndrei\r\n")
        #expect(satz { _ = try w.nimmZurueck() }.contains("nichts zurückzunehmen"))
        // Zwei Änderungen in derselben Datei bauen aufeinander auf.
        try w.schreibe(try w.schlageVor([.init("a.js", alt: "eins", neu: "1"), .init("a.js", alt: "1\nzwei", neu: "1\n2")]))
        #expect(inhalt(o, "a.js") == "1\n2\ndrei\n")
    }

    @Test func fremdeAenderungenGehenVor() throws {
        let (w, o) = try neu(["a.js": "eins\nzwei\n", "b.js": "b\n", "zu.js": "zu\n", "doppelt.js": "x\nx\n"])
        defer { try? FileManager.default.removeItem(at: o.deletingLastPathComponent()) }
        let v = try w.schlageVor([.init("b.js", alt: "b", neu: "c"), .init("a.js", alt: "zwei", neu: "drei")])
        try Data("eins\nzwei\nselbst getippt\n".utf8).write(to: o.appendingPathComponent("a.js"))
        #expect(satz { try w.schreibe(v) }.contains("seit der Vorschau geändert"))
        #expect(inhalt(o, "b.js") == "b\n")
        try w.schreibe(try w.schlageVor([.init("a.js", alt: "zwei", neu: "drei")]))
        try Data("eins\ndrei\nweiter getippt\n".utf8).write(to: o.appendingPathComponent("a.js"))
        #expect(try w.nimmZurueck().geblieben == ["a.js"])
        #expect(inhalt(o, "a.js") == "eins\ndrei\nweiter getippt\n")
        #expect(satz { _ = try w.schlageVor([.init("doppelt.js", alt: "x", neu: "y")]) }.contains("mehrmals"))
        #expect(satz { _ = try w.schlageVor([.init("a.js", alt: "gibt es nicht", neu: "y")]) }.contains("finde ich nicht"))
        #expect(satz { _ = try w.schlageVor([.init("a.js", alt: "", neu: "y")]) }.contains("gibt es schon"))
        try FileManager.default.setAttributes([.posixPermissions: 0o444], ofItemAtPath: o.appendingPathComponent("zu.js").path)
        if getuid() != 0 { #expect(satz { _ = try w.schlageVor([.init("zu.js", alt: "zu", neu: "y")]) }.contains("schreibgeschützt")) }
    }

    @Test func kenntDasProjekt() throws {
        let (w, o) = try neu(["package.json": #"{"scripts":{"test":"node t.js","build":"x","deploy":"rm","start":"y"}}"#, "src/a.ts": "a", "src/b.ts": "b", "node_modules/x/i.js": "x", "README.md": "r", "Makefile": "test:\n\ttrue\nrelease:\n\ttrue\n"])
        defer { try? FileManager.default.removeItem(at: o.deletingLastPathComponent()) }
        #expect(w.pruefungen().map { $0.befehl.joined(separator: " ") } == ["npm run test", "npm run build", "make test"])
        var u = w.uebersicht()
        #expect(u["dateien"].alsGanz == 5 && u["sprachen"][0].alsText == "TypeScript" && u["git"].alsJa == false && u["anweisungen"][0].alsText == "README.md")
        guard let g = Self.git else { return }
        func ruf(_ a: String...) throws { let e = try Self.lauf([g, "-c", "user.name=Probe", "-c", "user.email=probe@example.org"] + a, in: o); #expect(e.code == 0, "\(e.aus)") }
        try ruf("init", "-q", "-b", "haupt"); try ruf("add", "."); try ruf("commit", "-q", "-m", "erster")
        try Data("eigene Änderung".utf8).write(to: o.appendingPathComponent("src/a.ts")); try Data("ä".utf8).write(to: o.appendingPathComponent("src/größe.ts"))
        u = w.uebersicht()
        #expect(u["zweig"].alsText == "haupt" && u["offen"].elemente.compactMap(\.alsText).sorted() == ["src/a.ts", "src/größe.ts"])
    }

    @Test func prueftUndHaeltAn() throws {
        let (_, o) = try neu(["t.sh": "echo gut; echo schlecht >&2; exit 3\n", "lang.sh": "sleep 60 & echo los; wait\n"])
        defer { try? FileManager.default.removeItem(at: o.deletingLastPathComponent()) }
        let e = try Self.lauf(["sh", "t.sh"], in: o)
        #expect(e.code == 3 && e.aus.contains("gut") && e.aus.contains("schlecht"))
        #expect(satz { _ = try Self.lauf(["gibt-es-nicht-xy"], in: o) }.contains("nicht installiert"))
        #expect(satz { _ = try Self.lauf(["sh", "lang.sh"], in: o, frist: 0.5) }.contains("angehalten"))
        let l = Prueflauf(), a = Date()
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.4) { l.halt() }
        #expect(satz { _ = try l.laufe(["sh", "lang.sh"], in: o) } == "Abgebrochen.")
        #expect(Date().timeIntervalSince(a) < 5)
    }
}

import Foundation
import Testing
@testable import LeoKern

/// Spiele finden und aufräumen, mit erfundenen Bibliotheken in einem Testordner.
struct SpieleTests {
    private let o = FileManager.default.temporaryDirectory.appendingPathComponent("spiele-" + UUID().uuidString)
    @discardableResult private func lege(_ pfad: String, _ text: String = "x") throws -> URL {
        let u = o.appendingPathComponent(pfad)
        try FileManager.default.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(text.utf8).write(to: u)
        return u
    }
    private func weg() { try? FileManager.default.removeItem(at: o) }
    private func manifest(_ b: String, _ id: String, _ name: String, _ mehr: String = "\"StateFlags\" \"4\"") throws { try lege("\(b)/steamapps/appmanifest_\(id).acf", "\"AppState\"\n{\n\t\"appid\"\t\t\"\(id)\"\n\t\"name\"\t\t\"\(name)\"\n\t\"installdir\"\t\t\"\(name)\"\n\t\(mehr)\n}\n") }

    @Test func vdf() {
        let w = Vdf.lies("// Notiz\n\"App\" { \"Name\" \"Zwei \\\"Worte\\\"\" innen { a 1 \"}\" \"{\" } }")
        #expect(w["app"]["name"].alsText == "Zwei \"Worte\"")
        #expect(w["app"]["innen"]["a"].alsText == "1" && w["app"]["innen"]["}"].alsText == "{")
        for t in ["", "\"App\"", "\"App\" {", "{ { {", "\"App\" { \"offen", "}}}"] { #expect(Vdf.lies(t).istObjekt) }
    }

    @Test func steam() throws {
        defer { weg() }
        let zwei = o.appendingPathComponent("Platte/Steam").path
        try lege("Steam/steamapps/libraryfolders.vdf", "\"libraryfolders\" { \"0\" { \"path\" \"\(o.path)/Steam\" } \"1\" { \"path\" \"\(zwei)\" } \"2\" { \"path\" \"/gibtsnicht\" } }")
        try manifest("Steam", "10", "Sternenfahrt", "\"StateFlags\" \"4\" \"LastPlayed\" \"1766000000\" \"SizeOnDisk\" \"5000000000\"")
        try manifest("Platte/Steam", "20", "Bergdorf")
        try manifest("Steam", "30", "Lädt noch", "\"StateFlags\" \"1026\"")
        try manifest("Steam", "228980", "Steamworks Common Redistributables")
        try lege("Steam/steamapps/appmanifest_40.acf", "kaputt")
        let bild = try lege("Steam/appcache/librarycache/10/abc/library_600x900.jpg")
        let l = Spielfund.steam(o.appendingPathComponent("Steam"))
        #expect(l.map(\.name).sorted() == ["Bergdorf", "Sternenfahrt"])
        let s = try #require(l.first { $0.id == "steam:10" })
        #expect(s.start == .adresse("steam://rungameid/10") && s.groesse == 5e9 && s.zuletzt != nil)
        #expect(s.bild?.resolvingSymlinksInPath().path == bild.resolvingSymlinksInPath().path)
        #expect(l.first { $0.id == "steam:20" }?.ordner.hasSuffix("Platte/Steam/steamapps/common/Bergdorf") == true)
        #expect(Spielfund.steam(o.appendingPathComponent("nichts")).isEmpty)
    }

    @Test func epic() throws {
        defer { weg() }
        func item(_ app: String, _ name: String, _ mehr: String = "") -> String { "{\"AppName\":\"\(app)\",\"DisplayName\":\"\(name)\",\"CatalogNamespace\":\"ns1\",\"CatalogItemId\":\"it1\",\"InstallLocation\":\"/Spiele/\(app)\",\"AppCategories\":[\"games\"]\(mehr)}" }
        try lege("m/a.item", item("Insel", "Insel der Winde", ",\"MainGameAppName\":\"Insel\""))
        try lege("m/b.item", item("InselDlc", "Erweiterung", ",\"MainGameAppName\":\"Insel\""))
        try lege("m/c.item", item("Halb", "Halb geladen", ",\"bIsIncompleteInstall\":true"))
        try lege("m/d.item", item("Boese & start", "Falsche Kennung"))
        try lege("m/e.item", "{")
        let l = Spielfund.epic(o.appendingPathComponent("m"))
        #expect(l.count == 1 && l[0].start == .adresse("com.epicgames.launcher://apps/ns1%3Ait1%3AInsel?action=launch&silent=true"))
    }

    private func app(_ ort: String, _ kennung: String, _ art: String?) throws {
        var p: [String: Any] = ["CFBundleIdentifier": kennung]
        p["LSApplicationCategoryType"] = art
        let u = o.appendingPathComponent("\(ort)/Contents/Info.plist")
        try FileManager.default.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
        try PropertyListSerialization.data(fromPropertyList: p, format: .xml, options: 0).write(to: u)
    }
    @Test func programme() throws {
        defer { weg() }
        try app("P/Kartenhaus.app", "probe.karten", "public.app-category.card-games")
        try app("P/Studio/Abenteuer.app", "probe.abenteuer", "public.app-category.games")
        try app("P/Texte.app", "probe.texte", "public.app-category.productivity")
        try app("P/Malbuch.app", "probe.malbuch", nil)
        try lege("P/Kaputt.app/Contents/Info.plist", "nein")
        let l = Spielfund.programme([o.appendingPathComponent("P")], eigene: ["probe.malbuch"])
        #expect(l.map(\.name).sorted() == ["Abenteuer", "Kartenhaus", "Malbuch"])
        #expect(l.first { $0.name == "Malbuch" }?.quelle == "Von Ihnen")
    }

    @Test func ordnung() {
        func s(_ id: String, _ name: String) -> Spiel { Spiel(id: id, name: name, quelle: "Q", start: .adresse(""), ordner: "") }
        let l = Spielfund.ordne([s("steam:1", "Rocket Ball"), s("epic:2", "Alpha"), s("app:3", "Rocket-Ball"), s("app:5", "Zebra")], gespielt: ["app:5": 1_766_000_000_000])
        #expect(l.map(\.id) == ["app:5", "epic:2", "steam:1"])
        #expect(Spielfund.drin("/A/Ball", "/A/Ball/x") && Spielfund.drin("/A/Ball/", "/A/Ball") && !Spielfund.drin("/A/Ball", "/A/Ballon/x") && !Spielfund.drin("/", "/x") && !Spielfund.drin("", "/x"))
    }

    @Test func reste() throws {
        defer { weg() }
        let draussen = try lege("wichtig/brief.txt", "bleibt"), neu = try lege("temp/neu.tmp"), stand = Date().addingTimeInterval(30 * 86400)
        try lege("temp/a/b/alt.tmp", String(repeating: "x", count: 1000))
        try FileManager.default.createSymbolicLink(at: o.appendingPathComponent("temp/link"), withDestinationURL: o.appendingPathComponent("wichtig"))
        try FileManager.default.setAttributes([.modificationDate: stand.addingTimeInterval(-86400)], ofItemAtPath: neu.path)
        let r = Restplatz(id: "temp", name: "T", text: "", ordner: [o.appendingPathComponent("temp"), o.appendingPathComponent("gibtsnicht")], tage: 7)
        #expect(Reste.dateien(r, stand).map(\.groesse) == [1000])
        #expect(Reste.leere(r, stand) == (1000, 1, 0))
        let da = { FileManager.default.fileExists(atPath: self.o.appendingPathComponent($0).path) }
        #expect(!da("temp/a") && da("temp/neu.tmp") && da("temp") && FileManager.default.fileExists(atPath: draussen.path))
        try lege("dl/setup.dmg", "12345"); try lege("dl/brief.pdf"); try lege("dl/tief/x.dmg")
        #expect(Reste.dateien(Restplatz(id: "s", name: "S", text: "", ordner: [o.appendingPathComponent("dl")], tage: 30, endungen: ["dmg", "pkg"]), Date().addingTimeInterval(31 * 86400)).map(\.groesse) == [5])
        try FileManager.default.createSymbolicLink(at: o.appendingPathComponent("umgeleitet"), withDestinationURL: o.appendingPathComponent("dl"))
        #expect(Reste.dateien(Restplatz(id: "u", name: "U", text: "", ordner: [o.appendingPathComponent("umgeleitet")]), stand).isEmpty)
    }

    @Test func startliste() throws {
        #expect(Startliste.aus("disabled services = {\n\t\"probe.eins\" => disabled\n\t\"probe.zwei\" => enabled\n\t\"probe.drei\" => true\n}\n") == ["probe.eins", "probe.drei"])
        func plist(_ p: [String: Any]) throws -> Data { try PropertyListSerialization.data(fromPropertyList: p, format: .xml, options: 0) }
        let e = Startliste.eintrag(try plist(["Label": "probe.wecker", "ProgramArguments": ["/Applications/Wecker.app/Contents/MacOS/helfer", "-x"]]))
        #expect(e?.kennung == "probe.wecker" && e?.name == "Wecker")
        #expect(Startliste.eintrag(try plist(["Label": "probe.x", "Program": "/usr/local/bin/dienst"]))?.name == "dienst")
        #expect(Startliste.eintrag(try plist(["Label": "böse; rm"])) == nil && Startliste.eintrag(Data()) == nil)
    }
}

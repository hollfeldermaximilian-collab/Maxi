import Foundation
import Testing
@testable import LeoKern

/// Arbeiten am Rechner: Regeln, Buchführung und der Vorgang selbst, alles in frischen Ordnern mit erfundenem Inhalt.
struct WerkTests {
    /// Ein frischer Benutzerordner. Der Papierkorb ist ein Ordner daneben.
    final class Heim: @unchecked Sendable {
        let wurzel: URL, heim: String
        init() throws {
            wurzel = FileManager.default.temporaryDirectory.resolvingSymlinksInPath().appendingPathComponent("werk-" + UUID().uuidString)
            heim = wurzel.appendingPathComponent("heim").path
            for (n, t) in ["Documents/brief.txt": "Milch\n", "Documents/Passwörter.txt": "x", "Documents/projekt/.env": "GEHEIM=1", "Documents/projekt/.env.example": "GEHEIM=", "Documents/projekt/server.pem": "x", ".ssh/id_rsa": "x", ".ssh/config": "x", "Library/Keychains/x": "x", "Desktop/alt.txt": "alt"] { try lege(n, t) }
            try FileManager.default.createDirectory(atPath: wurzel.path + "/korb", withIntermediateDirectories: true)
            try FileManager.default.createSymbolicLink(atPath: heim + "/Documents/tuer", withDestinationPath: heim + "/.ssh")
        }
        func lege(_ n: String, _ t: String) throws { let u = URL(fileURLWithPath: heim + "/" + n); try FileManager.default.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true); try Data(t.utf8).write(to: u) }
        func inhalt(_ n: String) -> String? { try? String(contentsOfFile: heim + "/" + n, encoding: .utf8) }
        var lage: Werkregel.Lage { .init(heim: heim) }
        func raum() -> Werkraum {
            let k = wurzel.path + "/korb/"
            return Werkraum(ablage: wurzel.appendingPathComponent("ablage"), heim: heim) { p in let z = k + UUID().uuidString.prefix(6) + "-" + (p as NSString).lastPathComponent; try FileManager.default.moveItem(atPath: p, toPath: z); return z }
        }
        func weg() { try? FileManager.default.removeItem(at: wurzel) }
    }
    private func satz(_ f: () throws -> Void) -> String { do { try f(); return "" } catch { return (error as? LeoFehler)?.satz ?? "\(error)" } }

    @Test func erlaubnisGenau() {
        #expect(Erlaubnis.stand(geht: true, frisch: nil, gefragt: false, frueher: nil, jetzt: "a") == .erlaubt)
        #expect(Erlaubnis.stand(geht: false, frisch: nil, gefragt: false, frueher: nil, jetzt: "a") == .offen)
        #expect(Erlaubnis.stand(geht: false, frisch: false, gefragt: true, frueher: "a", jetzt: "a") == .abgelehnt)
        #expect(Erlaubnis.stand(geht: false, frisch: true, gefragt: true, frueher: "alt", jetzt: "a") == .neustart)
        #expect(Erlaubnis.stand(geht: false, frisch: false, gefragt: true, frueher: "alt", jetzt: "a") == .veraltet)
        #expect(Erlaubnis.stand(geht: false, frisch: false, gefragt: true, frueher: "alt", jetzt: "") == .abgelehnt)
    }

    @Test func regelnNachDerTafel() throws {
        let h = try Heim(); defer { h.weg() }
        let tafel = try Wert(json: String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("werkregel.json"), encoding: .utf8).replacingOccurrences(of: "HEIM", with: h.heim))
        #expect(tafel["faelle"].elemente.count > 80)
        for f in tafel["faelle"].elemente {
            let u = Werkregel.pruefe(f[0].alsText!, f[1], h.lage)
            let w = switch u { case .frei: "frei"; case .frage: "frage"; case .nie: "nie" }
            #expect(w == f[2].alsText, "\(f[0].alsText!) \(f[1].json(geordnet: true)) → \(u)")
        }
        // „Erst fragen“ hält auch das Schreiben an, und ins Netz geht es nur, wenn der Auftrag es verlangt.
        var l = h.lage
        (l.streng, l.netz) = (true, true)
        #expect(Werkregel.pruefe("Write", ["file_path": .text(h.heim + "/Desktop/neu.txt")], l) == .frage("„neu.txt“ in „Desktop“ anlegen"))
        #expect(Werkregel.pruefe("Edit", ["file_path": .text(h.heim + "/Desktop/alt.txt")], l) == .frage("„alt.txt“ in „Desktop“ ändern"))
        #expect(Werkregel.pruefe("WebSearch", ["query": "x"], l) == .frei)
    }

    @Test func allesLaesstSichZuruecknehmen() throws {
        let h = try Heim(); defer { h.weg() }
        let r = h.raum(), l = h.lage, h0 = h.heim
        r.beginne("1", "Ordne das")
        #expect(try r.tu("schreibe", ["pfad": "Desktop/neu/liste.txt", "inhalt": "Brot"], l).satz == "„liste.txt“ angelegt")
        #expect(try r.tu("schreibe", ["pfad": "Documents/brief.txt", "inhalt": "Brot"], l).satz == "„brief.txt“ geändert")
        #expect(try r.tu("schreibe", ["pfad": "Documents/brief.txt", "inhalt": "Brot und Käse"], l).satz == "„brief.txt“ geändert")
        #expect(try r.tu("verschiebe", ["von": "Desktop/alt.txt", "nach": "Documents"], l).satz == "„alt.txt“ verschoben")
        #expect(try r.tu("verschiebe", ["von": "Documents/alt.txt", "nach": "Documents/Fertig/neu.txt"], l).satz == "„alt.txt“ in „neu.txt“ umbenannt")
        #expect(try r.tu("kopiere", ["von": "Documents/brief.txt", "nach": "Desktop/kopie.txt"], l).satz == "„brief.txt“ kopiert")
        #expect(try r.tu("papierkorb", ["pfade": [.text(h0 + "/Documents/projekt/.env.example")]], l).satz == "„.env.example“ in den Papierkorb gelegt")
        #expect(h.inhalt("Documents/Fertig/neu.txt") == "alt" && h.inhalt("Desktop/kopie.txt") == "Brot und Käse" && h.inhalt("Documents/projekt/.env.example") == nil)
        // Ein neuer Vorgang derselben App kennt das Buch noch.
        let z = try h.raum().nimmZurueck()
        #expect(z.geblieben.isEmpty, "\(z)")
        #expect(h.inhalt("Desktop/alt.txt") == "alt" && h.inhalt("Documents/brief.txt") == "Milch\n" && h.inhalt("Desktop/kopie.txt") == nil && h.inhalt("Documents/projekt/.env.example") == "GEHEIM=")
        #expect(!FileManager.default.fileExists(atPath: h0 + "/Desktop/neu") && !FileManager.default.fileExists(atPath: h0 + "/Documents/Fertig"))
        #expect(satz { _ = try h.raum().nimmZurueck() }.contains("nichts"))
    }

    @Test func eigenesBleibtUndVerbotenesAuch() throws {
        let h = try Heim(); defer { h.weg() }
        let r = h.raum(), l = h.lage
        r.beginne("1", "x")
        _ = try r.tu("schreibe", ["pfad": "Desktop/a.txt", "inhalt": "eins"], l)
        try h.lege("Desktop/a.txt", "vom Nutzer weitergeschrieben")
        #expect(try r.nimmZurueck().geblieben == ["a.txt"] && h.inhalt("Desktop/a.txt") == "vom Nutzer weitergeschrieben")
        for (n, e) in [("schreibe", ["pfad": ".zshrc", "inhalt": "x"]), ("lies", ["pfad": ".ssh/id_rsa"]), ("lies", ["pfad": "Documents/tuer/id_rsa"]), ("papierkorb", ["pfade": ["Documents"]]), ("papierkorb", ["pfade": ["~"]]), ("papierkorb", ["pfade": [".ssh"]]), ("verschiebe", ["von": ".ssh/id_rsa", "nach": "Desktop"]),
                       ("verschiebe", ["von": "Desktop/alt.txt", "nach": "/tmp/x"]), ("kopiere", ["von": "Library/Keychains/x", "nach": "Desktop"]), ("verschiebe", ["von": "Documents", "nach": "Documents/projekt"]), ("gibtesnicht", [:]), ("papierkorb", [:])] as [(String, Wert)] {
            #expect(satz { _ = try r.tu(n, e, l) } != "", "\(n) \(e)")
        }
        #expect(satz { _ = try r.tu("kopiere", ["von": "Documents/brief.txt", "nach": "Desktop/alt.txt"], l) }.contains("Überschrieben wird nichts"))
        #expect(try r.tu("liste", ["pfad": "Desktop"], l).antwort.contains("alt.txt"))
        #expect(try !r.tu("liste", [:], l).antwort.contains(".ssh"))
    }

    // MARK: Der Vorgang

    final class Sammler: @unchecked Sendable {
        private let s = NSLock(); private var l: [Werkvorgang.Ereignis] = []
        func nimm(_ e: Werkvorgang.Ereignis) { s.lock(); l.append(e); s.unlock() }
        var alle: [Werkvorgang.Ereignis] { s.lock(); defer { s.unlock() }; return l }
        func warte<T>(_ f: (Werkvorgang.Ereignis) -> T?) async -> T? { for _ in 0..<800 { if let t = alle.lazy.compactMap(f).first { return t }; try? await Task.sleep(nanoseconds: 25_000_000) }; return nil }
        var schritte: [String] { alle.compactMap { if case .schritt(let t) = $0 { t } else { nil } } }
        func ende() async -> (String, Lauffehler?)? { await warte { if case .ende(let t, let f) = $0 { (t, f) } else { nil } } }
        func frage() async -> (String, String)? { await warte { if case .frage(let i, let w, _) = $0 { (i, w) } else { nil } } }
    }
    private static let kennt: Set<String> = ["--tools", "--settings", "--setting-sources", "--system-prompt", "--permission-mode", "--strict-mcp-config", "--permission-prompts", "--effort", "--no-session-persistence", "--disable-slash-commands"]
    /// Stellt Claude Code nach: gleiche Leitung, gleiche Zeilen, ein fester Ablauf.
    private func attrappe(_ h: Heim) throws -> String {
        let p = h.wurzel.appendingPathComponent("claude")
        try #"""
        #!/bin/sh
        printf '%s\n' "$@" > WURZEL/args
        vor() { echo "{\"type\":\"control_request\",\"request_id\":\"v$1\",\"request\":{\"subtype\":\"hook_callback\",\"callback_id\":\"vor\",\"input\":{\"tool_name\":\"$2\",\"tool_use_id\":\"t$1\",\"cwd\":\"HEIM\",\"tool_input\":$3}}}"; }
        nach() { echo "{\"type\":\"control_request\",\"request_id\":\"n$1\",\"request\":{\"subtype\":\"hook_callback\",\"callback_id\":\"nach\",\"input\":{\"tool_name\":\"$2\",\"tool_use_id\":\"t$1\",\"cwd\":\"HEIM\",\"tool_input\":$3}}}"; }
        gut() { echo "{\"type\":\"user\",\"parent_tool_use_id\":null,\"message\":{\"content\":[{\"type\":\"tool_result\",\"tool_use_id\":\"t$1\",\"content\":\"ok\"}]}}"; }
        S='{"file_path":"HEIM/Desktop/einkauf.txt","content":"Milch"}'
        while IFS= read -r z; do
          printf '%s\n' "$z" >> WURZEL/ein
          case "$z" in
            *'"v1"'*allow*|*allow*'"v1"'*) printf Milch > HEIM/Desktop/einkauf.txt; nach 1 Write "$S"; gut 1; vor 2 Bash '{"command":"npm test","description":"Tests laufen lassen"}';;
            *'"v2"'*allow*|*allow*'"v2"'*) gut 2; vor 3 Read '{"file_path":"HEIM/.ssh/id_rsa"}';;
            *'"v2"'*deny*|*deny*'"v2"'*) vor 3 Read '{"file_path":"HEIM/.ssh/id_rsa"}';;
            *'"v3"'*deny*|*deny*'"v3"'*) echo '{"type":"control_request","request_id":"m1","request":{"subtype":"mcp_message","server_name":"ion","message":{"method":"tools/call","params":{"name":"frage_nutzer","arguments":{"frage":"Mit Datum?"},"_meta":{"claudecode/toolUseId":"t4"}},"jsonrpc":"2.0","id":7}}}';;
            *'"request_id":"m1"'*) echo '{"type":"result","subtype":"success","is_error":false,"result":"Die Liste liegt auf dem Schreibtisch."}';;
            *SCHREIB*) vor 1 Write "$S";;
            *STILL*) gut 9;;
            *LANGSAM*) sh -c 'sleep 30; echo spaet > HEIM/Desktop/spaet.txt' & vor 5 Read '{"file_path":"HEIM/Documents/brief.txt"}';;
            *LIMIT*) echo '{"type":"result","is_error":true,"result":"usage limit reached","api_error_status":429}';;
          esac
        done
        """#.replacingOccurrences(of: "WURZEL", with: h.wurzel.path).replacingOccurrences(of: "HEIM", with: h.heim).write(to: p, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: p.path)
        return p.path
    }
    private func vorgang(_ h: Heim, _ t: String, raum: Werkraum? = nil) throws -> (Werkvorgang, Sammler, Werkraum) {
        let s = Sammler(), r = raum ?? h.raum()
        r.beginne("1", t)
        return (Werkvorgang(programm: (try attrappe(h), Self.kennt), umgebung: ["PATH": "/usr/bin:/bin"], auftrag: .init(text: t, regeln: "Du arbeitest.", lage: h.lage), raum: r, melde: s.nimm), s, r)
    }

    @Test func arbeitetMitNachfrageUndBuch() async throws {
        let h = try Heim(); defer { h.weg() }
        let (v, s, r) = try vorgang(h, "SCHREIB eine Liste")
        try v.beginne()
        let f = await s.frage()
        #expect(f?.1 == "npm test")
        #expect(h.inhalt("Desktop/einkauf.txt") == "Milch" && r.geaendert.map(\.art) == ["neu"])
        v.antworte(try #require(f).0, ja: false)
        let w = await s.warte { if case .werkzeug(let i, let n, let e) = $0 { (i, n, e) } else { nil } }
        #expect(w?.1 == "frage_nutzer" && w?.2["frage"] == "Mit Datum?")
        v.antworte(try #require(w).0, ja: true, text: "Ja, heute")
        let e = await s.ende()
        #expect(e?.0 == "Die Liste liegt auf dem Schreibtisch." && e?.1 == nil)
        #expect(s.schritte == ["Ich schreibe „einkauf.txt“"])
        let ein = try String(contentsOf: h.wurzel.appendingPathComponent("ein"), encoding: .utf8)
        #expect(ein.contains("Der Nutzer möchte das nicht") && ein.contains("Kennwörter oder Schlüssel") && ein.contains("Ja, heute") && ein.contains("\"timeout\":86400"))
        let args = try String(contentsOf: h.wurzel.appendingPathComponent("args"), encoding: .utf8)
        #expect(args.contains("--setting-sources\n\n") && args.contains("Read(~/.*/**)") && !args.contains("WebSearch") && !args.contains("dangerously") && args.contains("--permission-mode\ndefault"))
        #expect(try r.nimmZurueck().getan == ["einkauf.txt"] && h.inhalt("Desktop/einkauf.txt") == nil)
    }
    @Test func pauseHaeltUndStoppVerwirft() async throws {
        let h = try Heim(); defer { h.weg() }
        let (v, s, _) = try vorgang(h, "SCHREIB eine Liste")
        v.pause(true)
        try v.beginne()
        // Der Schritt ist erlaubt, aber er wartet.
        try await Task.sleep(nanoseconds: 700_000_000)
        #expect(h.inhalt("Desktop/einkauf.txt") == nil && s.schritte.isEmpty)
        v.pause(false)
        let f = await s.frage()
        #expect(f?.1 == "npm test" && h.inhalt("Desktop/einkauf.txt") == "Milch" && s.schritte == ["Ich schreibe „einkauf.txt“"])
        // Ein Ja während der Pause gilt erst danach. Kommt stattdessen der Stopp, ist es hinfällig.
        v.pause(true)
        v.antworte(try #require(f).0, ja: true)
        try await Task.sleep(nanoseconds: 300_000_000)
        #expect(s.schritte == ["Ich schreibe „einkauf.txt“"])
        v.halt()
        #expect(await s.ende()?.1 == .abgebrochen)
        v.pause(false)
        try await Task.sleep(nanoseconds: 300_000_000)
        #expect(s.schritte == ["Ich schreibe „einkauf.txt“"])
        let ein = try String(contentsOf: h.wurzel.appendingPathComponent("ein"), encoding: .utf8)
        #expect(!ein.contains("\"v2\""))
    }
    @Test func ohneNachfrageHoertErAuf() async throws {
        let h = try Heim(); defer { h.weg() }
        let (v, s, _) = try vorgang(h, "STILL")
        try v.beginne()
        #expect(await s.ende()?.1?.satz.contains("fragt nicht vor jedem Schritt") == true)
        #expect(satz { try Werkvorgang(programm: ("/bin/false", ["--tools"]), umgebung: [:], auftrag: .init(text: "x", regeln: "", lage: h.lage), raum: h.raum()) { _ in }.beginne() }.contains("zu alt"))
    }
    /// Stopp beendet sofort, auch was er schon gestartet hat.
    @Test func stoppReisstAllesMit() async throws {
        let h = try Heim(); defer { h.weg() }
        let (v, s, _) = try vorgang(h, "LANGSAM")
        try v.beginne()
        _ = await s.warte { if case .schritt(let t) = $0 { t } else { nil } }
        let ab = Date()
        v.halt()
        #expect(await s.ende()?.1 == .abgebrochen)
        #expect(Date().timeIntervalSince(ab) < 1.5)
        try await Task.sleep(nanoseconds: 300_000_000)
        let p = Process(), a = Pipe()
        p.executableURL = URL(fileURLWithPath: "/bin/ps"); p.arguments = ["-eo", "args"]; p.standardOutput = a
        if (try? p.run()) != nil { #expect(!String(decoding: a.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).contains(h.heim + "/Desktop/spaet.txt")) }
    }
    @Test func grenzeDesKontos() async throws {
        let h = try Heim(); defer { h.weg() }
        let (v, s, _) = try vorgang(h, "LIMIT")
        try v.beginne()
        #expect(await s.ende()?.1 == .kontingent)
    }
    /// Mit dem echten Claude Code gegen einen nachgestellten Dienst auf diesem Rechner. Läuft nur, wenn beides genannt ist.
    @Test(.enabled(if: ProcessInfo.processInfo.environment["LEO_ECHTES_CLAUDE"] != nil)) func mitDemEchtenProgramm() async throws {
        let u = ProcessInfo.processInfo.environment, h = try Heim(), p = u["LEO_ECHTES_CLAUDE"]!; defer { h.weg() }
        let s = Sammler(), r = h.raum(), hilfe = Pipe(), q = Process()
        q.executableURL = URL(fileURLWithPath: p); q.arguments = ["--help"]; q.standardOutput = hilfe; try q.run()
        let kennt = Werkzeugsuche.schalter(String(decoding: hilfe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self))
        #expect(Werkvorgang.reicht(kennt))
        r.beginne("1", "x")
        let v = Werkvorgang(programm: (p, kennt), umgebung: ["HOME": h.heim, "PATH": u["PATH"]!, "CLAUDE_CONFIG_DIR": h.wurzel.path + "/konf", "ANTHROPIC_BASE_URL": u["LEO_ECHTE_ADRESSE"]!, "ANTHROPIC_API_KEY": "probe", "DISABLE_AUTOUPDATER": "1", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"], auftrag: .init(text: "HEIM=\(h.heim)", regeln: "Probe", lage: h.lage), raum: r, melde: s.nimm)
        try v.beginne()
        let f = await s.frage()
        #expect(f?.1 == "python3 -V")
        // Der Nutzer darf länger überlegen, als Claude Code sonst wartet.
        try await Task.sleep(nanoseconds: UInt64(Double(u["LEO_ECHTE_PAUSE"] ?? "1")! * 1e9))
        v.antworte(try #require(f).0, ja: true)
        let e = await s.ende()
        #expect(e?.1 == nil, "\(String(describing: e))")
        #expect(h.inhalt("Desktop/neu.txt") == "neu" && h.inhalt("Documents/brief.txt") == "Brot\n" && h.inhalt("Desktop/alt.txt") == nil && h.inhalt(".ssh/id_rsa") == "x")
        #expect(r.geaendert.map(\.art).sorted() == ["geaendert", "neu", "papierkorb"], "\(r.geaendert)")
        #expect(try r.nimmZurueck().geblieben.isEmpty && h.inhalt("Documents/brief.txt") == "Milch\n" && h.inhalt("Desktop/alt.txt") == "alt" && h.inhalt("Desktop/neu.txt") == nil)
    }
}

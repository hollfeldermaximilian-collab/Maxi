import XCTest
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import LeoKern

/// Antwortet mit vorbereiteten Zeilen und merkt sich, was hinausging.
final class FalscherTransport: Transport, @unchecked Sendable {
    struct Antwort { var status = 200; var kopf: [String: String] = [:]; var zeilen: [String] = []; var haengt = false; var fehler: Error? = nil }
    private let sperre = NSLock()
    private var plan: [Antwort]
    private(set) var anfragen: [URLRequest] = []
    init(_ plan: [Antwort]) { self.plan = plan }
    func senden(_ a: URLRequest) async throws -> Zeilenantwort {
        let r = nimm(a)
        if let f = r.fehler { throw f }
        let (folge, fort) = AsyncThrowingStream<String, Error>.makeStream()
        for z in r.zeilen { fort.yield(z) }
        if !r.haengt { fort.finish() }
        return Zeilenantwort(status: r.status, kopf: r.kopf, zeilen: folge)
    }
    private func nimm(_ a: URLRequest) -> Antwort { sperre.lock(); defer { sperre.unlock() }; anfragen.append(a); return plan.count > 1 ? plan.removeFirst() : plan[0] }
    var koerper: [Wert] { anfragen.compactMap { $0.httpBody.flatMap { try? Wert(json: $0) } } }

    static func text(_ t: String, modell: String = "claude-opus-5-6") -> [String] {
        ["event: message_start", #"data: {"type":"message_start","message":{"model":"\#(modell)","content":[]}}"#, "", ": still",
         #"data: {"type":"ping"}"#, #"data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}"#]
            + t.split(separator: " ", omittingEmptySubsequences: false).map { #"data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"\#($0) "}}"# }
            + [#"data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}"#, #"data: {"type":"message_stop"}"#]
    }
}

/// Sammelt, was zur Seite ginge.
final class Sammler: @unchecked Sendable {
    private let sperre = NSLock()
    private var alles: [(String, Wert)] = []
    func nimm(_ n: String, _ d: Wert) { sperre.lock(); alles.append((n, d)); sperre.unlock() }
    var stand: [(String, Wert)] { sperre.lock(); defer { sperre.unlock() }; return alles }
    var text: String { stand.filter { $0.0 == "verstand.strom" }.flatMap { $0.1["e"].elemente }.compactMap { $0["delta"]["text"].alsText }.joined() }
    var arten: [String] { stand.filter { $0.0 == "verstand.strom" }.flatMap { $0.1["e"].elemente }.compactMap { $0["type"].alsText } }
    func wert(_ n: String, _ lauf: String? = nil) -> Wert? { stand.first { $0.0 == n && (lauf == nil || $0.1["lauf"].alsText == lauf) }?.1 }
    func warte(_ n: String, _ lauf: String? = nil, _ sek: Double = 10) async -> Wert? {
        let bis = Date().addingTimeInterval(sek)
        while Date() < bis { if let w = wert(n, lauf) { return w }; try? await Task.sleep(nanoseconds: 5_000_000) }
        return nil
    }
}

final class SchluesselTests: XCTestCase {
    private func bau(_ t: FalscherTransport, schluessel: String? = "geheim") -> (Verstand, Schluesselquelle, Sammler) {
        let s = Sammler(), q = Schluesselquelle(transport: t, warte: { _ in }) { schluessel }
        return (Verstand(quellen: [q], melde: s.nimm), q, s)
    }
    private let frage: Wert = ["stabil": "Du bist Leo.", "wechselnd": "STAND: Montag", "messages": [["role": "user", "content": "Hallo"]], "effort": "low", "websuche": true,
                               "tools": [["name": "aufgabe", "description": "x", "input_schema": ["type": "object", "properties": ["text": ["type": "string"]]]]]]

    func testStromUndKoerper() async throws {
        let t = FalscherTransport([.init(zeilen: FalscherTransport.text("Guten Abend."))]), (v, q, s) = bau(t)
        let r = try await v.senden("1", frage)
        XCTAssertEqual(r["art"], "schluessel"); XCTAssertEqual(r["schleife"], "seite")
        let e = await s.warte("verstand.ende")
        XCTAssertNotNil(e); XCTAssertTrue(e!["fehler"].istNichts)
        XCTAssertEqual(s.text, "Guten Abend. ")
        XCTAssertFalse(s.arten.contains("ping")); XCTAssertEqual(s.arten.last, "message_stop")
        let a = t.anfragen[0], k = t.koerper[0]
        XCTAssertEqual(a.value(forHTTPHeaderField: "x-api-key"), "geheim")
        XCTAssertEqual(a.value(forHTTPHeaderField: "anthropic-version"), "2026-10-21")
        XCTAssertEqual(a.url?.absoluteString, "https://api.anthropic.com/v1/messages")
        XCTAssertEqual(k["stream"], true); XCTAssertEqual(k["output_config"]["effort"], "low"); XCTAssertEqual(k["thinking"]["type"], "adaptive")
        XCTAssertEqual(k["system"][0]["cache_control"]["ttl"], "1h"); XCTAssertEqual(k["system"][1]["text"], "STAND: Montag"); XCTAssertTrue(k["system"][1]["cache_control"].istNichts)
        XCTAssertEqual(k["tools"][0]["eager_input_streaming"], true); XCTAssertEqual(k["tools"][1]["name"], "web_search")
        for f in ["temperature", "top_p", "top_k", "tool_choice", "stabil"] { XCTAssertTrue(k[f].istNichts, f) }
        let stand = await q.stand()
        XCTAssertEqual(stand.name, "Claude Opus 5.6"); XCTAssertTrue(stand.bereit)
        XCTAssertFalse(s.stand.contains { $0.1.json().contains("geheim") }, "Der Schlüssel kommt nie in die Seite")
    }

    func testFehlerWerdenZuSaetzen() async throws {
        func fehler(_ status: Int, _ art: String) async throws -> Wert {
            let (v, _, s) = bau(FalscherTransport([.init(status: status, zeilen: [#"{"type":"error","error":{"type":"\#(art)","message":"x"}}"#])]))
            _ = try await v.senden("1", frage)
            return await s.warte("verstand.ende")?["fehler"] ?? .nichts
        }
        let kontingent = try await fehler(429, "rate_limit_error"), falsch = try await fehler(401, "authentication_error"), voll = try await fehler(529, "overloaded_error"), leer = try await fehler(402, "billing_error")
        XCTAssertEqual(kontingent["code"], "rate_limited"); XCTAssertEqual(voll["code"], "overloaded")
        XCTAssertEqual(falsch["code"], ""); XCTAssertTrue(falsch["satz"].alsText!.contains("API-Schlüssel")); XCTAssertTrue(leer["satz"].alsText!.contains("Guthaben"))
    }

    func testEinmalNeuNachUeberlastUndAbriss() async throws {
        let t = FalscherTransport([.init(status: 529, zeilen: ["{}"]), .init(zeilen: FalscherTransport.text("Da."))]), (v, _, s) = bau(t)
        _ = try await v.senden("1", frage)
        let e = await s.warte("verstand.ende")
        XCTAssertTrue(e!["fehler"].istNichts); XCTAssertEqual(t.anfragen.count, 2); XCTAssertEqual(s.text, "Da. ")
        let u = FalscherTransport([.init(fehler: LeoFehler("netz", "weg")), .init(zeilen: FalscherTransport.text("Da."))]), (w, _, s2) = bau(u)
        _ = try await w.senden("1", frage)
        let e2 = await s2.warte("verstand.ende")
        XCTAssertTrue(e2!["fehler"].istNichts)
    }

    func testAbrissMittendrinWirdGesagt() async throws {
        let (v, _, s) = bau(FalscherTransport([.init(zeilen: Array(FalscherTransport.text("Halb").dropLast()))]))
        _ = try await v.senden("1", frage)
        let e = await s.warte("verstand.ende")
        XCTAssertEqual(e?["fehler"]["code"], "netz")
    }

    func testAnderesModellWennNichtFreigeschaltet() async throws {
        let t = FalscherTransport([.init(status: 404, zeilen: [#"{"error":{"type":"not_found_error"}}"#]), .init(zeilen: FalscherTransport.text("Ja", modell: "claude-sonnet-5-6"))]), (v, q, s) = bau(t)
        _ = try await v.senden("1", frage)
        _ = await s.warte("verstand.ende")
        XCTAssertEqual(t.koerper.map { $0["model"] }, [.text(Schluesselquelle.modelle[0]), .text(Schluesselquelle.modelle[1])])
        let stand = await q.stand()
        XCTAssertEqual(stand.name, "Claude Sonnet 5.6", "genannt wird das wirklich benutzte Modell")
    }

    func testHalt() async throws {
        let (v, _, s) = bau(FalscherTransport([.init(zeilen: Array(FalscherTransport.text("Eins zwei").prefix(8)), haengt: true)]))
        _ = try await v.senden("1", frage)
        _ = await s.warte("verstand.strom")
        v.halt("1")
        let e = await s.warte("verstand.ende")
        XCTAssertEqual(e?["fehler"]["code"], "cancelled")
    }

    func testOhneSchluessel() async throws {
        let (v, _, _) = bau(FalscherTransport([.init()]), schluessel: nil)
        let st = await v.stand()
        XCTAssertEqual(st.art, ""); XCTAssertFalse(st.bereit)
        do { _ = try await v.senden("1", frage); XCTFail("muss scheitern") } catch { XCTAssertEqual((error as? LeoFehler)?.code, "nicht_da") }
    }
    func testModellname() {
        XCTAssertEqual(Modellname.lesbar("claude-haiku-5-5"), "Claude Haiku 5.5")
        XCTAssertEqual(Modellname.lesbar("claude-opus-4-1-20250805"), "Claude Opus 4.1")
        XCTAssertEqual(Modellname.lesbar("etwas"), "etwas")
    }
}

final class ClaudeCodeTests: XCTestCase {
    private var ordner: URL!
    override func setUp() { ordner = FileManager.default.temporaryDirectory.appendingPathComponent("ion-cc-\(UUID().uuidString)"); try? FileManager.default.createDirectory(at: ordner, withIntermediateDirectories: true) }
    override func tearDown() { try? FileManager.default.removeItem(at: ordner) }

    /// Stellt Claude Code nach: gleiche Leitung, gleiche Zeilen, erfundene Antworten.
    private func attrappe(angemeldet: Bool = true) throws -> String {
        let p = ordner.appendingPathComponent("claude")
        let s = #"""
        #!/bin/sh
        case "$1" in
          --help) echo "  --tools <x>  --strict-mcp-config  --effort <l>  --no-session-persistence --setting-sources <s> --permission-prompts <t>"; exit 0;;
          auth) echo '{"loggedIn": ANGEMELDET}'; exit 0;;
        esac
        printf '%s\n' "$@" > "ARGS.$$"
        t() { printf '{"type":"stream_event","parent_tool_use_id":null,"event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"%s"}}}\n' "$1"; }
        e() { echo '{"type":"result","subtype":"success","is_error":false,"result":"x"}'; }
        a() { echo '{"type":"stream_event","event":{"type":"message_start","message":{"model":"claude-opus-5-6"}}}'; }
        while IFS= read -r z; do
          printf '%s\n' "$z" >> "EIN.$$"
          case "$z" in
            *initialize*) echo '{"type":"control_request","request_id":"c1","request":{"subtype":"mcp_message","server_name":"ion","message":{"method":"tools/list","jsonrpc":"2.0","id":1}}}';;
            *interrupt*) echo '{"type":"result","subtype":"error_during_execution","is_error":true}';;
            *mcp_response*Milch*) t "Milch steht drauf."; e;;
            *WERKZEUG*) a; t "Ich sehe nach. "; echo '{"type":"control_request","request_id":"c2","request":{"subtype":"mcp_message","server_name":"ion","message":{"method":"tools/call","params":{"name":"aufgabe","arguments":{"text":"Milch"},"_meta":{"claudecode/toolUseId":"tu1"}},"jsonrpc":"2.0","id":7}}}';;
            *NETZ*) a; echo '{"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"x"}]},"tool_use_result":{"query":"q","results":[{"tool_use_id":"s","content":[{"title":"Eins","url":"https://eins.example/a"},{"title":"Zwei","url":"https://zwei.example/b"}]},"Text"]}}'; t "Vier Grad."; e;;
            *LANGSAM*) a; t "Es war einmal ";;
            *KAPUTT*) echo '{"type":"result","subtype":"success","is_error":true,"result":"Credit balance is too low","api_error_status":402}';;
            *STURZ*) exit 3;;
            *UNBEKANNT*) case "$*" in *opus*) echo '{"type":"result","is_error":true,"result":"model","api_error_status":404}';; *) a; t "Mit dem anderen."; e;; esac;;
            *'"type":"user"'*) a; t "Guten Abend."; e;;
          esac
        done
        """#.replacingOccurrences(of: "ANGEMELDET", with: angemeldet ? "true" : "false").replacingOccurrences(of: "ARGS", with: ordner.path + "/args").replacingOccurrences(of: "EIN", with: ordner.path + "/ein")
        try s.write(to: p, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: p.path)
        return p.path
    }
    private func eingaben() -> [String] { ((try? FileManager.default.contentsOfDirectory(at: ordner, includingPropertiesForKeys: nil)) ?? []).filter { $0.lastPathComponent.hasPrefix("ein.") }.map { (try? String(contentsOf: $0, encoding: .utf8)) ?? "" } }
    private func bau(angemeldet: Bool = true) throws -> (Verstand, ClaudeCodeQuelle, Sammler) {
        let s = Sammler(), q = ClaudeCodeQuelle(ordner: ordner.appendingPathComponent("leer"), pfad: try attrappe(angemeldet: angemeldet), umgebung: ["PATH": "/usr/bin:/bin"])
        return (Verstand(quellen: [q], melde: s.nimm), q, s)
    }
    private func frage(_ t: String, _ vor: [(String, String)] = [], stand: String = "STAND: Montag\nAUFGABEN: keine") -> Wert {
        ["stabil": "Du bist Leo.", "wechselnd": .text(stand), "tools": [["name": "aufgabe", "description": "x"]],
         "messages": .liste(vor.flatMap { [["role": "user", "content": .text($0.0)], ["role": "assistant", "content": .text($0.1)]] as [Wert] } + [["role": "user", "content": .text(t)]])]
    }

    func testGespraechBleibtImSelbenVorgang() async throws {
        let (v, q, s) = try bau()
        let r = try await v.senden("1", frage("Hallo"))
        XCTAssertEqual(r["schleife"], "dort")
        let e1 = await s.warte("verstand.ende", "1"); XCTAssertTrue(e1!["fehler"].istNichts); XCTAssertEqual(s.text, "Guten Abend.")
        _ = try await v.senden("2", frage("Und morgen?", [("Hallo", "Guten Abend.")], stand: "STAND: Montag\nAUFGABEN: Milch"))
        _ = await s.warte("verstand.ende", "2")
        let e = eingaben()
        XCTAssertEqual(e.count, 1, "ein Vorgang für beide Sätze")
        XCTAssertEqual(e[0].components(separatedBy: "STAND: Montag").count, 2, "Unveränderte Zeilen gehen nur einmal hinaus")
        XCTAssertTrue(e[0].contains("AUFGABEN: Milch")); XCTAssertFalse(e[0].contains("bisher"))
        // Dazwischen hat die Seite etwas ohne Modell erledigt und die letzte Antwort nur halb vorgelesen.
        _ = try await v.senden("3", frage("Weiter", [("Hallo", "Guten Abend."), ("Und morgen?", "Guten"), ("Weck mich um sieben", "Wecker steht.")]))
        _ = await s.warte("verstand.ende", "3")
        XCTAssertTrue(eingaben()[0].contains("Weck mich um sieben")); XCTAssertTrue(eingaben()[0].contains("wirklich gesagt wurde nur"))
        let stand = await q.stand()
        XCTAssertEqual(stand.name, "Claude Opus 5.6 über Claude Code")
        q.schliesse()
    }

    func testWerkzeugUeberDieSeite() async throws {
        let (v, q, s) = try bau()
        _ = try await v.senden("1", frage("WERKZEUG"))
        let w = await s.warte("verstand.werkzeug")
        XCTAssertEqual(w?["name"], "aufgabe"); XCTAssertEqual(w?["eingabe"]["text"], "Milch"); XCTAssertEqual(w?["id"], "tu1")
        XCTAssertEqual(s.text, "Ich sehe nach. ", "Text davor ist schon da")
        v.antwort("1", id: "tu1", inhalt: "Milch ist notiert", fehler: false)
        let e = await s.warte("verstand.ende"); XCTAssertTrue(e!["fehler"].istNichts)
        XCTAssertEqual(s.text, "Ich sehe nach. Milch steht drauf.")
        XCTAssertTrue(eingaben()[0].contains("\"tools\""), "Verzeichnis wurde beantwortet")
        q.schliesse()
    }

    func testQuellenKommenVollstaendig() async throws {
        let (v, q, s) = try bau()
        _ = try await v.senden("1", ["einzeln": true, "websuche": true, "messages": [["role": "user", "content": "NETZ"]]])
        _ = await s.warte("verstand.ende")
        let k = s.stand.flatMap { $0.1["e"].elemente }.first { $0["type"] == "ion_quellen" }
        XCTAssertEqual(k?["quellen"], [["url": "https://eins.example/a", "title": "Eins"], ["url": "https://zwei.example/b", "title": "Zwei"]])
        q.schliesse()
    }

    /// Programmieren läuft neben dem Gespräch: eigener Vorgang, eigene Anweisung, eigene Werkzeuge, kein Netz, gründlicher, und das Gespräch bleibt, wo es war.
    func testEigenerAuftragNebenDemGespraech() async throws {
        let (v, q, s) = try bau()
        _ = try await v.senden("1", frage("Hallo")); _ = await s.warte("verstand.ende", "1")
        _ = try await v.senden("2", ["eigen": true, "stabil": "Du programmierst.", "wechselnd": "", "effort": "medium", "websuche": false, "tools": [["name": "projekt_lesen", "description": "x"]], "messages": [["role": "user", "content": "WERKZEUG"]]])
        let w = await s.warte("verstand.werkzeug"); XCTAssertEqual(w?["lauf"], "2")
        // Während der Auftrag auf sein Werkzeug wartet, wird weitergeredet.
        _ = try await v.senden("3", frage("Und jetzt?", [("Hallo", "Guten Abend.")])); let e3 = await s.warte("verstand.ende", "3"); XCTAssertTrue(e3!["fehler"].istNichts)
        v.antwort("2", id: "tu1", inhalt: "Milch", fehler: false); let e2 = await s.warte("verstand.ende", "2"); XCTAssertTrue(e2!["fehler"].istNichts)
        let e = eingaben(); XCTAssertEqual(e.count, 2, "Gespräch und Auftrag, sonst niemand")
        XCTAssertTrue(e.contains { $0.contains("Hallo") && $0.contains("Und jetzt?") && !$0.contains("WERKZEUG") }, "Das Gespräch blieb im selben Vorgang")
        let args = try FileManager.default.contentsOfDirectory(at: ordner, includingPropertiesForKeys: nil).filter { $0.lastPathComponent.hasPrefix("args.") }.map { try String(contentsOf: $0, encoding: .utf8) }
        let mein = args.first { $0.contains("Du programmierst.") }
        XCTAssertTrue(mein?.contains("--effort\nmedium") == true); XCTAssertFalse(mein?.contains("WebSearch") == true); XCTAssertFalse(mein?.contains("Du bist Leo") == true)
        q.schliesse()
    }

    func testUnterbrechenUndWeiter() async throws {
        let (v, q, s) = try bau()
        _ = try await v.senden("1", frage("LANGSAM"))
        _ = await s.warte("verstand.strom")
        v.halt("1")
        let e = await s.warte("verstand.ende", "1"); XCTAssertEqual(e?["fehler"]["code"], "cancelled")
        try await Task.sleep(nanoseconds: 150_000_000)
        _ = try await v.senden("2", frage("Hallo", [("LANGSAM", "Es war")]))
        let e2 = await s.warte("verstand.ende", "2"); XCTAssertTrue(e2!["fehler"].istNichts)
        XCTAssertEqual(eingaben().count, 1, "derselbe Vorgang redet weiter")
        q.schliesse()
    }

    func testFehlerUndSturz() async throws {
        let (v, q, s) = try bau()
        _ = try await v.senden("1", frage("KAPUTT")); let e = await s.warte("verstand.ende", "1"); XCTAssertTrue(e!["fehler"]["satz"].alsText!.contains("Guthaben"))
        _ = try await v.senden("2", frage("STURZ")); let f = await s.warte("verstand.ende", "2"); XCTAssertEqual(f?["fehler"]["code"], "dienst")
        _ = try await v.senden("3", frage("Hallo")); let g = await s.warte("verstand.ende", "3"); XCTAssertTrue(g!["fehler"].istNichts, "danach geht es mit einem neuen Vorgang weiter")
        q.schliesse()
    }

    func testAnderesModellOhneDassDieSeiteEsMerkt() async throws {
        let (v, q, s) = try bau()
        _ = try await v.senden("1", frage("UNBEKANNT"))
        let e = await s.warte("verstand.ende"); XCTAssertTrue(e!["fehler"].istNichts); XCTAssertEqual(s.text, "Mit dem anderen.")
        q.schliesse()
    }

    func testNichtAngemeldetUndNichtDa() async throws {
        let (v, _, _) = try bau(angemeldet: false)
        let st = await v.stand()
        XCTAssertFalse(st.bereit); XCTAssertEqual(st.art, "claude-code"); XCTAssertTrue(st.hinweis.contains("nicht angemeldet"))
        let weg = await ClaudeCodeQuelle(ordner: ordner, suchpfade: ["/gibt/es/nicht"], umgebung: [:]).stand()
        XCTAssertFalse(weg.bereit); XCTAssertTrue(weg.hinweis.contains("nicht installiert"))
    }

    func testNurErlaubteWerkzeuge() async throws {
        let (v, q, s) = try bau()
        _ = try await v.senden("1", frage("Hallo")); _ = await s.warte("verstand.ende")
        let d = try FileManager.default.contentsOfDirectory(at: ordner, includingPropertiesForKeys: nil).first { $0.lastPathComponent.hasPrefix("args.") }!
        let a = try String(contentsOf: d, encoding: .utf8).components(separatedBy: "\n")
        XCTAssertEqual(a[a.firstIndex(of: "--tools")! + 1], "WebSearch"); XCTAssertEqual(a[a.firstIndex(of: "--allowedTools")! + 1], "mcp__ion,WebSearch")
        XCTAssertTrue(a.contains("--strict-mcp-config")); XCTAssertFalse(a.contains("--disable-slash-commands"), "unbekannte Schalter bleiben weg")
        q.schliesse()
    }

    func testProgrammsuche() throws {
        let app = ordner.appendingPathComponent("claude-code")
        for f in ["2.1.9", "2.1.30"] {
            let u = app.appendingPathComponent("\(f)/claude.app/Contents/MacOS")
            try FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
            try "x".write(to: u.appendingPathComponent("claude"), atomically: true, encoding: .utf8)
            try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: u.appendingPathComponent("claude").path)
        }
        XCTAssertTrue(ClaudeCodeQuelle.finde([], appOrdner: app)!.contains("2.1.30"), "die neueste Fassung")
        XCTAssertNil(ClaudeCodeQuelle.finde(["/gibt/es/nicht"], appOrdner: nil))
    }

    /// Mit dem echten Claude Code gegen einen nachgestellten Dienst, nur wenn beides angegeben ist.
    func testEchtesClaudeCode() async throws {
        let u = ProcessInfo.processInfo.environment
        guard let pfad = u["LEO_PROBE_CLAUDE"], let dienst = u["LEO_PROBE_API"] else { throw XCTSkip("nur mit LEO_PROBE_CLAUDE und LEO_PROBE_API") }
        let s = Sammler(), q = ClaudeCodeQuelle(ordner: ordner.appendingPathComponent("leer"), pfad: pfad, umgebung: ["HOME": ordner.path, "PATH": u["PATH"] ?? "", "ANTHROPIC_BASE_URL": dienst, "ANTHROPIC_API_KEY": "test", "NO_PROXY": "127.0.0.1", "DISABLE_AUTOUPDATER": "1", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"])
        let v = Verstand(quellen: [q], melde: s.nimm)
        await v.vorwaermen(frage(""))
        _ = try await v.senden("1", frage("Hallo")); let e1 = await s.warte("verstand.ende", "1"); XCTAssertTrue(e1!["fehler"].istNichts, "\(e1!)"); XCTAssertEqual(s.text, "Guten Abend. Alles ist ruhig.")
        _ = try await v.senden("2", frage("WERKZEUG bitte", [("Hallo", "Guten Abend. Alles ist ruhig.")]))
        let w = await s.warte("verstand.werkzeug", "2"); XCTAssertEqual(w?["eingabe"]["text"], "Milch")
        v.antwort("2", id: w?["id"].alsText ?? "", inhalt: "Notiert", fehler: false)
        let e2 = await s.warte("verstand.ende", "2"); XCTAssertTrue(e2!["fehler"].istNichts)
        _ = try await v.senden("3", ["einzeln": true, "websuche": true, "messages": [["role": "user", "content": "NETZSUCHE"]]])
        let e3 = await s.warte("verstand.ende", "3"); XCTAssertTrue(e3!["fehler"].istNichts)
        XCTAssertEqual(s.stand.flatMap { $0.1["e"].elemente }.first { $0["type"] == "ion_quellen" }?["quellen"][0]["url"], "https://eins.example/a")
        _ = try await v.senden("4", frage("LANGSAM", [("Hallo", "Guten Abend. Alles ist ruhig."), ("WERKZEUG bitte", "Notiert")]))
        try await Task.sleep(nanoseconds: 500_000_000); v.halt("4")
        let e4 = await s.warte("verstand.ende", "4"); XCTAssertEqual(e4?["fehler"]["code"], "cancelled")
        try await Task.sleep(nanoseconds: 300_000_000)
        _ = try await v.senden("5", frage("Kurz", [("LANGSAM", "Wort")])); let e5 = await s.warte("verstand.ende", "5"); XCTAssertTrue(e5!["fehler"].istNichts)
        q.schliesse()
    }
}

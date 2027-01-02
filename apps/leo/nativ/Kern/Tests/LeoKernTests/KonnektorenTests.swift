import XCTest
@testable import LeoKern

/// Ein nachgestelltes Claude Code mit erfundenen Konnektoren. Die Zeilen haben die Form, die Fassung 2.1.358 wirklich schickt.
final class KonnektorenTests: XCTestCase {
    private var ordner: URL!
    override func setUp() { ordner = FileManager.default.temporaryDirectory.appendingPathComponent("leo-ko-\(UUID().uuidString)"); try? FileManager.default.createDirectory(at: ordner, withIntermediateDirectories: true) }
    override func tearDown() { try? FileManager.default.removeItem(at: ordner) }

    private func bau(_ art: String = "", angemeldet: Bool = true, geduld: TimeInterval = 2, programm: Bool = true) throws -> Konnektoren {
        let p = ordner.appendingPathComponent("claude")
        let s = #"""
        #!/bin/sh
        case "$1" in
          --help) echo "  --tools <x>  --strict-mcp-config  --effort <l>  --no-session-persistence --setting-sources <s> --disable-slash-commands"; exit 0;;
          auth) echo '{"loggedIn": ANGEMELDET}'; exit 0;;
        esac
        printf '%s\n' "$@" > "ORDNER/args.$$"; env > "ORDNER/env.$$"
        gut() { printf '{"type":"control_response","response":{"subtype":"success","request_id":"%s","response":%s}}\n' "$1" "$2"; }
        weh() { printf '{"type":"control_response","response":{"subtype":"error","request_id":"%s","error":"%s"%s}}\n' "$1" "$2" "$3"; }
        n=0
        while IFS= read -r z; do
          printf '%s\n' "$z" >> "ORDNER/ein.$$"
          id=$(printf '%s' "$z" | sed 's/.*"request_id":"\([^"]*\)".*/\1/')
          case "$z" in
            *'"initialize"'*) gut "$id" '{"commands":[]}';;
            *'"mcp_status"'*) n=$((n+1)); st=connected; [ $n -lt 3 ] && st=pending
              if [ "ART" = leer ]; then gut "$id" '{"mcpServers":[]}'; else
              gut "$id" '{"mcpServers":[{"name":"claude.ai Gmail","status":"'$st'","scope":"claudeai","tools":[{"name":"search_threads","annotations":{"readOnly":true}},{"name":"get_thread"},{"name":"send_message"},{"name":"trash_thread"}]},{"name":"claude.ai AccuWeather®","status":"connected","tools":[{"name":"widgets-current-claude"}]},{"name":"claude.ai Spotify","status":"needs-auth"},{"name":"claude.ai Strava","status":"failed","error":"weg"},{"name":"fremd","status":"connected","tools":[{"name":"x"}]}]}'; fi;;
            *'"mcp_call"'*)
              if [ "ART" = alt ]; then weh "$id" "Unsupported control request subtype: mcp_call" ',"error_code":"unsupported_request"'; else
              w=$(printf '%s' "$z" | sed 's/.*"tool":"\([^"]*\)".*/\1/'); e=$(printf '%s' "$z" | sed 's/.*"arguments":\({[^}]*}\).*/\1/')
              case "$z" in
                *HAENGT*) ;;
                *STURZ*) exit 3;;
                *GETRENNT*) weh "$id" "MCP server not connected: claude_ai_Gmail" ',"error_code":"mcp_server_not_connected"';;
                *ABGELAUFEN*) weh "$id" "Error: 401 Unauthorized";;
                *UNFUG*) weh "$id" "Invalid thread id";;
                *) echo '{"type":"control_request","request_id":"fremd","request":{"subtype":"can_use_tool","tool_name":"mcp__claude_ai_Gmail__reply","input":{"to":["x@beispiel.test"]}}}'
                   echo '{"type":"control_request","request_id":"p-'$id'","request":{"subtype":"can_use_tool","tool_name":"'$w'","input":'$e'}}';;
              esac; fi;;
            *'"allow"'*)
              case "$id" in
                p-modell) case "$z" in *KAPUTT*) echo '{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t","content":"Invalid thread id","is_error":true}]},"tool_use_result":"Error: Invalid thread id"}';;
                  *) echo '{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t","content":"{\"roh\":1}"}]},"tool_use_result":{"content":"{\"roh\":1}","structuredContent":{"roh":1}}}';; esac
                  echo '{"type":"result","subtype":"success","is_error":false,"result":"fertig"}';;
                *) case "$z" in *GEGLIEDERT*) gut "${id#p-}" '{"content":"{\"a\":1}","structuredContent":{"a":1}}';; *) gut "${id#p-}" '{"content":[{"type":"text","text":"Grüße „ß“"}]}';; esac;;
              esac;;
            *'"deny"'*) [ "$id" = fremd ] || weh "${id#p-}" "The tool did not run";;
            *'"type":"user"'*)
              echo '{"type":"control_request","request_id":"fremd","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"x"}}}'
              echo '{"type":"control_request","request_id":"p-modell","request":{"subtype":"can_use_tool","tool_name":"mcp__claude_ai_Gmail__get_thread","input":{"threadId":"vom Modell verdreht"}}}';;
          esac
        done
        """#.replacingOccurrences(of: "ANGEMELDET", with: angemeldet ? "true" : "false").replacingOccurrences(of: "ORDNER", with: ordner.path).replacingOccurrences(of: "ART", with: art)
        try s.write(to: p, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: p.path)
        let q = ClaudeCodeQuelle(ordner: ordner.appendingPathComponent("leer"), pfad: programm ? p.path : ordner.path + "/gibt es nicht", umgebung: ["PATH": "/usr/bin:/bin", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"])
        return Konnektoren(q, geduld: geduld)
    }
    private func akten(_ art: String) -> [String] { ((try? FileManager.default.contentsOfDirectory(at: ordner, includingPropertiesForKeys: nil)) ?? []).filter { $0.lastPathComponent.hasPrefix(art + ".") }.map { (try? String(contentsOf: $0, encoding: .utf8)) ?? "" } }
    private func ruf(_ server: String, _ werkzeug: String, _ eingabe: Wert = [:], ja: Bool = false, lauf: String = "l") -> Wert { ["server": .text(server), "werkzeug": .text(werkzeug), "eingabe": eingabe, "lauf": .text(lauf), "bestaetigt": .ja(ja)] }
    private func kennung(_ f: () async throws -> Wert) async -> String { do { _ = try await f(); return "ging" } catch { return (error as? LeoFehler)?.code ?? "?" } }

    func testStandNenntNurWasVerbundenIst() async throws {
        let k = try bau(), s = await k.stand()
        XCTAssertEqual(s["bereit"], true)
        XCTAssertEqual(s["dienste"].elemente.map { $0["name"].alsText! + " " + $0["stand"].alsText! }, ["Gmail bereit", "AccuWeather® bereit", "Spotify anmelden", "Strava fehler"])
        XCTAssertEqual(s["dienste"].elemente[0]["werkzeuge"], ["get_thread", "search_threads", "send_message"], "Löschen ist nicht vorgesehen und wird nicht angeboten")
        XCTAssertFalse(akten("args")[0].contains("--strict-mcp-config")); XCTAssertTrue(akten("args")[0].contains("--permission-prompt-tool\nstdio"))
        XCTAssertFalse(akten("env")[0].contains("NONESSENTIAL")); XCTAssertTrue(akten("env")[0].contains("ENABLE_TOOL_SEARCH=false"))
        _ = await k.stand(); XCTAssertEqual(akten("args").count, 1, "derselbe Vorgang")
        _ = await k.stand(frisch: true); XCTAssertEqual(akten("args").count, 2, "frisch heißt: neu geladen")
        await k.vergiss()
    }

    func testRufIstRohUndNurDerEigene() async throws {
        let k = try bau()
        let r = try await k.ruf(ruf("Gmail", "search_threads", ["query": "in:inbox / ü"]))
        XCTAssertEqual(r["content"].elemente.first?["text"], "Grüße „ß“")
        let g = try await k.ruf(ruf("Gmail", "get_thread", ["threadId": "GEGLIEDERT"]))
        XCTAssertEqual(g["structuredContent"]["a"], 1); XCTAssertEqual(g["content"].elemente.first?["text"], "{\"a\":1}")
        _ = try await k.ruf(ruf("accuweather", "widgets-current-claude"))
        let e = akten("ein")[0]
        XCTAssertTrue(e.contains("mcp__claude_ai_Gmail__search_threads")); XCTAssertTrue(e.contains("mcp__claude_ai_AccuWeather__widgets-current-claude"))
        XCTAssertFalse(e.contains("\"type\":\"user\""), "Kein Modell liest mit")
        for z in e.split(separator: "\n") where z.contains("\"request_id\":\"fremd\"") { XCTAssertTrue(z.contains("\"deny\""), "Fremdes wird abgelehnt") }
        // Gleichzeitig dasselbe Werkzeug mit verschiedenen Angaben.
        let l = try await withThrowingTaskGroup(of: Wert.self) { t in for i in 0..<5 { t.addTask { try await k.ruf(self.ruf("Gmail", "get_thread", ["threadId": .text("f\(i)")], lauf: "l\(i)")) } }; return try await t.reduce(into: [Wert]()) { $0.append($1) } }
        XCTAssertEqual(l.count, 5)
        await k.vergiss()
    }

    func testNurWasAufDerListeStehtUndVeraenderndesNurMitFreigabe() async throws {
        let k = try bau()
        let a = await kennung { try await k.ruf(self.ruf("Gmail", "trash_thread", ja: true)) }; XCTAssertEqual(a, "not_in_manifest")
        let b = await kennung { try await k.ruf(self.ruf("fremd", "x", ja: true)) }; XCTAssertEqual(b, "not_in_manifest")
        let c = await kennung { try await k.ruf(self.ruf("Gmail", "send_message", ["to": ["a@beispiel.test"]])) }; XCTAssertEqual(c, "approval_required")
        XCTAssertTrue(akten("args").isEmpty, "Bis hierher lief nichts")
        let d = await kennung { try await k.ruf(self.ruf("Gmail", "send_message", ["to": ["a@beispiel.test"]], ja: true)) }; XCTAssertEqual(d, "ging")
        await k.vergiss()
    }

    func testFehlerSindBenannt() async throws {
        let k = try bau()
        for (e, c) in [("GETRENNT", "server_not_connected"), ("ABGELAUFEN", "needs_reauth"), ("UNFUG", "tool_error")] { let f = await kennung { try await k.ruf(self.ruf("Gmail", "get_thread", ["threadId": .text(e)])) }; XCTAssertEqual(f, c) }
        let s = await kennung { try await k.ruf(self.ruf("Spotify", "search")) }; XCTAssertEqual(s, "needs_reauth")
        let t = await kennung { try await k.ruf(self.ruf("Strava", "list_activities")) }; XCTAssertEqual(t, "server_unavailable")
        let u = await kennung { try await k.ruf(self.ruf("vidIQ", "vidiq_get_images")) }; XCTAssertEqual(u, "server_not_connected")
        let h = Task { await kennung { try await k.ruf(self.ruf("Gmail", "get_thread", ["threadId": "HAENGT"], lauf: "weg")) } }
        try await Task.sleep(nanoseconds: 300_000_000); await k.halt("weg")
        let hw = await h.value; XCTAssertEqual(hw, "cancelled")
        let x = await kennung { try await k.ruf(self.ruf("Gmail", "get_thread", ["threadId": "STURZ"])) }; XCTAssertEqual(x, "server_unavailable")
        let y = await kennung { try await k.ruf(self.ruf("Gmail", "get_thread", ["threadId": "1"])) }; XCTAssertEqual(y, "ging", "Nach einem Absturz beginnt der nächste Aufruf neu")
        await k.vergiss()
    }

    func testOhneProgrammOhneAnmeldungOhneDienste() async throws {
        let a = try await bau(programm: false).stand(); XCTAssertEqual(a["code"], "nicht_da"); XCTAssertEqual(a["bereit"], false)
        let k = try bau(angemeldet: false), b = await k.stand(); XCTAssertEqual(b["code"], "nicht_angemeldet")
        let c = await kennung { try await k.ruf(self.ruf("Gmail", "get_thread")) }; XCTAssertEqual(c, "nicht_angemeldet")
        let l = try bau("leer", geduld: 0.5), d = await l.stand(); XCTAssertEqual(d["bereit"], true); XCTAssertEqual(d["dienste"], [])
        await l.vergiss()
    }

    /// Ältere Fassungen kennen den unmittelbaren Aufruf nicht. Dann ruft ein Modell, aber die Angaben und das Ergebnis bleiben unsere.
    func testAlteFassungGehtUeberDasModell() async throws {
        let k = try bau("alt")
        let r = try await k.ruf(ruf("Gmail", "get_thread", ["threadId": "echt"]))
        XCTAssertEqual(r["structuredContent"]["roh"], 1)
        let e = akten("ein").joined()
        XCTAssertTrue(e.contains("\"updatedInput\":{\"threadId\":\"echt\"}"), "Was das Modell verdreht, wird ersetzt")
        XCTAssertTrue(e.contains("nicht erlaubt"), "Bash bleibt verboten")
        let f = await kennung { try await k.ruf(self.ruf("Gmail", "get_thread", ["threadId": "KAPUTT"])) }; XCTAssertEqual(f, "tool_error")
        await k.vergiss()
    }

    func testNamenWieClaudeCode() {
        XCTAssertEqual(Konnektoren.werkzeugname("claude.ai Microsoft 365", "a"), "mcp__claude_ai_Microsoft_365__a")
        XCTAssertEqual(Konnektoren.werkzeugname("claude.ai AccuWeather®", "a"), "mcp__claude_ai_AccuWeather__a")
        XCTAssertEqual(Konnektoren.werkzeugname("claude.ai Voisa - KI (Test)", "a"), "mcp__claude_ai_Voisa_-_KI_Test__a")
    }
}

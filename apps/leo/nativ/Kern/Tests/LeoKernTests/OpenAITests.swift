import XCTest
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import LeoKern

final class OpenAITests: XCTestCase {
    private func bau(_ t: FalscherTransport, schluessel: String? = "sk-geheim", buch: Kostenbuch = Kostenbuch(datei: nil)) -> (Verstand, OpenAIQuelle, Sammler) {
        let s = Sammler(), q = OpenAIQuelle(buch: buch, transport: t, warte: { _ in }) { schluessel }
        return (Verstand(quellen: [q], melde: s.nimm), q, s)
    }
    private let frage: Wert = ["stabil": "Du bist Leo.", "wechselnd": "STAND: Montag", "messages": [["role": "user", "content": "Hallo"], ["role": "assistant", "content": "Guten Tag."], ["role": "user", "content": "Wie geht es?"]],
                               "effort": "low", "websuche": true, "tools": [["name": "aufgabe", "description": "x", "input_schema": ["type": "object", "properties": ["text": ["type": "string"]]]]]]

    static func strom(_ l: [String]) -> [String] { l.flatMap { ["event: x", "data: \($0)", ""] } }
    static func text(_ t: String, modell: String = "gpt-6.1-terra", phase: String = "final_answer") -> [String] {
        strom([#"{"type":"response.created","response":{"id":"r","model":"\#(modell)"}}"#, #"{"type":"response.output_item.added","output_index":0,"item":{"type":"reasoning","id":"rs"}}"#,
               #"{"type":"response.output_item.done","output_index":0,"item":{"type":"reasoning","id":"rs","encrypted_content":"GEDANKE"}}"#,
               #"{"type":"response.output_item.added","output_index":1,"item":{"type":"message","id":"m","role":"assistant","phase":"\#(phase)","content":[]}}"#]
              + t.split(separator: " ").map { #"{"type":"response.output_text.delta","output_index":1,"content_index":0,"item_id":"m","delta":"\#($0) "}"# }
              + [#"{"type":"response.output_item.done","output_index":1,"item":{"type":"message","id":"m","role":"assistant","content":[{"type":"output_text","text":"\#(t)"}]}}"#,
                 #"{"type":"response.completed","response":{"model":"\#(modell)","usage":{"input_tokens":10000,"input_tokens_details":{"cached_tokens":8000,"cache_write_tokens":0},"output_tokens":100}}}"#])
    }

    func testStromUndKoerper() async throws {
        let t = FalscherTransport([.init(zeilen: Self.text("Guten Abend."))]), (v, q, s) = bau(t)
        let r = try await v.senden("1", frage)
        XCTAssertEqual(r["art"], "openai"); XCTAssertEqual(r["schleife"], "seite"); XCTAssertEqual(r["gehirn"], "openai")
        let e = await s.warte("verstand.ende")
        XCTAssertTrue(e!["fehler"].istNichts)
        XCTAssertEqual(s.text, "Guten Abend. ")
        XCTAssertEqual(s.arten, ["message_start", "content_block_start", "content_block_delta", "content_block_delta", "content_block_stop", "message_delta", "message_stop"])
        let a = t.anfragen[0], k = t.koerper[0]
        XCTAssertEqual(a.value(forHTTPHeaderField: "authorization"), "Bearer sk-geheim")
        XCTAssertEqual(a.url?.absoluteString, "https://api.openai.com/v1/responses")
        XCTAssertEqual(k["model"], "gpt-6.1-terra"); XCTAssertEqual(k["store"], false); XCTAssertEqual(k["stream"], true); XCTAssertEqual(k["reasoning"]["effort"], "low"); XCTAssertEqual(k["text"]["verbosity"], "low")
        // Das Beständige mit Marke zuerst, das Veränderliche direkt vor der Frage.
        XCTAssertEqual(k["input"][0]["role"], "developer"); XCTAssertEqual(k["input"][0]["content"][0]["text"], "Du bist Leo."); XCTAssertEqual(k["input"][0]["content"][0]["prompt_cache_breakpoint"]["mode"], "explicit")
        XCTAssertEqual(k["input"].elemente.map { $0["role"].alsText }, ["developer", "user", "assistant", "developer", "user"]); XCTAssertEqual(k["input"][3]["content"], "STAND: Montag")
        XCTAssertEqual(k["tools"][0]["type"], "function"); XCTAssertEqual(k["tools"][0]["parameters"]["type"], "object"); XCTAssertEqual(k["tools"][1]["type"], "web_search")
        for f in ["stabil", "messages", "effort", "gehirn"] { XCTAssertTrue(k[f].istNichts, f) }
        let stand = await q.stand()
        XCTAssertEqual(stand.name, "GPT-6.1 Terra"); XCTAssertTrue(stand.bereit)
        XCTAssertFalse(s.stand.contains { $0.1.json().contains("geheim") }, "Der Schlüssel kommt nie in die Seite")
        let soll: Double = 0.0029
        XCTAssertEqual(q.buch.heute.dollar, soll, accuracy: 1e-9)
    }

    func testWerkzeugUndRueckweg() async throws {
        let ruf = Self.strom([#"{"type":"response.created","response":{"model":"gpt-6.1-terra"}}"#, #"{"type":"response.output_item.done","output_index":0,"item":{"type":"reasoning","id":"rs","encrypted_content":"GEDANKE"}}"#,
            #"{"type":"response.output_item.added","output_index":1,"item":{"type":"message","phase":"commentary","id":"m0"}}"#, #"{"type":"response.output_text.delta","output_index":1,"delta":"Ich sehe nach."}"#,
            #"{"type":"response.output_item.done","output_index":1,"item":{"type":"message","phase":"commentary","id":"m0","content":[{"type":"output_text","text":"Ich sehe nach."}]}}"#,
            #"{"type":"response.output_item.added","output_index":2,"item":{"type":"function_call","id":"fc","call_id":"c1","name":"aufgabe","arguments":""}}"#,
            #"{"type":"response.function_call_arguments.delta","output_index":2,"delta":"{\"text\":"}"#, #"{"type":"response.function_call_arguments.delta","output_index":2,"delta":"\"Milch\"}"}"#,
            #"{"type":"response.output_item.done","output_index":2,"item":{"type":"function_call","id":"fc","call_id":"c1","name":"aufgabe","arguments":"{\"text\":\"Milch\"}"}}"#,
            #"{"type":"response.completed","response":{"model":"gpt-6.1-terra","usage":{"input_tokens":10,"output_tokens":5}}}"#])
        let t = FalscherTransport([.init(zeilen: ruf)]), (v, _, s) = bau(t)
        _ = try await v.senden("1", frage)
        _ = await s.warte("verstand.ende")
        let strom = s.stand.filter { $0.0 == "verstand.strom" }.flatMap { $0.1["e"].elemente }
        XCTAssertEqual(s.text, "", "Ein Zwischenruf wird nicht vorgelesen")
        let w = strom.first { $0["content_block"]["type"].alsText == "tool_use" }!["content_block"]
        XCTAssertEqual(w["id"], "c1"); XCTAssertEqual(w["name"], "aufgabe")
        XCTAssertEqual(strom.compactMap { $0["delta"]["partial_json"].alsText }.joined(), #"{"text":"Milch"}"#)
        XCTAssertEqual(strom.first { $0["type"].alsText == "message_delta" }?["delta"]["stop_reason"], "tool_use")
        let eigen = strom.first { $0["content_block"]["type"].alsText == "openai" }!["content_block"]
        XCTAssertEqual(eigen["ausgabe"].elemente.count, 3)
        // So schickt die Seite es mit dem Ergebnis zurück: die Gedanken reisen unverändert mit, das Ergebnis trägt dieselbe Kennung.
        let zurueck: Wert = ["messages": [["role": "user", "content": "Milch"], ["role": "assistant", "content": .liste([w, eigen])], ["role": "user", "content": [["type": "tool_result", "tool_use_id": "c1", "content": "Notiert."]]]], "wechselnd": "STAND"]
        let k = OpenAIQuelle.koerper(zurueck, modell: "m")["input"]
        XCTAssertEqual(k.elemente.map { $0["type"].alsText ?? $0["role"].alsText! }, ["developer", "user", "reasoning", "message", "function_call", "function_call_output"])
        XCTAssertEqual(k[2]["encrypted_content"], "GEDANKE"); XCTAssertEqual(k[5]["call_id"], "c1"); XCTAssertEqual(k[5]["output"], "Notiert.")
        // Claude bekommt davon nichts zu sehen.
        XCTAssertFalse(Schluesselquelle.koerper(zurueck, modell: "m").json().contains("GEDANKE"))
    }

    func testBildUndFremderVerlauf() {
        let k = OpenAIQuelle.koerper(["einzeln": true, "messages": [["role": "user", "content": [["type": "image", "source": ["type": "base64", "media_type": "image/png", "data": "QUJD"]], ["type": "text", "text": "Was ist das?"]]],
            ["role": "assistant", "content": [["type": "text", "text": "Ich suche."], ["type": "tool_use", "id": "t1", "name": "x", "input": ["a": 1]]]], ["role": "user", "content": [["type": "tool_result", "tool_use_id": "t1", "content": "weg", "is_error": true]]]]], modell: "m")
        XCTAssertEqual(k["input"][0]["content"][0]["image_url"], "data:image/png;base64,QUJD"); XCTAssertEqual(k["input"][0]["content"][1]["type"], "input_text")
        XCTAssertEqual(k["input"][1]["role"], "assistant"); XCTAssertEqual(k["input"][2]["arguments"], #"{"a":1}"#); XCTAssertEqual(k["input"][3]["output"], "Fehler: weg"); XCTAssertEqual(k["text"]["verbosity"], "medium")
    }

    func testSucheMitQuellen() async throws {
        let l = Self.strom([#"{"type":"response.created","response":{"model":"gpt-6.1-terra"}}"#, #"{"type":"response.output_item.added","output_index":0,"item":{"type":"web_search_call","id":"ws"}}"#,
            #"{"type":"response.output_item.done","output_index":0,"item":{"type":"web_search_call","id":"ws","action":{"type":"search","query":"Wetter","sources":[{"type":"url","url":"https://a.test/1"}]}}}"#,
            #"{"type":"response.output_text.delta","output_index":1,"delta":"Sonnig."}"#, #"{"type":"response.output_text.annotation.added","output_index":1,"annotation":{"type":"url_citation","url":"https://a.test/1","title":"A"}}"#,
            #"{"type":"response.completed","response":{"usage":{"input_tokens":0,"output_tokens":0}}}"#])
        let (v, q, s) = bau(FalscherTransport([.init(zeilen: l)]))
        _ = try await v.senden("1", frage)
        _ = await s.warte("verstand.ende")
        let strom = s.stand.filter { $0.0 == "verstand.strom" }.flatMap { $0.1["e"].elemente }
        XCTAssertEqual(strom.first { $0["type"].alsText == "ion_quellen" }?["quellen"][0]["url"], "https://a.test/1")
        XCTAssertEqual(strom.first { $0["delta"]["type"].alsText == "citations_delta" }?["delta"]["citation"]["title"], "A")
        XCTAssertEqual(strom.compactMap { $0["delta"]["partial_json"].alsText }.joined(), #"{"query":"Wetter"}"#)
        XCTAssertEqual(s.text, "Sonnig."); XCTAssertEqual(q.buch.heute.dollar, 0.01, accuracy: 1e-9)
    }

    func testFehlerWerdenZuSaetzen() async throws {
        func fehler(_ status: Int, _ code: String, _ art: String = "invalid_request_error") async throws -> Wert {
            let (v, _, s) = bau(FalscherTransport([.init(status: status, zeilen: [#"{"error":{"code":"\#(code)","type":"\#(art)","message":"sk-geheim ist falsch"}}"#])]))
            _ = try await v.senden("1", frage)
            return await s.warte("verstand.ende")?["fehler"] ?? .nichts
        }
        let leer = try await fehler(429, "insufficient_quota", "insufficient_quota"), falsch = try await fehler(401, "invalid_api_key"), voll = try await fehler(429, "rate_limit_exceeded"), weg = try await fehler(503, "x")
        XCTAssertEqual(leer["code"], "guthaben"); XCTAssertEqual(falsch["code"], "schluessel"); XCTAssertEqual(voll["code"], "rate_limited"); XCTAssertEqual(weg["code"], "dienst")
        for f in [leer, falsch, voll, weg] { XCTAssertFalse(f.json().contains("geheim"), "Der Wortlaut des Dienstes bleibt draußen") }
    }

    /// So antwortet OpenAI wirklich, wenn das Konto leer ist: erst angenommen (200), dann im Strom abgewiesen.
    func testLeeresGuthabenImStromKostetNichts() async throws {
        let (v, q, s) = bau(FalscherTransport([.init(zeilen: [#"data: {"type":"response.created","response":{"model":"gpt-6.1-terra"}}"#, "", #"data: {"type":"error","error":{"type":"insufficient_quota","code":"credit_balance_exhausted","param":null,"message":"You have no credits remaining."}}"#, ""])]))
        _ = try await v.senden("1", frage)
        let e = await s.warte("verstand.ende")
        XCTAssertEqual(e?["fehler"]["code"], "guthaben")
        XCTAssertEqual(q.buch.heute.dollar, 0); XCTAssertEqual(q.buch.heute.anfragen, 0)
        var st = await q.stand(); XCTAssertFalse(st.bereit); XCTAssertTrue(st.hinweis.contains("Guthaben"))
        q.nochmal(); st = await q.stand(); XCTAssertTrue(st.bereit)
    }

    func testAnderesModellUndEinfacheAnfrage() async throws {
        let t = FalscherTransport([.init(status: 404, zeilen: [#"{"error":{"code":"model_not_found"}}"#]), .init(status: 400, zeilen: [#"{"error":{"code":"unsupported_parameter","param":"reasoning.effort"}}"#]), .init(zeilen: Self.text("Ja", modell: "gpt-6.2-sol"))]), (v, q, s) = bau(t)
        _ = try await v.senden("1", frage)
        let e = await s.warte("verstand.ende")
        XCTAssertTrue(e!["fehler"].istNichts)
        XCTAssertEqual(t.koerper.map { $0["model"].alsText }, ["gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.2-sol"])
        XCTAssertTrue(t.koerper[2]["reasoning"].istNichts); XCTAssertTrue(t.koerper[2]["input"][0]["content"][0]["prompt_cache_breakpoint"].istNichts)
        let st = await q.stand(); XCTAssertEqual(st.name, "GPT-6.2 Sol")
    }

    func testTageslimitUndAbbruch() async throws {
        let buch = Kostenbuch(datei: nil)
        try buch.stelle(["grenze": 0.001])
        let t = FalscherTransport([.init(zeilen: Array(Self.text("Halb fertig").prefix(15)), haengt: true)]), (v, q, s) = bau(t, buch: buch)
        _ = try await v.senden("1", frage)
        _ = await s.warte("verstand.strom")
        v.halt("1")
        let e = await s.warte("verstand.ende")
        XCTAssertEqual(e?["fehler"]["code"], "cancelled")
        XCTAssertEqual(buch.heute.anfragen, 1); XCTAssertTrue(buch.heute.geschaetzt, "Auch Abgebrochenes kostet"); XCTAssertGreaterThan(buch.heute.dollar, 0)
        buch.buche("gpt-6.1-terra", ["input_tokens": 1000, "output_tokens": 1000], suchen: 0)
        let st = await q.stand()
        XCTAssertFalse(st.bereit); XCTAssertTrue(st.hinweis.contains("Tageslimit"))
        do { _ = try await v.senden("2", frage); XCTFail("Über dem Limit geht nichts hinaus") } catch { XCTAssertTrue((error as? LeoFehler)?.satz.contains("Tageslimit") == true) }
        XCTAssertEqual(t.anfragen.count, 1)
    }

    func testBeideGehirne() async throws {
        let s = Sammler(), o = FalscherTransport([.init(zeilen: Self.text("Von OpenAI"))]), c = FalscherTransport([.init(zeilen: FalscherTransport.text("Von Claude"))]), buch = Kostenbuch(datei: nil)
        let v = Verstand(quellen: [Schluesselquelle(transport: c, warte: { _ in }) { "a" }, OpenAIQuelle(buch: buch, transport: o, warte: { _ in }) { "sk-b" }], melde: s.nimm)
        var f = frage
        let ohne = try await v.senden("1", f); XCTAssertEqual(ohne["gehirn"], "claude", "Ohne Wunsch bleibt alles, wie es war")
        f["gehirn"] = "openai"; let mit = try await v.senden("2", f); XCTAssertEqual(mit["gehirn"], "openai")
        _ = await s.warte("verstand.ende", "1"); _ = await s.warte("verstand.ende", "2")
        let st = await v.standAlle()
        XCTAssertEqual(st["art"], "schluessel"); XCTAssertEqual(st["gehirne"]["openai"]["bereit"], true); XCTAssertEqual(st["gehirne"]["claude"]["bereit"], true)
        // OpenAI fällt aus: Claude übernimmt, außer der Nutzer will ausdrücklich nur ihn.
        try buch.stelle(["grenze": 0])
        let ersatz = try await v.senden("3", f); XCTAssertEqual(ersatz["gehirn"], "claude")
        f["nur"] = true
        do { _ = try await v.senden("4", f); XCTFail() } catch { XCTAssertTrue((error as? LeoFehler)?.satz.contains("Tageslimit") == true) }
    }

    func testKostenbuchBleibtUndEnthaeltNurZahlen() throws {
        let d = FileManager.default.temporaryDirectory.appendingPathComponent("kosten-\(UUID().uuidString)/kosten.json")
        defer { try? FileManager.default.removeItem(at: d.deletingLastPathComponent()) }
        let b = Kostenbuch(datei: d)
        b.buche("gpt-6-luna", ["input_tokens": 1_000_000, "output_tokens": 1_000_000], suchen: 2)
        try b.stelle(["grenze": 3, "gespraech": "gpt-6.2-sol"])
        let n = Kostenbuch(datei: d)
        let soll: Double = 0.97
        XCTAssertEqual(n.heute.dollar, soll, accuracy: 1e-9); XCTAssertEqual(n.grenze, 3); XCTAssertEqual(n.modell("gespraech"), "gpt-6.2-sol")
        XCTAssertThrowsError(try b.stelle(["grenze": 1000])); XCTAssertThrowsError(try b.stelle(["stark": "../böse"]))
        XCTAssertThrowsError(try OpenAIQuelle.sauber("geheim")); XCTAssertEqual(try OpenAIQuelle.sauber("  sk-abcdefghijklmnopqrstuvwxyz\n"), "sk-abcdefghijklmnopqrstuvwxyz")
    }
}

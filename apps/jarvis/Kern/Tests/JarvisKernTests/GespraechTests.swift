import XCTest
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
@testable import JarvisKern

/// Spielt vorbereitete Server-Antworten ab und merkt sich die Anfragen.
final class Attrappe: Transport, @unchecked Sendable {
    struct Antwort { var status = 200; var kopf: [String: String] = [:]; var zeilen: [String]; var abriss = false }
    private let sperre = NSLock()
    private var antworten: [Antwort]
    private(set) var anfragen: [JSONWert] = []
    private(set) var koepfe: [[String: String]] = []
    init(_ a: [Antwort]) { antworten = a }

    func senden(_ r: URLRequest) async throws -> Zeilenantwort {
        let a: Antwort = sperre.withLock {
            anfragen.append(r.httpBody.flatMap { try? JSONDecoder().decode(JSONWert.self, from: $0) } ?? .null)
            koepfe.append(r.allHTTPHeaderFields ?? [:])
            return antworten.isEmpty ? Antwort(status: 500, zeilen: []) : antworten.removeFirst()
        }
        return Zeilenantwort(status: a.status, kopf: a.kopf, zeilen: AsyncThrowingStream { f in
            a.zeilen.forEach { f.yield($0) }
            if a.abriss { f.finish(throwing: JarvisFehler.offline) } else { f.finish() }
        })
    }
}

func strom(_ stop: String, _ bloecke: [(JSONWert, [JSONWert])], ende: Bool = true) -> Attrappe.Antwort {
    var z = ["event: message_start", #"data: {"type":"message_start","message":{"model":"claude-opus-5-6","usage":{"input_tokens":10,"cache_read_input_tokens":5}}}"#, ""]
    for (i, (start, deltas)) in bloecke.enumerated() {
        z.append("data: " + JSONWert.objekt(["type": "content_block_start", "index": .ganz(i), "content_block": start]).alsJSONText())
        for d in deltas { z.append("data: " + JSONWert.objekt(["type": "content_block_delta", "index": .ganz(i), "delta": d]).alsJSONText()) }
        z.append(#"data: {"type":"content_block_stop","index":\#(i)}"#)
    }
    if ende {
        z.append(#"data: {"type":"message_delta","delta":{"stop_reason":"\#(stop)"},"usage":{"output_tokens":7}}"#)
        z.append(#"data: {"type":"message_stop"}"#)
    }
    return .init(zeilen: z)
}
func text(_ t: String...) -> (JSONWert, [JSONWert]) { (["type": "text", "text": ""], t.map { ["type": "text_delta", "text": .text($0)] }) }
func ruf(_ id: String, _ name: String, _ json: String...) -> (JSONWert, [JSONWert]) {
    (["type": "tool_use", "id": .text(id), "name": .text(name), "input": [:]], json.map { ["type": "input_json_delta", "partial_json": .text($0)] })
}
let denken: (JSONWert, [JSONWert]) = (["type": "thinking", "thinking": ""], [["type": "signature_delta", "signature": "sig=="]])

final class Kasten: Werkzeugkasten, @unchecked Sendable {
    private let sperre = NSLock()
    private(set) var rufe: [String] = []
    var ausgabe = WerkzeugAusgabe("ok")
    func ausfuehren(_ name: String, _ eingabe: JSONWert) async -> WerkzeugAusgabe {
        sperre.withLock { rufe.append(name + " " + eingabe.alsJSONText()) }
        return ausgabe
    }
}

final class Sammler: @unchecked Sendable {
    private let sperre = NSLock()
    private var t = ""
    func plus(_ e: GespraechsEreignis) { if case .text(let s) = e { sperre.withLock { t += s } } }
    var text: String { sperre.withLock { t } }
}

final class GespraechTests: XCTestCase {
    private func gespraech(_ a: Attrappe, _ k: Kasten = Kasten()) -> Gespraech {
        Gespraech(system: "S", werkzeuge: Werkzeuge.alle, gehirn: ClaudeGehirn(schluessel: " k ", transport: a, wartezeit: { _ in }), kasten: k)
    }

    func testWerkzeugrundeUndUnveraenderterVerlauf() async throws {
        let a = Attrappe([strom("tool_use", [denken, text("Einen Moment."), ruf("t1", "anrufen", #"{"na"#, #"me":"Papa"}"#)]),
                          strom("end_turn", [text("Der Anruf ", "steht bereit.")]),
                          strom("end_turn", [text("Bitte.")])])
        let k = Kasten(), s = Sammler(), g = gespraech(a, k)
        let antwort = try await g.frage("Ruf Papa an", lage: "Stand: jetzt") { s.plus($0) }
        XCTAssertEqual(antwort, "Einen Moment.\n\nDer Anruf steht bereit.")
        XCTAssertEqual(s.text, antwort)
        XCTAssertEqual(k.rufe, [#"anrufen {"name":"Papa"}"#])
        try await g.frage("Danke", lage: "Stand: später") { _ in }

        let m = a.anfragen.map { $0["messages"]?.alsListe ?? [] }
        XCTAssertEqual(m.map(\.count), [2, 4, 7])
        // Nur anhängen: Jede Anfrage beginnt exakt mit der vorigen.
        XCTAssertEqual(Array(m[1].prefix(2)), m[0])
        XCTAssertEqual(Array(m[2].prefix(4)), m[1])
        XCTAssertEqual(m[0][1], ["role": "system", "content": "Stand: jetzt"])
        XCTAssertEqual(m[1][2]["content"]?.alsListe?.first, ["type": "thinking", "thinking": "", "signature": "sig=="])
        XCTAssertEqual(m[1][3]["content"]?.alsListe?.first, ["type": "tool_result", "tool_use_id": "t1", "content": "ok"])
        XCTAssertEqual(a.anfragen[0]["tools"], a.anfragen[2]["tools"])
        XCTAssertNil(a.anfragen[0]["temperature"])
        XCTAssertNil(a.anfragen[0]["thinking"])
        XCTAssertEqual(a.koepfe[0].first { $0.key.lowercased() == "x-api-key" }?.value, "k")
        XCTAssertEqual(a.koepfe[0].first { $0.key.lowercased() == "anthropic-version" }?.value, "2026-10-21")
    }

    func testKaputteUndFalscheEingabeWirdNieAusgefuehrt() async throws {
        let a = Attrappe([strom("tool_use", [ruf("t1", "anrufen", #"{"name":"Pa"#), ruf("t2", "nachricht_schreiben", #"{"name":"Papa"}"#), ruf("t3", "gibtsnicht")]),
                          strom("end_turn", [text("Verzeihung.")])])
        let k = Kasten()
        try await gespraech(a, k).frage("x", lage: "") { _ in }
        XCTAssertEqual(k.rufe, [])
        let e = a.anfragen[1]["messages"]?.alsListe?.last?["content"]?.alsListe ?? []
        XCTAssertEqual(e.map { $0["is_error"] }, [true, true, true])
        XCTAssertTrue(e[0]["content"]?.alsText?.contains("INVALID_JSON") == true)
    }

    func testAbgeschnittenOderAbgelehntFuehrtNichtsAus() async {
        for stop in ["max_tokens", "refusal", "schema_enforcement_failed"] {
            let k = Kasten()
            let g = gespraech(Attrappe([strom(stop, [ruf("t1", "anrufen", #"{"name":"Papa"}"#)])]), k)
            do { try await g.frage("x", lage: "") { _ in }; XCTFail(stop) } catch {}
            XCTAssertEqual(k.rufe, [], stop)
            let rest = await g.nachrichten
            XCTAssertEqual(rest, [], stop)
        }
    }

    func testAbrissRolltZurueckUndMerktGeschehenes() async throws {
        var halb = strom("", [text("Ich")], ende: false); halb.abriss = true
        let a = Attrappe([strom("tool_use", [ruf("t1", "erinnerung_stellen", #"{"text":"Müll","in_minuten":5}"#)]), halb,
                          strom("end_turn", [text("Steht bereits.")])])
        let g = gespraech(a)
        do { try await g.frage("Erinnere mich", lage: "") { _ in }; XCTFail() } catch { XCTAssertEqual(error as? JarvisFehler, .offline) }
        let leer = await g.nachrichten
        XCTAssertEqual(leer, [])
        try await g.frage("Und?", lage: "L") { _ in }
        let lage = a.anfragen[2]["messages"]?.alsListe?[1]["content"]?.alsText ?? ""
        XCTAssertTrue(lage.contains("nicht wiederholen") && lage.contains("Müll"), lage)
    }

    func testWiederholungNurVorDemErstenWort() async throws {
        let a = Attrappe([.init(status: 529, zeilen: [#"{"error":{"type":"overloaded_error","message":"x"}}"#]), .init(status: 429, kopf: ["retry-after": "1"], zeilen: []),
                          strom("end_turn", [text("Da.")])])
        let t = try await gespraech(a).frage("x", lage: "") { _ in }
        XCTAssertEqual(t, "Da.")
        XCTAssertEqual(a.anfragen.count, 3)

        var spaet = strom("", [text("Halb")], ende: false)
        spaet.zeilen.append(#"data: {"type":"error","error":{"type":"overloaded_error","message":"x"}}"#)
        let b = Attrappe([spaet, strom("end_turn", [text("nie")])])
        do { try await gespraech(b).frage("x", lage: "") { _ in }; XCTFail() } catch { XCTAssertEqual(error as? JarvisFehler, .ueberlastet) }
        XCTAssertEqual(b.anfragen.count, 1)
    }

    func testFehlerAufDeutsch() async {
        for (status, koerper, soll) in [(401, "", JarvisFehler.schluesselFalsch), (400, #"{"error":{"message":"Your credit balance is too low"}}"#, .guthabenLeer)] {
            do { try await gespraech(Attrappe([.init(status: status, zeilen: [koerper])])).frage("x", lage: "") { _ in }; XCTFail() }
            catch { XCTAssertEqual(error as? JarvisFehler, soll) }
        }
    }

    func testPauseLaeuftWeiterUndRundenSindBegrenzt() async throws {
        let a = Attrappe([strom("pause_turn", [text("Ich suche.")]), strom("end_turn", [text("Gefunden.")])])
        let t = try await gespraech(a).frage("x", lage: "") { _ in }
        XCTAssertEqual(t, "Ich suche.\n\nGefunden.")
        let k = Kasten()
        let endlos = Attrappe((0..<20).map { strom("tool_use", [ruf("t\($0)", "erinnerungen_zeigen")]) })
        do { try await gespraech(endlos, k).frage("x", lage: "") { _ in }; XCTFail() } catch {}
        XCTAssertEqual(k.rufe.count, Gespraech.hoechstRunden - 1)
    }

    func testErsatzmodell() {
        let b: [JSONWert] = [["type": "thinking"], ["type": "text", "text": "a"], ["type": "tool_use", "id": "1"],
                             ["type": "server_tool_use", "id": "s1"], ["type": "web_search_tool_result", "tool_use_id": "s1"],
                             ["type": "server_tool_use", "id": "s2"], ["type": "fallback"], ["type": "thinking"], ["type": "text", "text": "b"]]
        XCTAssertEqual(ClaudeBau.fuerVerlauf(b).compactMap { $0["type"]?.alsText },
                       ["text", "server_tool_use", "web_search_tool_result", "fallback", "thinking", "text"])
    }

    func testBildschirmAlsBildUndAlsText() async throws {
        let k = Kasten(); k.ausgabe = WerkzeugAusgabe("Bildschirm", bild: Data([1, 2]))
        let a = Attrappe([strom("tool_use", [ruf("t", "bildschirm_ansehen")]), strom("end_turn", [text("Aha.")])])
        try await gespraech(a, k).frage("Was siehst du?", lage: "") { _ in }
        let c = a.anfragen[1]["messages"]?.alsListe?.last?["content"]?.alsListe?[0]["content"]?.alsListe
        XCTAssertEqual(c?.first?["source"]?["data"], "AQI=")
    }

    func testOpenJarvis() async throws {
        let a = Attrappe([.init(zeilen: [
            #"data: {"choices":[{"delta":{"role":"assistant","content":"Sofort."}}]}"#, "",
            #"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"anrufen","arguments":"{\"name\":"}}]}}]}"#,
            #"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\"Papa\"}"}}]}}]}"#,
            #"data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}"#, "data: [DONE]"]),
            .init(zeilen: [#"data: {"choices":[{"delta":{"content":"Bereit."},"finish_reason":"stop"}]}"#, "data: [DONE]"])])
        let k = Kasten()
        let gehirn = OpenJarvisGehirn(adresse: URL(string: "http://mac.local:8000")!, schluessel: "geheim", modell: "qwen3", transport: a)
        let g = Gespraech(system: "S", werkzeuge: Werkzeuge.alle, gehirn: gehirn, kasten: k)
        let t = try await g.frage("Ruf Papa an", lage: "L") { _ in }
        XCTAssertEqual(t, "Sofort.\n\nBereit.")
        XCTAssertEqual(k.rufe, [#"anrufen {"name":"Papa"}"#])
        let m = a.anfragen[1]["messages"]?.alsListe ?? []
        XCTAssertEqual(m.compactMap { $0["role"]?.alsText }, ["system", "user", "assistant", "tool"])
        XCTAssertEqual(m[0]["content"], "S\n\nL")
        XCTAssertEqual(m[3]["tool_call_id"], "c1")
        XCTAssertEqual(m[2]["tool_calls"]?.alsListe?.first?["function"]?["arguments"], #"{"name":"Papa"}"#)
    }

    func testAdresse() {
        XCTAssertEqual(OpenJarvisGehirn.pruefeAdresse("mac.local:8000/v1/")?.absoluteString, "http://mac.local:8000")
        XCTAssertNotNil(OpenJarvisGehirn.pruefeAdresse("http://192.168.0.5:8000"))
        XCTAssertNotNil(OpenJarvisGehirn.pruefeAdresse("https://jarvis.beispiel.de"))
        XCTAssertNil(OpenJarvisGehirn.pruefeAdresse("http://jarvis.beispiel.de"))
        XCTAssertNil(OpenJarvisGehirn.pruefeAdresse("http://8.8.8.8"))
        XCTAssertNil(OpenJarvisGehirn.pruefeAdresse("ftp://mac.local"))
    }
}

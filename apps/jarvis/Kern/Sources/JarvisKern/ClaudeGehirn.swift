import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Claude über die Messages-Schnittstelle, direkt vom iPhone mit dem eigenen Schlüssel des Nutzers.
/// Für Swift gibt es keine offizielle Bibliothek, daher HTTP von Hand.
public struct ClaudeGehirn: Gehirn {
    public static let standardModell = "claude-opus-5-6"
    public var siehtBilder: Bool { true }

    let schluessel: String
    let modell: String
    let aufwand: String
    let websuche: Bool
    let adresse: URL
    let transport: Transport
    let wartezeit: @Sendable (Double) async throws -> Void

    public init(schluessel: String, modell: String = ClaudeGehirn.standardModell, aufwand: String = "low", websuche: Bool = true,
                adresse: URL = URL(string: "https://api.anthropic.com")!, transport: Transport = NetzTransport(),
                wartezeit: @escaping @Sendable (Double) async throws -> Void = { try await Task.sleep(nanoseconds: UInt64($0 * 1e9)) }) {
        self.schluessel = schluessel.trimmingCharacters(in: .whitespacesAndNewlines)
        self.modell = modell
        self.aufwand = aufwand
        self.websuche = websuche
        self.adresse = adresse
        self.transport = transport
        self.wartezeit = wartezeit
    }

    // MARK: Anfrage

    func koerper(_ a: GehirnAnfrage) -> JSONWert {
        var werkzeuge: [JSONWert] = a.werkzeuge.sorted { $0.name < $1.name }.map {
            ["name": .text($0.name), "description": .text($0.beschreibung), "input_schema": $0.schema, "eager_input_streaming": true]
        }
        if websuche {
            werkzeuge.append(["type": "web_search_20260318", "name": "web_search", "max_uses": 4])
        }
        let nachrichten: [JSONWert] = a.verlauf.map { n in
            n.rolle == .system
                ? ["role": "system", "content": .text(n.text)]
                : ["role": .text(n.rolle.rawValue), "content": .liste(n.bloecke)]
        }
        var k: [String: JSONWert] = [
            "model": .text(modell),
            "max_tokens": 8000,
            "stream": true,
            "system": .text(a.system),
            "messages": .liste(nachrichten),
            "output_config": ["effort": .text(aufwand)],
            // Verlauf zwischenspeichern: Folgefragen werden schneller und billiger.
            "cache_control": ["type": "ephemeral"],
            // Lehnt der Inhaltsfilter eine harmlose Frage ab, antwortet ein Ersatzmodell in derselben Anfrage.
            "fallbacks": "default"
        ]
        if !werkzeuge.isEmpty { k["tools"] = .liste(werkzeuge) }
        return .objekt(k)
    }

    func anfrage(_ a: GehirnAnfrage) throws -> URLRequest {
        var r = URLRequest(url: adresse.appendingPathComponent("v1/messages"))
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "content-type")
        r.setValue(schluessel, forHTTPHeaderField: "x-api-key")
        r.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
        r.setValue("server-side-fallback-2026-07-01", forHTTPHeaderField: "anthropic-beta")
        r.httpBody = try koerper(a).daten()
        return r
    }

    // MARK: Antwort

    public func antworte(_ a: GehirnAnfrage, beiText: @escaping @Sendable (String) -> Void) async throws -> GehirnAntwort {
        guard !schluessel.isEmpty else { throw JarvisFehler.schluesselFehlt }
        let r = try anfrage(a)
        var versuch = 0
        while true {
            let zaehler = Zaehler()
            do {
                return try await einmal(r) { zaehler.erhoehen(); beiText($0) }
            } catch let f as Wiederholbar {
                // Nur wiederholen, solange noch nichts gesagt wurde, sonst stottert Jarvis.
                guard versuch < 2, zaehler.wert == 0 else { throw f.fehler }
                versuch += 1
                try await wartezeit(min(f.warten ?? pow(2, Double(versuch)), 15))
            }
        }
    }

    private struct Wiederholbar: Error {
        var fehler: JarvisFehler
        var warten: Double?
    }

    private func einmal(_ r: URLRequest, _ beiText: @escaping @Sendable (String) -> Void) async throws -> GehirnAntwort {
        let antwort: Zeilenantwort
        do { antwort = try await transport.senden(r) } catch JarvisFehler.offline {
            throw Wiederholbar(fehler: .offline, warten: 0.5)
        }
        guard antwort.status == 200 else {
            let text = await antwort.zeilen.alles()
            throw Self.fehler(status: antwort.status, text: text, warten: antwort.kopf["retry-after"].flatMap(Double.init))
        }
        var bau = ClaudeBau()
        do {
            for try await zeile in antwort.zeilen {
                guard let nutz = sseNutzlast(zeile) else { continue }
                guard let e = try? JSONWert.lesen(nutz) else { throw JarvisFehler.unlesbar }
                if let t = try bau.verarbeite(e) { beiText(t) }
                if bau.beendet { break }
            }
        } catch let f as ClaudeBau.Stromfehler {
            throw Self.fehler(art: f.art, text: f.text)
        }
        try Task.checkCancellation()
        return try bau.fertig()
    }

    private static func fehler(status: Int, text: String, warten: Double?) -> Error {
        let e = (try? JSONWert.lesen(text))?["error"]
        let meldung = e?["message"]?.alsText ?? String(text.prefix(300))
        switch status {
        case 401, 403: return JarvisFehler.schluesselFalsch
        case 402: return JarvisFehler.guthabenLeer
        case 400 where meldung.lowercased().contains("credit balance"): return JarvisFehler.guthabenLeer
        case 429: return Wiederholbar(fehler: .zuVieleAnfragen, warten: warten)
        case 529: return Wiederholbar(fehler: .ueberlastet, warten: warten)
        case 500...599: return Wiederholbar(fehler: .server(status, meldung), warten: warten)
        default: return JarvisFehler.server(status, meldung)
        }
    }

    private static func fehler(art: String, text: String) -> Error {
        switch art {
        case "overloaded_error": return Wiederholbar(fehler: .ueberlastet, warten: nil)
        case "rate_limit_error": return Wiederholbar(fehler: .zuVieleAnfragen, warten: nil)
        case "api_error", "timeout_error": return Wiederholbar(fehler: .server(500, text), warten: nil)
        case "authentication_error", "permission_error": return JarvisFehler.schluesselFalsch
        case "billing_error": return JarvisFehler.guthabenLeer
        default: return JarvisFehler.server(200, text)
        }
    }
}

final class Zaehler: @unchecked Sendable {
    private let sperre = NSLock()
    private var n = 0
    func erhoehen() { sperre.lock(); n += 1; sperre.unlock() }
    var wert: Int { sperre.lock(); defer { sperre.unlock() }; return n }
}

/// Setzt die Ereignisse eines Claude-Stroms wieder zu vollständigen Blöcken zusammen.
struct ClaudeBau {
    struct Stromfehler: Error { var art: String; var text: String }

    private var bloecke: [Int: [String: JSONWert]] = [:]
    private var eingaben: [Int: String] = [:]
    private var stop: String?
    private var eingabeTokens = 0
    private var ausgabeTokens = 0
    private var modell = ""
    private(set) var beendet = false

    /// Rückgabe: neuer Text für den Nutzer.
    mutating func verarbeite(_ e: JSONWert) throws -> String? {
        switch e["type"]?.alsText {
        case "message_start":
            modell = e["message"]?["model"]?.alsText ?? ""
            zaehle(e["message"]?["usage"])
        case "content_block_start":
            guard let i = e["index"]?.alsGanz, let b = e["content_block"]?.alsObjekt else { return nil }
            bloecke[i] = b
            if b["type"]?.alsText == "text", let t = b["text"]?.alsText, !t.isEmpty { return t }
        case "content_block_delta":
            guard let i = e["index"]?.alsGanz, let d = e["delta"], bloecke[i] != nil else { return nil }
            switch d["type"]?.alsText {
            case "text_delta":
                let t = d["text"]?.alsText ?? ""
                anhaengen(i, "text", t)
                return t.isEmpty ? nil : t
            case "thinking_delta": anhaengen(i, "thinking", d["thinking"]?.alsText ?? "")
            case "signature_delta": anhaengen(i, "signature", d["signature"]?.alsText ?? "")
            case "input_json_delta": eingaben[i, default: ""] += d["partial_json"]?.alsText ?? ""
            case "citations_delta":
                var l = bloecke[i]?["citations"]?.alsListe ?? []
                if let c = d["citation"] { l.append(c) }
                bloecke[i]?["citations"] = .liste(l)
            default: break
            }
        case "content_block_stop":
            guard let i = e["index"]?.alsGanz, let roh = eingaben[i], !roh.isEmpty else { return nil }
            // Streng lesen: kaputtes JSON wird als solches vermerkt und nie ausgeführt (siehe Gespraech).
            if let w = try? JSONWert.lesen(roh), w.alsObjekt != nil { bloecke[i]?["input"] = w }
            else { bloecke[i]?["input"] = ["INVALID_JSON": .text(roh)] }
        case "message_delta":
            stop = e["delta"]?["stop_reason"]?.alsText ?? stop
            zaehle(e["usage"])
        case "message_stop": beendet = true
        case "error":
            throw Stromfehler(art: e["error"]?["type"]?.alsText ?? "", text: e["error"]?["message"]?.alsText ?? "")
        default: break
        }
        return nil
    }

    func fertig() throws -> GehirnAntwort {
        // Ohne Stoppgrund ist die Leitung mittendrin abgerissen: nichts davon in den Verlauf übernehmen.
        guard let stop else { throw JarvisFehler.unlesbar }
        let alle = bloecke.sorted { $0.key < $1.key }.map { JSONWert.objekt($0.value) }
        return GehirnAntwort(bloecke: Self.fuerVerlauf(alle), stop: StopGrund(claude: stop),
                             eingabeTokens: eingabeTokens, ausgabeTokens: ausgabeTokens, modell: modell)
    }

    private mutating func anhaengen(_ i: Int, _ feld: String, _ t: String) {
        let bisher = bloecke[i]?[feld]?.alsText ?? ""
        bloecke[i]?[feld] = .text(bisher + t)
    }

    private mutating func zaehle(_ u: JSONWert?) {
        guard let u else { return }
        let ein = ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"].compactMap { u[$0]?.alsGanz }
        if !ein.isEmpty { eingabeTokens = max(eingabeTokens, ein.reduce(0, +)) }
        if let aus = u["output_tokens"]?.alsGanz { ausgabeTokens = aus }
    }

    /// Hat mittendrin ein Ersatzmodell übernommen, dürfen Denkblöcke und offene Werkzeugaufrufe des ersten Modells nicht zurück.
    static func fuerVerlauf(_ bloecke: [JSONWert]) -> [JSONWert] {
        guard let grenze = bloecke.lastIndex(where: { $0["type"]?.alsText == "fallback" }) else { return bloecke }
        let ergebnisse = Set(bloecke.compactMap { $0["tool_use_id"]?.alsText })
        return bloecke.enumerated().filter { i, b in
            guard i < grenze else { return true }
            switch b["type"]?.alsText ?? "" {
            case "text", "fallback": return true
            case "server_tool_use": return ergebnisse.contains(b["id"]?.alsText ?? "")
            case let t where t.hasSuffix("_tool_result"): return true
            default: return false
            }
        }.map(\.element)
    }
}

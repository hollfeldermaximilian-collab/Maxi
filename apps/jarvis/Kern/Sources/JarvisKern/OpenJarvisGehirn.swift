import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Das eigene OpenJarvis (Stanford) auf dem Rechner zu Hause, über dessen OpenAI-förmige Schnittstelle `/v1/chat/completions`.
/// Das Sprachmodell läuft dort (z. B. mit Ollama), die Werkzeuge laufen auf dem iPhone.
public struct OpenJarvisGehirn: Gehirn {
    public var siehtBilder: Bool { false }
    let adresse: URL
    let schluessel: String
    let modell: String
    let transport: Transport

    public init(adresse: URL, schluessel: String = "", modell: String, transport: Transport = NetzTransport(leerlauf: 180)) {
        self.adresse = adresse
        self.schluessel = schluessel.trimmingCharacters(in: .whitespacesAndNewlines)
        self.modell = modell
        self.transport = transport
    }

    /// Nur https, oder http im eigenen Netz: Der Schlüssel darf nie unverschlüsselt ins Internet.
    public static func pruefeAdresse(_ text: String) -> URL? {
        var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        while t.hasSuffix("/") { t.removeLast() }
        if t.hasSuffix("/v1") { t.removeLast(3) }
        if !t.contains("://") { t = "http://" + t }
        guard let u = URL(string: t), let host = u.host?.lowercased(), !host.isEmpty else { return nil }
        if u.scheme == "https" { return u }
        guard u.scheme == "http" else { return nil }
        let teile = host.split(separator: ".").compactMap { Int($0) }
        let privat = teile.count == 4 && (teile[0] == 10 || teile[0] == 127 || (teile[0] == 192 && teile[1] == 168)
            || (teile[0] == 172 && (16...31).contains(teile[1])) || (teile[0] == 100 && (64...127).contains(teile[1])))
        return privat || host == "localhost" || host.hasSuffix(".local") || !host.contains(".") ? u : nil
    }

    func anfrage(_ pfad: String, _ koerper: JSONWert?) throws -> URLRequest {
        var r = URLRequest(url: adresse.appendingPathComponent(pfad))
        if !schluessel.isEmpty { r.setValue("Bearer \(schluessel)", forHTTPHeaderField: "authorization") }
        if let koerper {
            r.httpMethod = "POST"
            r.setValue("application/json", forHTTPHeaderField: "content-type")
            r.httpBody = try koerper.daten()
        }
        return r
    }

    /// Modelle, die der Server anbietet; prüft zugleich Adresse und Schlüssel.
    public func modelle() async throws -> [String] {
        let a = try await transport.senden(try anfrage("v1/models", nil))
        let text = await a.zeilen.alles(hoechstens: 200_000)
        guard a.status == 200 else { throw Self.fehler(a.status, text) }
        return ((try? JSONWert.lesen(text))?["data"]?.alsListe ?? []).compactMap { $0["id"]?.alsText }
    }

    func koerper(_ a: GehirnAnfrage) -> JSONWert {
        // Viele lokale Modelle vertragen nur einen Systemtext, ganz vorn. Die jüngste Lage kommt deshalb dorthin.
        let lage = a.verlauf.last { $0.rolle == .system }?.text ?? ""
        var n: [JSONWert] = [["role": "system", "content": .text(lage.isEmpty ? a.system : a.system + "\n\n" + lage)]]
        for m in a.verlauf where m.rolle != .system {
            if m.rolle == .assistant {
                var o: [String: JSONWert] = ["role": "assistant", "content": .text(m.text)]
                let rufe: [JSONWert] = m.bloecke.filter { $0["type"]?.alsText == "tool_use" }.map {
                    ["id": $0["id"] ?? "", "type": "function",
                     "function": ["name": $0["name"] ?? "", "arguments": .text(($0["input"] ?? [:]).alsJSONText())]]
                }
                if !rufe.isEmpty { o["tool_calls"] = .liste(rufe) }
                n.append(.objekt(o))
            } else {
                for b in m.bloecke where b["type"]?.alsText == "tool_result" {
                    n.append(["role": "tool", "tool_call_id": b["tool_use_id"] ?? "", "content": .text(Self.klartext(b["content"]))])
                }
                if !m.text.isEmpty { n.append(["role": "user", "content": .text(m.text)]) }
            }
        }
        var k: [String: JSONWert] = ["model": .text(modell), "messages": .liste(n), "stream": true, "max_tokens": 2000]
        if !a.werkzeuge.isEmpty {
            k["tools"] = .liste(a.werkzeuge.map {
                ["type": "function", "function": ["name": .text($0.name), "description": .text($0.beschreibung), "parameters": $0.schema]]
            })
        }
        return .objekt(k)
    }

    private static func klartext(_ w: JSONWert?) -> String {
        if let t = w?.alsText { return t }
        return (w?.alsListe ?? []).compactMap { $0["text"]?.alsText }.joined(separator: "\n")
    }

    public func antworte(_ a: GehirnAnfrage, beiText: @escaping @Sendable (String) -> Void) async throws -> GehirnAntwort {
        let antwort = try await transport.senden(try anfrage("v1/chat/completions", koerper(a)))
        guard antwort.status == 200 else { throw Self.fehler(antwort.status, await antwort.zeilen.alles()) }
        var text = "", ende: String?, ein = 0, aus = 0
        var rufe: [Int: (id: String, name: String, argumente: String)] = [:]
        for try await zeile in antwort.zeilen {
            guard let nutz = sseNutzlast(zeile) else { continue }
            if nutz == "[DONE]" { ende = ende ?? "stop"; break }
            guard let e = try? JSONWert.lesen(nutz) else { throw JarvisFehler.unlesbar }
            if let f = e["error"], f != .null {
                throw JarvisFehler.server(200, f["message"]?.alsText ?? f.alsText ?? "")
            }
            if let u = e["usage"] { ein = u["prompt_tokens"]?.alsGanz ?? ein; aus = u["completion_tokens"]?.alsGanz ?? aus }
            guard let wahl = e["choices"]?.alsListe?.first else { continue }
            if let t = wahl["delta"]?["content"]?.alsText, !t.isEmpty {
                // OpenJarvis reicht interne Fehler als gewöhnlichen Antworttext durch. Vorlesen wäre peinlich.
                for tarnung in ["\n\nError during generation: ", "Sorry, an error occurred: "] where t.hasPrefix(tarnung) && wahl["finish_reason"]?.alsText != nil {
                    throw JarvisFehler.nichtVerfuegbar("OpenJarvis kam nicht zurecht: \(t.dropFirst(tarnung.count).prefix(200))")
                }
                text += t
                beiText(t)
            }
            for r in wahl["delta"]?["tool_calls"]?.alsListe ?? [] {
                let i = r["index"]?.alsGanz ?? 0
                var v = rufe[i] ?? ("", "", "")
                if let id = r["id"]?.alsText, !id.isEmpty { v.id = id }
                if let name = r["function"]?["name"]?.alsText, !name.isEmpty { v.name = name }
                v.argumente += r["function"]?["arguments"]?.alsText ?? ""
                rufe[i] = v
            }
            if let g = wahl["finish_reason"]?.alsText { ende = g }
        }
        try Task.checkCancellation()
        guard let ende else { throw JarvisFehler.unlesbar }
        var bloecke: [JSONWert] = text.isEmpty ? [] : [["type": "text", "text": .text(text)]]
        for (i, r) in rufe.sorted(by: { $0.key < $1.key }) where !r.name.isEmpty {
            let eingabe = r.argumente.isEmpty ? JSONWert.objekt([:]) : (try? JSONWert.lesen(r.argumente))
            bloecke.append(["type": "tool_use", "id": .text(r.id.isEmpty ? "ruf_\(i)" : r.id), "name": .text(r.name),
                            "input": eingabe?.alsObjekt != nil ? eingabe! : ["INVALID_JSON": .text(r.argumente)]])
        }
        let stop: StopGrund = ende == "length" ? .laenge : rufe.isEmpty ? .fertig : .werkzeug
        return GehirnAntwort(bloecke: bloecke, stop: stop, eingabeTokens: ein, ausgabeTokens: aus, modell: modell)
    }

    private static func fehler(_ status: Int, _ text: String) -> JarvisFehler {
        switch status {
        case 401, 403: return .nichtVerfuegbar("Ihr OpenJarvis verlangt einen gültigen Schlüssel. Bitte prüfen Sie ihn in den Einstellungen unter „Gehirn“.")
        case 429: return .zuVieleAnfragen
        default:
            let j = try? JSONWert.lesen(text)
            return .server(status, j?["detail"]?.alsText ?? j?["error"]?["message"]?.alsText ?? String(text.prefix(200)))
        }
    }
}

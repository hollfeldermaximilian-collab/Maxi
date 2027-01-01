import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Verstand über den eigenen API-Schlüssel des Nutzers. Der Schlüssel bleibt hier und kommt nie in die Seite.
public final class Schluesselquelle: Verstandsquelle, @unchecked Sendable {
    public static let modelle = ["claude-opus-5-6", "claude-sonnet-5-6"]
    public let art = "schluessel"
    public let seiteFuehrt = true

    private let schluessel: @Sendable () -> String?
    private let transport: Transport
    private let adresse: URL
    private let warte: @Sendable (Double) async throws -> Void
    private let sperre = NSLock()
    private var laeufe: [String: Task<Void, Never>] = [:]
    private var modell = 0
    private var benutzt = ""
    private var geprueft: (schluessel: String, fehler: Lauffehler?)?

    public init(transport: Transport = NetzTransport(), adresse: URL = URL(string: "https://api.anthropic.com")!,
                warte: @escaping @Sendable (Double) async throws -> Void = { try await Task.sleep(nanoseconds: UInt64($0 * 1e9)) },
                schluessel: @escaping @Sendable () -> String?) {
        self.transport = transport
        self.adresse = adresse
        self.warte = warte
        self.schluessel = schluessel
    }
    private func mit<T>(_ f: () -> T) -> T { sperre.lock(); defer { sperre.unlock() }; return f() }

    public func stand() async -> Verstandsstand {
        let name = Modellname.lesbar(mit { benutzt.isEmpty ? Self.modelle[modell] : benutzt })
        guard let k = schluessel(), !k.isEmpty else { return .init(art: "", name: "", bereit: false, hinweis: "") }
        if let g = mit({ geprueft }), g.schluessel == k, let f = g.fehler { return .init(art: art, name: name, bereit: false, hinweis: f.satz) }
        return .init(art: art, name: name, bereit: true)
    }

    /// Fragt den Dienst einmal, ob er den Schlüssel annimmt. Kostet nichts und hält die Verbindung warm.
    public func pruefe(_ k: String) async throws {
        let a: Zeilenantwort
        do { a = try await transport.senden(anfrage("/v1/models?limit=1", k, nil)) } catch { throw LeoFehler.aus(error) }
        let text = await a.zeilen.alles()
        guard a.status != 200 else { mit { geprueft = (k, nil) }; return }
        let f = Self.fehler(a.status, text)
        if a.status == 401 || a.status == 403 { mit { geprueft = (k, f) } }
        throw LeoFehler.nichtErlaubt(f.satz)
    }

    public func vorwaermen(_ anfrage: Wert) {
        guard let k = schluessel(), !k.isEmpty else { return }
        Task { try? await pruefe(k) }
    }

    private func anfrage(_ pfad: String, _ k: String, _ koerper: Data?) -> URLRequest {
        var r = URLRequest(url: URL(string: pfad, relativeTo: adresse)!)
        r.setValue(k, forHTTPHeaderField: "x-api-key")
        r.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
        if let koerper {
            r.httpMethod = "POST"
            r.httpBody = koerper
            r.setValue("application/json", forHTTPHeaderField: "content-type")
            r.setValue("server-side-fallback-2026-07-01,thinking-display-updates-2026-08-18", forHTTPHeaderField: "anthropic-beta")
        }
        return r
    }

    /// Die eigenen Stücke von OpenAI kennt Claude nicht.
    static func ohneFremdes(_ m: Wert) -> Wert {
        guard case .liste(let l) = m["content"], l.contains(where: { $0["type"].alsText == "openai" }) else { return m }
        var n = m
        n["content"] = .liste(l.filter { $0["type"].alsText != "openai" })
        return n
    }

    /// Nur bekannte Felder gehen hinaus. Modell, Denkweise und Strom bestimmt die App, nicht die Seite.
    static func koerper(_ a: Wert, modell: String) -> Wert {
        var k: [String: Wert] = [
            "model": .text(modell), "stream": true, "fallbacks": "default",
            "max_tokens": .zahl(min(64_000, max(1_024, a["max_tokens"].alsZahl ?? 16_000))),
            "thinking": ["type": "adaptive", "display": "updates"],
            "messages": .liste(a["messages"].elemente.map(ohneFremdes))
        ]
        let effort = a["effort"].alsText ?? "low"
        k["output_config"] = ["effort": .text(["low", "medium", "high"].contains(effort) ? effort : "low")]
        // Erst das Beständige mit Marke, dann das Veränderliche: So bleibt der teure Teil im Zwischenspeicher.
        var system: [Wert] = []
        if let t = a["stabil"].wort { system.append(["type": "text", "text": .text(t), "cache_control": ["type": "ephemeral", "ttl": "1h"]]) }
        if let t = a["wechselnd"].wort { system.append(["type": "text", "text": .text(t)]) }
        if !system.isEmpty { k["system"] = .liste(system) }
        var werkzeuge = a["tools"].elemente.map { w -> Wert in
            ["name": w["name"], "description": w["description"], "input_schema": w["input_schema"].istObjekt ? w["input_schema"] : ["type": "object", "properties": [:]],
             "eager_input_streaming": true]
        }
        if a["websuche"].alsJa == true {
            werkzeuge.append(["type": "web_search_20260318", "name": "web_search", "max_uses": 5, "allowed_callers": ["direct"],
                              "user_location": ["type": "approximate", "country": "DE", "timezone": "Europe/Berlin"]])
        }
        if !werkzeuge.isEmpty { k["tools"] = .liste(werkzeuge) }
        if let c = a["container"].wort { k["container"] = .text(c) }
        return .objekt(k)
    }

    public func beginne(_ lauf: String, _ anfrage: Wert, _ melde: @escaping @Sendable (Laufereignis) -> Void) {
        let t = Task { [weak self] in
            guard let self else { return }
            do { try await self.lauf(anfrage, melde); melde(.ende(nil)) } catch { melde(.ende(.aus(error))) }
            self.mit { _ = self.laeufe.removeValue(forKey: lauf) }
        }
        mit { laeufe[lauf] = t }
    }
    public func halt(_ lauf: String) { mit { laeufe[lauf] }?.cancel() }

    private func lauf(_ a: Wert, _ melde: @Sendable (Laufereignis) -> Void) async throws {
        guard let k = schluessel(), !k.isEmpty else { throw Lauffehler("", "Es ist kein API-Schlüssel hinterlegt.") }
        var versuch = 0
        while true {
            let nr = mit { modell }
            let antwort: Zeilenantwort
            do { antwort = try await transport.senden(self.anfrage("/v1/messages", k, Self.koerper(a, modell: Self.modelle[nr]).daten(geordnet: true))) } catch {
                // Eine eingeschlafene Verbindung reißt beim ersten Satz: einmal sofort neu.
                if versuch == 0, !(error is CancellationError) { versuch += 1; continue }
                throw error
            }
            guard antwort.status == 200 else {
                let f = Self.fehler(antwort.status, await antwort.zeilen.alles())
                if antwort.status == 401 { mit { geprueft = (k, f) } }
                if antwort.status == 404, nr + 1 < Self.modelle.count { mit { modell = nr + 1 }; continue }
                let pause = antwort.kopf["retry-after"].flatMap(Double.init) ?? 0.8
                if versuch == 0, [429, 500, 502, 503, 504, 529].contains(antwort.status), pause <= 5 { versuch += 1; try await warte(pause); continue }
                throw f
            }
            var fertig = false
            for try await z in antwort.zeilen {
                guard let n = Zeilen.nutzlast(z), let w = try? Wert(json: n) else { continue }
                switch w["type"].alsText {
                case "ping": continue
                case "error": throw Self.fehler(0, n)
                case "message_start":
                    let m = w["message"]["model"].alsText ?? ""
                    mit { if !m.isEmpty { benutzt = m }; geprueft = (k, nil) }
                case "message_stop": fertig = true
                default: break
                }
                melde(.strom(w))
            }
            try Task.checkCancellation()
            guard fertig else { throw Lauffehler("netz", "Die Verbindung riss mitten in der Antwort ab.") }
            return
        }
    }

    /// Verzweigt nach Status und Fehlerart, nie nach dem Wortlaut.
    static func fehler(_ status: Int, _ text: String) -> Lauffehler {
        let art = (try? Wert(json: text))?["error"]["type"].alsText ?? ""
        switch (status, art) {
        case (401, _), (_, "authentication_error"): return Lauffehler("", "Der API-Schlüssel wird nicht angenommen. Bitte prüfen Sie ihn in der Einrichtung.")
        case (402, _), (_, "billing_error"): return Lauffehler("", "Das Guthaben des API-Schlüssels ist aufgebraucht. Feste Befehle gehen weiterhin.")
        case (403, _), (_, "permission_error"): return Lauffehler("", "Der API-Schlüssel darf dieses Modell nicht benutzen.")
        case (404, _), (_, "not_found_error"): return Lauffehler("", "Das Modell ist für diesen API-Schlüssel nicht freigeschaltet.")
        case (413, _), (_, "request_too_large"): return Lauffehler("", "Die Anfrage ist zu groß. Bitte ein kleineres Bild oder weniger Text.")
        case (429, _), (_, "rate_limit_error"): return .kontingent
        case (529, _), (_, "overloaded_error"): return Lauffehler("overloaded", "Der Dienst ist gerade überlastet.")
        case (400, _), (_, "invalid_request_error"): return Lauffehler("", "Der Dienst hat die Anfrage abgelehnt. Falls das bleibt: Für dieses Modell muss im Konto die übliche Datenaufbewahrung von 30 Tagen erlaubt sein.")
        default: return Lauffehler("dienst", "Der Dienst antwortet gerade nicht richtig.")
        }
    }
}

public enum Modellname {
    /// Aus der Kennung des Dienstes wird ein sprechbarer Name mit Fassung. Unbekanntes bleibt, wie es ist.
    public static func lesbar(_ id: String) -> String {
        let t = id.split(separator: "-").map(String.init)
        if t.count >= 2, t[0] == "gpt" { return "GPT-\(t[1])" + t.dropFirst(2).filter { Int($0) == nil }.map { " " + $0.prefix(1).uppercased() + $0.dropFirst() }.joined() }
        guard t.count >= 3, t[0] == "claude" else { return id }
        let zahlen = t.dropFirst(2).prefix { $0.count <= 2 && Int($0) != nil }
        return "Claude \(t[1].prefix(1).uppercased())\(t[1].dropFirst())" + (zahlen.isEmpty ? "" : " " + zahlen.joined(separator: "."))
    }
}

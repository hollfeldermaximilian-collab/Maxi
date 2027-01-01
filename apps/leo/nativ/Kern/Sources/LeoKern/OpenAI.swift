import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Was OpenAI am Tag kostet. Gerechnet wird mit dem Verbrauch, den der Dienst selbst meldet, und der Preisliste unten; abgebrochene Antworten sind geschätzt und so gekennzeichnet.
/// In der Datei stehen nur Zahlen und Modellnamen, nie Schlüssel oder Inhalte.
public final class Kostenbuch: @unchecked Sendable {
    /// Dollar je eine Million Tokens: Eingabe, Ausgabe, aus dem Zwischenspeicher gelesen, für zwölf Stunden hineingeschrieben. Stand der Preisliste: Dezember 2026.
    static let preise: [(modell: String, ein: Double, aus: Double, gelesen: Double, geschrieben: Double)] = [
        ("gpt-6.3-astra", 8, 40, 0.40, 20), ("gpt-6.2-sol", 2, 10, 0.10, 5), ("gpt-6.1-terra", 1, 5, 0.05, 2.5), ("gpt-6-luna", 0.10, 0.50, 0.01, 0.25)
    ]
    static let suche = 0.01
    public static let grenzeVorgabe = 5.0, hoechstens = 100.0

    public struct Tag: Equatable, Sendable {
        public var dollar = 0.0, anfragen = 0, ein = 0.0, aus = 0.0, suchen = 0, geschaetzt = false
        var wert: Wert { ["dollar": .zahl(dollar), "anfragen": .zahl(Double(anfragen)), "ein": .zahl(ein), "aus": .zahl(aus), "suchen": .zahl(Double(suchen)), "geschaetzt": .ja(geschaetzt)] }
        init() {}
        init(_ w: Wert) {
            dollar = max(0, w["dollar"].alsZahl ?? 0); anfragen = w["anfragen"].alsGanz ?? 0; ein = w["ein"].alsZahl ?? 0; aus = w["aus"].alsZahl ?? 0
            suchen = w["suchen"].alsGanz ?? 0; geschaetzt = w["geschaetzt"].alsJa ?? false
        }
    }

    private let sperre = NSLock()
    private let datei: URL?
    private let jetzt: @Sendable () -> Date
    private var tage: [String: Tag] = [:]
    private var grenzeWert = Kostenbuch.grenzeVorgabe
    private var modellWahl: [String: String] = [:]
    private var zuletztGelesen: (zahl: Double, zeit: Date)?

    public init(datei: URL?, jetzt: @escaping @Sendable () -> Date = { Date() }) {
        self.datei = datei
        self.jetzt = jetzt
        guard let datei, let d = try? Data(contentsOf: datei), let w = try? Wert(json: d) else { return }
        for (t, v) in w["tage"].felder where t.count == 10 { tage[t] = Tag(v) }
        if let g = w["grenze"].alsZahl { grenzeWert = min(Self.hoechstens, max(0, g)) }
        for a in ["gespraech", "stark"] { if let m = w["modelle"][a].wort, Self.brauchbar(m) { modellWahl[a] = m } }
    }
    private func mit<T>(_ f: () -> T) -> T { sperre.lock(); defer { sperre.unlock() }; return f() }

    private func schluessel(_ d: Date) -> String {
        let k = Calendar(identifier: .gregorian).dateComponents(in: .current, from: d)
        return String(format: "%04d-%02d-%02d", k.year ?? 0, k.month ?? 0, k.day ?? 0)
    }
    static func brauchbar(_ m: String) -> Bool { m.range(of: #"^[a-z0-9][a-z0-9.:_-]{2,60}$"#, options: .regularExpression) != nil }

    public var grenze: Double { mit { grenzeWert } }
    public var heute: Tag { let h = schluessel(jetzt()); return mit { tage[h] ?? Tag() } }
    public var erschoepft: Bool { let h = heute.dollar; return h >= grenze }
    public func modell(_ art: String) -> String? { mit { modellWahl[art] } }

    /// Der teuerste bekannte Preis gilt, wenn ein Modell nicht in der Liste steht: lieber zu hoch gerechnet als zu niedrig.
    static func preis(_ modell: String) -> (ein: Double, aus: Double, gelesen: Double, geschrieben: Double, bekannt: Bool) {
        if let p = preise.first(where: { modell.hasPrefix($0.modell) }) { return (p.ein, p.aus, p.gelesen, p.geschrieben, true) }
        let p = preise[0]
        return (p.ein, p.aus, p.gelesen, p.geschrieben, false)
    }

    /// Bucht den gemeldeten Verbrauch einer Antwort.
    @discardableResult
    public func buche(_ modell: String, _ u: Wert, suchen: Int) -> Double {
        let p = Self.preis(modell), ein = u["input_tokens"].alsZahl ?? 0, aus = u["output_tokens"].alsZahl ?? 0
        let gelesen = min(ein, u["input_tokens_details"]["cached_tokens"].alsZahl ?? 0), neu = min(ein - gelesen, u["input_tokens_details"]["cache_write_tokens"].alsZahl ?? 0)
        // Ab 272 000 Tokens Eingabe kostet alles mehr.
        let lang = ein > 272_000
        let d = ((ein - gelesen - neu) * p.ein + gelesen * p.gelesen + neu * p.geschrieben) * (lang ? 2 : 1) / 1e6 + aus * p.aus * (lang ? 1.5 : 1) / 1e6 + Double(suchen) * Self.suche
        mit { zuletztGelesen = (gelesen + neu, jetzt()) }
        trage(d, ein, aus, suchen, geschaetzt: !p.bekannt)
        return d
    }
    /// Eine abgebrochene Antwort meldet keinen Verbrauch, bezahlt wird sie trotzdem.
    public func schaetze(_ modell: String, bytesEin: Int, zeichenAus: Int, suchen: Int) {
        let p = Self.preis(modell), ein = Double(bytesEin) / 4, aus = Double(zeichenAus) / 3.5 + 40
        let z = mit { zuletztGelesen }, gelesen = z.map { jetzt().timeIntervalSince($0.zeit) < 43_000 ? min(ein, $0.zahl) : 0 } ?? 0
        trage(((ein - gelesen) * p.ein + gelesen * p.gelesen + aus * p.aus) / 1e6 + Double(suchen) * Self.suche, ein, aus, suchen, geschaetzt: true)
    }
    private func trage(_ d: Double, _ ein: Double, _ aus: Double, _ suchen: Int, geschaetzt: Bool) {
        let h = schluessel(jetzt())
        mit {
            var t = tage[h] ?? Tag()
            t.dollar += d; t.anfragen += 1; t.ein += ein; t.aus += aus; t.suchen += suchen; t.geschaetzt = t.geschaetzt || geschaetzt
            tage[h] = t
            if tage.count > 62 { for k in tage.keys.sorted().prefix(tage.count - 62) { tage[k] = nil } }
        }
        sichere()
    }

    /// Nur, was der Nutzer selbst verlangt hat, ändert Grenze oder Modell.
    public func stelle(_ a: Wert) throws {
        if let g = a["grenze"].alsZahl {
            guard g.isFinite, g >= 0, g <= Self.hoechstens else { throw LeoFehler.fehler("Das Tageslimit geht von 0 bis \(Int(Self.hoechstens)) Dollar.") }
            mit { grenzeWert = g }
        }
        for art in ["gespraech", "stark"] where !a[art].istNichts {
            guard let m = a[art].wort else { mit { modellWahl[art] = nil }; continue }
            guard Self.brauchbar(m) else { throw LeoFehler.fehler("Diesen Modellnamen kann ich nicht verwenden.") }
            mit { modellWahl[art] = m }
        }
        sichere()
    }
    private func sichere() {
        guard let datei else { return }
        let w: Wert = mit { ["grenze": .zahl(grenzeWert), "modelle": .objekt(modellWahl.mapValues { .text($0) }), "tage": .objekt(tage.mapValues(\.wert))] }
        try? FileManager.default.createDirectory(at: datei.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? w.daten(geordnet: true).write(to: datei, options: .atomic)
    }
    public var wert: Wert {
        let h = heute, monat = schluessel(jetzt()).prefix(7), m = mit { tage.filter { $0.key.hasPrefix(monat) }.values.reduce(0) { $0 + $1.dollar } }
        return ["heute": h.wert, "monat": .zahl(m), "grenze": .zahl(grenze)]
    }
}

/// Verstand über OpenAI, mit dem Schlüssel des Nutzers und der Responses API. Die Seite merkt davon nichts: Anfrage und Strom werden hier in die Form übersetzt,
/// die auch Claude spricht. Der Schlüssel bleibt hier und kommt nie in die Seite, in Fehlertexte oder ins Protokoll.
public final class OpenAIQuelle: Verstandsquelle, @unchecked Sendable {
    /// Je Aufgabe das eingestellte Modell zuerst, dann was stattdessen geht, falls der Schlüssel es nicht darf.
    static let folge = ["gespraech": ["gpt-6.1-terra", "gpt-6.2-sol", "gpt-6-luna"], "stark": ["gpt-6.2-sol", "gpt-6.1-terra"]]
    public let art = "openai"
    public let seiteFuehrt = true
    public let buch: Kostenbuch

    private let schluessel: @Sendable () -> String?
    private let transport: Transport
    private let adresse: URL
    private let warte: @Sendable (Double) async throws -> Void
    private let sperre = NSLock()
    private var laeufe: [String: Task<Void, Never>] = [:]
    private var gesperrt: Set<String> = []
    private var schlicht: Set<String> = []
    private var benutzt = ""
    private var geprueft: (schluessel: String, fehler: Lauffehler?)?
    /// Ohne Guthaben lehnt OpenAI jede Frage ab. Zehn Minuten lang fragt Leo deshalb gar nicht erst, sonst wartet jeder Satz auf die Absage.
    private var leerBis = Date.distantPast
    private static let leerpause = 600.0, leersatz = "Das Guthaben bei OpenAI ist aufgebraucht."

    public init(buch: Kostenbuch, transport: Transport = NetzTransport(), adresse: URL = URL(string: "https://api.openai.com")!,
                warte: @escaping @Sendable (Double) async throws -> Void = { try await Task.sleep(nanoseconds: UInt64($0 * 1e9)) },
                schluessel: @escaping @Sendable () -> String?) {
        self.buch = buch
        self.transport = transport
        self.adresse = adresse
        self.warte = warte
        self.schluessel = schluessel
    }
    private func mit<T>(_ f: () -> T) -> T { sperre.lock(); defer { sperre.unlock() }; return f() }

    private func modelle(_ art: String) -> [String] {
        var l = Self.folge[art] ?? []
        if let m = buch.modell(art) { l.removeAll { $0 == m }; l.insert(m, at: 0) }
        return l
    }
    private func modell(_ art: String) -> String { let l = modelle(art); return mit { l.first { !gesperrt.contains($0) } } ?? l[0] }

    public func stand() async -> Verstandsstand {
        guard let k = schluessel(), !k.isEmpty else { return .init(art: "", name: "", bereit: false) }
        let name = Modellname.lesbar(mit { benutzt }.isEmpty ? modell("gespraech") : mit { benutzt })
        if let g = mit({ geprueft }), g.schluessel == k, let f = g.fehler { return .init(art: art, name: name, bereit: false, hinweis: f.satz) }
        if mit({ leerBis }) > Date() { return .init(art: art, name: name, bereit: false, hinweis: Self.leersatz) }
        if buch.erschoepft { return .init(art: art, name: name, bereit: false, hinweis: Self.grenzsatz(buch.grenze)) }
        return .init(art: art, name: name, bereit: true)
    }
    static func grenzsatz(_ g: Double) -> String { "Das Tageslimit für OpenAI ist erreicht, \(Wert.zahl((g * 100).rounded() / 100).json().replacingOccurrences(of: ".", with: ",")) Dollar." }

    /// Ein Schlüssel ohne Ränder und Umbrüche, oder ein Satz, was daran nicht stimmt.
    public static func sauber(_ k: String) throws -> String {
        let t = k.trimmingCharacters(in: .whitespacesAndNewlines)
        guard t.hasPrefix("sk-"), t.count > 20, t.count < 400, t.unicodeScalars.allSatisfy({ $0.isASCII && $0.value > 32 }) else { throw LeoFehler.fehler("Das sieht nicht nach einem Schlüssel von OpenAI aus. Er beginnt mit „sk-“.") }
        return t
    }

    /// Fragt den Dienst einmal nach der Liste der Modelle. Das kostet nichts, prüft den Schlüssel und hält die Verbindung warm.
    public func pruefe(_ k: String) async throws {
        let a: Zeilenantwort
        do { a = try await transport.senden(anfrage("/v1/models", k, nil)) } catch { throw LeoFehler.aus(error) }
        let text = await a.zeilen.alles(hoechstens: 400_000)
        if a.status == 200 {
            let da = Set(((try? Wert(json: text))?["data"].elemente ?? []).compactMap { $0["id"].alsText })
            if !da.isEmpty { mit { gesperrt = Set(Self.folge.values.flatMap { $0 }.filter { !da.contains($0) }) } }
            mit { geprueft = (k, nil) }
            return
        }
        let f = Self.fehler(a.status, text)
        // Ein Schlüssel mit engen Rechten darf die Liste nicht lesen, antworten aber schon.
        if a.status == 403, f.code != "schluessel" { mit { geprueft = (k, nil) }; return }
        if f.code == "schluessel" { mit { geprueft = (k, f) } }
        throw LeoFehler.nichtErlaubt(f.satz)
    }
    public func vergiss() { mit { geprueft = nil; gesperrt = []; benutzt = ""; leerBis = .distantPast } }
    /// Der Nutzer hat aufgeladen: Die nächste Frage geht wieder zu OpenAI.
    public func nochmal() { mit { leerBis = .distantPast } }

    /// Nur die Leitung wird geöffnet; vorab etwas zu rechnen würde Geld kosten.
    public func vorwaermen(_ anfrage: Wert) {
        guard let k = schluessel(), !k.isEmpty, !buch.erschoepft else { return }
        Task { try? await pruefe(k) }
    }

    private func anfrage(_ pfad: String, _ k: String, _ koerper: Data?) -> URLRequest {
        var r = URLRequest(url: URL(string: pfad, relativeTo: adresse)!)
        r.setValue("Bearer \(k)", forHTTPHeaderField: "authorization")
        if let koerper {
            r.httpMethod = "POST"
            r.httpBody = koerper
            r.setValue("application/json", forHTTPHeaderField: "content-type")
        }
        return r
    }

    // MARK: Anfrage übersetzen

    /// Nur bekannte Felder gehen hinaus. Gespeichert wird bei OpenAI nichts (`store: false`).
    /// - Parameter schlicht: ohne Denkstufe, Ausführlichkeit und Zwischenspeicher, für Modelle, die das nicht kennen.
    static func koerper(_ a: Wert, modell: String, schlicht: Bool = false) -> Wert {
        var ein: [Wert] = []
        if let t = a["stabil"].wort {
            var teil: [String: Wert] = ["type": "input_text", "text": .text(t)]
            if !schlicht { teil["prompt_cache_breakpoint"] = ["mode": "explicit", "ttl": "12h"] }
            ein.append(["role": "developer", "content": .liste([.objekt(teil)])])
        }
        let n = a["messages"].elemente, letzte = n.lastIndex { m in m["role"].alsText == "user" && !m["content"].elemente.contains { $0["type"].alsText == "tool_result" } } ?? n.count
        for (i, m) in n.enumerated() {
            // Das Veränderliche steht direkt vor der Frage. So bleibt das Beständige davor im Zwischenspeicher.
            if i == letzte, let t = a["wechselnd"].wort { ein.append(["role": "developer", "content": .text(t)]) }
            ein += beitrag(m)
        }
        var k: [String: Wert] = [
            "model": .text(modell), "stream": true, "store": false, "input": .liste(ein),
            "max_output_tokens": .zahl(min(64_000, max(1_024, a["max_tokens"].alsZahl ?? 16_000))), "include": ["reasoning.encrypted_content"]
        ]
        if !schlicht {
            let w = a["effort"].alsText ?? "low", einzeln = a["einzeln"].alsJa == true || a["eigen"].alsJa == true || a["ausfuehrlich"].alsJa == true
            k["reasoning"] = ["effort": .text(["none", "low", "medium", "high"].contains(w) ? w : "low")]
            k["text"] = ["verbosity": einzeln ? "medium" : "low"]
            k["prompt_cache_options"] = ["mode": "explicit"]
        }
        var werkzeuge = a["tools"].elemente.map { w -> Wert in
            ["type": "function", "name": w["name"], "description": w["description"], "strict": false,
             "parameters": w["input_schema"].istObjekt ? w["input_schema"] : ["type": "object", "properties": [:]]]
        }
        if a["websuche"].alsJa == true {
            werkzeuge.append(["type": "web_search", "user_location": ["type": "approximate", "country": "DE", "timezone": "Europe/Berlin"]])
            k["include"] = ["reasoning.encrypted_content", "web_search_call.action.sources"]
        }
        if !werkzeuge.isEmpty { k["tools"] = .liste(werkzeuge) }
        return .objekt(k)
    }

    /// Ein Beitrag in der Form von Claude wird zu einem oder mehreren Stücken der Responses API.
    static func beitrag(_ m: Wert) -> [Wert] {
        let rolle = m["role"].alsText == "assistant" ? "assistant" : "user"
        guard case .liste(let teile) = m["content"] else { return m["content"].alsText.map { [["role": .text(rolle), "content": .text($0)]] } ?? [] }
        // Was das Modell selbst geschrieben hat, geht unverändert zurück, samt seiner verschlüsselten Gedanken.
        if let eigen = teile.first(where: { $0["type"].alsText == "openai" }) { return eigen["ausgabe"].elemente }
        var l: [Wert] = [], inhalt: [Wert] = []
        func leere() {
            guard !inhalt.isEmpty else { return }
            if rolle == "assistant" { l.append(["role": "assistant", "content": .text(inhalt.compactMap { $0["text"].alsText }.joined())]) } else { l.append(["role": "user", "content": .liste(inhalt)]) }
            inhalt = []
        }
        for t in teile {
            switch t["type"].alsText {
            case "text": if let s = t["text"].alsText, !s.isEmpty { inhalt.append(["type": "input_text", "text": .text(s)]) }
            case "image":
                if let d = t["source"]["data"].alsText { inhalt.append(["type": "input_image", "detail": "auto", "image_url": .text("data:\(t["source"]["media_type"].alsText ?? "image/jpeg");base64,\(d)")]) }
            case "tool_use": leere(); l.append(["type": "function_call", "call_id": t["id"], "name": t["name"], "arguments": .text(t["input"].istObjekt ? t["input"].json(geordnet: true) : "{}")])
            case "tool_result":
                leere()
                let s = t["content"].alsText ?? t["content"].elemente.compactMap { $0["text"].alsText }.joined(separator: "\n")
                l.append(["type": "function_call_output", "call_id": t["tool_use_id"], "output": .text((t["is_error"].alsJa == true ? "Fehler: " : "") + (s.isEmpty ? "Erledigt." : s))])
            default: break
            }
        }
        leere()
        return l
    }

    // MARK: Lauf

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
        guard let k = schluessel(), !k.isEmpty else { throw Lauffehler("schluessel", "Es ist kein Schlüssel von OpenAI hinterlegt.") }
        guard !buch.erschoepft else { throw Lauffehler("budget", Self.grenzsatz(buch.grenze)) }
        let art = a["stufe"].alsText == "stark" ? "stark" : "gespraech"
        var versuch = 0
        while true {
            let m = modell(art), daten = Self.koerper(a, modell: m, schlicht: mit { schlicht.contains(m) }).daten(geordnet: true)
            let antwort: Zeilenantwort
            do { antwort = try await transport.senden(self.anfrage("/v1/responses", k, daten)) } catch {
                // Eine eingeschlafene Verbindung reißt beim ersten Satz: einmal sofort neu.
                if versuch == 0, !(error is CancellationError) { versuch += 1; continue }
                throw error
            }
            guard antwort.status == 200 else {
                let text = await antwort.zeilen.alles(), f = Self.fehler(antwort.status, text)
                if f.code == "schluessel" { mit { geprueft = (k, f) } }
                if f.code == "guthaben" { mit { leerBis = Date().addingTimeInterval(Self.leerpause) } }
                if f.code == "modell", modelle(art).contains(where: { x in x != m && !mit { gesperrt.contains(x) } }) { mit { _ = gesperrt.insert(m) }; continue }
                if antwort.status == 400, Self.kenntNicht(text), !mit({ schlicht.contains(m) }) { mit { _ = schlicht.insert(m) }; continue }
                let pause = antwort.kopf["retry-after"].flatMap(Double.init) ?? 0.8
                if versuch == 0, f.code != "guthaben", [429, 500, 502, 503, 504].contains(antwort.status), pause <= 5 { versuch += 1; try await warte(pause); continue }
                throw f
            }
            var u = Uebersetzer()
            do {
                for try await z in antwort.zeilen {
                    guard let n = Zeilen.nutzlast(z), let w = try? Wert(json: n) else { continue }
                    for e in try u.nimm(w) { melde(.strom(e)) }
                    if !u.modell.isEmpty { mit { benutzt = u.modell; geprueft = (k, nil) } }
                }
                try Task.checkCancellation()
            } catch {
                // OpenAI nimmt die Frage oft erst an und weist sie dann im Strom ab. Dann wurde nichts gerechnet und nichts berechnet.
                let code = (error as? Lauffehler)?.code, name = u.modell.isEmpty ? m : u.modell
                if code == "guthaben" { mit { leerBis = Date().addingTimeInterval(Self.leerpause) } }
                if u.verbrauch.istObjekt { buch.buche(name, u.verbrauch, suchen: u.suchen) }
                else if u.zeichen > 0 || u.suchen > 0 || !Self.abgewiesen.contains(code ?? "") { buch.schaetze(name, bytesEin: daten.count, zeichenAus: u.zeichen, suchen: u.suchen) }
                throw error
            }
            mit { leerBis = .distantPast }
            let modell = u.modell.isEmpty ? m : u.modell
            if u.verbrauch.istObjekt { buch.buche(modell, u.verbrauch, suchen: u.suchen) } else { buch.schaetze(modell, bytesEin: daten.count, zeichenAus: u.zeichen, suchen: u.suchen) }
            guard u.fertig else { throw Lauffehler("netz", "Die Verbindung riss mitten in der Antwort ab.") }
            return
        }
    }

    // MARK: Fehler

    private static let abgewiesen: Set<String> = ["guthaben", "schluessel", "modell", "rate_limited", "invalid_request", "prompt_too_large", "image_rejected"]

    /// Ein Modell, das Denkstufe, Ausführlichkeit oder Zwischenspeicher nicht kennt, bekommt dieselbe Frage ohne diese Angaben.
    static func kenntNicht(_ text: String) -> Bool {
        let f = (try? Wert(json: text))?["error"] ?? .nichts, p = f["param"].alsText ?? ""
        return ["reasoning", "text", "prompt_cache", "include"].contains { p.hasPrefix($0) } || p.contains("prompt_cache_breakpoint") || f["code"].alsText == "unsupported_parameter"
    }
    /// Verzweigt nach Status und Kennung, nie nach dem Wortlaut, und gibt den Wortlaut des Dienstes nicht weiter.
    static func fehler(_ status: Int, _ text: String) -> Lauffehler {
        let w = (try? Wert(json: text)) ?? .nichts, f = w["error"].istObjekt ? w["error"] : w, code = f["code"].alsText ?? "", art = f["type"].alsText ?? ""
        switch code {
        case "insufficient_quota", "credit_balance_exhausted", "billing_hard_limit_reached", "billing_not_active": return .init("guthaben", leersatz)
        case "invalid_api_key", "account_deactivated", "incorrect_api_key_provided": return .init("schluessel", "Der Schlüssel von OpenAI wird nicht angenommen. Bitte tragen Sie ihn neu ein.")
        case "model_not_found": return .init("modell", "Dieses Modell ist für den Schlüssel von OpenAI nicht freigeschaltet.")
        case "context_length_exceeded": return .init("prompt_too_large", "Das ist zu viel Text auf einmal.")
        case "invalid_image", "invalid_image_format", "invalid_base64_image", "image_too_large", "image_too_small", "image_parse_error", "image_content_policy_violation", "unsupported_image_media_type": return .init("image_rejected", "Dieses Bild kann ich nicht lesen.")
        case "content_policy_violation", "bio_policy", "misalignment_policy_violation", "cyber_policy", "moderation_blocked": return .init("refused", "Dabei helfe ich nicht.")
        case "rate_limit_exceeded": return .init("rate_limited", "OpenAI nimmt gerade keine weiteren Fragen an.")
        case "unsupported_country_region_territory": return .init("dienst", "OpenAI ist von hier aus nicht erreichbar.")
        default: break
        }
        switch (status, art) {
        case (_, "insufficient_quota"), (402, _): return .init("guthaben", leersatz)
        case (401, _): return .init("schluessel", "Der Schlüssel von OpenAI wird nicht angenommen. Bitte tragen Sie ihn neu ein.")
        case (403, _): return .init("dienst", "Der Schlüssel von OpenAI darf das nicht.")
        case (404, _): return .init("modell", "Dieses Modell ist für den Schlüssel von OpenAI nicht freigeschaltet.")
        case (413, _): return .init("prompt_too_large", "Die Anfrage ist zu groß. Bitte ein kleineres Bild oder weniger Text.")
        case (429, _): return .init("rate_limited", "OpenAI nimmt gerade keine weiteren Fragen an.")
        case (400, _), (422, _): return .init("invalid_request", "OpenAI hat die Anfrage abgelehnt.")
        default: return .init("dienst", "OpenAI antwortet gerade nicht richtig.")
        }
    }
}

/// Übersetzt den Strom der Responses API in die Ereignisse, die die Seite von Claude kennt.
struct Uebersetzer {
    private struct Stueck { let nr: Int, art: String; var kam = false }
    private var naechste = 0
    private var offen: [Int: Stueck] = [:]
    private var ausgabe: [Int: Wert] = [:]
    private var zwischen = "", hatText = false, hatWerkzeug = false
    private(set) var modell = "", fertig = false, verbrauch: Wert = .nichts, suchen = 0, zeichen = 0

    private mutating func neu(_ i: Int, _ art: String, _ block: Wert) -> Wert {
        offen[i] = Stueck(nr: naechste, art: art)
        naechste += 1
        return ["type": "content_block_start", "index": .zahl(Double(offen[i]!.nr)), "content_block": block]
    }
    private func stueck(_ nr: Int, _ d: Wert) -> Wert { ["type": "content_block_delta", "index": .zahl(Double(nr)), "delta": d] }
    private func zu(_ nr: Int) -> Wert { ["type": "content_block_stop", "index": .zahl(Double(nr))] }

    private mutating func schreibe(_ i: Int, _ t: String) -> [Wert] {
        guard !t.isEmpty else { return [] }
        var l: [Wert] = []
        if offen[i] == nil { l.append(neu(i, "text", ["type": "text", "text": ""])) }
        offen[i]!.kam = true
        zeichen += t.count
        if offen[i]!.art == "zwischen" { zwischen += t; l.append(stueck(offen[i]!.nr, ["type": "thinking_delta", "thinking": .text(t)])) } else { hatText = true; l.append(stueck(offen[i]!.nr, ["type": "text_delta", "text": .text(t)])) }
        return l
    }

    mutating func nimm(_ w: Wert) throws -> [Wert] {
        let i = w["output_index"].alsGanz ?? 0, item = w["item"]
        switch w["type"].alsText {
        case "response.created":
            modell = w["response"]["model"].alsText ?? ""
            return [["type": "message_start", "message": ["model": .text(modell), "content": []]]]
        case "response.output_item.added":
            switch item["type"].alsText {
            // Zwischenrufe („Ich sehe kurz nach“) sind nicht die Antwort und werden nicht vorgelesen.
            case "message": return [item["phase"].alsText == "commentary" ? neu(i, "zwischen", ["type": "thinking", "thinking": ""]) : neu(i, "text", ["type": "text", "text": ""])]
            case "function_call": hatWerkzeug = true; return [neu(i, "werkzeug", ["type": "tool_use", "id": item["call_id"], "name": item["name"], "input": [:]])]
            case "web_search_call": return [neu(i, "suche", ["type": "server_tool_use", "id": item["id"], "name": "web_search", "input": [:]])]
            default: return []
            }
        case "response.output_text.delta", "response.refusal.delta": return schreibe(i, w["delta"].alsText ?? "")
        case "response.output_text.annotation.added":
            let a = w["annotation"]
            guard a["type"].alsText == "url_citation", let s = offen[i] else { return [] }
            return [stueck(s.nr, ["type": "citations_delta", "citation": ["type": "web_search_result_location", "url": a["url"], "title": a["title"]]])]
        case "response.function_call_arguments.delta":
            guard let s = offen[i], let t = w["delta"].alsText, !t.isEmpty else { return [] }
            offen[i]!.kam = true
            zeichen += t.count
            return [stueck(s.nr, ["type": "input_json_delta", "partial_json": .text(t)])]
        case "response.output_item.done":
            ausgabe[i] = item
            var l: [Wert] = []
            switch item["type"].alsText {
            case "message" where offen[i]?.kam != true: l += schreibe(i, item["content"].elemente.compactMap { $0["text"].alsText ?? $0["refusal"].alsText }.joined())
            case "function_call" where offen[i]?.kam != true: if let s = offen[i] { l.append(stueck(s.nr, ["type": "input_json_delta", "partial_json": .text(item["arguments"].wort ?? "{}")])) }
            case "web_search_call":
                let a = item["action"]
                if a["type"].alsText == "search" || a.istNichts { suchen += 1 }
                if let s = offen[i], let q = a["query"].wort ?? a["queries"][0].wort { l.append(stueck(s.nr, ["type": "input_json_delta", "partial_json": .text(Wert.objekt(["query": .text(q)]).json())])) }
            default: break
            }
            if let s = offen[i] { l.append(zu(s.nr)); offen[i] = nil }
            let q = item["action"]["sources"].elemente.filter { $0["url"].wort != nil }.map { Wert.objekt(["url": $0["url"], "title": .text($0["title"].wort ?? $0["url"].alsText ?? "")]) }
            if item["type"].alsText == "web_search_call", !q.isEmpty { l.append(["type": "ion_quellen", "quellen": .liste(Array(q.prefix(12)))]) }
            return l
        case "response.completed", "response.incomplete":
            let r = w["response"]
            verbrauch = r["usage"]
            if let m = r["model"].wort { modell = m }
            var l: [Wert] = []
            // Nur ein Zwischenruf und sonst nichts: Dann war er die Antwort.
            if !hatText, !hatWerkzeug, !zwischen.isEmpty { l += schreibe(1_000, zwischen); l.append(zu(offen[1_000]!.nr)) }
            if hatWerkzeug {
                // Die eigenen Stücke des Modells reisen mit den Ergebnissen zurück, sonst verliert es den Faden.
                let teile = ausgabe.isEmpty ? r["output"].elemente : ausgabe.keys.sorted().compactMap { ausgabe[$0] }
                l.append(neu(1_001, "eigen", ["type": "openai", "ausgabe": .liste(teile)]))
                l.append(zu(offen[1_001]!.nr))
            }
            let grund = r["incomplete_details"]["reason"].alsText
            let stopp = grund == "max_output_tokens" ? "max_tokens" : grund == "content_filter" ? "refusal" : hatWerkzeug ? "tool_use" : "end_turn"
            fertig = true
            return l + [["type": "message_delta", "delta": ["stop_reason": .text(stopp)]], ["type": "message_stop"]]
        case "response.failed":
            verbrauch = w["response"]["usage"]
            throw OpenAIQuelle.fehler(0, Wert.objekt(["error": w["response"]["error"]]).json())
        case "error": throw OpenAIQuelle.fehler(0, w.json())
        default: return []
        }
    }
}

import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Wetter von Open-Meteo: kostenlos und ohne Schlüssel. Der Standort geht auf rund einen Kilometer gerundet hinaus.
public struct Wetter: Sendable {
    let transport: Transport
    public init(transport: Transport = NetzTransport(leerlauf: 12)) { self.transport = transport }

    public struct Ort: Equatable, Sendable {
        public var name: String, breite: Double, laenge: Double
        /// Bundesland oder Land, nur gesetzt, wenn es mehrere Orte dieses Namens gibt.
        public var region: String?
        public init(name: String, breite: Double, laenge: Double, region: String? = nil) { self.name = name; self.breite = breite; self.laenge = laenge; self.region = region }
    }

    private func hole(_ host: String, _ pfad: String, _ felder: [String: String]) async throws -> Wert {
        var c = URLComponents()
        c.scheme = "https"; c.host = host; c.path = pfad
        c.queryItems = felder.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        let a = try await transport.senden(URLRequest(url: c.url!))
        let text = await a.zeilen.alles(hoechstens: 200_000)
        guard a.status == 200, let j = try? Wert(json: text) else { throw IonFehler.nichtDa("Der Wetterdienst antwortet gerade nicht.") }
        return j
    }

    /// Jeder Ort der Welt, auch mit Zusatz: „Kaltenbach im Zillertal“, „Paris in Texas“, „Frankfurt am Main“.
    public func suche(_ name: String) async throws -> Ort {
        var liste = try await finde(name), zusatz = ""
        if liste.isEmpty, let r = name.range(of: #" (?:in|im|am|an|auf|bei|ob|unter) (?:(?:der|den|dem) )?"#, options: [.regularExpression, .caseInsensitive]) {
            liste = try await finde(String(name[..<r.lowerBound])); zusatz = String(name[r.upperBound...])
        }
        guard let (o, region) = Self.waehle(liste, zusatz: zusatz), let b = o["latitude"].alsZahl, let l = o["longitude"].alsZahl else { throw IonFehler.nichtDa("Den Ort \(name) kenne ich nicht.") }
        return Ort(name: o["name"].wort ?? name, breite: b, laenge: l, region: region)
    }
    private func finde(_ name: String) async throws -> [Wert] {
        try await hole("geocoding-api.open-meteo.com", "/v1/search", ["name": name, "count": "10", "language": "de", "format": "json"])["results"].elemente
    }
    /// Gleichnamige Orte: Der Zusatz entscheidet, dann die Großstadt, dann der Ort im deutschsprachigen Raum, und der nennt seine Gegend. Wie `offenOrt` in 08-uhren.js.
    static func waehle(_ l: [Wert], zusatz: String = "") -> (Wert, String?)? {
        guard let erster = l.first else { return nil }
        let z = zusatz.split(separator: " ").last.map { $0.lowercased() } ?? ""
        if !z.isEmpty, let o = l.first(where: { o in ["country", "admin1", "admin2", "admin3", "admin4"].contains { o[$0].alsText?.lowercased().contains(z) == true } }) { return (o, nil) }
        let gleich = l.filter { $0["name"].alsText?.lowercased() == erster["name"].alsText?.lowercased() }
        if (erster["population"].alsZahl ?? 0) > 100_000 || gleich.count < 2 { return (erster, nil) }
        let nah = { (o: Wert) in ["DE", "AT", "CH"].contains(o["country_code"].alsText ?? "") }, o = gleich.first(where: nah) ?? erster
        return (o, o[nah(o) ? "admin1" : "country"].wort)
    }

    public func bericht(_ ort: Ort) async throws -> Wert {
        let j = try await hole("api.open-meteo.com", "/v1/forecast", [
            "latitude": String(format: "%.2f", ort.breite), "longitude": String(format: "%.2f", ort.laenge),
            "current": "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
            "timezone": "auto", "forecast_days": "7"
        ])
        return Self.wert(j, ort: ort)
    }

    /// `{ort, region?, breite, laenge, stand, jetzt:{grad,gefuehlt,lage,wind}, tage:[{tag,min,max,lage,regen}]}`. Was der Dienst nicht nennt, fehlt.
    /// Breite und Länge nur auf rund einen Kilometer genau, wie sie auch hinausgehen.
    static func wert(_ j: Wert, ort: Ort) -> Wert {
        func rund(_ w: Wert) -> Wert { w.alsZahl.map { .zahl($0.rounded()) } ?? .nichts }
        func grob(_ x: Double) -> Wert { .zahl((x * 100).rounded() / 100) }
        let a = j["current"], d = j["daily"]
        let tage = d["time"].elemente.enumerated().map { i, t in
            Wert.aus(["tag": t, "min": rund(d["temperature_2m_min"][i]), "max": rund(d["temperature_2m_max"][i]),
                      "lage": lage(d["weather_code"][i].alsGanz), "regen": rund(d["precipitation_probability_max"][i])])
        }
        var stand: Wert = .nichts
        if let t = a["time"].alsText { stand = .text(t + ":00" + versatz(j["utc_offset_seconds"].alsGanz ?? 0)) }
        return .aus(["ort": .text(ort.name), "region": ort.region.map { .text($0) } ?? .nichts, "breite": grob(ort.breite), "laenge": grob(ort.laenge), "stand": stand,
                     "jetzt": .aus(["grad": rund(a["temperature_2m"]), "gefuehlt": rund(a["apparent_temperature"]), "lage": lage(a["weather_code"].alsGanz), "wind": rund(a["wind_speed_10m"])]),
                     "tage": .liste(tage)])
    }
    private static func versatz(_ s: Int) -> String { String(format: "%@%02d:%02d", s < 0 ? "-" : "+", abs(s) / 3600, abs(s) % 3600 / 60) }

    static func lage(_ code: Int?) -> Wert {
        switch code {
        case 0: return "klar"
        case 1: return "überwiegend klar"
        case 2: return "teils bewölkt"
        case 3: return "bedeckt"
        case 45, 48: return "Nebel"
        case 51, 53, 55: return "Nieselregen"
        case 56, 57, 66, 67: return "gefrierender Regen, Glättegefahr"
        case 61: return "leichter Regen"
        case 63: return "Regen"
        case 65: return "starker Regen"
        case 71: return "leichter Schneefall"
        case 73: return "Schneefall"
        case 75: return "starker Schneefall"
        case 77: return "Schneegriesel"
        case 80, 81: return "Regenschauer"
        case 82: return "heftige Regenschauer"
        case 85, 86: return "Schneeschauer"
        case 95: return "Gewitter"
        case 96, 99: return "Gewitter mit Hagel"
        default: return .nichts
        }
    }
}

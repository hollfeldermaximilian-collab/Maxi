import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Wetter von Open-Meteo: kostenlos und ohne Schlüssel. Der Standort geht auf rund einen Kilometer gerundet hinaus.
public struct Wetter: Sendable {
    let transport: Transport
    public init(transport: Transport = NetzTransport(leerlauf: 15)) { self.transport = transport }

    public struct Ort: Equatable, Sendable {
        public var name: String, breite: Double, laenge: Double
        public init(name: String, breite: Double, laenge: Double) { self.name = name; self.breite = breite; self.laenge = laenge }
    }

    private func hole(_ host: String, _ pfad: String, _ felder: [String: String]) async throws -> JSONWert {
        var c = URLComponents()
        c.scheme = "https"; c.host = host; c.path = pfad
        c.queryItems = felder.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        let a = try await transport.senden(URLRequest(url: c.url!))
        let text = await a.zeilen.alles(hoechstens: 100_000)
        guard a.status == 200, let j = try? JSONWert.lesen(text) else { throw JarvisFehler.server(a.status, "Wetterdienst") }
        return j
    }

    public func suche(_ name: String) async throws -> Ort? {
        let j = try await hole("geocoding-api.open-meteo.com", "/v1/search", ["name": name, "count": "1", "language": "de", "format": "json"])
        guard let o = j["results"]?.alsListe?.first, let b = o["latitude"]?.alsZahl, let l = o["longitude"]?.alsZahl else { return nil }
        let land = o["country"]?.alsText.map { ", \($0)" } ?? ""
        return Ort(name: (o["name"]?.alsText ?? name) + land, breite: b, laenge: l)
    }

    public func bericht(_ ort: Ort) async throws -> String {
        let j = try await hole("api.open-meteo.com", "/v1/forecast", [
            "latitude": String(format: "%.2f", ort.breite), "longitude": String(format: "%.2f", ort.laenge),
            "current": "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,sunrise,sunset",
            "timezone": "auto", "forecast_days": "3"
        ])
        return Self.bericht(j, ort: ort.name)
    }

    static func bericht(_ j: JSONWert, ort: String) -> String {
        func z(_ w: JSONWert?, _ einheit: String, _ stellen: Int = 0) -> String { w?.alsZahl.map { Gesundheitswerte.zahl($0, stellen) + einheit } ?? "unbekannt" }
        let a = j["current"]
        var t = "Wetter für \(ort)\nJetzt: \(z(a?["temperature_2m"], " °C")), gefühlt \(z(a?["apparent_temperature"], " °C")), \(lage(a?["weather_code"]?.alsGanz)), Wind \(z(a?["wind_speed_10m"], " km/h")), Luftfeuchte \(z(a?["relative_humidity_2m"], " %"))"
        let d = j["daily"]
        for (i, tag) in (d?["time"]?.alsListe ?? []).enumerated() {
            func w(_ n: String) -> JSONWert? { d?[n]?.alsListe.flatMap { $0.indices.contains(i) ? $0[i] : nil } }
            t += "\n\(["Heute", "Morgen", "Übermorgen"][min(i, 2)]) (\(tag.alsText ?? "")): \(z(w("temperature_2m_min"), "")) bis \(z(w("temperature_2m_max"), " °C")), \(lage(w("weather_code")?.alsGanz)), Regenrisiko \(z(w("precipitation_probability_max"), " %")), Niederschlag \(z(w("precipitation_sum"), " mm", 1))"
            if i == 0, let auf = w("sunrise")?.alsText?.suffix(5), let unter = w("sunset")?.alsText?.suffix(5) { t += ", Sonne \(auf) bis \(unter)" }
        }
        return t
    }

    static func lage(_ code: Int?) -> String {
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
        default: return "Wetterlage unbekannt"
        }
    }
}

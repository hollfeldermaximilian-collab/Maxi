import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Börsendaten von Yahoo Finance: nur lesen, ohne Anmeldung und ohne Schlüssel. Die Seite nennt den Pfad, hinaus geht er nur, wenn er auf der Liste steht.
/// Abstände und Pausen hält die Seite (js/48-boerse-netz.js). Regeln wie in `Boerse.cs`.
public struct Boerse: Sendable {
    let transport: Transport
    public init(transport: Transport = NetzTransport(leerlauf: 12)) { self.transport = transport }

    private static let erlaubt = ["/v7/finance/spark?", "/v8/finance/chart/", "/v1/finance/search?", "/ws/fundamentals-timeseries/v1/finance/timeseries/"]

    /// Die Adresse zu einem Pfad, oder nichts, wenn er nicht erlaubt ist.
    public static func adresse(_ pfad: String?) -> URL? {
        guard let pfad, !pfad.isEmpty, pfad.utf8.count < 4000, pfad.range(of: #"\A/[A-Za-z0-9_./?&=,%^~+\-]+\z"#, options: .regularExpression) != nil,
              !pfad.contains(".."), !pfad.lowercased().contains("%2e%2e"), erlaubt.contains(where: pfad.hasPrefix),
              let u = URL(string: "https://query1.finance.yahoo.com" + pfad.replacingOccurrences(of: "^", with: "%5E")), u.host == "query1.finance.yahoo.com", u.scheme == "https", u.port == nil else { return nil }
        return u
    }

    /// Gibt Stand und Text so weiter, wie sie kommen; auch „zu viele Anfragen“, damit die Seite wartet.
    public func lies(_ pfad: String?) async throws -> Wert {
        guard let u = Self.adresse(pfad) else { throw LeoFehler.nichtErlaubt("Diese Börsenabfrage ist nicht vorgesehen.") }
        var f = URLRequest(url: u)
        f.setValue("Mozilla/5.0 (compatible; LEO/1.0)", forHTTPHeaderField: "User-Agent")
        f.setValue("application/json", forHTTPHeaderField: "Accept")
        let a: Zeilenantwort
        do { a = try await transport.senden(f) } catch { throw LeoFehler.nichtDa("Yahoo Finance antwortet gerade nicht.") }
        let text = a.status == 200 ? await a.zeilen.alles(hoechstens: 4_000_000) : ""
        let warte = a.kopf["retry-after"].flatMap(Double.init).flatMap { $0 > 0 ? Wert.zahl($0) : nil }
        return .aus(["status": .zahl(Double(a.status)), "text": .text(text), "warte": warte])
    }
}

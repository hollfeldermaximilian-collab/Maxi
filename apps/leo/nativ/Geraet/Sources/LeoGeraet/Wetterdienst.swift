import CoreLocation
import Foundation
import LeoKern

/// Wetter vom Gerät aus: der genannte Ort, sonst der Standort, auf einen Kilometer gerundet. Dazu, wo der Nutzer gerade ist: auf Frage und von selbst, sobald er den Ort wechselt.
@MainActor
public final class Wetterdienst: NSObject, CLLocationManagerDelegate {
    private let wetter = Wetter()
    private let leiter = CLLocationManager()
    private var wartet: [CheckedContinuation<CLLocation?, Never>] = []
    private var fragt: [CheckedContinuation<Void, Never>] = []
    private var zwischen: [String: (zeit: Date, wert: Wert)] = [:]
    private weak var huelle: Huelle?
    private var folgt = false
    private var gemeldet: CLLocation?

    public init(_ h: Huelle) {
        super.init()
        huelle = h
        leiter.delegate = self
        leiter.desiredAccuracy = kCLLocationAccuracyKilometer
        h.biete("wetter.lesen") { [self] a in
            let name = a.feld("ort"), k = name?.lowercased() ?? ""
            if let z = zwischen[k], z.zeit.timeIntervalSinceNow > -900 { return z.wert }
            let ort: Wetter.Ort
            if let name { ort = try await wetter.suche(name) }
            else if let hier = await standort() { ort = .init(name: await Self.ortsname(hier), breite: hier.coordinate.latitude, laenge: hier.coordinate.longitude) }
            else { throw LeoFehler.nichtDa("Für das Wetter fehlt mir der Ort.") }
            let w = try await wetter.bericht(ort)
            zwischen[k] = (Date(), w)
            return w
        }
        h.biete("ort.lesen") { [self] _ in
            guard stand() == "erlaubt" else { throw LeoFehler.nichtDa("Der Standort ist nicht freigegeben.") }
            guard let hier = await standort() else { throw LeoFehler.nichtDa("Der Standort ist gerade nicht zu bekommen.") }
            return await Self.angabe(hier)
        }
    }

    /// Breite und Länge auf zwei Stellen, dazu der Name der Stadt.
    private static func angabe(_ l: CLLocation) async -> Wert {
        let b = (l.coordinate.latitude * 100).rounded() / 100, g = (l.coordinate.longitude * 100).rounded() / 100, name = await ortsname(l)
        let zahl = String(format: "%.2f,%.2f", b, g)
        return .aus(["ort": .text(name), "breite": .zahl(b), "laenge": .zahl(g),
                     "text": .text("\(name.isEmpty ? zahl : name), auf etwa einen Kilometer genau"), "karte": .text("https://www.google.com/maps/search/?api=1&query=\(zahl)")])
    }

    /// Folgt dem Gerät sparsam: macOS meldet sich erst, wenn es sich deutlich bewegt hat.
    private func folge() {
        guard !folgt, stand() == "erlaubt", CLLocationManager.significantLocationChangeMonitoringAvailable() else { return }
        folgt = true
        leiter.startMonitoringSignificantLocationChanges()
    }
    private func bewegt(_ l: CLLocation) {
        if let g = gemeldet, g.distance(from: l) < 1000 { return }
        gemeldet = l
        // Das Wetter „hier“ gilt am neuen Ort nicht mehr.
        zwischen[""] = nil
        Task { let w = await Self.angabe(l); self.huelle?.melde("ort.neu", w) }
    }

    public func stand() -> String {
        switch leiter.authorizationStatus {
        case .notDetermined: return "offen"
        case .denied, .restricted: return "abgelehnt"
        default: return "erlaubt"
        }
    }
    public func frage() async -> String {
        guard stand() == "offen" else { return stand() }
        await withCheckedContinuation { fragt.append($0); leiter.requestWhenInUseAuthorization() }
        return stand()
    }

    private func standort() async -> CLLocation? {
        guard stand() == "erlaubt" else { return nil }
        if let l = leiter.location, l.timestamp.timeIntervalSinceNow > -600 { return l }
        return await withCheckedContinuation { f in
            wartet.append(f)
            leiter.requestLocation()
            Task { try? await Task.sleep(for: .seconds(6)); self.loese(nil) }
        }
    }
    private func loese(_ l: CLLocation?) { let w = wartet; wartet = []; w.forEach { $0.resume(returning: l) } }

    nonisolated private static func ortsname(_ l: CLLocation) async -> String {
        let grob = CLLocation(latitude: (l.coordinate.latitude * 100).rounded() / 100, longitude: (l.coordinate.longitude * 100).rounded() / 100)
        return (try? await CLGeocoder().reverseGeocodeLocation(grob, preferredLocale: Locale(identifier: "de_DE")).first?.locality) ?? ""
    }

    nonisolated public func locationManager(_ m: CLLocationManager, didUpdateLocations l: [CLLocation]) { let x = l.last; Task { @MainActor in self.loese(x); if let x { self.bewegt(x) } } }
    nonisolated public func locationManager(_ m: CLLocationManager, didFailWithError e: Error) { Task { @MainActor in self.loese(nil) } }
    nonisolated public func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        guard m.authorizationStatus != .notDetermined else { return }
        Task { @MainActor in let f = self.fragt; self.fragt = []; f.forEach { $0.resume() }; self.folge() }
    }
}

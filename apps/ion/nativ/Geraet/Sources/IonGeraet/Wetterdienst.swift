import CoreLocation
import Foundation
import IonKern

/// Wetter vom Gerät aus: der genannte Ort, sonst der Standort, auf einen Kilometer gerundet. Dazu, auf Frage, wo der Nutzer gerade ist.
@MainActor
public final class Wetterdienst: NSObject, CLLocationManagerDelegate {
    private let wetter = Wetter()
    private let leiter = CLLocationManager()
    private var wartet: [CheckedContinuation<CLLocation?, Never>] = []
    private var fragt: [CheckedContinuation<Void, Never>] = []
    private var zwischen: [String: (zeit: Date, wert: Wert)] = [:]

    public init(_ h: Huelle) {
        super.init()
        leiter.delegate = self
        leiter.desiredAccuracy = kCLLocationAccuracyKilometer
        h.biete("wetter.lesen") { [self] a in
            let name = a.feld("ort"), k = name?.lowercased() ?? ""
            if let z = zwischen[k], z.zeit.timeIntervalSinceNow > -900 { return z.wert }
            let ort: Wetter.Ort
            if let name { ort = try await wetter.suche(name) }
            else if let hier = await standort() { ort = .init(name: await Self.ortsname(hier), breite: hier.coordinate.latitude, laenge: hier.coordinate.longitude) }
            else { throw IonFehler.nichtDa("Für das Wetter fehlt mir der Ort.") }
            let w = try await wetter.bericht(ort)
            zwischen[k] = (Date(), w)
            return w
        }
        h.biete("ort.lesen") { [self] _ in
            guard stand() == "erlaubt" else { throw IonFehler.nichtDa("Der Standort ist nicht freigegeben.") }
            guard let hier = await standort() else { throw IonFehler.nichtDa("Der Standort ist gerade nicht zu bekommen.") }
            let b = (hier.coordinate.latitude * 100).rounded() / 100, l = (hier.coordinate.longitude * 100).rounded() / 100, name = await Self.ortsname(hier)
            let zahl = String(format: "%.2f,%.2f", b, l)
            return .aus(["ort": .text(name), "breite": .zahl(b), "laenge": .zahl(l),
                         "text": .text("\(name.isEmpty ? zahl : name), auf etwa einen Kilometer genau"), "karte": .text("https://maps.apple.com/?ll=\(zahl)")])
        }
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
        if let l = leiter.location, l.timestamp.timeIntervalSinceNow > -3600 { return l }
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

    nonisolated public func locationManager(_ m: CLLocationManager, didUpdateLocations l: [CLLocation]) { let x = l.last; Task { @MainActor in self.loese(x) } }
    nonisolated public func locationManager(_ m: CLLocationManager, didFailWithError e: Error) { Task { @MainActor in self.loese(nil) } }
    nonisolated public func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        guard m.authorizationStatus != .notDetermined else { return }
        Task { @MainActor in let f = self.fragt; self.fragt = []; f.forEach { $0.resume() } }
    }
}

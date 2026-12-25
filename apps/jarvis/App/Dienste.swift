import Contacts
import CoreLocation
import EventKit
import UserNotifications
import Vision
import UIKit
import JarvisKern

// Die kleinen Zugänge zum iPhone: Kontakte, Kalender, Erinnerungen, Standort, Bildschirmtext.

enum Kontaktbuch {
    static func erlaubt() async -> Bool {
        (try? await CNContactStore().requestAccess(for: .contacts)) == true
    }

    static func alle() async throws -> [Kontakt] {
        try await Task.detached(priority: .userInitiated) {
            let felder = [CNContactGivenNameKey, CNContactFamilyNameKey, CNContactNicknameKey, CNContactOrganizationNameKey, CNContactPhoneNumbersKey]
            let anfrage = CNContactFetchRequest(keysToFetch: felder.map { $0 as CNKeyDescriptor })
            var liste: [Kontakt] = []
            try CNContactStore().enumerateContacts(with: anfrage) { c, _ in
                liste.append(Kontakt(
                    id: c.identifier, vorname: c.givenName, nachname: c.familyName, spitzname: c.nickname, firma: c.organizationName,
                    nummern: c.phoneNumbers.map {
                        .init($0.label.map { CNLabeledValue<NSString>.localizedString(forLabel: $0) } ?? "Telefon", $0.value.stringValue)
                    }))
            }
            return liste
        }.value
    }
}

@MainActor
final class Kalender {
    private let lager = EKEventStore()

    func erlaubt() async -> Bool { (try? await lager.requestFullAccessToEvents()) == true }

    func termine(von: Date, tage: Int) -> String {
        let bis = Calendar.current.date(byAdding: .day, value: tage, to: von) ?? von
        let e = lager.events(matching: lager.predicateForEvents(withStart: von, end: bis, calendars: nil)).sorted { $0.startDate < $1.startDate }
        let zeitraum = tage == 1 ? Zeit.tag(von) : "\(Zeit.tag(von)), \(tage) Tage"
        guard !e.isEmpty else { return "Keine Termine (\(zeitraum))." }
        return "Termine (\(zeitraum)):\n" + e.prefix(40).map { t in
            let zeit = t.isAllDay ? "ganztägig" : "\(Zeit.uhr(t.startDate))–\(Zeit.uhr(t.endDate))"
            let ort = (t.location ?? "").isEmpty ? "" : ", \(t.location ?? "")"
            return "\(Zeit.tag(t.startDate)) \(zeit): \(t.title ?? "ohne Titel")\(ort)"
        }.joined(separator: "\n") + (e.count > 40 ? "\n… und \(e.count - 40) weitere" : "")
    }

    func anlegen(_ titel: String, _ beginn: Date, minuten: Int, ort: String?) throws {
        let e = EKEvent(eventStore: lager)
        e.title = titel
        e.startDate = beginn
        e.endDate = beginn.addingTimeInterval(Double(minuten) * 60)
        e.location = ort
        e.calendar = lager.defaultCalendarForNewEvents
        try lager.save(e, span: .thisEvent)
    }
}

/// Erinnerungen als Mitteilungen des Systems: Sie melden sich auch, wenn Jarvis geschlossen ist.
enum Erinnerungen {
    private static let vorsatz = "jarvis-erinnerung-"
    static var zentrale: UNUserNotificationCenter { .current() }

    static func erlaubt() async -> Bool { (try? await zentrale.requestAuthorization(options: [.alert, .sound])) == true }

    static func stelle(_ text: String, am: Date) async throws {
        let i = UNMutableNotificationContent()
        i.title = "Jarvis"
        i.body = text
        i.sound = .default
        i.interruptionLevel = .timeSensitive
        let abstand = am.timeIntervalSinceNow
        // Bis zu einem Tag als Dauer, darüber als Uhrzeit: So überlebt „morgen um acht“ auch eine Zeitumstellung.
        let ausloeser: UNNotificationTrigger = abstand < 86400
            ? UNTimeIntervalNotificationTrigger(timeInterval: max(1, abstand), repeats: false)
            : UNCalendarNotificationTrigger(dateMatching: Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: am), repeats: false)
        i.userInfo = ["zeit": am.timeIntervalSince1970]
        try await zentrale.add(UNNotificationRequest(identifier: vorsatz + UUID().uuidString.prefix(6).lowercased(), content: i, trigger: ausloeser))
    }

    struct Eintrag: Identifiable, Sendable { var id: String, text: String, zeit: Date }

    static func offene() async -> [Eintrag] {
        await zentrale.pendingNotificationRequests().filter { $0.identifier.hasPrefix(vorsatz) }.map {
            Eintrag(id: String($0.identifier.dropFirst(vorsatz.count)), text: $0.content.body,
                    zeit: Date(timeIntervalSince1970: $0.content.userInfo["zeit"] as? Double ?? 0))
        }.sorted { $0.zeit < $1.zeit }
    }

    static func loesche(_ id: String) { zentrale.removePendingNotificationRequests(withIdentifiers: [vorsatz + id]) }

    /// Jarvis braucht den Nutzer, liegt aber im Hintergrund.
    static func bitte(_ text: String) {
        let i = UNMutableNotificationContent()
        i.title = "Jarvis"
        i.body = text
        i.sound = .default
        zentrale.add(UNNotificationRequest(identifier: "jarvis-bitte", content: i, trigger: nil))
    }
}

/// Einmalige, grobe Ortsbestimmung für das Wetter.
@MainActor
final class Standort: NSObject, CLLocationManagerDelegate {
    private let verwalter = CLLocationManager()
    private var wartende: [CheckedContinuation<CLLocation?, Never>] = []
    private var laeuft = false

    override init() {
        super.init()
        verwalter.delegate = self
        verwalter.desiredAccuracy = kCLLocationAccuracyKilometer
    }

    func ort() async -> Wetter.Ort? {
        let l: CLLocation? = await withCheckedContinuation { f in
            wartende.append(f)
            frage()
            Task { try? await Task.sleep(for: .seconds(20)); self.fertig(nil) }
        }
        guard let l else { return nil }
        let name = (try? await CLGeocoder().reverseGeocodeLocation(l))?.first?.locality
        return .init(name: name ?? "Ihren Standort", breite: l.coordinate.latitude, laenge: l.coordinate.longitude)
    }

    private func frage() {
        guard !laeuft, !wartende.isEmpty else { return }
        switch verwalter.authorizationStatus {
        case .notDetermined: verwalter.requestWhenInUseAuthorization()
        case .authorizedAlways, .authorizedWhenInUse: laeuft = true; verwalter.requestLocation()
        default: fertig(nil)
        }
    }

    private func fertig(_ l: CLLocation?) {
        laeuft = false
        let w = wartende
        wartende = []
        w.forEach { $0.resume(returning: l) }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ m: CLLocationManager) { Task { @MainActor in self.frage() } }
    nonisolated func locationManager(_ m: CLLocationManager, didUpdateLocations l: [CLLocation]) { let x = l.last; Task { @MainActor in self.fertig(x) } }
    nonisolated func locationManager(_ m: CLLocationManager, didFailWithError e: Error) { Task { @MainActor in self.fertig(nil) } }
}

enum Bildtext {
    /// Liest den Text eines Bildes auf dem iPhone selbst, für Gehirne ohne Augen.
    static func lies(_ jpeg: Data) async -> String {
        await Task.detached(priority: .userInitiated) {
            guard let bild = UIImage(data: jpeg)?.cgImage else { return "" }
            let a = VNRecognizeTextRequest()
            a.recognitionLanguages = ["de-DE", "en-US"]
            a.recognitionLevel = .accurate
            try? VNImageRequestHandler(cgImage: bild).perform([a])
            return String((a.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n").prefix(4000))
        }.value
    }
}

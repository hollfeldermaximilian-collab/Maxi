import Foundation
import IonKern
import UserNotifications

/// Mitteilungen des Systems. Sie kommen auch, wenn Ion zu ist, denn das System stellt sie zu.
@MainActor
public final class Mitteiler: NSObject {
    private let huelle: Huelle
    private let amt = UNUserNotificationCenter.current()
    /// Ist die Seite gerade zu sehen, meldet sie sich selbst; ein Banner käme doppelt.
    public var sichtbar: () -> Bool = { false }
    public var beiTippen: (String) -> Void = { _ in }

    public init(_ h: Huelle) {
        huelle = h
        super.init()
        amt.delegate = self
        h.biete("mitteilung.planen") { [self] a in
            let id = try a.pflicht("id", "eine Kennung")
            // Der erste Wecker oder Timer ist der Augenblick, in dem die Frage einen Sinn hat. Nur solange Ion zu sehen ist.
            if sichtbar(), await stand() == "offen" { _ = await frage() }
            try await plane(id, a.feld("titel") ?? "Ion", a.feld("text") ?? "", a.zeit("zeit"))
            return ["id": .text(id)]
        }
        h.biete("mitteilung.loeschen") { [self] a in
            let id = try a.pflicht("id", "eine Kennung")
            loesche([id])
            return ["id": .text(id)]
        }
    }

    public func stand() async -> String { await Self.lies() }
    nonisolated private static func lies() async -> String {
        switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
        case .notDetermined: return "offen"
        case .denied: return "abgelehnt"
        default: return "erlaubt"
        }
    }
    public func frage() async -> String { _ = try? await amt.requestAuthorization(options: [.alert, .sound, .badge]); return await stand() }

    /// - Parameter leise: nur in der Liste, ohne Ton und ohne den Bildschirm zu wecken.
    public func plane(_ id: String, _ titel: String, _ text: String, _ zeit: Date?, leise: Bool = false) async throws {
        guard await stand() == "erlaubt" else { throw IonFehler.nichtErlaubt("Mitteilungen darf ich noch nicht schicken.") }
        let i = UNMutableNotificationContent()
        i.title = titel
        i.body = text
        i.sound = leise ? nil : .default
        if leise { i.interruptionLevel = .passive }
        i.threadIdentifier = "ion"
        var ausloeser: UNNotificationTrigger?
        if let zeit, zeit.timeIntervalSinceNow > 1 {
            // Tag und Uhrzeit statt Sekunden: Das überlebt Ruhezustand und Neustart.
            ausloeser = UNCalendarNotificationTrigger(dateMatching: Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: zeit), repeats: false)
        }
        try await amt.add(UNNotificationRequest(identifier: id, content: i, trigger: ausloeser))
    }

    public func loesche(_ ids: [String]) {
        amt.removePendingNotificationRequests(withIdentifiers: ids)
        amt.removeDeliveredNotifications(withIdentifiers: ids)
    }

    /// Stellt die geplanten Mitteilungen aus der Ablage auf den heutigen Stand, ohne die Seite. Läuft nach jeder Änderung und im Hintergrund.
    public func planeAus(_ ablage: Ablage) async {
        guard await stand() == "erlaubt" else { return }
        let soll = Planung.aus(ablage)
        let da = await Self.offen()
        let kennungen = Set(soll.map(\.id))
        let weg = da.filter { ($0.hasPrefix("e") || $0.hasPrefix("fristen-")) && !kennungen.contains($0) }
        if !weg.isEmpty { amt.removePendingNotificationRequests(withIdentifiers: weg) }
        for e in soll { try? await plane(e.id, e.titel, e.text, e.zeit) }
    }
    nonisolated private static func offen() async -> [String] { await UNUserNotificationCenter.current().pendingNotificationRequests().map(\.identifier) }
}

extension Mitteiler: UNUserNotificationCenterDelegate {
    nonisolated public func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions {
        await MainActor.run { sichtbar() } ? [] : [.banner, .list, .sound]
    }
    nonisolated public func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async {
        let id = r.notification.request.identifier
        await MainActor.run { beiTippen(id) }
    }
}

import Foundation
import UserNotifications
import Capacitor

/// Lokale Erinnerungen (Nahrungsergänzung) als iOS-Mitteilungen – ohne Server und ohne APNs.
/// Die Web-App (js/core/erinnerungen.js) berechnet die Liste; `planen` ersetzt alle eigenen geplanten Mitteilungen
/// (Kennung mit Präfix „strivon.erinnerung.“ – fremde Mitteilungen bleiben unberührt). iOS erlaubt höchstens 64.
/// Eintrag: { id, titel, text, stunde, minute, wochentage: [1 = So … 7 = Sa] (leer = täglich), datum?: "JJJJ-MM-TT"
/// (einmalig), ziel?: Ansicht beim Antippen }. Antippen meldet das Ereignis „geoeffnet“ { ziel } an die Web-App.
/// Aufruf in JS: registerPlugin('StrivonErinnerungen').
@objc(StrivonErinnerungenPlugin)
public class StrivonErinnerungenPlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {

    public let identifier = "StrivonErinnerungenPlugin"
    public let jsName = "StrivonErinnerungen"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "stand", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "erlauben", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "planen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "alleLoeschen", returnType: CAPPluginReturnPromise)
    ]

    private static let praefix = "strivon.erinnerung."
    private static let hoechstens = 64
    private let center = UNUserNotificationCenter.current()

    override public func load() {
        // Lokale Mitteilungen laufen über den Notification-Router von Capacitor (Push bleibt beim Push-Plugin)
        bridge?.notificationRouter.localNotificationHandler = self
    }

    private static func erlaubnisText(_ status: UNAuthorizationStatus) -> String {
        switch status {
        case .authorized, .provisional, .ephemeral:
            return "granted"
        case .denied:
            return "denied"
        case .notDetermined:
            return "prompt"
        @unknown default:
            return "prompt"
        }
    }

    // MARK: - Erlaubnis und Stand

    @objc func stand(_ call: CAPPluginCall) {
        center.getNotificationSettings { settings in
            self.center.getPendingNotificationRequests { requests in
                let eigene = requests.filter { $0.identifier.hasPrefix(StrivonErinnerungenPlugin.praefix) }.count
                call.resolve([
                    "erlaubnis": StrivonErinnerungenPlugin.erlaubnisText(settings.authorizationStatus),
                    "geplant": eigene
                ])
            }
        }
    }

    @objc func erlauben(_ call: CAPPluginCall) {
        center.requestAuthorization(options: [.alert, .sound]) { _, error in
            if let error = error {
                call.reject(error.localizedDescription, "erinnerung_fehler", error)
                return
            }
            self.center.getNotificationSettings { settings in
                call.resolve(["erlaubnis": StrivonErinnerungenPlugin.erlaubnisText(settings.authorizationStatus)])
            }
        }
    }

    // MARK: - Planen

    private static func zahl(_ wert: Any?) -> Int? {
        if let n = wert as? NSNumber { return n.intValue }
        if let n = wert as? Int { return n }
        return nil
    }

    private func anfragen(fuer eintrag: JSObject) -> [UNNotificationRequest] {
        guard let id = eintrag["id"] as? String, !id.isEmpty, id.count <= 120,
              let stunde = StrivonErinnerungenPlugin.zahl(eintrag["stunde"]), (0...23).contains(stunde),
              let minute = StrivonErinnerungenPlugin.zahl(eintrag["minute"]), (0...59).contains(minute) else {
            return []
        }
        let inhalt = UNMutableNotificationContent()
        inhalt.title = String(((eintrag["titel"] as? String) ?? "STRIVON").prefix(80))
        inhalt.body = String(((eintrag["text"] as? String) ?? "").prefix(200))
        inhalt.sound = .default
        inhalt.threadIdentifier = "strivon.erinnerungen"
        inhalt.userInfo = ["ziel": (eintrag["ziel"] as? String) ?? "nutrition"]
        let kennung = StrivonErinnerungenPlugin.praefix + id

        // Einmalig an einem bestimmten Tag
        if let datum = eintrag["datum"] as? String {
            let teile = datum.split(separator: "-").compactMap { Int($0) }
            guard teile.count == 3 else { return [] }
            var zeit = DateComponents()
            zeit.year = teile[0]
            zeit.month = teile[1]
            zeit.day = teile[2]
            zeit.hour = stunde
            zeit.minute = minute
            let ausloeser = UNCalendarNotificationTrigger(dateMatching: zeit, repeats: false)
            return [UNNotificationRequest(identifier: kennung, content: inhalt, trigger: ausloeser)]
        }

        let tage = Set(((eintrag["wochentage"] as? JSArray) ?? [])
            .compactMap { StrivonErinnerungenPlugin.zahl($0) }
            .filter { (1...7).contains($0) })
        if tage.isEmpty {
            // Täglich zur Uhrzeit
            var zeit = DateComponents()
            zeit.hour = stunde
            zeit.minute = minute
            let ausloeser = UNCalendarNotificationTrigger(dateMatching: zeit, repeats: true)
            return [UNNotificationRequest(identifier: kennung, content: inhalt, trigger: ausloeser)]
        }
        // Wöchentlich an bestimmten Tagen (eine Mitteilung je Wochentag)
        return tage.sorted().map { (tag: Int) -> UNNotificationRequest in
            var zeit = DateComponents()
            zeit.weekday = tag
            zeit.hour = stunde
            zeit.minute = minute
            let ausloeser = UNCalendarNotificationTrigger(dateMatching: zeit, repeats: true)
            return UNNotificationRequest(identifier: kennung + ".w\(tag)", content: inhalt, trigger: ausloeser)
        }
    }

    @objc func planen(_ call: CAPPluginCall) {
        let eintraege = call.getArray("eintraege", JSObject.self) ?? []
        let alle = eintraege.flatMap { anfragen(fuer: $0) }
        let gekuerzt = alle.count > StrivonErinnerungenPlugin.hoechstens
        let neue = Array(alle.prefix(StrivonErinnerungenPlugin.hoechstens))
        center.getPendingNotificationRequests { vorhanden in
            let alte = vorhanden.map { $0.identifier }.filter { $0.hasPrefix(StrivonErinnerungenPlugin.praefix) }
            self.center.removePendingNotificationRequests(withIdentifiers: alte)
            self.center.getNotificationSettings { settings in
                let erlaubnis = StrivonErinnerungenPlugin.erlaubnisText(settings.authorizationStatus)
                guard erlaubnis == "granted" else {
                    call.resolve(["geplant": 0, "gekuerzt": gekuerzt, "erlaubnis": erlaubnis])
                    return
                }
                let gruppe = DispatchGroup()
                for anfrage in neue {
                    gruppe.enter()
                    self.center.add(anfrage) { _ in gruppe.leave() }
                }
                gruppe.notify(queue: .main) {
                    self.center.getPendingNotificationRequests { neu in
                        let geplant = neu.filter { $0.identifier.hasPrefix(StrivonErinnerungenPlugin.praefix) }.count
                        call.resolve(["geplant": geplant, "gekuerzt": gekuerzt, "erlaubnis": erlaubnis])
                    }
                }
            }
        }
    }

    @objc func alleLoeschen(_ call: CAPPluginCall) {
        center.getPendingNotificationRequests { vorhanden in
            let alte = vorhanden.map { $0.identifier }.filter { $0.hasPrefix(StrivonErinnerungenPlugin.praefix) }
            self.center.removePendingNotificationRequests(withIdentifiers: alte)
            self.center.getDeliveredNotifications { zugestellt in
                let gezeigt = zugestellt.map { $0.request.identifier }.filter { $0.hasPrefix(StrivonErinnerungenPlugin.praefix) }
                self.center.removeDeliveredNotifications(withIdentifiers: gezeigt)
                call.resolve(["ok": true])
            }
        }
    }

    // MARK: - NotificationHandlerProtocol (lokale Mitteilungen)

    /// Auch bei geöffneter App als Banner zeigen.
    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        guard notification.request.identifier.hasPrefix(StrivonErinnerungenPlugin.praefix) else { return [] }
        return [.banner, .list, .sound]
    }

    /// Antippen: passende Ansicht öffnen (wird zugestellt, sobald die Web-App zuhört).
    public func didReceive(response: UNNotificationResponse) {
        let anfrage = response.notification.request
        guard anfrage.identifier.hasPrefix(StrivonErinnerungenPlugin.praefix) else { return }
        let ziel = (anfrage.content.userInfo["ziel"] as? String) ?? "nutrition"
        notifyListeners("geoeffnet", data: ["ziel": ziel], retainUntilConsumed: true)
    }
}

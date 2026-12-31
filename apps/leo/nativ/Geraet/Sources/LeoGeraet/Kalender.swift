import EventKit
import Foundation
import LeoKern

/// Der Kalender des Geräts. Gelesen wird nur mit Erlaubnis, geschrieben nur auf Befehl und danach zurückgelesen.
@MainActor
public final class Kalenderdienst {
    nonisolated(unsafe) private let lager = EKEventStore()
    private let leser = DispatchQueue(label: "ion.kalender", qos: .userInitiated)

    public init(_ h: Huelle) {
        h.biete("kalender.lesen") { [self] a in
            try await darf(fragen: false)
            // Der Kalender im Netz kommt sonst nur im Takt des Systems nach.
            if a["frisch"].alsJa == true { lager.refreshSourcesIfNecessary() }
            let von = a.zeit("von") ?? Calendar.current.startOfDay(for: Date())
            let bis = a.zeit("bis") ?? von.addingTimeInterval(7 * 86_400)
            guard bis > von else { return [] }
            return await termine(von, min(bis, von.addingTimeInterval(400 * 86_400)))
        }
        h.biete("kalender.eintragen") { [self] a in
            try await darf(fragen: true)
            guard let k = lager.defaultCalendarForNewEvents ?? lager.calendars(for: .event).first(where: \.allowsContentModifications) else { throw LeoFehler.nichtDa("Auf diesem Gerät gibt es keinen Kalender, in den ich schreiben darf.") }
            let e = EKEvent(eventStore: lager)
            e.calendar = k
            e.title = try a.pflicht("titel", "der Titel")
            try fuelle(e, a, neu: true)
            return try sichere(e)
        }
        h.biete("kalender.aendern") { [self] a in
            try await darf(fragen: true)
            let e = try termin(a)
            if let t = a.feld("titel") { e.title = t }
            try fuelle(e, a, neu: false)
            return try sichere(e)
        }
        h.biete("kalender.loeschen") { [self] a in
            try await darf(fragen: true)
            let e = try termin(a), k = e.eventIdentifier ?? "", wann = e.startDate ?? Date()
            try lager.remove(e, span: .thisEvent, commit: true)
            if let da = lager.event(withIdentifier: k), !da.hasRecurrenceRules, da.startDate == wann { throw LeoFehler.fehler("Der Termin steht noch im Kalender.") }
            return ["id": a["id"]]
        }
    }

    // MARK: Erlaubnis

    public static func stand() -> String {
        switch EKEventStore.authorizationStatus(for: .event) {
        case .fullAccess: "erlaubt"
        case .notDetermined: "offen"
        default: "abgelehnt"
        }
    }

    /// Fragt einmal nach dem Kalender.
    public func frage() async -> String {
        if EKEventStore.authorizationStatus(for: .event) == .notDetermined {
            _ = try? await lager.requestFullAccessToEvents()
            lager.reset()
        }
        return Self.stand()
    }

    private func darf(fragen: Bool) async throws {
        // Gefragt wird nur, wenn der Nutzer gerade etwas eintragen will, nie beim stillen Nachsehen.
        if fragen { _ = await frage() }
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else { throw LeoFehler.nichtErlaubt("Ich darf deinen Kalender noch nicht lesen.") }
    }

    // MARK: Lesen

    private func termine(_ von: Date, _ bis: Date) async -> Wert {
        await withCheckedContinuation { fertig in
            leser.async { [lager] in
                let l = lager.events(matching: lager.predicateForEvents(withStart: von, end: bis, calendars: nil))
                    .filter { $0.status != .canceled }.sorted { $0.startDate < $1.startDate }.prefix(400)
                fertig.resume(returning: .liste(l.map(Self.wert)))
            }
        }
    }

    nonisolated private static func wert(_ e: EKEvent) -> Wert {
        // Ganztägiges endet bei Apple um 23:59:59 des letzten Tages.
        .aus(["id": .text("\(e.eventIdentifier ?? "")@\(Int(e.startDate.timeIntervalSince1970))"), "titel": .text(e.title ?? "Ohne Titel"),
              "beginn": .text(e.isAllDay ? Zeit.tag(e.startDate) : Zeit.text(e.startDate)), "ende": .text(e.isAllDay ? Zeit.tag(e.endDate) : Zeit.text(e.endDate)),
              "ganztaegig": .ja(e.isAllDay), "ort": .text(e.location ?? ""), "kalender": .text(e.calendar?.title ?? ""), "notiz": .text(String((e.notes ?? "").prefix(e.title?.hasPrefix("L.E.O. Auftrag") == true ? 6000 : 500)))])
    }

    // MARK: Schreiben

    /// Die Kennung nennt auch den Tag, denn wiederkehrende Termine teilen sich eine.
    private func termin(_ a: Wert) throws -> EKEvent {
        let t = try a.pflicht("id", "welcher Termin").split(separator: "@", omittingEmptySubsequences: false).map(String.init)
        guard let erster = lager.event(withIdentifier: t[0]) else { throw LeoFehler.nichtDa("Diesen Termin gibt es nicht mehr.") }
        guard t.count == 2, let s = Double(t[1]) else { return erster }
        let d = Date(timeIntervalSince1970: s)
        return lager.events(matching: lager.predicateForEvents(withStart: d.addingTimeInterval(-60), end: d.addingTimeInterval(86_400), calendars: nil))
            .first { $0.eventIdentifier == t[0] && abs($0.startDate.timeIntervalSince(d)) < 1 } ?? erster
    }

    private func fuelle(_ e: EKEvent, _ a: Wert, neu: Bool) throws {
        let dauer = neu ? 3600 : max(0, e.endDate.timeIntervalSince(e.startDate))
        if neu || !a["beginn"].istNichts {
            guard let b = a.zeit("beginn") else { throw LeoFehler.fehler("Den Beginn verstehe ich nicht.") }
            let ganz = a["ganztaegig"].alsJa ?? a.feld("beginn").map(Zeit.istNurTag) ?? false
            e.isAllDay = ganz
            e.startDate = b
            e.endDate = a.zeit("ende") ?? (ganz ? b : b.addingTimeInterval(dauer))
        } else if let x = a.zeit("ende") { e.endDate = x }
        guard e.endDate >= e.startDate else { throw LeoFehler.fehler("Das Ende liegt vor dem Beginn.") }
        if let o = a.feld("ort") { e.location = o }
        if let n = a.feld("notiz") { e.notes = n }
    }

    private func sichere(_ e: EKEvent) throws -> Wert {
        try lager.save(e, span: .thisEvent, commit: true)
        guard let k = e.eventIdentifier, let da = lager.event(withIdentifier: k), da.title == e.title else { throw LeoFehler.fehler("Der Termin ist nach dem Speichern nicht zu finden.") }
        return ["id": .text("\(k)@\(Int(e.startDate.timeIntervalSince1970))"), "kalender": .text(e.calendar?.title ?? "")]
    }

    /// Läuft gerade ein Termin? nil, wenn der Kalender nicht gelesen werden darf.
    public func laeuftTermin(_ d: Date = Date()) async -> Bool? {
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else { return nil }
        return await withCheckedContinuation { fertig in
            leser.async { [lager] in
                fertig.resume(returning: lager.events(matching: lager.predicateForEvents(withStart: d, end: d.addingTimeInterval(60), calendars: nil))
                    .contains { !$0.isAllDay && $0.status != .canceled && $0.availability != .free && $0.startDate <= d && $0.endDate > d })
            }
        }
    }
}

import EventKit
import Foundation
import IonKern

/// Kalender und Erinnerungen des Geräts. Gelesen wird nur mit Erlaubnis, geschrieben nur auf Befehl und danach zurückgelesen.
@MainActor
public final class Kalenderdienst {
    nonisolated(unsafe) private let lager = EKEventStore()
    private let leser = DispatchQueue(label: "ion.kalender", qos: .userInitiated)

    public init(_ h: Huelle) {
        h.biete("kalender.lesen") { [self] a in
            try await darf(.event, fragen: false)
            let von = a.zeit("von") ?? Calendar.current.startOfDay(for: Date())
            let bis = a.zeit("bis") ?? von.addingTimeInterval(7 * 86_400)
            guard bis > von else { return [] }
            return await termine(von, min(bis, von.addingTimeInterval(400 * 86_400)))
        }
        h.biete("kalender.eintragen") { [self] a in
            try await darf(.event, fragen: true)
            guard let k = lager.defaultCalendarForNewEvents ?? lager.calendars(for: .event).first(where: \.allowsContentModifications) else { throw IonFehler.nichtDa("Auf diesem Gerät gibt es keinen Kalender, in den ich schreiben darf.") }
            let e = EKEvent(eventStore: lager)
            e.calendar = k
            e.title = try a.pflicht("titel", "der Titel")
            try fuelle(e, a, neu: true)
            return try sichere(e)
        }
        h.biete("kalender.aendern") { [self] a in
            try await darf(.event, fragen: true)
            let e = try termin(a)
            if let t = a.feld("titel") { e.title = t }
            try fuelle(e, a, neu: false)
            return try sichere(e)
        }
        h.biete("kalender.loeschen") { [self] a in
            try await darf(.event, fragen: true)
            let e = try termin(a), k = e.eventIdentifier ?? "", wann = e.startDate ?? Date()
            try lager.remove(e, span: .thisEvent, commit: true)
            if let da = lager.event(withIdentifier: k), !da.hasRecurrenceRules, da.startDate == wann { throw IonFehler.fehler("Der Termin steht noch im Kalender.") }
            return ["id": a["id"]]
        }
        h.biete("erinnerungen.lesen") { [self] a in
            try await darf(.reminder, fragen: false)
            return await offene(a.feld("liste"))
        }
        h.biete("erinnerungen.anlegen") { [self] a in
            try await darf(.reminder, fragen: true)
            let r = EKReminder(eventStore: lager)
            r.title = try a.pflicht("text", "der Text")
            let wunsch = a.feld("liste")
            guard let k = wunsch.flatMap({ n in lager.calendars(for: .reminder).first { $0.title.localizedCaseInsensitiveCompare(n) == .orderedSame } }) ?? lager.defaultCalendarForNewReminders() else {
                throw IonFehler.nichtDa("In Erinnerungen gibt es keine Liste, in die ich schreiben darf.")
            }
            r.calendar = k
            if let d = a.zeit("faellig") {
                let nurTag = a.feld("faellig").map(Zeit.istNurTag) ?? false
                r.dueDateComponents = Calendar.current.dateComponents(nurTag ? [.year, .month, .day] : [.year, .month, .day, .hour, .minute], from: d)
                if !nurTag { r.addAlarm(EKAlarm(absoluteDate: d)) }
            }
            try lager.save(r, commit: true)
            guard let da = lager.calendarItem(withIdentifier: r.calendarItemIdentifier) as? EKReminder, da.title == r.title else { throw IonFehler.fehler("Die Erinnerung ist nach dem Speichern nicht zu finden.") }
            return ["id": .text(r.calendarItemIdentifier), "liste": .text(k.title)]
        }
        h.biete("erinnerungen.erledigen") { [self] a in
            try await darf(.reminder, fragen: true)
            let id = try a.pflicht("id", "welche Erinnerung")
            guard let r = lager.calendarItem(withIdentifier: id) as? EKReminder else { throw IonFehler.nichtDa("Diese Erinnerung gibt es nicht mehr.") }
            r.isCompleted = true
            try lager.save(r, commit: true)
            return ["id": .text(id)]
        }
    }

    // MARK: Erlaubnis

    public static func stand() -> String {
        let s = [EKEventStore.authorizationStatus(for: .event), EKEventStore.authorizationStatus(for: .reminder)]
        if s.allSatisfy({ $0 == .fullAccess }) { return "erlaubt" }
        if s.contains(.notDetermined) { return "offen" }
        // Eins von beiden genügt, um nicht immer wieder zu fragen.
        return s.contains(.fullAccess) ? "erlaubt" : "abgelehnt"
    }

    /// Fragt nach Kalender und Erinnerungen, je einmal.
    public func frage() async -> String {
        if EKEventStore.authorizationStatus(for: .event) == .notDetermined { _ = try? await lager.requestFullAccessToEvents() }
        if EKEventStore.authorizationStatus(for: .reminder) == .notDetermined { _ = try? await lager.requestFullAccessToReminders() }
        lager.reset()
        return Self.stand()
    }

    private func darf(_ art: EKEntityType, fragen: Bool) async throws {
        var s = EKEventStore.authorizationStatus(for: art)
        // Gefragt wird nur, wenn der Nutzer gerade etwas eintragen will, nie beim stillen Nachsehen.
        if s == .notDetermined, fragen {
            _ = art == .event ? try? await lager.requestFullAccessToEvents() : try? await lager.requestFullAccessToReminders()
            lager.reset()
            s = EKEventStore.authorizationStatus(for: art)
        }
        guard s == .fullAccess else { throw IonFehler.nichtErlaubt(art == .event ? "Ich darf Ihren Kalender noch nicht lesen." : "Ich darf Ihre Erinnerungen noch nicht lesen.") }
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
              "ganztaegig": .ja(e.isAllDay), "ort": .text(e.location ?? ""), "kalender": .text(e.calendar?.title ?? ""), "notiz": .text(String((e.notes ?? "").prefix(500)))])
    }

    private func offene(_ liste: String?) async -> Wert {
        let k = liste.map { n in lager.calendars(for: .reminder).filter { $0.title.localizedCaseInsensitiveCompare(n) == .orderedSame } }
        if let k, k.isEmpty { return [] }
        let p = lager.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: k)
        return await withCheckedContinuation { fertig in
            lager.fetchReminders(matching: p) { r in
                let l = (r ?? []).prefix(300).map { r in
                    Wert.aus(["id": .text(r.calendarItemIdentifier), "text": .text(r.title ?? ""), "liste": .text(r.calendar?.title ?? ""),
                              "faellig": r.dueDateComponents.flatMap { c in Calendar.current.date(from: c).map { .text(c.hour == nil ? Zeit.tag($0) : Zeit.text($0)) } } ?? .nichts])
                }
                fertig.resume(returning: .liste(l))
            }
        }
    }

    // MARK: Schreiben

    /// Die Kennung nennt auch den Tag, denn wiederkehrende Termine teilen sich eine.
    private func termin(_ a: Wert) throws -> EKEvent {
        let t = try a.pflicht("id", "welcher Termin").split(separator: "@", omittingEmptySubsequences: false).map(String.init)
        guard let erster = lager.event(withIdentifier: t[0]) else { throw IonFehler.nichtDa("Diesen Termin gibt es nicht mehr.") }
        guard t.count == 2, let s = Double(t[1]) else { return erster }
        let d = Date(timeIntervalSince1970: s)
        return lager.events(matching: lager.predicateForEvents(withStart: d.addingTimeInterval(-60), end: d.addingTimeInterval(86_400), calendars: nil))
            .first { $0.eventIdentifier == t[0] && abs($0.startDate.timeIntervalSince(d)) < 1 } ?? erster
    }

    private func fuelle(_ e: EKEvent, _ a: Wert, neu: Bool) throws {
        let dauer = neu ? 3600 : max(0, e.endDate.timeIntervalSince(e.startDate))
        if neu || !a["beginn"].istNichts {
            guard let b = a.zeit("beginn") else { throw IonFehler.fehler("Den Beginn verstehe ich nicht.") }
            let ganz = a["ganztaegig"].alsJa ?? a.feld("beginn").map(Zeit.istNurTag) ?? false
            e.isAllDay = ganz
            e.startDate = b
            e.endDate = a.zeit("ende") ?? (ganz ? b : b.addingTimeInterval(dauer))
        } else if let x = a.zeit("ende") { e.endDate = x }
        guard e.endDate >= e.startDate else { throw IonFehler.fehler("Das Ende liegt vor dem Beginn.") }
        if let o = a.feld("ort") { e.location = o }
        if let n = a.feld("notiz") { e.notes = n }
    }

    private func sichere(_ e: EKEvent) throws -> Wert {
        try lager.save(e, span: .thisEvent, commit: true)
        guard let k = e.eventIdentifier, let da = lager.event(withIdentifier: k), da.title == e.title else { throw IonFehler.fehler("Der Termin ist nach dem Speichern nicht zu finden.") }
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

import Foundation

/// Wann der Tag für Ion beginnt: beim ersten Angehen des Geräts nach vier Uhr früh, einmal je Tag und über beide Geräte.
public struct Tagwaechter: Sendable {
    /// Wer um halb eins noch wach ist, bekommt den Bericht erst am Morgen.
    public static let wechsel: TimeInterval = 4 * 3600
    public static let liste = "tage"

    public static func tag(_ d: Date = Date(), kalender: Calendar = .current) -> String { Zeit.tag(d.addingTimeInterval(-wechsel), kalender: kalender) }

    private var gemeldet: String?
    public init(gemeldet: String? = nil) { self.gemeldet = gemeldet }

    /// `true` genau beim ersten Mal am Tag, wenn auch die Ablage (und damit das andere Gerät) noch nichts weiß.
    public mutating func beginnt(_ d: Date = Date(), kalender: Calendar = .current, schonErledigt: (String) -> Bool) -> Bool {
        let t = Self.tag(d, kalender: kalender)
        guard gemeldet != t else { return false }
        gemeldet = t
        return !schonErledigt(t)
    }

    /// Warum der Bericht nicht vorgelesen wird, in fester Reihenfolge. Unbekanntes zählt nicht als Grund.
    public static func grund(fokus: Bool?, tonAus: Bool?, mikrofonBelegt: Bool?, termin: Bool?) -> String? {
        if fokus == true { return "fokus" }
        if mikrofonBelegt == true { return "mikrofon" }
        if termin == true { return "termin" }
        if tonAus == true { return "ton" }
        return nil
    }
}

/// Mitteilungen, die auch bei geschlossener App kommen sollen, aus den Listen der Seite.
public enum Planung {
    public struct Eintrag: Equatable, Sendable {
        public let id: String, titel: String, text: String, zeit: Date
        public init(id: String, titel: String, text: String, zeit: Date) { self.id = id; self.titel = titel; self.text = text; self.zeit = zeit }
    }
    /// Tage Vorlauf je Art, wie `ARTEN` in der Seite.
    static let vorlauf = ["Vertrag": 14, "Rechnung": 2, "Geburtstag": 1, "Termin": 0]

    /// Die nächsten Mitteilungen, früheste zuerst. iOS nimmt höchstens 64, deshalb gedeckelt.
    public static func aus(_ ablage: Ablage, ab jetzt: Date = Date(), kalender: Calendar = .current, hoechstens: Int = 50) -> [Eintrag] {
        var l: [Eintrag] = []
        for e in ablage.lies("erinnerungen") {
            guard e["pausiert"].istNichts || e["pausiert"].alsJa == false, let d = Zeit.lies(e["faellig"]), d > jetzt, let id = e["id"].alsText else { continue }
            let art = e["art"].alsText ?? "erinnerung"
            // Dieselbe Kennung wie in der Seite, damit nichts doppelt kommt.
            l.append(.init(id: "e\(id)", titel: art == "timer" ? "Timer" : art == "wecker" ? "Wecker" : "Erinnerung", text: e["text"].wort ?? "Es ist so weit.", zeit: d))
        }
        for e in ablage.lies("fristen") {
            guard let id = e["id"].alsText, let roh = e["datum"].wort, let name = e["name"].wort, let art = e["art"].alsText else { continue }
            guard var d = Zeit.lies(roh, kalender: kalender) else { continue }
            if art == "Geburtstag" {
                var c = kalender.dateComponents([.month, .day], from: d)
                c.hour = 9
                guard let n = kalender.nextDate(after: jetzt, matching: c, matchingPolicy: .nextTime) else { continue }
                l.append(.init(id: "fristen-\(id)", titel: "Geburtstag", text: "Heute hat \(name) Geburtstag.", zeit: n))
                continue
            }
            if Zeit.istNurTag(roh) {
                d = kalender.date(byAdding: .day, value: -(vorlauf[art] ?? 7), to: d).flatMap { kalender.date(bySettingHour: 9, minute: 0, second: 0, of: $0) } ?? d
            } else { d = d.addingTimeInterval(-3600) }
            if d > jetzt { l.append(.init(id: "fristen-\(id)", titel: art, text: Zeit.istNurTag(roh) ? "\(name), Frist am \(tag(roh))" : "\(name) um \(roh.suffix(from: roh.index(roh.startIndex, offsetBy: 11)).prefix(5)) Uhr", zeit: d)) }
        }
        return Array(l.sorted { $0.zeit < $1.zeit }.prefix(hoechstens))
    }
    private static func tag(_ t: String) -> String { let p = t.split(separator: "-"); return p.count == 3 ? "\(Int(p[2]) ?? 0).\(Int(p[1]) ?? 0)." : t }
}

import Foundation

/// Schlaf aus Apple Health: Uhr und iPhone zeichnen dieselbe Nacht oft doppelt auf. Überschneidungen zählen einmal.
public enum Schlaf {
    public static func stunden(_ abschnitte: [(von: Date, bis: Date)]) -> Double {
        var summe = 0.0, ende = Date.distantPast
        for a in abschnitte.sorted(by: { $0.von < $1.von }) where a.bis > ende {
            summe += a.bis.timeIntervalSince(max(a.von, ende))
            ende = a.bis
        }
        return (summe / 360).rounded() / 10
    }
    /// Die Nacht gehört zu dem Tag, an dem man aufwacht: 18 Uhr bis 18 Uhr.
    public static func nacht(_ d: Date, kalender: Calendar = .current) -> String { Zeit.tag(d.addingTimeInterval(6 * 3600), kalender: kalender) }
}

import Foundation

/// Zeiten zwischen Seite und App: ISO mit Zeitzone, Tage als JJJJ-MM-TT.
public enum Zeit {
    public static func ms(_ d: Date = Date()) -> Double { (d.timeIntervalSince1970 * 1000).rounded() }

    public static func text(_ d: Date, zone: TimeZone = .current) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        f.timeZone = zone
        return f.string(from: d)
    }

    public static func tag(_ d: Date, kalender: Calendar = .current) -> String {
        let c = kalender.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// Liest ISO mit und ohne Zone (ohne gilt die Ortszeit), reine Tage und Millisekunden.
    public static func lies(_ w: Wert, kalender: Calendar = .current) -> Date? {
        if case .zahl(let z) = w { return z > 1e11 ? Date(timeIntervalSince1970: z / 1000) : nil }
        return w.wort.flatMap { lies($0, kalender: kalender) }
    }

    public static func lies(_ t: String, kalender: Calendar = .current) -> Date? {
        let f = ISO8601DateFormatter()
        for o: ISO8601DateFormatter.Options in [[.withInternetDateTime], [.withInternetDateTime, .withFractionalSeconds]] {
            f.formatOptions = o
            if let d = f.date(from: t) { return d }
        }
        // JJJJ-MM-TT[THH:MM[:SS]] als Ortszeit
        let teile = t.split(whereSeparator: { !$0.isNumber }).compactMap { Int($0) }
        guard teile.count >= 3, teile.count <= 7, t.count >= 10, t.first?.isNumber == true,
              (1...12).contains(teile[1]), (1...31).contains(teile[2]) else { return nil }
        var c = DateComponents()
        (c.year, c.month, c.day) = (teile[0], teile[1], teile[2])
        if teile.count >= 5 {
            guard (0..<24).contains(teile[3]), (0..<60).contains(teile[4]) else { return nil }
            (c.hour, c.minute) = (teile[3], teile[4])
        }
        guard let d = kalender.date(from: c), kalender.component(.day, from: d) == teile[2] else { return nil }
        return d
    }

    public static func istNurTag(_ t: String) -> Bool { t.range(of: #"^\d{4}-\d\d-\d\d$"#, options: .regularExpression) != nil }
}

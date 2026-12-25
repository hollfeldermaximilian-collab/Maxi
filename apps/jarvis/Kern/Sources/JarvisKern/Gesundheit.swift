import Foundation

/// Werte aus Apple Health für einen Zeitraum. nil heißt: nicht vorhanden oder nicht freigegeben. Apple verrät Apps bewusst
/// nicht, welches von beidem zutrifft, also sagt Jarvis genau das.
public struct Gesundheitswerte: Equatable, Sendable {
    public struct Training: Equatable, Sendable {
        public var name: String, beginn: Date, minuten: Int, kcal: Double?
        public init(name: String, beginn: Date, minuten: Int, kcal: Double?) {
            self.name = name; self.beginn = beginn; self.minuten = minuten; self.kcal = kcal
        }
    }
    public var tage = 1
    public var schritte: Double?
    public var streckeKm: Double?
    public var energieKcal: Double?
    /// Schlaf der Nacht (bei mehreren Tagen: Durchschnitt je Nacht mit Daten)
    public var schlafMinuten: Double?
    public var ruhepuls: Double?
    public var hrvMs: Double?
    public var gewichtKg: Double?
    public var trainings: [Training] = []
    public init() {}

    public func bericht(_ zeitraum: String, zeitzone: TimeZone = .current) -> String {
        var z: [String] = [], fehlt: [String] = []
        func nimm(_ name: String, _ wert: Double?, _ text: (Double) -> String) {
            if let wert { z.append("\(name): \(text(wert))") } else { fehlt.append(name) }
        }
        let schnitt = tage > 1
        nimm("Schritte", schritte) { "\(Self.zahl($0)) gesamt" + (schnitt ? ", \(Self.zahl($0 / Double(tage))) je Tag" : "") }
        nimm("Strecke", streckeKm) { "\(Self.zahl($0, 1)) km" }
        nimm("Aktive Energie", energieKcal) { "\(Self.zahl($0)) kcal" + (schnitt ? " gesamt" : "") }
        nimm("Schlaf", schlafMinuten) { "\(Int($0) / 60) h \(Int($0) % 60) min" + (schnitt ? " je Nacht im Schnitt" : "") }
        nimm("Ruhepuls", ruhepuls) { "\(Self.zahl($0)) Schläge/min" }
        nimm("Herzfrequenzvariabilität", hrvMs) { "\(Self.zahl($0)) ms" }
        nimm("Gewicht (letzte Messung)", gewichtKg) { "\(Self.zahl($0, 1)) kg" }
        for t in trainings.prefix(10) {
            z.append("Training: \(t.name), \(Zeit.tag(t.beginn, zeitzone)) \(Zeit.uhr(t.beginn, zeitzone)), \(t.minuten) min"
                     + (t.kcal.map { ", \(Self.zahl($0)) kcal" } ?? ""))
        }
        if trainings.isEmpty { z.append("Trainings: keine eingetragen oder nicht freigegeben") }
        if !fehlt.isEmpty { z.append("Keine Daten oder nicht freigegeben: " + fehlt.joined(separator: ", ")) }
        return "Apple Health, \(zeitraum):\n" + z.joined(separator: "\n")
    }

    static func zahl(_ d: Double, _ stellen: Int = 0) -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "de_DE")
        f.numberStyle = .decimal
        f.minimumFractionDigits = 0
        f.maximumFractionDigits = stellen
        return f.string(from: NSNumber(value: d)) ?? "\(d)"
    }

    /// iPhone und Uhr melden denselben Schlaf oft doppelt. Überlappende Abschnitte zählen nur einmal.
    public static func schlafMinuten(_ abschnitte: [(von: Date, bis: Date)]) -> Double {
        var summe = 0.0
        var ende = Date.distantPast
        for a in abschnitte.sorted(by: { $0.von < $1.von }) where a.bis > ende {
            summe += a.bis.timeIntervalSince(max(a.von, ende))
            ende = a.bis
        }
        return summe / 60
    }
}

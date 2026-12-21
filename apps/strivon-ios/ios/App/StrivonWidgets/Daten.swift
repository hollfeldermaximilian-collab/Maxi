import Foundation
import WidgetKit

// Datenstand der Widgets: Die STRIVON-App schreibt ihn als JSON in den gemeinsamen App-Group-Speicher
// (js/core/widgets.js → StrivonNative.widgetDatenSetzen). Die Widgets lesen nur – nichts verlässt das iPhone.
// Alle Felder sind optional: Fehlt etwas, zeigt das Widget „–“ oder einen Hinweis statt einer Schätzung.

enum StrivonGruppe {
    static let datenKey = "strivon.widget.daten"
    static let healthKey = "strivon.widget.health"

    /// App-Group-Kennung aus der Info.plist (group.<Bundle-ID der App>).
    static var speicher: UserDefaults? {
        guard let id = Bundle.main.object(forInfoDictionaryKey: "StrivonAppGroup") as? String,
              id.hasPrefix("group."), !id.contains("$(") else { return nil }
        return UserDefaults(suiteName: id)
    }
}

struct WModule: Decodable {
    var essen: Bool?
    var wasser: Bool?
    var ergaenzung: Bool?
    var gamification: Bool?
    var health: Bool?
}

struct WHeute: Decodable {
    var kcal: Double?
    var eiweiss: Double?
    var kohlenhydrate: Double?
    var fett: Double?
    var eintraege: Double?
    var wasser_ml: Double?
    /// Bewegung, die heute zum Kalorienziel dazukommt (aktive Energie oder Trainings, nie doppelt; aus = 0)
    var bewegung_kcal: Double?
    /// „Verbrannte Kalorien anrechnen“ ist an (dann zählt auch neuere aktive Energie aus dem Hintergrundabgleich)
    var bewegung_an: Bool?
}

struct WZiele: Decodable {
    var kcal: Double?
    var eiweiss: Double?
    var kohlenhydrate: Double?
    var fett: Double?
    var wasser_ml: Double?
}

struct WTraining: Decodable {
    var titel: String?
    var typ: String?
    var minuten: Double?
    var zeit: String?
    var uebungen: Double?
}

struct WErgaenzung: Decodable {
    var name: String?
    var dosis: String?
    var zeiten: [String]?
    var geplant: Bool?
    var genommen: Bool?
}

struct WTag: Decodable {
    var datum: String
    var training: WTraining?
    var ausgelassen: Bool?
    var erledigt: Double?
    var minuten: Double?
    var ziele: WZiele?
    var ergaenzung: [WErgaenzung]?
}

struct WSerie: Decodable {
    var tage: Double?
    var level: Double?
    var xp_im_level: Double?
    var xp_bis_naechstes: Double?
}

struct WSchritte: Decodable {
    var datum: String
    var schritte: Double?
}

struct WHealth: Decodable {
    var tag: String?
    var schritte: Double?
    var schrittziel: Double?
    var kcal_aktiv: Double?
    var schlaf_min: Double?
    var schlafindex: Double?
    var woche: [WSchritte]?
    var stand: String?
}

/// Von der App im Hintergrund nachgetragene Schritte/aktive Kalorien (Apple-Health-Hintergrundabgleich).
struct WHealthNativ: Decodable {
    var tag: String?
    var schritte: Double?
    var kcal_aktiv: Double?
    var stand: String?
}

struct WDaten: Decodable {
    var v: Double?
    var erstellt: String?
    var tag: String?
    var module: WModule?
    var heute: WHeute?
    var tage: [WTag]?
    var einheiten_pro_woche: Double?
    var serie: WSerie?
    var health: WHealth?

    static func laden() -> WDaten? {
        guard let speicher = StrivonGruppe.speicher,
              let text = speicher.string(forKey: StrivonGruppe.datenKey),
              let data = text.data(using: .utf8),
              var daten = try? JSONDecoder().decode(WDaten.self, from: data) else { return nil }
        if daten.module?.health == true,
           let ntext = speicher.string(forKey: StrivonGruppe.healthKey),
           let ndata = ntext.data(using: .utf8),
           let nativ = try? JSONDecoder().decode(WHealthNativ.self, from: ndata) {
            daten.uebernehmen(nativ)
        }
        return daten
    }

    /// Neuere Werte aus dem Hintergrundabgleich übernehmen (gleicher oder neuerer Tag).
    mutating func uebernehmen(_ n: WHealthNativ) {
        guard let nTag = n.tag, let nStand = Zeit.iso(n.stand) else { return }
        var h = health ?? WHealth()
        if let alt = h.tag, alt > nTag { return }
        if h.tag == nTag, let altStand = Zeit.iso(h.stand), altStand >= nStand { return }
        if h.tag != nTag {
            h.schlaf_min = nil
            h.schlafindex = nil
        }
        h.tag = nTag
        h.stand = n.stand
        if let s = n.schritte { h.schritte = s }
        if let k = n.kcal_aktiv { h.kcal_aktiv = k }
        health = h
        // Budget (Ziel + Bewegung) mit der neueren aktiven Energie – nie doppelt: der größere Wert zählt
        if let k = n.kcal_aktiv, k > 0, nTag == tag, var hh = heute, hh.bewegung_an == true {
            hh.bewegung_kcal = max(hh.bewegung_kcal ?? 0, k.rounded())
            heute = hh
        }
    }
}

enum Zeit {
    static func tag(_ d: Date) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone.current
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: d)
    }

    static func datum(_ s: String) -> Date? {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone.current
        f.dateFormat = "yyyy-MM-dd"
        return f.date(from: s)
    }

    static func iso(_ s: String?) -> Date? {
        guard let s = s else { return nil }
        let mitBruch = ISO8601DateFormatter()
        mitBruch.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = mitBruch.date(from: s) { return d }
        return ISO8601DateFormatter().date(from: s)
    }

    static func uhrzeit(_ d: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "de_DE")
        f.dateFormat = "HH:mm"
        return f.string(from: d)
    }

    /// „Heute“, „Morgen“ oder z. B. „Mi 23.12.“
    static func tagName(_ datum: String, heute: String) -> String {
        if datum == heute { return "Heute" }
        guard let d = Zeit.datum(datum), let h = Zeit.datum(heute) else { return datum }
        let cal = Calendar(identifier: .gregorian)
        let diff = cal.dateComponents([.day], from: h, to: d).day ?? 0
        if diff == 1 { return "Morgen" }
        if diff == -1 { return "Gestern" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "de_DE")
        f.dateFormat = "EEEEEE dd.MM."
        return f.string(from: d)
    }

    /// Wochentag kurz: Mo … So
    static func wochentag(_ datum: String) -> String {
        guard let d = Zeit.datum(datum) else { return "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "de_DE")
        f.dateFormat = "EEEEEE"
        return f.string(from: d)
    }

    static func plus(_ datum: String, _ tage: Int) -> String {
        guard let d = Zeit.datum(datum), let n = Calendar(identifier: .gregorian).date(byAdding: .day, value: tage, to: d) else { return datum }
        return Zeit.tag(n)
    }

    /// Montag der Woche (ISO, Montag = erster Tag)
    static func wochenstart(_ datum: String) -> String {
        guard let d = Zeit.datum(datum) else { return datum }
        let wd = Calendar(identifier: .gregorian).component(.weekday, from: d) // 1 = So … 7 = Sa
        return Zeit.plus(datum, -((wd + 5) % 7))
    }
}

struct StrivonEintrag: TimelineEntry {
    let date: Date
    let daten: WDaten?
}

/// Ein Zeitplan für alle Widgets: jetzt und je ein Eintrag um Mitternacht für die nächsten 7 Tage – so zeigen die
/// Widgets nach Mitternacht 0 bzw. den Plan des neuen Tages, auch wenn die App nicht geöffnet wurde.
struct StrivonZeitplan: TimelineProvider {
    func placeholder(in context: Context) -> StrivonEintrag {
        StrivonEintrag(date: Date(), daten: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (StrivonEintrag) -> Void) {
        completion(StrivonEintrag(date: Date(), daten: WDaten.laden()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<StrivonEintrag>) -> Void) {
        let daten = WDaten.laden()
        let jetzt = Date()
        let cal = Calendar.current
        var eintraege = [StrivonEintrag(date: jetzt, daten: daten)]
        var tag = cal.startOfDay(for: jetzt)
        for _ in 0..<7 {
            guard let naechster = cal.date(byAdding: .day, value: 1, to: tag) else { break }
            tag = naechster
            eintraege.append(StrivonEintrag(date: naechster.addingTimeInterval(1), daten: daten))
        }
        completion(Timeline(entries: eintraege, policy: .atEnd))
    }
}

/// Werte eines Widget-Eintrags für genau dessen Kalendertag. Gegessenes, Wasser und Abgehaktes gelten nur für den
/// Tag des Datenstands; danach zählt 0 bis zum nächsten Öffnen der App.
struct Tagesstand {
    let daten: WDaten?
    let datum: String
    let zeitpunkt: Date

    init(_ e: StrivonEintrag) {
        daten = e.daten
        zeitpunkt = e.date
        datum = Zeit.tag(e.date)
    }

    var vorhanden: Bool { daten != nil }
    var istStandTag: Bool { daten?.tag == datum }
    var tag: WTag? { tagAm(datum) }
    func tagAm(_ d: String) -> WTag? { daten?.tage?.first { $0.datum == d } }
    /// Kein Wissen über diesen Tag (Datenstand älter als die mitgelieferte Vorschau)
    var veraltet: Bool { vorhanden && tag == nil }

    var essenAn: Bool { daten?.module?.essen != false }
    var wasserAn: Bool { daten?.module?.wasser != false }
    var ergaenzungAn: Bool { daten?.module?.ergaenzung != false }
    var gamificationAn: Bool { daten?.module?.gamification != false }
    var healthAn: Bool { daten?.module?.health == true }

    var ziele: WZiele? { tag?.ziele }
    private var heute: WHeute? { istStandTag ? daten?.heute : nil }
    var kcal: Double { heute?.kcal ?? 0 }
    var eiweiss: Double { heute?.eiweiss ?? 0 }
    var kohlenhydrate: Double { heute?.kohlenhydrate ?? 0 }
    var fett: Double { heute?.fett ?? 0 }
    var eintraege: Int { Int(heute?.eintraege ?? 0) }
    var wasser: Double { heute?.wasser_ml ?? 0 }
    var wasserZiel: Double? { ziele?.wasser_ml }
    /// Bewegung von heute (nur am Tag des Datenstands; danach 0 bis zum nächsten Öffnen der App)
    var bewegung: Double { max(0, heute?.bewegung_kcal ?? 0) }
    /// Kalorienbudget = Ziel + Bewegung – die rote Linie der Ringe; ohne Ziel nil
    var kcalBudget: Double? {
        guard let z = ziele?.kcal, z > 0 else { return nil }
        return z + bewegung
    }

    var ergaenzung: [WErgaenzung] {
        (tag?.ergaenzung ?? []).map { e in
            var x = e
            if !istStandTag { x.genommen = false }
            return x
        }
    }

    var health: WHealth? {
        guard healthAn, let h = daten?.health, h.tag == datum else { return nil }
        return h
    }

    var stand: Date? { Zeit.iso(daten?.erstellt) }
    var standText: String {
        guard let s = stand else { return "" }
        return Calendar.current.isDate(s, inSameDayAs: zeitpunkt) ? "Stand \(Zeit.uhrzeit(s))" : ""
    }

    /// Tage der aktuellen Woche (Mo–So)
    var woche: [String] {
        let start = Zeit.wochenstart(datum)
        return (0..<7).map { Zeit.plus(start, $0) }
    }

    /// Die letzten 7 Tage bis heute
    var letzteSieben: [String] { (0..<7).map { Zeit.plus(datum, $0 - 6) } }

    func erledigt(_ d: String) -> Int {
        guard d <= datum, let t = tagAm(d) else { return 0 }
        if let s = daten?.tag, d > s { return 0 }
        return Int(t.erledigt ?? 0)
    }

    func minuten(_ d: String) -> Int {
        guard d <= datum, let t = tagAm(d) else { return 0 }
        if let s = daten?.tag, d > s { return 0 }
        return Int(t.minuten ?? 0)
    }
}

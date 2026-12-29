import Foundation

/// Der Tagesbericht ohne die Seite: für den Kurzbefehl am Morgen, wenn Ion im Hintergrund spricht. Höchstens fünf Sätze, nur Wirkliches.
/// Derselbe Aufbau wie `tagesText` in 08-uhren.js.
public enum Bericht {
    /// - Parameters:
    ///   - wetter: Antwort von `wetter.lesen` oder nichts
    ///   - termine: Antwort von `kalender.lesen` für heute; nil, wenn der Kalender nicht gelesen werden darf
    ///   - listen: liefert eine Liste der Ablage
    public static func text(jetzt: Date = Date(), kalender: Calendar = .current, wetter: Wert, termine: [Wert]?, listen: (String) -> [Wert]) -> String {
        var k = kalender
        k.locale = Locale(identifier: "de_DE")
        let heute = k.startOfDay(for: jetzt), morgen = k.date(byAdding: .day, value: 1, to: heute) ?? heute.addingTimeInterval(86_400)
        let einst = listen("einst").first { $0["id"].alsText == "haupt" } ?? .nichts
        var s: [String] = []

        let f = DateFormatter()
        (f.locale, f.calendar, f.timeZone, f.dateFormat) = (k.locale, k, k.timeZone, "EEEE, d. MMMM")
        let stunde = k.component(.hour, from: jetzt), gruss = stunde < 11 ? "Guten Morgen" : stunde < 18 ? "Guten Tag" : "Guten Abend"
        let anrede = [einst["anrede"].wort, einst["name"].wort].compactMap { $0 }.first { !$0.isEmpty }
        s.append("\(gruss)\(anrede.map { ", " + $0 } ?? ""). Es ist \(f.string(from: jetzt)).")

        if let w = wettersatz(wetter, tag: Zeit.tag(jetzt, kalender: k)) { s.append(w) }

        // Was schon länger als eine halbe Stunde läuft, gehört nicht mehr auf den Plan.
        var plan: [(Date, String)] = (termine ?? []).compactMap { t in
            guard let titel = t["titel"].wort, let d = Zeit.lies(t["beginn"], kalender: k) else { return nil }
            if t["ganztaegig"].alsJa == true { return (heute, titel) }
            return d > jetzt.addingTimeInterval(-1800) && d < morgen ? (d, "\(titel) um \(uhr(d, k))") : nil
        }
        plan += listen("fristen").compactMap { e in
            guard e["art"].alsText == "Termin", let roh = e["datum"].wort, !Zeit.istNurTag(roh), let d = Zeit.lies(roh, kalender: k), d > jetzt.addingTimeInterval(-1800), d < morgen, let n = e["name"].wort else { return nil }
            return (d, "\(n) um \(uhr(d, k))")
        }
        plan.sort { $0.0 < $1.0 }
        let namen = plan.map(\.1)
        if !namen.isEmpty { s.append("Auf dem Plan \(namen.count == 1 ? "steht" : "stehen") \(aufzaehlung(Array(namen.prefix(5))))\(namen.count > 5 ? " und \(namen.count - 5) weitere" : "").") }
        else if termine != nil { s.append("Termine gibt es heute keine.") }

        let faellig = (listen("fristen").filter { !["Termin", "Geburtstag"].contains($0["art"].alsText ?? "") }.map { ($0["name"], $0["datum"]) } + listen("aufgaben").filter { $0["fertig"].alsJa != true }.map { ($0["text"], $0["frist"]) }).compactMap { n, d -> String? in
            guard let n = n.wort, let z = Zeit.lies(d, kalender: k), z < morgen else { return nil }
            return n
        }
        if !faellig.isEmpty { s.append("Fällig \(faellig.count == 1 ? "ist" : "sind") \(aufzaehlung(Array(faellig.prefix(4)))).") }

        let geburtstage = listen("fristen").compactMap { e -> String? in
            guard e["art"].alsText == "Geburtstag", let d = Zeit.lies(e["datum"], kalender: k) else { return nil }
            return k.dateComponents([.month, .day], from: d) == k.dateComponents([.month, .day], from: jetzt) ? e["name"].wort : nil
        }
        if !geburtstage.isEmpty { s.append("\(aufzaehlung(Array(geburtstage.prefix(3)))) \(geburtstage.count == 1 ? "hat" : "haben") heute Geburtstag.") }
        return s.joined(separator: " ")
    }

    static func wettersatz(_ w: Wert, tag: String) -> String? {
        guard let g = w["jetzt"]["grad"].alsZahl else { return nil }
        let ort = w["ort"].wort, t = w["tage"].elemente.first { $0["tag"].alsText == tag } ?? .nichts
        func grad(_ z: Double) -> String { z < 0 ? "minus \(Int(-z))" : "\(Int(z))" }
        var s = "\(ort.map { "In \($0)" } ?? "Draußen") \(abs(g) == 1 ? "ist" : "sind") es gerade \(grad(g)) Grad"
        if let l = w["jetzt"]["lage"].wort { s += ", \(l)" }
        if let h = t["max"].alsZahl { s += h > g ? ", heute werden es bis zu \(grad(h))" : ", wärmer wird es heute nicht" }
        if let r = t["regen"].alsZahl, r >= 50 { s += ", mit \(Int(r)) Prozent Regenwahrscheinlichkeit" }
        return s + "."
    }
    static func uhr(_ d: Date, _ k: Calendar) -> String {
        let h = k.component(.hour, from: d), m = k.component(.minute, from: d)
        return m == 0 ? "\(h) Uhr" : "\(h) Uhr \(m)"
    }
    static func aufzaehlung(_ l: [String]) -> String { l.count < 2 ? l.first ?? "" : l.dropLast().joined(separator: ", ") + " und " + l.last! }
}

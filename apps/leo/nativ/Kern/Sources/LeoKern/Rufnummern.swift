import Foundation

public struct Rufnummer: Equatable, Sendable {
    public enum Art: Equatable, Sendable { case normal, notruf, kurzwahl, kostenpflichtig }
    /// Zum Wählen: `+49171…` oder die Kurz-/Notrufnummer, wie sie ist.
    public var waehlbar: String
    public var art: Art


    /// Zum Vorlesen und Vergleichen: nur Ziffern, ohne Plus.
    public var ziffern: String { waehlbar.filter(\.isNumber) }
    /// Die letzten neun Ziffern genügen, um dieselbe Nummer in anderer Schreibweise zu erkennen.
    public static func gleich(_ a: String, _ b: String) -> Bool {
        let x = a.filter(\.isNumber).suffix(9), y = b.filter(\.isNumber).suffix(9)
        return x.count >= 6 && x == y
    }
}

public enum Rufnummern {
    public static let vorwahlen = ["DE": "+49", "AT": "+43", "CH": "+41", "LI": "+423", "LU": "+352"]

    private static let notrufe: Set<String> = ["110", "112", "116116", "116117", "144", "133", "122", "117", "118", "911", "999"]
    private static let teuer: [String: [String]] = [
        "+49": ["900", "190", "180", "137", "138", "118", "19", "12"],
        "+43": ["900", "901", "930", "931", "939", "810", "820", "821", "828"],
        "+41": ["900", "901", "906"]
    ]
    /// Satelliten- und internationale Mehrwertnetze
    private static let teuerWeltweit = ["+881", "+882", "+883", "+870", "+979"]

    public static func lies(_ roh: String, land: String) -> Rufnummer? {
        // Endziffern hinter Komma, Semikolon oder Raute (Durchwahltöne) bleiben weg.
        var t = roh.split(whereSeparator: { ",;#".contains($0) }).first.map(String.init) ?? ""
        t = t.replacingOccurrences(of: "(0)", with: "").trimmingCharacters(in: .whitespaces)
        let plus = t.hasPrefix("+") || t.hasPrefix("＋")
        guard !t.contains(where: { $0.isLetter }) else { return nil }
        let ziffern = String(t.unicodeScalars.filter { (48...57).contains($0.value) })
        guard !ziffern.isEmpty else { return nil }
        if !plus, notrufe.contains(ziffern) { return Rufnummer(waehlbar: ziffern, art: .notruf) }

        let vorwahl = vorwahlen[land.uppercased()] ?? "+49"
        var e164: String
        if plus { e164 = "+" + ziffern }
        else if ziffern.hasPrefix("00") { e164 = "+" + ziffern.dropFirst(2) }
        else if ziffern.hasPrefix("0") { e164 = vorwahl + ziffern.dropFirst() }
        else {
            // Ohne Vorwahl: Kurzwahl oder Ortsnetz. Auskunftsdienste (118xx) sind teuer.
            if ziffern.hasPrefix("118"), ziffern.count >= 5 { return Rufnummer(waehlbar: ziffern, art: .kostenpflichtig) }
            return ziffern.count >= 3 ? Rufnummer(waehlbar: ziffern, art: .kurzwahl) : nil
        }
        // Manche schreiben +49 0171 …
        for v in vorwahlen.values where e164.hasPrefix(v + "0") && v != "+423" && v != "+352" { e164 = v + e164.dropFirst(v.count + 1) }
        guard (8...16).contains(e164.count) else { return nil }
        let kostet = teuerWeltweit.contains { e164.hasPrefix($0) }
            || teuer.contains { v, liste in liste.contains { e164.hasPrefix(v + $0) } }
        return Rufnummer(waehlbar: e164, art: kostet ? .kostenpflichtig : .normal)
    }
}

import Foundation

/// „Hey Ion“ am Anfang eines erkannten Satzes.
public enum Rufwort {
    private static let anrede = #"(?:hey|hei|hej|hi|hay|ey|he|hallo|okay|ok)"#
    /// So schreibt die Erkennung „Ion“, wenn sie es nicht kennt.
    private static let name = #"(?:ion|i[- ]?on|jon|john|jonn|eon|aion|ayon|ijon|iron|ian|orion)"#
    private static let muster = try! NSRegularExpression(pattern: "^\\W*\(anrede)[\\s,.!]+\(name)(?![\\p{L}\\p{N}])[\\s,.!?:–-]*", options: [.caseInsensitive])

    /// Was nach dem Rufwort im selben Atemzug folgte (auch leer). `nil`: Ion war nicht gemeint.
    public static func rest(_ text: String) -> String? {
        let n = text as NSString
        guard let t = muster.firstMatch(in: text, range: NSRange(location: 0, length: n.length)) else { return nil }
        return n.substring(from: t.range.upperBound).trimmingCharacters(in: .whitespacesAndNewlines)
    }
    /// Könnte aus dem Anfang noch ein Ruf werden? Dann noch nicht verwerfen.
    public static func moeglich(_ text: String) -> Bool {
        let t = text.lowercased().trimmingCharacters(in: CharacterSet.letters.inverted)
        return t.count < 14 && ["hey", "hei", "hej", "hi", "hay", "ey", "he", "hallo", "okay", "ok"].contains { t == $0 || t.hasPrefix($0 + " ") || $0.hasPrefix(t) }
    }
}

/// Was die App hört. Bleibt nach einem Neustart erhalten.
public enum Ohrmodus: String, Sendable, CaseIterable { case stumm, bereit, offen }

/// Findet Beginn und Ende von Gesprochenem am Pegel, damit im Leerlauf keine Erkennung läuft.
public struct Sprechpause: Sendable {
    public enum Meldung: Equatable, Sendable { case beginnt, endet }
    /// Pegel in Dezibel, der als Grundrauschen gilt. Folgt leiser Umgebung schnell, lauter langsam.
    public private(set) var grund: Double = -55
    public private(set) var spricht = false
    private var ueber = 0.0, unter = 0.0
    private let beginn: Double
    /// So lange Stille beendet den Satz. Darf sich ändern, während jemand spricht (siehe `Geduld`).
    public var ende: Double

    /// - Parameters:
    ///   - beginn: So viele Sekunden muss es laut sein.
    ///   - ende: So lange Stille beendet den Satz.
    public init(beginn: Double = 0.06, ende: Double = 0.9) { self.beginn = beginn; self.ende = ende }

    public static func pegel(_ p: UnsafeBufferPointer<Float>) -> Double {
        guard !p.isEmpty else { return -120 }
        var s: Float = 0
        for v in p { s += v * v }
        return 10 * log10(Double(s) / Double(p.count) + 1e-12)
    }

    public mutating func nimm(_ db: Double, dauer: Double) -> Meldung? {
        let laut = db > max(grund + 9, -52)
        if !laut || !spricht { grund += (db - grund) * min(1, dauer * (db < grund ? 4 : 0.25)); grund = min(max(grund, -75), -25) }
        if laut { ueber += dauer; unter = 0 } else { unter += dauer; if unter > 0.1 { ueber = 0 } }
        if !spricht, ueber >= beginn { spricht = true; return .beginnt }
        if spricht, unter >= ende { spricht = false; ueber = 0; return .endet }
        return nil
    }
}

/// Die letzten Sekunden Ton, nur im Speicher. Damit fehlt nach „Hey Ion“ kein Wort.
public struct Ringpuffer: Sendable {
    private var werte: [Float]
    private var stelle = 0, voll = false
    public init(anzahl: Int) { werte = .init(repeating: 0, count: max(1, anzahl)) }
    public mutating func nimm(_ p: UnsafeBufferPointer<Float>) {
        for v in p { werte[stelle] = v; stelle += 1; if stelle == werte.count { stelle = 0; voll = true } }
    }
    /// Inhalt in zeitlicher Folge.
    public var inhalt: [Float] { voll ? Array(werte[stelle...] + werte[..<stelle]) : Array(werte[..<stelle]) }
    /// Überschreibt auch, was darin stand.
    public mutating func leere() { for i in werte.indices { werte[i] = 0 }; stelle = 0; voll = false }
}

/// Wie lange nach dem letzten Wort noch gewartet wird. Vollständige kurze Befehle gelten sofort, offene Enden bekommen Zeit.
public enum Geduld {
    private static func muster(_ m: String) -> NSRegularExpression { try! NSRegularExpression(pattern: m, options: [.caseInsensitive]) }
    private static func passt(_ m: NSRegularExpression, _ t: String) -> Bool { m.firstMatch(in: t, range: NSRange(location: 0, length: (t as NSString).length)) != nil }
    /// „mach das Licht an“: Das abgetrennte Wort am Ende schließt den Satz.
    private static let getrennt = muster(#"^(?:bitte )?(?:ruf|hör|mach|schalt|stell|leg|trag|sag|lies|hak|nimm|füg|schreib|halt|häng|bring|setz|gib|spiel|brich|schau|sieh|teil|richt)\w*\s.+\s(?:an|auf|ab|aus|ein|vor|mit|zu|um|hinzu|dazu|zurück|weiter|weg|nach|bei|los|durch)$"#)
    private static let offen = muster(#"(?:^|\s)(?:und|oder|aber|sondern|dass|weil|wenn|ob|als|wie|der|die|das|den|dem|des|ein|eine|einen|einem|einer|mein|meine|meinen|meinem|meiner|dein|deine|mit|ohne|für|auf|an|in|im|am|um|zu|zum|zur|von|vom|bei|beim|nach|vor|über|unter|bis|ab|per|noch|also|äh+m*|hm+|nämlich|ist|sind|hat|kann|soll|möchte|will|erinnere|erinner|schreib|schreibe|sag|frag|ruf|rufe|stell|stelle|setz|setze|spiel|spiele|öffne|übersetze|timer|wecker|termin)$"#)
    private static let rund = muster(#"^(?:ja|nein|nö|jep|genau|richtig|stopp?|halt|danke|weiter|lauter|leiser|pause|lagebericht|hilfe|wie bitte|noch ?mal|alle|beide|alles|wie spät ist es|wie ?viel uhr ist es|guten morgen|gute nacht|hallo|senden|abbrechen|erledigt|das war'?s)$|(?:^|\s)(?:minuten?|stunden?|sekunden?|uhr|prozent|euro|grad|heute|morgen|übermorgen|bitte|erledigt|einkaufsliste|aufgabenliste|spotify|whatsapp|wetter|geburtstag|bescheid|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)$"#)

    /// Sekunden Stille, bis der Satz als beendet gilt.
    public static func sekunden(_ text: String) -> Double {
        let ohne = Rufwort.rest(text) ?? text
        let t = ohne.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines.union(.punctuationCharacters))
        // Nur „Hey Ion“: kurz abwarten, ob noch etwas kommt.
        if t.isEmpty { return 0.7 }
        if passt(getrennt, t) { return 0.45 }
        if passt(offen, t) { return 1.6 }
        if passt(rund, t) { return 0.45 }
        return t.split(separator: " ").count > 12 ? 0.9 : 0.7
    }
}

/// Unterscheidet den Nutzer von Ions eigener Stimme, die trotz Echounterdrückung im Mikrofon landen kann.
public enum Echo {
    private static func worte(_ t: String) -> [String] { t.lowercased().components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty } }

    /// Ist das Gehörte nur, was Ion gerade selbst gesagt hat? Kurze Einwürfe wie „stopp“ zählen nie als Echo, außer Ion sagt genau das.
    public static func istEigenes(_ gehoert: String, _ gesagt: String) -> Bool {
        let g = worte(gehoert), s = worte(gesagt)
        guard !g.isEmpty, !s.isEmpty else { return false }
        // Längste gemeinsame Folge: Reihenfolge zählt, einzelne Hörfehler nicht.
        var z = [Int](repeating: 0, count: s.count + 1)
        for a in g {
            var diagonal = 0
            for (i, b) in s.enumerated() {
                let oben = z[i + 1]
                z[i + 1] = aehnlich(a, b) ? diagonal + 1 : max(oben, z[i])
                diagonal = oben
            }
        }
        return Double(z[s.count]) / Double(g.count) >= (g.count < 3 ? 1 : 0.7)
    }
    private static func aehnlich(_ a: String, _ b: String) -> Bool {
        if a == b { return true }
        guard a.count > 4, b.count > 4 else { return false }
        return a.prefix(4) == b.prefix(4) && abs(a.count - b.count) < 4
    }
}

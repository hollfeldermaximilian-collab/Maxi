import Foundation

/// „Hey Leo“ am Anfang eines erkannten Satzes.
public enum Rufwort {
    private static let anrede = #"(?:hey+|hei|hej|hay|hai|hi|ey|he|hä|key|hallo|okay|ok)"#
    /// So schreibt die Erkennung „Leo“, wenn sie es nicht kennt.
    private static let name = #"(?:leo|lio|le[- ]o|leeo|leoh|léo|leos)"#
    /// In einem Wort geschrieben: „Helio, wie spät …“
    private static let kleb = #"(?:(?:h(?:ey|ei|ay|ai|i|e|ä)|k(?:ey|ei|ay|e|a|y)|t(?:e|ay)|d(?:e|ay)|e|ei|ey|a|ä|ae|ay|pa)-?(?:leo|lio))"#
    private static let muster = try! NSRegularExpression(pattern: "^\\W*(?:\(anrede)[\\s,.!]+\(name)|\(kleb))(?![\\p{L}\\p{N}])[\\s,.!?:–-]*", options: [.caseInsensitive])

    /// Was nach dem Rufwort im selben Atemzug folgte (auch leer). `nil`: Leo war nicht gemeint.
    public static func rest(_ text: String) -> String? {
        let n = text as NSString
        guard let t = muster.firstMatch(in: text, range: NSRange(location: 0, length: n.length)) else { return nil }
        return n.substring(from: t.range.upperBound).trimmingCharacters(in: .whitespacesAndNewlines)
    }
    /// Wie `rest`, aber an jedem Satzanfang: „Moment. Hey Leo, wie spät ist es?“
    public static func imText(_ text: String) -> String? {
        if let r = rest(text) { return r }
        let z = Array(text)
        for i in z.indices.dropLast() where ".!?…".contains(z[i]) && z[i + 1].isWhitespace { if let r = rest(String(z[(i + 1)...])) { return r } }
        return nil
    }
    /// Was sie noch daraus macht. Gilt nur, wenn der Baustein den Ruf schon gehört hat: „Hey Rio“ allein ist kein Ruf.
    private static let verhoert = #"(?:\#(name)|lea|leah|leu|li|lee?|leh|lia|lyo|rio|neo|lilo|eo|io)"#
    private static let irgendwo = try! NSRegularExpression(pattern: "(?<![\\p{L}\\p{N}])(?:\(anrede)[\\s,.!]+\(verhoert)|\(kleb))(?![\\p{L}\\p{N}])[\\s,.!?:–-]*", options: [.caseInsensitive])
    /// So schreibt die Erkennung den Ruf, wenn sie ihn für ein einziges oder ein anderes Wort hält: „Heile, wie …“, „Helium …“.
    private static let verklebt = try! NSRegularExpression(pattern: "^\\W*(?:\(name)|h(?:ei|e|ai)(?:le?|lle(?: er)?|li|lium|lia|lier|ligen|yo)|haile|tello|eyo|pilo|clio|kelia|(?:hey|hei|hej|hay)(?:[\\s,.!]+(?:lehn|leg|ja|du|oh?|theo|leon))?)(?![\\p{L}\\p{N}])[\\s,.!?:–-]*", options: [.caseInsensitive])

    /// Steht der Ruf irgendwo im Text? Nur fragen, wenn schon feststeht, dass er gefallen ist oder sein könnte.
    public static func enthalten(_ text: String) -> Bool { irgendwo.firstMatch(in: text, range: NSRange(location: 0, length: (text as NSString).length)) != nil }

    private static let anklang = try! NSRegularExpression(pattern: "(?<![\\p{L}\\p{N}])(?:\(anrede)|ha+i?|he+[iy]?|hi+|\(verhoert)|\(kleb))(?![\\p{L}\\p{N}])", options: [.caseInsensitive])
    /// Läuft gerade ein anderer Satz, etwa im Fernsehen, und klingt nichts am Ende nach einem Ruf? Dann hat sich der Baustein wohl verhört.
    /// Gerufen wird fast immer nach einer Pause, also am Anfang; dort und bei zwei, drei Wörtern gilt der Baustein allein.
    public static func mitten(_ text: String) -> Bool {
        let w = text.split(whereSeparator: \.isWhitespace)
        guard w.count > 3 else { return false }
        let ende = w.suffix(4).joined(separator: " ")
        return anklang.firstMatch(in: ende, range: NSRange(location: 0, length: (ende as NSString).length)) == nil
    }

    /// Was nach dem Rufwort kam, wenn schon feststeht, dass es gefallen ist, gleich wie die Erkennung es geschrieben hat.
    public static func ohne(_ text: String) -> String {
        if let r = imText(text) { return r }
        let n = text as NSString, ganz = NSRange(location: 0, length: n.length)
        guard let t = irgendwo.firstMatch(in: text, range: ganz) ?? verklebt.firstMatch(in: text, range: ganz) else { return text.trimmingCharacters(in: .whitespacesAndNewlines) }
        return n.substring(from: t.range.upperBound).trimmingCharacters(in: .whitespacesAndNewlines)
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
    /// Die leisesten Augenblicke der letzten zwei Sekunden. Rede hat immer Lücken, ein Lüfter nicht.
    private var tiefen: [Double] = [], tief = 0.0, fenster = 0.0
    private let beginn: Double
    /// So lange Stille beendet den Satz. Darf sich ändern, während jemand spricht (siehe `Geduld`).
    public var ende: Double

    /// - Parameters:
    ///   - beginn: So viele Sekunden muss es laut sein.
    ///   - ende: So lange Stille beendet den Satz.
    public init(beginn: Double = 0.06, ende: Double = 0.9) { self.beginn = beginn; self.ende = ende }

    /// Jemand spricht sicher schon, etwa weil das Rufwort eben erkannt wurde.
    public mutating func sprichtNun() { spricht = true; unter = 0 }
    /// Der nächste Satz zählt neu; das Grundrauschen bleibt bekannt.
    public mutating func vonVorn(ende: Double) { spricht = false; ueber = 0; unter = 0; self.ende = ende }

    public static func pegel(_ p: UnsafeBufferPointer<Float>) -> Double {
        guard !p.isEmpty else { return -120 }
        var s: Float = 0
        for v in p { s += v * v }
        return 10 * log10(Double(s) / Double(p.count) + 1e-12)
    }

    public mutating func nimm(_ db: Double, dauer: Double) -> Meldung? {
        tief = min(tief, db)
        fenster += dauer
        if fenster >= 0.4 {
            tiefen.append(tief)
            if tiefen.count > 5 { tiefen.removeFirst() }
            tief = 0
            fenster = 0
            if tiefen.count == 5, let t = tiefen.min(), t > grund { grund = min(t, -25) }
        }
        let laut = db > max(grund + 9, -52)
        if !laut || !spricht { grund += (db - grund) * min(1, dauer * (db < grund ? 4 : 0.25)); grund = min(max(grund, -75), -25) }
        if laut { ueber += dauer; unter = 0 } else { unter += dauer; if unter > 0.1 { ueber = 0 } }
        if !spricht, ueber >= beginn { spricht = true; return .beginnt }
        if spricht, unter >= ende { spricht = false; ueber = 0; return .endet }
        return nil
    }
}

/// Die letzten Sekunden Ton, nur im Speicher. Damit fehlt nach „Hey Leo“ kein Wort.
public struct Ringpuffer: Sendable {
    private var werte: [Float]
    private var stelle = 0, voll = false
    public init(anzahl: Int) { werte = .init(repeating: 0, count: max(1, anzahl)) }
    public mutating func nimm(_ p: UnsafeBufferPointer<Float>) {
        for v in p { werte[stelle] = v; stelle += 1; if stelle == werte.count { stelle = 0; voll = true } }
    }
    /// Inhalt in zeitlicher Folge.
    public var inhalt: [Float] { voll ? Array(werte[stelle...] + werte[..<stelle]) : Array(werte[..<stelle]) }
    /// Vergisst alles bis auf die letzten `anzahl` Werte.
    public mutating func behalte(_ anzahl: Int) { let rest = Array(inhalt.suffix(anzahl)); leere(); rest.withUnsafeBufferPointer { nimm($0) } }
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
        // Nur „Hey Leo“: kurz abwarten, ob noch etwas kommt.
        if t.isEmpty { return 0.7 }
        if passt(getrennt, t) { return 0.45 }
        if passt(offen, t) { return 1.6 }
        if passt(rund, t) { return 0.45 }
        return t.split(separator: " ").count > 12 ? 0.9 : 0.7
    }
}

/// Unterscheidet den Nutzer von Leos eigener Stimme, die trotz Echounterdrückung im Mikrofon landen kann.
public enum Echo {
    private static func worte(_ t: String) -> [String] { t.lowercased().components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty } }

    /// Ist das Gehörte nur, was Leo gerade selbst gesagt hat? Kurze Einwürfe wie „stopp“ zählen nie als Echo, außer Leo sagt genau das.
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

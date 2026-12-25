import Foundation

public enum Weckwort {
    private static let formen: Set<String> = ["jarvis", "javis", "jarwis", "jarvi", "jervis", "jarves", "jarviss", "dscharwis", "tscharwis", "charvis", "garvis"]

    /// Sucht das (letzte) „Jarvis“ und gibt zurück, was danach gesagt wurde. nil: Weckwort nicht gefallen.
    public static func befehl(in gesagt: String) -> String? {
        var ergebnis: String?
        var i = gesagt.startIndex
        while i < gesagt.endIndex {
            guard gesagt[i].isLetter else { i = gesagt.index(after: i); continue }
            var j = i
            while j < gesagt.endIndex, gesagt[j].isLetter { j = gesagt.index(after: j) }
            if formen.contains(gesagt[i..<j].lowercased()) { ergebnis = String(gesagt[j...]) }
            i = j
        }
        return ergebnis?.trimmingCharacters(in: CharacterSet(charactersIn: " ,.!?:;–-\n"))
    }

    /// „Stopp“, „Danke, das reicht“: Jarvis soll schweigen, statt es als Frage weiterzugeben.
    public static func istStopp(_ gesagt: String) -> Bool {
        let w = Kontaktsuche.einfach(gesagt)
        return ["stopp", "stop", "halt", "ruhe", "still", "sei still", "abbrechen", "abbruch", "danke das reicht", "das reicht", "genug", "schweig", "pause"].contains(w)
    }
}

/// Zerlegt den einlaufenden Text in Sätze, damit Jarvis zu sprechen beginnt, bevor die Antwort fertig ist.
public struct Satzteiler: Sendable {
    private var puffer = ""
    private static let kuerzel: Set<String> = ["z", "b", "d", "h", "u", "a", "o", "ä", "s", "ca", "bzw", "etc", "usw", "nr", "dr", "prof", "hr", "fr", "str", "min", "max", "evtl", "ggf", "inkl", "vgl", "st", "mio", "mrd", "tel", "abs", "j", "r", "v", "i"]

    public init() {}

    public mutating func fuege(_ text: String) -> [String] {
        puffer += text
        var saetze: [String] = []
        while let ende = Self.satzende(puffer) {
            let s = String(puffer[..<ende]).trimmingCharacters(in: .whitespacesAndNewlines)
            puffer = String(puffer[ende...])
            if !s.isEmpty { saetze.append(s) }
        }
        return saetze
    }

    public mutating func rest() -> String? {
        defer { puffer = "" }
        let s = puffer.trimmingCharacters(in: .whitespacesAndNewlines)
        return s.isEmpty ? nil : s
    }

    /// Satzzeichen zählen erst, wenn das nächste Zeichen da ist: „3.5“, „z. B.“ und „25. Dezember“ sind keine Satzenden.
    private static func satzende(_ t: String) -> String.Index? {
        var i = t.startIndex
        while i < t.endIndex {
            let c = t[i], n = t.index(after: i)
            if c == "\n" { return n }
            if ".!?…".contains(c), n < t.endIndex, t[n].isWhitespace || "“\"»)".contains(t[n]) {
                var j = n
                while j < t.endIndex, "“\"»)".contains(t[j]) { j = t.index(after: j) }
                guard j < t.endIndex else { return nil }
                if c != "." { return j }
                let wort = t[..<i].reversed().prefix { $0.isLetter || $0.isNumber }
                let w = String(wort.reversed()).lowercased()
                if !(w.isEmpty || kuerzel.contains(w) || (w.count <= 2 && w.allSatisfy(\.isNumber))) { return j }
            }
            i = n
        }
        return nil
    }

    /// Macht Text vorlesbar: ohne Markdown, Links und Emojis; Einheiten ausgeschrieben, wo die Stimme sonst stolpert.
    public static func vorlesbar(_ s: String) -> String {
        var t = s.replacingOccurrences(of: #"\[([^\]]*)\]\([^)]*\)"#, with: "$1", options: .regularExpression)
            .replacingOccurrences(of: #"https?://\S+"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: #"(?m)^\s*(#+|[-*•])\s+"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: #"(?<=\d)\s*°C"#, with: " Grad", options: .regularExpression)
            .replacingOccurrences(of: #"(?<=\d)\s*km/h"#, with: " Kilometer pro Stunde", options: .regularExpression)
            .replacingOccurrences(of: "J.A.R.V.I.S.", with: "Jarvis")
        t = String(t.unicodeScalars.filter { !"*_`#".unicodeScalars.contains($0) && !(($0.properties.isEmoji && $0.value > 0x2300) || $0.value == 0xFE0F) })
        return t.replacingOccurrences(of: #"[ \t]{2,}"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

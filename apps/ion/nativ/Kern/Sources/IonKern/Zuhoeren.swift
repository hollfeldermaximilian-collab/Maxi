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
    private let beginn: Double, ende: Double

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
    public mutating func leere() { for i in werte.indices { werte[i] = 0 }; stelle = 0; voll = false }
}

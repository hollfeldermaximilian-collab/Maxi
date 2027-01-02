import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

/// Was Leo beim Hinsehen weglässt und worauf er achtet: Geheimes im Text, der nötige Ausschnitt, Dialoge und das gemeinte Fenster.
/// Dieselben Regeln stehen in `Windows/Kern/Sicht.cs`.
public enum Geheimtext {
    public static let ersatz = "geschwärzt", hoechstens = 40_000

    /// Zugangsschlüssel verraten sich durch ihren Anfang. Zufällig aussehende Folgen allein zählen nicht, sonst fehlte jede zweite Adresse.
    private static let schluessel = try? NSRegularExpression(pattern: [
        #"\bsk-[A-Za-z0-9_-]{16,}"#, #"\b(?:sk|pk|rk|whsec)_(?:live_|test_)?[A-Za-z0-9]{16,}"#, #"\bgh[opsur]_[A-Za-z0-9]{20,}"#, #"\bgithub_pat_[A-Za-z0-9_]{20,}"#, #"\bglpat-[A-Za-z0-9_-]{16,}"#,
        #"\bxox[abeoprs]-[A-Za-z0-9-]{10,}"#, #"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"#, #"\bAIza[A-Za-z0-9_-]{30,}"#, #"\bhf_[A-Za-z0-9]{20,}"#, #"\bnpm_[A-Za-z0-9]{30,}"#, #"\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}"#,
        #"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}"#, #"-----BEGIN [A-Z ]*PRIVATE KEY-----"#, #"\b[Bb]earer\s+(?=[^\s]*[0-9])[A-Za-z0-9._~+/=-]{20,}"#,
        #"\b(?i:pass(?:wor[dt]|phrase|code)|kennwort|api[ _-]?key|secret|token|pin|puk|cvc|cvv)["']?\s*[:=]\s*["']?(?=[^\s"']*[0-9])[^\s"']{3,}"#
    ].joined(separator: "|"))
    private static let karten = try? NSRegularExpression(pattern: #"(?<![0-9])[1-9](?:[ \u00A0-]?[0-9]){12,18}(?![0-9])"#)
    private static let konten = try? NSRegularExpression(pattern: #"(?<![A-Za-z0-9])[A-Za-z]{2}[0-9]{2}(?:[ \u00A0-]?[A-Za-z0-9]){11,30}"#)

    /// Wo im Text Schlüssel, Kartennummern oder IBANs stehen.
    public static func stellen(_ t: String) -> [NSRange] {
        let s = t as NSString
        guard s.length >= 6 else { return [] }
        let ganz = NSRange(location: 0, length: min(s.length, hoechstens))
        var l = schluessel?.matches(in: t, range: ganz).map(\.range) ?? []
        for m in karten?.matches(in: t, range: ganz) ?? [] where Steuern.geheimerText(s.substring(with: m.range)) { l.append(m.range) }
        for m in konten?.matches(in: t, range: ganz) ?? [] {
            // Hinter der IBAN geht der Satz oft ohne Satzzeichen weiter. Es zählt das längste Stück, das aufgeht.
            var n = m.range.length
            while n >= 15 {
                let r = NSRange(location: m.range.location, length: n), k = s.substring(with: r)
                if k.last?.isWhitespace == false, Steuern.istIban(k) { l.append(r); break }
                n -= 1
            }
        }
        return l.sorted { $0.location < $1.location }
    }
    public static func drin(_ t: String) -> Bool { !stellen(t).isEmpty || Steuern.geheimerText(String(t.prefix(hoechstens))) }
}

/// Welches Stück des Bildschirms nötig ist, um mit dem vorderen Fenster zu arbeiten.
public enum Ausschnitt {
    public static let rand = 14.0, kleinB = 360.0, kleinH = 260.0, fast = 0.85

    /// - Parameters:
    ///   - fenster: das Fenster, in dem gearbeitet wird
    ///   - davor: was darüber liegt, von unten nach oben: Menüs, Blätter, Dialoge, auch von anderen Programmen
    /// - Returns: `nil`, wenn der ganze Bildschirm genauso gut ist
    public static func waehle(_ schirm: CGRect, _ fenster: CGRect, davor: [CGRect] = []) -> CGRect? {
        func schnitt(_ r: CGRect) -> CGRect? { let s = r.intersection(schirm); return s.isNull || s.width < 2 || s.height < 2 ? nil : s }
        guard schirm.width > 0, schirm.height > 0, var r = schnitt(fenster) else { return nil }
        // Ein Menü darf über den Rand des Fensters hinausgehen, dann gehört es ganz dazu.
        for d in davor { if let s = schnitt(d), s.insetBy(dx: -4, dy: -4).intersects(r) { r = r.union(s) } }
        r = r.insetBy(dx: -rand, dy: -rand)
        if r.width < kleinB { r = r.insetBy(dx: (r.width - kleinB) / 2, dy: 0) }
        if r.height < kleinH { r = r.insetBy(dx: 0, dy: (r.height - kleinH) / 2) }
        // Erst hineinschieben, dann beschneiden: So bleibt auch am Rand genug zu sehen.
        r.origin.x = min(max(r.minX, schirm.minX), max(schirm.minX, schirm.maxX - r.width))
        r.origin.y = min(max(r.minY, schirm.minY), max(schirm.minY, schirm.maxY - r.height))
        let e = r.integral.intersection(schirm)
        return e.width * e.height >= fast * schirm.width * schirm.height ? nil : e
    }
}

/// Ein Dialog, der vor der eigentlichen Arbeit steht.
public struct Dialog: Equatable, Sendable {
    public enum Art: String, Sendable { case fehler, warnung, frage, hinweis }
    public var titel: String, text: String, art: Art

    /// - Parameter sicher: Das System selbst nennt es einen Dialog, der beantwortet werden will. Sonst zählt es nur, wenn es nach Fehler, Warnung oder Frage klingt.
    public init?(titel: String, texte: [String], knoepfe: [String], sicher: Bool) {
        var gesehen: Set<String> = [], l: [String] = []
        for t in texte { let k = Steuern.kurz(t, 300); if !k.isEmpty, k != titel, gesehen.insert(k).inserted { l.append(k) } }
        self.titel = Steuern.kurz(titel, 120)
        text = Steuern.kurz(l.joined(separator: " "), 500)
        let a = Self.art(titel + " " + text, knoepfe)
        // Ein Dialog mit vielen Feldern ist ein Formular, keine Meldung.
        guard sicher || (a != .hinweis && knoepfe.count <= 4 && l.count <= 8) else { return nil }
        art = a
    }
    private static let fehler = ["fehler", "fehlgeschlagen", "gescheitert", "konnte nicht", "konnten nicht", "kann nicht", "konnen nicht", "nicht moglich", "nicht gefunden", "nicht geoffnet werden", "ungultig", "abgesturzt", "unerwartet beendet", "reagiert nicht", "verweigert", "nicht berechtigt", "keine berechtigung", "nicht verfugbar", "abgebrochen", "nicht unterstutzt", "beschadigt",
                                 "error", "failed", "failure", "could not", "couldn t", "cannot", "can t", "unable to", "not found", "invalid", "crashed", "quit unexpectedly", "not responding", "stopped working", "denied", "not available", "not supported", "corrupt"],
        warnung = ["warnung", "achtung", "vorsicht", "warning", "caution", "ruckgangig gemacht", "nicht ruckgangig", "unwiderruflich", "endgultig", "dauerhaft", "geht verloren", "gehen verloren", "permanently", "be undone", "will be lost", "be lost"],
        frage = ["mochten sie", "mochtest du", "wollen sie", "willst du", "sollen die", "soll die", "sind sie sicher", "bist du sicher", "do you want", "would you like", "are you sure", "save changes", "anderungen speichern", "anderungen sichern"]
    static func art(_ text: String, _ knoepfe: [String]) -> Art {
        let s = " " + Steuern.woerter(text).joined(separator: " ") + " "
        func drin(_ l: [String]) -> Bool { l.contains { s.contains($0) } }
        if drin(warnung) { return .warnung }
        if drin(frage) { return .frage }
        if drin(fehler) { return .fehler }
        let k = Set(knoepfe.flatMap(Steuern.woerter))
        return !k.isDisjoint(with: ["abbrechen", "cancel", "nein", "no"]) && (text.contains("?") || knoepfe.count > 2) ? .frage : .hinweis
    }
    public var wert: Wert { ["titel": .text(titel), "text": .text(text), "art": .text(art.rawValue)] }
}

/// „Das Fenster mit der Rechnung“: sucht unter den offenen Fenstern nach dem Titel.
public enum Fensterwahl {
    private static let leer: Set<String> = ["das", "die", "der", "den", "dem", "ein", "eine", "einem", "einer", "mein", "meine", "meinem", "meiner", "meinen", "fenster", "mit", "von", "vom", "zu", "zum", "zur", "und", "in", "im", "wo", "steht", "ist", "offen", "offene", "offenen", "tab", "seite", "dokument", "datei"]

    /// Stellen aller Fenster, deren Titel zum Gesagten passt, die besten zuerst. Mehrere gleich gute bleiben alle stehen: Dann fragt Leo nach.
    public static func finde(_ wunsch: String, _ titel: [String]) -> [Int] {
        let alle = Steuern.woerter(wunsch), rest = alle.filter { !leer.contains($0) }, w = rest.isEmpty ? alle : rest
        guard !w.isEmpty else { return [] }
        let punkte = titel.map { t -> Double in
            let n = Steuern.woerter(t)
            guard !n.isEmpty else { return 0 }
            var p = 0.0
            for q in w {
                // „Rechnung“ steckt auch in „Stromrechnung“ und „Rechnungen“. Verhört: ein Buchstabe daneben.
                if n.contains(q) { p += 1 } else if n.contains(where: { $0.hasPrefix(q) || (q.count >= 4 && $0.contains(q)) || (q.count >= 6 && $0.count >= 5 && q.hasPrefix($0)) }) { p += 0.8 } else if q.count >= 5, n.contains(where: { Namenssuche.abstand(Array(q), Array($0)) <= 1 }) { p += 0.6 } else { return 0 }
            }
            return p / Double(w.count)
        }
        guard let best = punkte.max(), best > 0 else { return [] }
        return punkte.indices.filter { punkte[$0] >= best - 0.001 }
    }
}

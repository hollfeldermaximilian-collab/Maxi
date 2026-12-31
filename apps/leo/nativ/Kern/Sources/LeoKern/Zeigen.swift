import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

/// Wo die Zeichnung liegt, mit der Leo etwas auf dem Bildschirm zeigt: Ring um das Ziel, Pfeil, Notiz und das X zum Wegnehmen.
/// Reine Rechnung, gezählt von oben links, in den Punkten des Bildschirms. Dieselben Regeln stehen in `Zeigen.cs`.
public enum Zeigen {
    /// `rund`: Kreis statt Rahmen. `pfeil`: Bei einem Ziel, das fast den ganzen Bildschirm füllt, steht die Notiz darin, ohne Pfeil. `flaeche`: was das Fenster der Zeichnung umfasst.
    public struct Zeichnung: Equatable, Sendable {
        public var rund: Bool, ring: CGRect, pfeil: Bool, von: CGPoint, bug: CGPoint, nach: CGPoint, notiz: CGRect, kreuz: CGRect, flaeche: CGRect
    }
    public static let luft = 7.0, abstand = 54.0, rand = 12.0, schein = 18.0, knopf = 26.0

    /// `b`, `h`: Größe der Notiz; 0 heißt: keine. `art`: `kreis`, `rahmen` oder nichts, dann entscheidet die Form des Ziels.
    public static func lege(_ ziel: CGRect, _ schirm: CGRect, _ b: Double, _ h: Double, art: String? = nil) -> Zeichnung {
        var z = schnitt(ziel, schirm)
        if z.width <= 0 || z.height <= 0 { z = CGRect(x: klemme(ziel.midX, schirm.minX, schirm.maxX), y: klemme(ziel.midY, schirm.minY, schirm.maxY), width: 0, height: 0) }
        let lang = max(z.width, z.height), kurz = min(z.width, z.height)
        let rund = art == "kreis" || art != "rahmen" && lang <= 84 && lang <= 1.7 * max(kurz, 14)
        let ring: CGRect
        if rund {
            let d = max(44, (z.width * z.width + z.height * z.height).squareRoot() + 2 * luft)
            ring = CGRect(x: z.midX - d / 2, y: z.midY - d / 2, width: d, height: d)
        } else { ring = schnitt(z.insetBy(dx: -luft, dy: -luft), innen(schirm, 3)) }

        var notiz = CGRect(x: ring.midX, y: ring.midY, width: 0, height: 0), pfeil = false, von = CGPoint.zero, bug = CGPoint.zero, nach = CGPoint.zero
        if b > 0, h > 0 {
            let frei = innen(schirm, rand)
            // Etwas versetzt, damit der Pfeil einen Bogen macht und nicht wie ein Strich wirkt.
            // In kleinen Schritten mit festen Typen: Sonst rechnet der Übersetzer an diesen Zeilen, bis er aufgibt.
            let breit = CGFloat(b), hoch = CGFloat(h), weg = CGFloat(abstand)
            let y: CGFloat = klemme(ring.midY - hoch / 2 + 30, frei.minY, frei.maxY - hoch)
            let x: CGFloat = klemme(ring.midX - breit / 2 + 30, frei.minX, frei.maxX - breit)
            let rechts = CGRect(x: ring.maxX + weg, y: y, width: breit, height: hoch)
            let links = CGRect(x: ring.minX - weg - breit, y: y, width: breit, height: hoch)
            let unten = CGRect(x: x, y: ring.maxY + weg, width: breit, height: hoch)
            let oben = CGRect(x: x, y: ring.minY - weg - hoch, width: breit, height: hoch)
            let plaetze: [CGRect] = [rechts, links, unten, oben], platzda = frei.insetBy(dx: -0.5, dy: -0.5)
            if let platz = plaetze.firstIndex(where: { platzda.contains($0) }) {
                notiz = plaetze[platz]
                pfeil = true
                let seitlich: CGFloat = klemme(ring.midY, notiz.minY + hoch / 2, notiz.maxY - hoch / 4)
                let quer: CGFloat = klemme(ring.midX, notiz.minX + breit / 4, notiz.maxX - breit / 4)
                let spalt: CGFloat = 6
                switch platz {
                case 0: von = CGPoint(x: notiz.minX, y: seitlich)
                case 1: von = CGPoint(x: notiz.maxX, y: seitlich)
                case 2: von = CGPoint(x: quer, y: notiz.minY)
                default: von = CGPoint(x: quer, y: notiz.maxY)
                }
                if rund {
                    let dx = von.x - ring.midX, dy = von.y - ring.midY, l = max(1, (dx * dx + dy * dy).squareRoot()), r = ring.width / 2 + spalt
                    nach = CGPoint(x: ring.midX + dx / l * r, y: ring.midY + dy / l * r)
                } else {
                    let hoehe: CGFloat = klemme(von.y, ring.minY + ring.height * 0.3, ring.maxY - ring.height * 0.3)
                    let stelle: CGFloat = klemme(von.x, ring.minX + ring.width * 0.2, ring.maxX - ring.width * 0.2)
                    switch platz {
                    case 0: nach = CGPoint(x: ring.maxX + spalt, y: hoehe)
                    case 1: nach = CGPoint(x: ring.minX - spalt, y: hoehe)
                    case 2: nach = CGPoint(x: stelle, y: ring.maxY + spalt)
                    default: nach = CGPoint(x: stelle, y: ring.minY - spalt)
                    }
                }
                // Der Bogen wölbt sich nach oben, wenn die Notiz daneben steht, sonst zur Seite.
                let wx = nach.x - von.x, wy = nach.y - von.y, seite = platz == 0 || platz == 2 ? 0.24 : -0.24
                bug = CGPoint(x: (von.x + nach.x) / 2 - wy * seite, y: (von.y + nach.y) / 2 + wx * seite)
            } else {
                let nx: CGFloat = klemme(ring.midX - breit / 2, frei.minX, frei.maxX - breit)
                let ny: CGFloat = klemme(ring.maxY - hoch - CGFloat(rand), frei.minY, frei.maxY - hoch)
                notiz = CGRect(x: nx, y: ny, width: breit, height: hoch)
            }
        }
        // Das X sitzt an der Notiz oben links. Auf dem Ziel selbst nähme es den Klick weg.
        let mit = b > 0 && h > 0, ecke = mit ? notiz.origin : CGPoint(x: ring.minX - knopf * 0.3, y: ring.minY - knopf * 0.3)
        var kreuz = CGRect(x: klemme(ecke.x - knopf / 2, schirm.minX, schirm.maxX - knopf), y: klemme(ecke.y - knopf / 2, schirm.minY, schirm.maxY - knopf), width: knopf, height: knopf)
        if beruehrt(kreuz, z) { kreuz.origin.x = klemme(notiz.maxX - knopf / 2, schirm.minX, schirm.maxX - knopf) }

        var alles = um(ring, mit ? notiz : ring)
        if pfeil { for s in [von, bug, nach] { alles = um(alles, CGRect(x: s.x, y: s.y, width: 0, height: 0)) } }
        alles = schnitt(um(alles, kreuz).insetBy(dx: -schein, dy: -schein), schirm)
        let l0 = alles.minX.rounded(.down), o0 = alles.minY.rounded(.down)
        return Zeichnung(rund: rund, ring: ring, pfeil: pfeil, von: von, bug: bug, nach: nach, notiz: notiz, kreuz: kreuz, flaeche: CGRect(x: l0, y: o0, width: alles.maxX.rounded(.up) - l0, height: alles.maxY.rounded(.up) - o0))
    }

    /// Liegt der Mauszeiger auf der Zeichnung? Dann zeigt sich das X.
    public static func darauf(_ z: Zeichnung, _ p: CGPoint) -> Bool { liegt(z.ring, p, 6) || liegt(z.notiz, p, 6) || liegt(z.kreuz, p, 8) }
    /// Hat dieser Klick das Ziel getroffen?
    public static func trifft(_ z: Zeichnung, _ p: CGPoint) -> Bool { liegt(z.ring, p, 3) }

    public enum Folge: Equatable, Sendable { case bleibt, nachziehen, weg }
    /// Was mit der Zeichnung geschieht, wenn das Ziel inzwischen anders liegt. Fort oder stark verändert heißt: Sie zeigte auf das Falsche. `jetzt` ist leer, wenn das Element nicht mehr zu sehen ist.
    public static func danach(_ vorher: CGRect, _ jetzt: CGRect) -> Folge {
        if jetzt.width < 2 || jetzt.height < 2 { return .weg }
        let db = abs(jetzt.width - vorher.width), dh = abs(jetzt.height - vorher.height)
        if db > max(24, vorher.width * 0.4) || dh > max(24, vorher.height * 0.4) { return .weg }
        return abs(jetzt.minX - vorher.minX) < 1.5 && abs(jetzt.minY - vorher.minY) < 1.5 && db < 1.5 && dh < 1.5 ? .bleibt : .nachziehen
    }

    /// „#72d0ff“ oder nichts. Namen übersetzt die Seite.
    public static func farbe(_ t: String?) -> [UInt8]? {
        guard let t, t.count == 7, t.first == "#", t.dropFirst().allSatisfy(\.isHexDigit), let n = Int(t.dropFirst(), radix: 16) else { return nil }
        return [UInt8(n >> 16 & 255), UInt8(n >> 8 & 255), UInt8(n & 255)]
    }

    private static func liegt(_ f: CGRect, _ p: CGPoint, _ mehr: Double) -> Bool { f.width > 0 && p.x >= f.minX - mehr && p.x <= f.maxX + mehr && p.y >= f.minY - mehr && p.y <= f.maxY + mehr }
    private static func beruehrt(_ a: CGRect, _ b: CGRect) -> Bool { a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY }
    private static func klemme(_ v: Double, _ von: Double, _ bis: Double) -> Double { bis < von ? (von + bis) / 2 : min(bis, max(von, v)) }
    private static func innen(_ f: CGRect, _ r: Double) -> CGRect { CGRect(x: f.minX + r, y: f.minY + r, width: max(0, f.width - 2 * r), height: max(0, f.height - 2 * r)) }
    private static func um(_ a: CGRect, _ b: CGRect) -> CGRect { let x = min(a.minX, b.minX), y = min(a.minY, b.minY); return CGRect(x: x, y: y, width: max(a.maxX, b.maxX) - x, height: max(a.maxY, b.maxY) - y) }
    /// Anders als `intersection` bleibt eine leere Fläche an ihrer Stelle.
    private static func schnitt(_ a: CGRect, _ b: CGRect) -> CGRect { let x = max(a.minX, b.minX), y = max(a.minY, b.minY); return CGRect(x: x, y: y, width: max(0, min(a.maxX, b.maxX) - x), height: max(0, min(a.maxY, b.maxY) - y)) }
}

/// Wie schnell Leos eigener Zeiger zum Ziel gleitet und wie lange er dort leuchtet, ehe er klickt. Nur Anschauung: Geprüft wird in jedem Tempo gleich.
public struct Tempo: Equatable, Sendable {
    public let name: String, gleiten: Double, leuchten: Double
    public static let bedaechtig = Tempo(name: "bedächtig", gleiten: 0.9, leuchten: 0.45), ausgewogen = Tempo(name: "ausgewogen", gleiten: 0.42, leuchten: 0.16), schnell = Tempo(name: "schnell", gleiten: 0.16, leuchten: 0.04)
    public static func gesagt(_ t: String?) -> Tempo { t == "bedächtig" ? bedaechtig : t == "schnell" ? schnell : ausgewogen }
    /// Kurze Wege dauern kürzer, aber nie so kurz, dass man den Zeiger verliert.
    public func dauer(_ weit: Double) -> Double { weit < 3 ? 0 : gleiten * min(1.25, max(0.4, 0.4 + weit / 1300)) }
    /// Weg des Zeigers: sanft los, sanft an. `t` von 0 bis 1.
    public static func bahn(_ t: Double) -> Double { let t = min(1, max(0, t)); return t * t * t * (t * (6 * t - 15) + 10) }
}

/// Hält an, solange der Nutzer selbst Maus oder Tasten benutzt, und lässt weitermachen, sobald er anderthalb Sekunden still ist. Escape beendet immer sofort. Zeiten in Sekunden.
public struct Innehalten: Sendable {
    public static let stille = 1.5, hoechstens = 120.0
    public enum Ruf: Equatable, Sendable { case nichts, anhalten, ende }
    private var eingriff: Eingriff, letzte = 0.0, seit = 0.0
    public private(set) var haelt = false
    public init(_ beginn: Double) { eingriff = Eingriff(beginn) }

    public mutating func maus(_ dx: Double, _ dy: Double, _ jetzt: Double) -> Ruf {
        if !haelt { return eingriff.maus(dx, dy, jetzt) ? halte(jetzt) : .nichts }
        if dx != 0 || dy != 0 { letzte = jetzt }
        return .nichts
    }
    public mutating func taste(esc: Bool, _ jetzt: Double) -> Ruf {
        if esc { return .ende }
        if !haelt { return eingriff.taste(esc: false, jetzt) ? halte(jetzt) : .nichts }
        letzte = jetzt
        return .nichts
    }
    /// Eine Maustaste ist noch unten, oder Leos eigenes Fenster wird gerade benutzt: Das zählt nicht als still.
    public mutating func ruehrt(_ jetzt: Double) { if haelt { letzte = jetzt } }
    private mutating func halte(_ jetzt: Double) -> Ruf { haelt = true; letzte = jetzt; seit = jetzt; return .anhalten }
    /// Genau einmal wahr, wenn wieder Ruhe ist. Danach zählt jeder neue Eingriff sofort.
    public mutating func weiter(_ jetzt: Double) -> Bool {
        guard haelt, jetzt - letzte >= Self.stille else { return false }
        haelt = false
        eingriff = Eingriff(jetzt - 10)
        return true
    }
    /// Wer so lange selbst arbeitet, wartet nicht mehr auf Leo.
    public func zuLang(_ jetzt: Double) -> Bool { haelt && jetzt - seit > Self.hoechstens }
}

/// Sagt, wann ein Fenster nach einer Handlung wieder steht. Verglichen werden winzige Graubilder. Tut sich nichts, wartet er eine knappe Drittelsekunde auf den Anfang; bewegt es sich, bis zwei Bilder gleich sind. Zeiten in Millisekunden.
public struct Ruhemesser: Sendable {
    public static let anlauf = 320, hoechstens = 1200, takt = 45
    private let vorher: [UInt8]
    private var letztes: [UInt8]?, bewegt = false, gleich = 0
    public init(_ vorher: [UInt8]) { self.vorher = vorher }
    public mutating func steht(_ bild: [UInt8], _ ms: Int) -> Bool {
        if Self.anders(vorher, bild) { bewegt = true }
        gleich = Self.anders(letztes ?? vorher, bild) ? 0 : gleich + 1
        letztes = bild
        return ms >= Self.hoechstens || (bewegt ? gleich >= 2 : ms >= Self.anlauf)
    }
    /// Eine blinkende Schreibmarke ist keine Bewegung.
    public static func anders(_ a: [UInt8], _ b: [UInt8]) -> Bool {
        guard a.count == b.count else { return true }
        var n = 0
        for i in a.indices where abs(Int(a[i]) - Int(b[i])) > 9 { n += 1; if n > 3 { return true } }
        return false
    }
}

/// Die kleine Form, solange Leo bedient: eine flache Leiste oben in der Mitte, auf Wunsch in einer der beiden oberen Ecken. Höher als nötig verdeckte sie, woran er arbeitet.
/// Gezählt wie im Fensterwerk des Macs, von unten links: Oben ist `maxY`.
public enum Arbeitsform {
    public static let breit = 460.0, hoch = 76.0, rand = 10.0
    public static let mitte = "mitte", links = "links", rechts = "rechts"
    public static func gemerkt(_ t: String?) -> String { t == links || t == rechts ? t! : mitte }
    /// `f`: nutzbarer Bereich des Bildschirms
    public static func lage(_ wo: String, _ f: CGRect) -> CGRect {
        let b = min(breit, max(0, f.width - 2 * rand))
        return CGRect(x: wo == links ? f.minX + rand : wo == rechts ? f.maxX - rand - b : f.minX + (f.width - b) / 2, y: f.maxY - rand - hoch, width: b, height: hoch)
    }
    /// Losgelassen: Er rastet dort ein, wo er am nächsten liegt.
    public static func naechste(_ r: CGRect, _ f: CGRect) -> String { [mitte, links, rechts].min { abs(lage($0, f).midX - r.midX) < abs(lage($1, f).midX - r.midX) }! }
    /// Von oben herein und nach oben hinaus.
    public static func daneben(_ r: CGRect) -> CGRect { r.offsetBy(dx: 0, dy: 26) }
}

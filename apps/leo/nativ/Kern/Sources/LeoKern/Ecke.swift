import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

/// Wo die kleine Form liegt: Abstand zur nächsten Ecke des nutzbaren Bereichs. So passt derselbe Platz auf jeden Bildschirm.
/// Gerechnet wird wie auf dem Mac, der Ursprung liegt unten links.
public struct Platz: Equatable, Sendable {
    public enum Ecke: String, CaseIterable, Sendable {
        case untenRechts = "unten rechts", untenLinks = "unten links", obenRechts = "oben rechts", obenLinks = "oben links"
        public var rechts: Bool { self == .untenRechts || self == .obenRechts }
        public var unten: Bool { self == .untenRechts || self == .untenLinks }
        /// Auch so, wie man es sagt: „rechts oben“, „links“, „nach unten links“.
        public init?(gesagt t: String) {
            let w = Namenssuche.woerter(t), links = w.contains("links"), rechts = w.contains("rechts"), oben = w.contains("oben"), unten = w.contains("unten")
            guard links != rechts || oben != unten, !(links && rechts), !(oben && unten) else { return nil }
            self = oben ? (links ? .obenLinks : .obenRechts) : links ? .untenLinks : .untenRechts
        }
    }
    public var ecke: Ecke, dx: Double, dy: Double
    public static let rand = 18.0

    public init(_ e: Ecke = .untenRechts, dx: Double = Platz.rand, dy: Double = Platz.rand) { (ecke, self.dx, self.dy) = (e, dx, dy) }
    public init?(gemerkt t: String) {
        let f = t.split(separator: "|").map(String.init)
        guard f.count == 3, let e = Ecke(rawValue: f[0]), let x = Double(f[1]), let y = Double(f[2]), x.isFinite, y.isFinite else { return nil }
        self.init(e, dx: x, dy: y)
    }
    public var merken: String { "\(ecke.rawValue)|\(dx)|\(dy)" }

    /// Der Platz, an dem etwas gerade liegt.
    public init(_ r: CGRect, in f: CGRect) {
        let rechts = r.midX >= f.midX, unten = r.midY <= f.midY
        self.init(unten ? (rechts ? .untenRechts : .untenLinks) : rechts ? .obenRechts : .obenLinks,
                  dx: rechts ? f.maxX - r.maxX : r.minX - f.minX, dy: unten ? r.minY - f.minY : f.maxY - r.maxY)
    }
    /// Der Rahmen auf diesem Bildschirm, immer ganz im nutzbaren Bereich.
    public func rahmen(_ g: CGSize, in f: CGRect) -> CGRect {
        let x = ecke.rechts ? f.maxX - dx - g.width : f.minX + dx, y = ecke.unten ? f.minY + dy : f.maxY - dy - g.height
        return CGRect(x: max(f.minX, min(x, f.maxX - g.width)), y: max(f.minY, min(y, f.maxY - g.height)), width: g.width, height: g.height)
    }
}

/// Das Fenster der kleinen Form: der Kern und, wenn etwas zu lesen ist, eine Sprechblase darunter. Der Kern rührt sich dabei nie.
/// Ist unter ihm kein Platz, steht sie darüber.
public struct Kleinform: Equatable, Sendable {
    public static let kern = CGSize(width: 132, height: 132), blase = CGSize(width: 300, height: 118)

    public let fenster: CGRect
    /// Lage des Kerns im Fenster, von oben links gemessen wie in der Seite.
    public let kernX: Double, kernY: Double
    public let rechts: Bool, unten: Bool

    public init(kern k: CGRect, blase: Bool, in f: CGRect) {
        rechts = k.midX >= f.midX
        unten = k.minY - Self.blase.height >= f.minY - 0.5
        guard blase else { (fenster, kernX, kernY) = (k, 0, 0); return }
        let b = max(Self.blase.width, k.width)
        let x = max(f.minX, min(rechts ? k.maxX - b : k.minX, f.maxX - b))
        fenster = CGRect(x: x, y: unten ? k.minY - Self.blase.height : k.minY, width: b, height: k.height + Self.blase.height)
        (kernX, kernY) = (k.minX - x, unten ? 0 : Self.blase.height)
    }

    /// Wo der Kern steht, wenn er auf Zuruf kommt: an seinem Platz, unten mit Luft für die Sprechblase darunter.
    public static func besuch(_ p: Platz, in f: CGRect) -> CGRect {
        var q = p
        if q.ecke.unten { q.dy = max(q.dy, blase.height + 6) }
        return q.rahmen(kern, in: f)
    }
    /// Von hier gleitet er herein und dorthin wieder hinaus.
    public static func daneben(_ r: CGRect, rechts: Bool) -> CGRect { r.offsetBy(dx: rechts ? 46 : -46, dy: 0) }
}

/// Wann Leo nach einem Ruf wieder geht: sobald das Gespräch vorbei ist und die Antwort gelesen sein kann.
public struct Auftritt: Sendable {
    /// Zustand der Seite: `ruhe`, `hoert`, `denkt`, `spricht`.
    private var z = "hoert", dabei = true, wartet = false
    private var gerufen: Date, ruhig: Date?, gemeldet: Date
    /// Der Mauszeiger liegt auf ihm.
    public var nah = false

    public init(_ jetzt: Date) { (gerufen, gemeldet) = (jetzt, jetzt) }

    /// In Worten, was ihn hält. Für den Selbsttest.
    public var stand: String { ([z] + [(dabei, "im Gespräch"), (wartet, "ein Knopf liegt bereit"), (nah, "Mauszeiger auf ihm")].filter(\.0).map(\.1)).joined(separator: ", ") }

    public mutating func ruf(_ jetzt: Date) { (gerufen, gemeldet, ruhig, z, dabei) = (jetzt, jetzt, nil, "hoert", true) }
    /// - Parameters:
    ///   - dabei: Das Gespräch läuft frei weiter oder Leo wartet auf eine Antwort.
    ///   - wartet: Ein Knopf liegt bereit.
    public mutating func lage(_ z: String, dabei: Bool, wartet: Bool, _ jetzt: Date) {
        (self.z, self.dabei, self.wartet, gemeldet) = (z, dabei, wartet, jetzt)
        if z == "ruhe", !dabei { ruhig = ruhig ?? jetzt } else { ruhig = nil }
    }
    /// - Parameter spricht: Die Stimme klingt noch, gleich was die Seite sagt.
    public func sollGehen(_ jetzt: Date, spricht: Bool = false) -> Bool {
        if nah || spricht || jetzt.timeIntervalSince(gerufen) < 4 { return false }
        if let ruhig { return jetzt.timeIntervalSince(ruhig) >= (wartet ? 25 : 5) }
        // Schweigt die Seite ganz, bleibt er nicht für immer stehen.
        return jetzt.timeIntervalSince(gemeldet) > 180
    }
}

/// Wohin ein Fenster eines anderen Programms auf Befehl kommt.
public enum Fensterplatz: String, CaseIterable, Sendable {
    case links, rechts, oben, unten, gross, mitte, obenLinks = "oben links", obenRechts = "oben rechts", untenLinks = "unten links", untenRechts = "unten rechts"

    public init?(gesagt t: String) {
        let w = Set(Namenssuche.woerter(t)), l = w.contains("links") || w.contains("linke"), r = w.contains("rechts") || w.contains("rechte")
        let o = w.contains("oben") || w.contains("obere"), u = w.contains("unten") || w.contains("untere")
        if !w.isDisjoint(with: ["gross", "groesser", "maximal", "maximieren", "ganz", "voll", "fullen", "ausfullen"]) { self = .gross; return }
        if !w.isDisjoint(with: ["mitte", "mittig", "zentriert"]) { self = .mitte; return }
        guard !(l && r), !(o && u) else { return nil }
        switch (l, r, o, u) {
        case (true, _, true, _): self = .obenLinks
        case (true, _, _, true): self = .untenLinks
        case (_, true, true, _): self = .obenRechts
        case (_, true, _, true): self = .untenRechts
        case (true, _, _, _): self = .links
        case (_, true, _, _): self = .rechts
        case (_, _, true, _): self = .oben
        case (_, _, _, true): self = .unten
        default: return nil
        }
    }

    /// Rahmen im nutzbaren Bereich eines Bildschirms, Ursprung unten links.
    public func rahmen(in f: CGRect) -> CGRect {
        let b = (f.width / 2).rounded(.down), h = (f.height / 2).rounded(.down)
        func r(_ x: Double, _ y: Double, _ w: Double, _ g: Double) -> CGRect { CGRect(x: f.minX + x, y: f.minY + y, width: w, height: g) }
        switch self {
        case .links: return r(0, 0, b, f.height)
        case .rechts: return r(f.width - b, 0, b, f.height)
        case .oben: return r(0, f.height - h, f.width, h)
        case .unten: return r(0, 0, f.width, h)
        case .gross: return f
        case .mitte: return r((f.width * 0.17).rounded(), (f.height * 0.1).rounded(), (f.width * 0.66).rounded(), (f.height * 0.8).rounded())
        case .obenLinks: return r(0, f.height - h, b, h)
        case .obenRechts: return r(f.width - b, f.height - h, b, h)
        case .untenLinks: return r(0, 0, b, h)
        case .untenRechts: return r(f.width - b, 0, b, h)
        }
    }
    /// Die Bedienungshilfe des Macs zählt von oben links des ersten Bildschirms. Dieselbe Rechnung gilt in beide Richtungen.
    public static func gespiegelt(_ r: CGRect, hoehe: Double) -> CGRect { CGRect(x: r.minX, y: hoehe - r.maxY, width: r.width, height: r.height) }
}

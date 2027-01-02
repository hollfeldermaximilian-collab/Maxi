import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

// Das Rechnen für den lebendigen Hintergrund auf dem Mac. Gezählt wird überall von oben links, wie es auch die Fensterliste des Systems tut; links oder über dem Hauptbildschirm sind die Zahlen negativ.

/// Ein Bildschirm: die ganze Fläche und was davon neben Menüleiste und Dock frei bleibt.
public struct Bildflaeche: Equatable, Sendable {
    public var nummer: UInt32, ganz: CGRect, frei: CGRect, haupt: Bool
    public init(nummer: UInt32, ganz: CGRect, frei: CGRect, haupt: Bool) { (self.nummer, self.ganz, self.frei, self.haupt) = (nummer, ganz, frei, haupt) }
}

/// Ein Bildschirm mit seinem Platz in der Reihe. Auf dem ersten, dem linken, steht L.E.O., auf den anderen nie.
public struct Wandplatz: Equatable, Sendable {
    public let nr: Int, von: Int, schirm: Bildflaeche
    public init(nr: Int, von: Int, schirm: Bildflaeche) { (self.nr, self.von, self.schirm) = (nr, von, schirm) }

    /// Sagt der Seite, dass sie Hintergrund ist und auf welchem Bildschirm.
    public var frage: String { "?hintergrund=\(nr)&von=\(von)" }
    public var stand: Wert {
        ["nr": .zahl(Double(nr)), "name": .text("Bildschirm \(nr + 1)"), "breite": .zahl(Double(schirm.ganz.width)), "hoehe": .zahl(Double(schirm.ganz.height)), "haupt": .ja(schirm.haupt)]
    }
    /// Was Menüleiste und Dock an den vier Seiten verdecken.
    public var rand: Wert {
        let g = schirm.ganz, f = schirm.frei
        func z(_ v: CGFloat) -> Wert { .zahl(max(0, Double(v).rounded())) }
        return ["l": z(f.minX - g.minX), "o": z(f.minY - g.minY), "r": z(g.maxX - f.maxX), "u": z(g.maxY - f.maxY)]
    }
    /// Was auf diesem Bildschirm schon liegt, als [x, y, Breite, Höhe] in den Maßen der Seite, damit die Anzeigen ausweichen.
    public func symbole(_ alle: [CGRect]) -> Wert {
        .liste(alle.filter { $0.width > 0 && $0.height > 0 && schirm.ganz.contains(CGPoint(x: $0.midX, y: $0.midY)) }.map { f in
            .liste([f.minX - schirm.ganz.minX, f.minY - schirm.ganz.minY, f.width, f.height].map { .zahl(Double($0).rounded()) })
        })
    }
}

public enum Verdeckung: Int, Comparable, Sendable {
    case frei, arbeitsflaeche, ganz
    public static func < (a: Verdeckung, b: Verdeckung) -> Bool { a.rawValue < b.rawValue }
}

public enum Wand {
    /// Von links nach rechts, bei gleichem Anfang von oben nach unten. Gespiegelte Bildschirme zählen einmal, genau einer ist der Hauptbildschirm.
    public static func ordne(_ schirme: [Bildflaeche]) -> [Wandplatz] {
        var da: [Bildflaeche] = []
        for s in schirme.filter({ $0.ganz.width > 0 && $0.ganz.height > 0 }).sorted(by: { $0.haupt && !$1.haupt }) where !da.contains(where: { $0.ganz == s.ganz }) { da.append(s) }
        da.sort { ($0.ganz.minX, $0.ganz.minY) < ($1.ganz.minX, $1.ganz.minY) }
        let haupt = da.firstIndex(where: \.haupt) ?? da.firstIndex(where: { $0.ganz.origin == .zero }) ?? 0
        return da.enumerated().map { i, s in
            var s = s
            s.haupt = i == haupt
            return Wandplatz(nr: i, von: da.count, schirm: s)
        }
    }

    /// Wie viel von einem Bildschirm unter Fenstern liegt. Auf dem Mac liegen selten einzelne Fenster über allem, darum zählen alle zusammen. Ein schmaler Rest zählt nicht als frei.
    public static func verdeckt(_ s: Bildflaeche, _ fenster: [CGRect]) -> Verdeckung {
        let da = fenster.filter { $0.intersects(s.ganz) }
        guard !da.isEmpty else { return .frei }
        func rest(_ z: CGRect) -> Double {
            let spalten = 40, reihen = 25
            var offen = 0
            for y in 0..<reihen { for x in 0..<spalten {
                let p = CGPoint(x: z.minX + z.width * (Double(x) + 0.5) / Double(spalten), y: z.minY + z.height * (Double(y) + 0.5) / Double(reihen))
                if !da.contains(where: { $0.contains(p) }) { offen += 1 }
            } }
            return Double(offen) / Double(spalten * reihen)
        }
        guard rest(s.frei) < 0.03 else { return .frei }
        // Im Vollbild ist auch die Menüleiste zu. Bleibt sie stehen, schimmert der Hintergrund noch durch.
        let leiste = CGPoint(x: s.ganz.midX, y: s.ganz.minY + 2)
        return rest(s.ganz) < 0.005 && da.contains { $0.contains(leiste) } ? .ganz : .arbeitsflaeche
    }

    /// Was zwischen Hintergrund und Fenstern auf dem Schreibtisch liegt, etwa ein Widget. Was den halben Schirm füllt, ist kein Hindernis, sondern der Schreibtisch selbst.
    public static func liegt(_ alle: [CGRect], auf s: Bildflaeche) -> [CGRect] {
        alle.filter { $0.width >= 24 && $0.height >= 24 && $0.width * $0.height < s.ganz.width * s.ganz.height * 0.4 && s.ganz.contains(CGPoint(x: $0.midX, y: $0.midY)) }
    }
}

/// Ruhe beim Ausweichen. Widgets blenden auf und ab, und beim Wechsel des Space nennt das System für einen Augenblick nur die Hälfte. Die Anzeigen rücken darum erst, wenn zwei Blicke nacheinander dasselbe zeigen; nur der allererste gilt sofort.
public struct Ausweichlage: Sendable {
    private var gilt: [CGRect]?, vermutet: [CGRect]?
    public init() {}
    /// Es hat sich etwas geändert, aber erst einmal gesehen. Dann lohnt ein zweiter Blick bald.
    public var unsicher: Bool { vermutet != nil }
    /// - Returns: die neue Lage, `nil`, wenn alles bleibt, wo es ist
    public mutating func sieh(_ alle: [CGRect]) -> [CGRect]? {
        let neu = alle.sorted { ($0.minX, $0.minY, $0.width, $0.height) < ($1.minX, $1.minY, $1.width, $1.height) }
        if let g = gilt, Self.gleich(g, neu) { vermutet = nil; return nil }
        guard gilt == nil || vermutet.map({ Self.gleich($0, neu) }) == true else { vermutet = neu; return nil }
        (gilt, vermutet) = (neu, nil)
        return neu
    }
    /// Ein paar Punkte zählen nicht: Unter der Maus wird ein Widget ein wenig größer.
    private static func gleich(_ a: [CGRect], _ b: [CGRect]) -> Bool {
        a.count == b.count && a.allSatisfy { x in b.contains { abs($0.minX - x.minX) <= 6 && abs($0.minY - x.minY) <= 6 && abs($0.maxX - x.maxX) <= 6 && abs($0.maxY - x.maxY) <= 6 } }
    }
}

/// Wann ein Hintergrundfenster ruht. Verdecken gilt erst nach einer knappen Sekunde, damit ein Wechsel zwischen zwei Fenstern nichts anhält; frei gilt sofort.
public struct Wandruhe: Sendable {
    public static let bedenkzeit = 0.8
    private var seit: Date?, gilt = Verdeckung.frei
    /// Es ist wirklich etwas von ihm zu sehen. Im Stromsparmodus steht das Bild still, die Angaben darauf sollen trotzdem stimmen.
    public private(set) var sichtbar = true
    public init() {}

    /// - Parameters:
    ///   - unsichtbar: gesperrt, Bildschirm aus oder anderer Benutzer
    ///   - sparsam: Stromsparmodus
    /// - Returns: `ruhe`: Die Seite soll stillhalten. `schlaf`: Es ist gar nichts zu sehen, auch Nachrichten können warten.
    public mutating func pruefe(_ v: Verdeckung, unsichtbar: Bool, sparsam: Bool, _ jetzt: Date) -> (ruhe: Bool, schlaf: Bool) {
        if v <= gilt { (gilt, seit) = (v, nil) } else if let s = seit { if jetzt.timeIntervalSince(s) >= Self.bedenkzeit { (gilt, seit) = (v, nil) } } else { seit = jetzt }
        let schlaf = unsichtbar || gilt == .ganz
        sichtbar = !unsichtbar && gilt == .frei
        return (schlaf || sparsam || gilt != .frei, schlaf)
    }
}

/// Was ein Fenster beim Schlafen verpasst: je Art nur der letzte Stand. Zur selben Art gehören Nachrichten mit denselben Feldern und demselben `art`.
public struct Verpasst: Sendable {
    private var liste: [(art: String, daten: Wert)] = []
    public init() {}
    public mutating func merke(_ d: Wert) {
        let art = d.felder.keys.sorted().joined(separator: " ") + "|" + (d["art"].alsText ?? "")
        liste.removeAll { $0.art == art }
        liste.append((art, d))
        if liste.count > 40 { liste.removeFirst() }
    }
    public var alle: [Wert] { liste.map(\.daten) }
    public mutating func nimm() -> [Wert] { defer { liste = [] }; return alle }
}

/// Was die Anzeigen auf dem Hintergrund brauchen und wer sie gerade sieht. Sieht niemand hin, wird nichts gemessen.
public struct Bedarf: Equatable, Sendable {
    public var rechner = false, klang = false, maus = false, musik = false
    public init() {}
    public init(_ d: Wert) { (rechner, klang, maus, musik) = (d["rechner"].alsJa == true, d["klang"].alsJa == true, d["maus"].alsJa == true, d["musik"].alsJa == true) }
    public func und(_ b: Bedarf) -> Bedarf {
        var r = self
        (r.rechner, r.klang, r.maus, r.musik) = (rechner || b.rechner, klang || b.klang, maus || b.maus, musik || b.musik)
        return r
    }
}

/// Ein Prozess: wo er liegt, wie viel Speicher ihm gehört und wie viele Sekunden er schon gerechnet hat.
public struct Prozesslast: Equatable, Sendable {
    public var pfad: String, speicher: Double, zeit: Double
    public init(pfad: String, speicher: Double, zeit: Double) { (self.pfad, self.speicher, self.zeit) = (pfad, speicher, zeit) }
}

/// Das Rechnen für die Werte des Rechners. Das System zählt nur hoch; was gerade geschieht, ist der Unterschied zwischen zwei Blicken.
public enum Auslastung {
    /// Auslastung je Kern in Prozent, `nil`, wenn die Blicke nicht zusammenpassen.
    /// - Parameter alt: je Kern die Takte im Leerlauf und überhaupt. Die Zähler laufen mit 32 Bit und fangen nach einigen Wochen von vorn an.
    public static func kerne(_ alt: [(leer: UInt32, alles: UInt32)]?, _ neu: [(leer: UInt32, alles: UInt32)]?) -> [Double]? {
        guard let alt, let neu, alt.count == neu.count, !neu.isEmpty else { return nil }
        return zip(alt, neu).map { a, n in
            let alles = Double(n.alles &- a.alles), leer = Double(n.leer &- a.leer)
            return alles > 0 ? min(100, max(0, 100 * (1 - leer / alles))) : 0
        }
    }
    /// Zuwachs je Sekunde. Fiel der Zähler zurück, etwa nach einem Netzwechsel, gibt es keinen Wert.
    public static func jeSekunde(_ alt: UInt64?, _ neu: UInt64?, _ sekunden: Double) -> Double? {
        guard let alt, let neu, neu >= alt, sekunden > 0.05 else { return nil }
        return Double(neu - alt) / sekunden
    }

    public struct Verbrauch: Equatable, Sendable { public var name: String, anteil: Double, speicher: Double }
    /// Wer gerade am meisten rechnet, in Prozent der ganzen Rechenleistung. Ein Browser hat Dutzende Prozesse, gemeint ist er als Ganzes.
    public static func hungrige(_ alt: [Int32: Prozesslast]?, _ neu: [Int32: Prozesslast], _ sekunden: Double, kerne: Int, zahl: Int) -> [Verbrauch] {
        var r: [String: Verbrauch] = [:]
        let ganz = max(sekunden, 0.05) * Double(max(1, kerne))
        for (nr, v) in neu {
            let n = programm(v.pfad)
            guard !n.isEmpty else { continue }
            // Dieselbe Nummer an anderem Ort ist ein anderer Prozess.
            var zeit = 0.0
            if let alt { if let a = alt[nr], a.pfad == v.pfad { zeit = max(0, v.zeit - a.zeit) } else { zeit = v.zeit } }
            r[n, default: Verbrauch(name: n, anteil: 0, speicher: 0)].anteil += 100 * zeit / ganz
            r[n]?.speicher += v.speicher
        }
        return Array(r.values.map { Verbrauch(name: $0.name, anteil: min(100, $0.anteil), speicher: $0.speicher) }
            .sorted { (rund($0.anteil), $0.speicher) > (rund($1.anteil), $1.speicher) }.prefix(zahl))
    }
    public static func grosse(_ l: [Int32: Prozesslast], zahl: Int) -> [Verbrauch] { Array(hungrige(nil, l, 1, kerne: 1, zahl: .max).sorted { $0.speicher > $1.speicher }.prefix(zahl)) }

    /// Der Name, unter dem man es kennt: das äußerste Programm, in dem der Prozess liegt.
    public static func programm(_ pfad: String) -> String {
        let teile = pfad.split(separator: "/").map(String.init)
        if let a = teile.first(where: { $0.hasSuffix(".app") }) { return String(a.dropLast(4)) }
        let n = teile.last ?? ""
        return n.hasPrefix("com.apple.WebKit") ? "Webseiten" : n
    }
    /// Der Name des Bausteins ohne Warenzeichen und Taktangabe.
    public static func name(_ roh: String) -> String {
        roh.replacingOccurrences(of: #"\((?:R|TM|C)\)|®|™|\bCPU\b|\bProcessor\b|@.*$"#, with: " ", options: [.regularExpression, .caseInsensitive])
            .split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
    public static func rund(_ v: Double, _ stellen: Int = 1) -> Double { let m = pow(10, Double(stellen)); return (v * m).rounded() / m }
}

/// Hat der Mac L.E.O. bei der Anmeldung gestartet oder jemand ihn geöffnet?
public enum Anmeldestart {
    /// So lange nach der Anmeldung kommt ein Start noch von ihr. Ein langsamer Mac öffnet seine Anmeldeobjekte nach und nach.
    public static let nachlauf = 75.0
    /// - Parameters:
    ///   - gesagt: Das System nennt den Start selbst einen von der Anmeldung.
    ///   - angemeldet: L.E.O. steht bei den Anmeldeobjekten. Dann läuft er schon, ehe man ihn von Hand öffnen könnte.
    ///   - seit: Sekunden seit der Anmeldung
    public static func war(gesagt: Bool, angemeldet: Bool, seit: Double?) -> Bool {
        if gesagt { return true }
        guard angemeldet, let seit else { return false }
        return seit >= 0 && seit <= nachlauf
    }
}

/// Wann das Startbild spätestens geht. Es darf niemandem den Rechner versperren, gleich woran es hängt.
public struct Startuhr: Sendable {
    public static let laden = 8.0, warten = 6.0, spielen = 26.0, hoechstens = 36.0
    private let beginn: Date
    private var lebt: Date?, spielt: Date?
    public init(_ b: Date) { beginn = b }
    /// Die Seite hat sich gemeldet.
    public mutating func lebenszeichen(_ t: Date) { lebt = lebt ?? t }
    /// Das Intro läuft.
    public mutating func intro(_ t: Date) { lebt = lebt ?? t; spielt = spielt ?? t }
    /// Warum es jetzt weg muss, `nil`, solange alles seinen Gang geht.
    public func schluss(_ t: Date) -> String? {
        if t.timeIntervalSince(beginn) > Self.hoechstens { return "Es dauert insgesamt zu lange." }
        if let s = spielt { return t.timeIntervalSince(s) > Self.spielen ? "Das Intro kommt nicht zum Ende." : nil }
        if let l = lebt { return t.timeIntervalSince(l) > Self.warten ? "Das Intro beginnt nicht." : nil }
        return t.timeIntervalSince(beginn) > Self.laden ? "Die Seite lädt nicht." : nil
    }
}

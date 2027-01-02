import Foundation

/// Findet die Spielstände eines Spiels an den Orten, an denen Spiele sie ablegen, kopiert sie in einen eigenen Ordner und holt eine Kopie zurück.
/// Ein Ort kommt immer aus der eigenen Suche. Eine Kopie gilt erst, wenn sie nachgezählt ist, und der alte Stand geht erst, wenn der neue ganz liegt.
public enum Spielstand {
    public struct Ort: Equatable, Sendable {
        public let pfad: String
        /// Wie der Ort beim Vorlesen heißt, ohne den ganzen Pfad.
        public let wo: String
        /// Hier legen Spiele nur Eigenes ab; in den Ordnern für Programmdaten liegt auch Zwischenspeicher.
        public let rein: Bool
        public init(_ pfad: String, _ wo: String, rein: Bool = true) { self.pfad = pfad; self.wo = wo; self.rein = rein }
    }
    public struct Umfang: Equatable, Sendable { public var zahl = 0, groesse = 0.0, zuletzt: Date? }
    public struct Kopie: Sendable {
        /// Von: `nutzer`, `selbst` nach dem Spiel oder `vorher`, die Kopie vor dem Zurückholen.
        public let kennung: String, spiel: String, zeit: Date, zahl: Int, groesse: Double, von: String, orte: [Ort], ordner: String
    }
    public static let grenze = Double(3 << 30)
    /// Der Ordner für die Kopien, in den Dokumenten. Dort sucht er nie, sonst fände er sich selbst.
    public static let haus = "L.E.O. Spielstände"
    private static let zettel = "sicherung.json"
    private static func uhr(_ d: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd HH.mm.ss"
        return f.string(from: d)
    }

    // MARK: Suchen

    public static func eng(_ t: String) -> String { Namenssuche.woerter(t).joined() }
    /// Unter welchen Namen ein Spiel seinen Ordner anlegt, der genaueste zuerst: „Beispiel III: Wilde Jagd“ auch unter dem Titel vor oder nach dem Doppelpunkt.
    public static func namen(_ spiel: String) -> [String] {
        let n = spiel.filter { !"™®©".contains($0) }.trimmingCharacters(in: .whitespaces)
        let ohne = n.replacingOccurrences(of: #"\s*[-–:(]?\s*\b(?:game of the year|goty|definitive|deluxe|ultimate|complete|enhanced|standard|legendary|gold|premium|anniversary|remastered|directors? cut)\b(?: edition)?\)?\s*$|\s+edition\s*$"#, with: "", options: [.regularExpression, .caseInsensitive])
        var l = [n, ohne]
        for t in [n, ohne] {
            let i = t.range(of: "[:–—]", options: .regularExpression) ?? t.range(of: " - ")
            guard let i, i.lowerBound > t.startIndex else { continue }
            l.append(String(t[i.upperBound...]))
            l.append(String(t[..<i.lowerBound]))
        }
        var da: Set<String> = []
        return l.map(eng).enumerated().filter { $0.element.count >= ($0.offset < 2 ? 2 : 5) && da.insert($0.element).inserted }.map(\.element)
    }
    /// - Parameters:
    ///   - wurzeln: Ordner, in denen Spiele Stände ablegen
    ///   - steam: der Ordner von Steam, darin liegt je Konto, was mit der Wolke abgeglichen wird
    public static func suche(_ spiel: String, steamNr: String?, wurzeln: [Ort], steam: String?, spielordner: String) -> [Ort] {
        let namen = namen(spiel)
        var fund: [(rang: Int, ort: Ort)] = []
        for w in wurzeln {
            for d in unter(w.pfad).filter({ name($0) != haus }).flatMap({ [$0] + unter($0) }) {
                guard let r = namen.firstIndex(of: eng(name(d))) else { continue }
                let kern = standorte(d, 4), wo = "\(w.wo), \(name(d))"
                if !kern.isEmpty { fund += kern.map { (r, Ort($0, wo)) } } else if w.rein || nachSpielstand(d) { fund.append((r, Ort(d, wo))) }
            }
        }
        // „Beispiel“ allein kann ein anderer Teil derselben Reihe sein. Es zählt nur, wenn nichts Genaueres da ist.
        let bester = fund.map(\.rang).min()
        var l = fund.filter { $0.rang == bester }.map(\.ort)
        if let steam, let nr = steamNr, !nr.isEmpty, nr.allSatisfy({ $0.isASCII && $0.isNumber }) {
            l += unter(steam + "/userdata").map { "\($0)/\(nr)/remote" }.filter { miss([Ort($0, "")]).zahl > 0 }.map { Ort($0, "Steam") }
        }
        if spielordner.count > 3 { l += standorte(spielordner, 3).filter { let u = miss([Ort($0, "")]); return u.zahl > 0 && u.groesse < grenze }.map { Ort($0, "im Ordner des Spiels") } }
        var da: Set<String> = []
        return l.filter { o in da.insert(o.pfad).inserted && !l.contains { o.pfad.hasPrefix($0.pfad + "/") } && miss([o]).zahl > 0 }
    }
    /// Ordner, die schon dem Namen nach Spielstände enthalten. Was darunter liegt, gehört dazu.
    private static func standorte(_ ort: String, _ tief: Int) -> [String] {
        guard tief > 0 else { return [] }
        return unter(ort).flatMap { d -> [String] in
            guard eng(name(d)).range(of: "^(?:saves?|saved|savedata|savedgames?|savegames?|savefiles?|gamesaves?|spielstaende|spielstande|speicherstande|worlds?|slots?|profiles?)$", options: .regularExpression) != nil else { return standorte(d, tief - 1) }
            let k = standorte(d, 1)
            return !k.isEmpty && dateien(d, tief: false).isEmpty ? k : [d]
        }
    }
    /// Zwischen Programmdaten zählt ein Ordner nur, wenn darin etwas wie ein Spielstand liegt und er klein ist.
    private static func nachSpielstand(_ d: String) -> Bool {
        let u = miss([Ort(d, "")])
        return u.zahl > 0 && u.groesse < Double(300 << 20) && dateien(d).contains { ["sav", "save", "savegame", "sl2", "ess", "slot", "profile"].contains(($0 as NSString).pathExtension.lowercased()) || name($0).lowercased().contains("save") }
    }

    // MARK: Dateien

    private static var fm: FileManager { .default }
    private static func name(_ p: String) -> String { (p as NSString).lastPathComponent }
    /// Verknüpfungen folgt er nicht: Sonst käme mit, was gar nicht zum Spiel gehört.
    private static func inhalt(_ ort: String) -> [(pfad: String, art: FileAttributeType)] {
        ((try? fm.contentsOfDirectory(atPath: ort)) ?? []).filter { $0 != ".DS_Store" }.sorted().compactMap { n in
            let p = ort + "/" + n
            return (try? fm.attributesOfItem(atPath: p)[.type] as? FileAttributeType).map { (p, $0) }
        }
    }
    private static func unter(_ ort: String) -> [String] { inhalt(ort).filter { $0.art == .typeDirectory }.map(\.pfad) }
    private static func dateien(_ ort: String, tief: Bool = true) -> [String] {
        inhalt(ort).flatMap { $0.art == .typeRegular ? [$0.pfad] : tief && $0.art == .typeDirectory ? dateien($0.pfad) : [] }
    }
    public static func miss(_ orte: [Ort]) -> Umfang {
        var u = Umfang()
        for f in orte.flatMap({ dateien($0.pfad) }) {
            guard let a = try? fm.attributesOfItem(atPath: f) else { continue }
            u.zahl += 1
            u.groesse += (a[.size] as? NSNumber)?.doubleValue ?? 0
            if let z = a[.modificationDate] as? Date, z > u.zuletzt ?? .distantPast { u.zuletzt = z }
        }
        return u
    }
    private static func kopiere(_ von: String, _ nach: String) throws -> Umfang {
        for f in dateien(von) {
            let ziel = nach + f.dropFirst(von.count)
            try fm.createDirectory(atPath: (ziel as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
            try fm.copyItem(atPath: f, toPath: ziel)
        }
        return miss([Ort(nach, "")])
    }
    private static func weg(_ ort: String) { try? fm.removeItem(atPath: ort) }

    // MARK: Sichern

    private static func sauber(_ t: String) -> String {
        let s = String(t.map { $0.isLetter || $0.isNumber || " -_'".contains($0) ? $0 : " " }).split(separator: " ").joined(separator: " ")
        return s.isEmpty ? "Spiel" : String(s.prefix(80)).trimmingCharacters(in: .whitespaces)
    }
    public static func sichere(_ ziel: String, _ spiel: String, _ orte: [Ort], _ jetzt: Date, von: String = "nutzer") throws -> Kopie {
        let u = miss(orte), heim = ziel + "/" + sauber(spiel)
        guard u.zahl > 0 else { throw LeoFehler.nichtDa("Zu \(spiel) finde ich keinen Spielstand.") }
        guard u.groesse <= grenze else { throw LeoFehler.fehler("Die Spielstände von \(spiel) sind größer als drei Gigabyte. So viel kopiere ich nicht.") }
        // Auf die Sekunde genau, so steht die Zeit auch im Namen.
        var zeit = Date(timeIntervalSince1970: jetzt.timeIntervalSince1970.rounded(.down))
        while fm.fileExists(atPath: heim + "/" + uhr(zeit)) { zeit += 1 }
        let kennung = uhr(zeit), fertig = heim + "/" + kennung, halb = fertig + ".unfertig"
        defer { weg(halb) }
        do {
            try fm.createDirectory(atPath: halb, withIntermediateDirectories: true)
            if let frei = (try? fm.attributesOfFileSystem(forPath: halb)[.systemFreeSize] as? NSNumber)?.doubleValue, frei < u.groesse + Double(200 << 20) { throw LeoFehler.fehler("Dafür ist auf dem Laufwerk zu wenig Platz.") }
            var n = 0, g = 0.0
            for (i, o) in orte.enumerated() { let k = try kopiere(o.pfad, "\(halb)/\(i + 1)"); n += k.zahl; g += k.groesse }
            guard n == u.zahl, g == u.groesse else { throw LeoFehler.fehler("\(spiel) schreibt gerade an seinem Spielstand. Versuchen Sie es gleich noch einmal.") }
            let w: Wert = ["spiel": .text(spiel), "zeit": .zahl(zeit.timeIntervalSince1970), "zahl": .zahl(Double(n)), "groesse": .zahl(g), "von": .text(von), "orte": .liste(orte.map { ["pfad": .text($0.pfad), "wo": .text($0.wo)] })]
            try w.json().write(toFile: halb + "/" + zettel, atomically: true, encoding: .utf8)
            try fm.moveItem(atPath: halb, toPath: fertig)
            return Kopie(kennung: kennung, spiel: spiel, zeit: zeit, zahl: n, groesse: g, von: von, orte: orte, ordner: fertig)
        } catch let e as LeoFehler { throw e } catch { throw LeoFehler.fehler("Der Spielstand von \(spiel) ließ sich nicht kopieren, wahrscheinlich benutzt ihn das Spiel gerade.") }
    }
    /// Die Kopien eines Spiels, die neueste zuerst. Was keinen lesbaren Zettel hat, stammt nicht von hier.
    public static func liste(_ ziel: String, _ spiel: String) -> [Kopie] {
        unter(ziel + "/" + sauber(spiel)).compactMap { d -> Kopie? in
            guard let t = try? String(contentsOfFile: d + "/" + zettel, encoding: .utf8), let w = try? Wert(json: t), let s = w["spiel"].wort, let z = w["zeit"].alsZahl else { return nil }
            return Kopie(kennung: name(d), spiel: s, zeit: Date(timeIntervalSince1970: z), zahl: Int(w["zahl"].alsZahl ?? 0), groesse: w["groesse"].alsZahl ?? 0, von: w["von"].wort ?? "nutzer", orte: w["orte"].elemente.map { Ort($0["pfad"].wort ?? "", $0["wo"].wort ?? "") }, ordner: d)
        }.sorted { $0.kennung > $1.kennung }
    }
    /// Seit dieser Kopie hat sich nichts geändert.
    public static func gleich(_ k: Kopie, _ u: Umfang) -> Bool { u.zahl == k.zahl && u.groesse == k.groesse && (u.zuletzt ?? .distantPast) <= k.zeit }
    /// Von den selbst angelegten bleiben die neuesten. Was der Nutzer gesichert hat, bleibt immer.
    public static func raeume(_ ziel: String, _ spiel: String, behalte: Int = 5) { for k in liste(ziel, spiel).filter({ $0.von == "selbst" }).dropFirst(behalte) { weg(k.ordner) } }

    // MARK: Zurückholen

    /// - Parameter erlaubt: Darf dieser Ort beschrieben werden? Der Zettel liegt in einem offenen Ordner, ihm allein glaubt er nicht.
    public static func holZurueck(_ k: Kopie, erlaubt: (String) -> Bool) throws -> Int {
        let orte = k.orte.enumerated().map { (ziel: $0.element.pfad, von: "\(k.ordner)/\($0.offset + 1)") }
        guard !orte.isEmpty, orte.allSatisfy({ $0.ziel.hasPrefix("/") && !$0.ziel.contains("/../") && erlaubt($0.ziel) }) else { throw LeoFehler.nichtErlaubt("Diese Sicherung nennt einen Ort, an dem kein Spielstand hingehört.") }
        let u = miss(orte.map { Ort($0.von, "") })
        guard u.zahl == k.zahl, u.groesse == k.groesse else { throw LeoFehler.fehler("Diese Sicherung ist nicht mehr vollständig.") }
        var getauscht: [(ziel: String, alt: Bool)] = []
        do {
            var n = 0
            for o in orte { weg(o.ziel + ".leo-neu"); n += try kopiere(o.von, o.ziel + ".leo-neu").zahl }
            guard n == k.zahl else { throw LeoFehler.fehler("Die Kopie kam nicht vollständig an. Der jetzige Stand ist unverändert.") }
            for o in orte {
                let da = fm.fileExists(atPath: o.ziel)
                if da { weg(o.ziel + ".leo-alt"); try fm.moveItem(atPath: o.ziel, toPath: o.ziel + ".leo-alt") }
                getauscht.append((o.ziel, da))
                try fm.moveItem(atPath: o.ziel + ".leo-neu", toPath: o.ziel)
            }
            for o in orte { weg(o.ziel + ".leo-alt") }
            return n
        } catch {
            // Lieber der alte Stand ganz als der neue halb.
            for g in getauscht.reversed() { weg(g.ziel); if g.alt { try? fm.moveItem(atPath: g.ziel + ".leo-alt", toPath: g.ziel) } }
            for o in orte { weg(o.ziel + ".leo-neu") }
            throw error as? LeoFehler ?? LeoFehler.fehler("Der Spielstand wird gerade benutzt. Beende erst das Spiel. Geändert ist nichts.")
        }
    }
}

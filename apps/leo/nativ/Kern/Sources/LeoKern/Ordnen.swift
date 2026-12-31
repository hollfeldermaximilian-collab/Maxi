import Foundation

/// Räumt einen Ordner auf, in drei getrennten Schritten: planen (ändert nichts), ausführen (nur den vorgelesenen Plan), zurücknehmen.
/// Gelöscht wird nie. Überschrieben auch nicht: Liegt am Ziel schon etwas, bekommt die Datei eine Nummer.
public enum Ordnen {
    public enum Nach: String, CaseIterable, Sendable { case art, monat }

    public struct Datei: Equatable, Sendable {
        public let name: String, geaendert: Date, bytes: Int, ordner: Bool
        public init(_ name: String, geaendert: Date, bytes: Int = 1, ordner: Bool = false) { (self.name, self.geaendert, self.bytes, self.ordner) = (name, geaendert, bytes, ordner) }
    }
    /// Ein Schritt: volle Pfade, damit er sich genau so zurücknehmen lässt.
    public struct Zug: Codable, Equatable, Sendable {
        public var von: String, nach: String
        public init(von: String, nach: String) { (self.von, self.nach) = (von, nach) }
    }

    private static let arten: [(String, Set<String>)] = [
        ("Bilder", ["jpg", "jpeg", "png", "gif", "heic", "heif", "webp", "tif", "tiff", "bmp", "svg", "raw", "dng", "cr2", "nef", "arw", "psd", "ai", "avif", "icns", "ico"]),
        ("Dokumente", ["pdf", "doc", "docx", "odt", "rtf", "txt", "md", "pages", "epub", "tex", "eml", "vcf", "ics"]),
        ("Tabellen", ["xls", "xlsx", "csv", "tsv", "ods", "numbers"]),
        ("Präsentationen", ["ppt", "pptx", "key", "odp"]),
        ("Videos", ["mp4", "mov", "m4v", "avi", "mkv", "webm", "mpg", "mpeg", "3gp"]),
        ("Musik", ["mp3", "m4a", "wav", "aac", "flac", "aiff", "aif", "ogg", "opus", "mid", "midi", "m4b"]),
        ("Archive", ["zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz"]),
        ("Installer", ["dmg", "pkg", "mpkg", "iso", "ipa", "exe", "msi"]),
        ("Schriften", ["ttf", "otf", "woff", "woff2", "ttc"]),
        ("Programmierung", ["py", "js", "ts", "html", "css", "json", "xml", "yml", "yaml", "swift", "java", "c", "h", "cpp", "rb", "php", "sh", "sql", "ipynb"])]
    public static let gruppen = Set(arten.map(\.0) + ["Sonstiges"])

    static func endung(_ n: String) -> String {
        guard let p = n.lastIndex(of: "."), p != n.startIndex else { return "" }
        return n[n.index(after: p)...].lowercased()
    }
    public static func gruppe(_ name: String) -> String { let e = endung(name); return arten.first { $0.1.contains(e) }?.0 ?? "Sonstiges" }

    /// Warum eine Datei liegen bleibt. `nil`: Sie darf mit.
    static func bleibt(_ d: Datei, _ jetzt: Date) -> String? {
        if d.name.hasPrefix(".") || d.name.hasPrefix("~$") || d.name == "Icon\r" { return "verborgen" }
        if d.ordner { return "ordner" }
        if ["crdownload", "download", "part", "partial", "tmp", "icloud"].contains(endung(d.name)) { return "laedt" }
        // Daran wird vielleicht gerade gearbeitet.
        if jetzt.timeIntervalSince(d.geaendert) < 600 { return "frisch" }
        return nil
    }

    static func monat(_ d: Date, _ k: Calendar = .current) -> String {
        let t = k.dateComponents([.year, .month], from: d)
        return String(format: "%04d-%02d", t.year ?? 0, t.month ?? 0)
    }

    /// Ein freier Name in einem Ordner: „Plan.pdf“, „Plan 2.pdf“, „Plan 3.pdf“.
    static func frei(_ name: String, _ belegt: (String) -> Bool) -> String {
        guard belegt(name) else { return name }
        let e = endung(name), roh = e.isEmpty ? name : String(name.dropLast(e.count + 1)), rest = e.isEmpty ? "" : String(name.suffix(e.count + 1))
        for i in 2...9999 { let n = "\(roh) \(i)\(rest)"; if !belegt(n) { return n } }
        return "\(roh) \(UUID().uuidString)\(rest)"
    }

    /// - Parameter da: Liegt unter diesem Pfad schon etwas?
    public static func plane(_ dateien: [Datei], in ordner: String, nach: Nach, jetzt: Date = Date(), da: (String) -> Bool) -> Plan {
        var zuege: [Zug] = [], bleiben: [String: Int] = [:], vergeben: Set<String> = []
        for d in dateien.sorted(by: { $0.name.localizedStandardCompare($1.name) == .orderedAscending }) {
            if let g = bleibt(d, jetzt) { if g != "verborgen" { bleiben[g, default: 0] += 1 }; continue }
            let ziel = ordner + "/" + (nach == .art ? gruppe(d.name) : monat(d.geaendert))
            // Groß und klein unterscheidet die Platte meist nicht.
            let n = frei(d.name) { vergeben.contains((ziel + "/" + $0).lowercased()) || da(ziel + "/" + $0) }
            vergeben.insert((ziel + "/" + n).lowercased())
            zuege.append(Zug(von: ordner + "/" + d.name, nach: ziel + "/" + n))
        }
        return Plan(ordner: ordner, zuege: zuege, bleiben: bleiben)
    }

    /// Ein neuer Name ohne Zeichen, die eine Platte nicht mag. Die Endung bleibt, sonst ginge die Datei nicht mehr auf.
    public static func neuerName(_ alt: String, _ wunsch: String) -> String? {
        let verboten = CharacterSet(charactersIn: "/\\:*?\"<>|").union(.controlCharacters)
        var n = wunsch.components(separatedBy: verboten).joined(separator: " ").split(separator: " ").joined(separator: " ")
        let e = endung(alt), rest = e.isEmpty ? "" : String(alt.suffix(e.count + 1))
        if !e.isEmpty, n.lowercased().hasSuffix("." + e) { n = String(n.dropLast(e.count + 1)) }
        n = String(n.prefix(120)).trimmingCharacters(in: CharacterSet(charactersIn: " ."))
        return n.isEmpty ? nil : n + rest
    }

    /// Eine genannte Datei umbenennen.
    public static func umbenenne(_ pfad: String, in name: String, da: (String) -> Bool) throws -> Plan {
        let o = (pfad as NSString).deletingLastPathComponent, alt = (pfad as NSString).lastPathComponent
        guard let n = neuerName(alt, name) else { throw LeoFehler.fehler("Dieser Name geht nicht.") }
        guard n != alt else { throw LeoFehler.fehler("So heißt sie schon.") }
        // Nur groß und klein geändert: Die Platte hält beides für dieselbe Datei.
        if n.lowercased() != alt.lowercased(), da(o + "/" + n) { throw LeoFehler.fehler("„\(n)“ gibt es dort schon.") }
        return Plan(ordner: o, zuege: [Zug(von: pfad, nach: o + "/" + n)], worte: "„\(alt)“ hieße dann „\(n)“.")
    }

    /// Alle Dateien eines Ordners oder einer Art durchnummerieren, die älteste zuerst: „Urlaub 01.jpg“, „Urlaub 02.jpg“.
    public static func nummeriere(_ dateien: [Datei], in ordner: String, stamm: String, gruppe g: String? = nil, jetzt: Date = Date(), da: (String) -> Bool) throws -> Plan {
        var bleiben: [String: Int] = [:], mit: [Datei] = []
        for d in dateien where g == nil || gruppe(d.name) == g {
            if let b = bleibt(d, jetzt) { if b != "verborgen" { bleiben[b, default: 0] += 1 } } else { mit.append(d) }
        }
        mit.sort { $0.geaendert != $1.geaendert ? $0.geaendert < $1.geaendert : $0.name < $1.name }
        guard neuerName("x", stamm) != nil else { throw LeoFehler.fehler("Dieser Name geht nicht.") }
        let stellen = String(mit.count).count, wo = (ordner as NSString).lastPathComponent
        var i = 0, zuege: [Zug] = []
        for d in mit {
            var n = ""
            repeat {
                i += 1
                let zahl = String(i), voll = String(repeating: "0", count: max(0, stellen - zahl.count)) + zahl
                n = neuerName(d.name, stamm + " " + voll) ?? d.name
            } while da(ordner + "/" + n)
            zuege.append(Zug(von: ordner + "/" + d.name, nach: ordner + "/" + n))
        }
        guard let a = zuege.first, let z = zuege.last else { return Plan(ordner: ordner, zuege: [], bleiben: bleiben, worte: "In „\(wo)“ finde ich dazu nichts.") }
        let von = (a.nach as NSString).lastPathComponent, bis = (z.nach as NSString).lastPathComponent
        return Plan(ordner: ordner, zuege: zuege, bleiben: bleiben, worte: zuege.count == 1 ? "„\((a.von as NSString).lastPathComponent)“ hieße dann „\(von)“." : "In „\(wo)“ bekämen \(zuege.count) Dateien neue Namen, von „\(von)“ bis „\(bis)“, die älteste zuerst.")
    }

    /// Eine genannte Datei in einen anderen Ordner legen.
    public static func verschiebe(_ pfad: String, nach ordner: String, da: (String) -> Bool) throws -> Plan {
        let alt = (pfad as NSString).lastPathComponent, wo = (ordner as NSString).lastPathComponent
        guard (pfad as NSString).deletingLastPathComponent != ordner else { throw LeoFehler.fehler("Sie liegt schon dort.") }
        let n = frei(alt) { da(ordner + "/" + $0) }
        return Plan(ordner: ordner, zuege: [Zug(von: pfad, nach: ordner + "/" + n)], worte: "„\(alt)“ käme nach „\(wo)“" + (n == alt ? "." : ", dort als „\(n)“."))
    }

    /// Mehrere Dateien auf einmal, etwa alle ausgewählten. Was schon dort liegt, bleibt, wo es ist.
    public static func verschiebe(_ pfade: [String], nach ordner: String, da: (String) -> Bool) throws -> Plan {
        if pfade.count == 1 { return try verschiebe(pfade[0], nach: ordner, da: da) }
        var war: Set<String> = [], vergeben: Set<String> = [], zuege: [Zug] = [], neu = 0
        for p in pfade where (p as NSString).deletingLastPathComponent != ordner && war.insert(p.lowercased()).inserted {
            let alt = (p as NSString).lastPathComponent, n = frei(alt) { vergeben.contains($0.lowercased()) || da(ordner + "/" + $0) }
            vergeben.insert(n.lowercased())
            if n != alt { neu += 1 }
            zuege.append(Zug(von: p, nach: ordner + "/" + n))
        }
        guard let erste = zuege.first else { throw LeoFehler.fehler("Sie liegen schon dort.") }
        let schon = pfade.count - zuege.count, z = zuege.count, wo = (ordner as NSString).lastPathComponent
        var t = (z == 1 ? "„\((erste.von as NSString).lastPathComponent)“ käme" : "\(z) Dateien kämen") + " nach „\(wo)“"
        t += neu == 0 ? "." : ", \(neu == 1 ? "eine davon" : "\(neu) davon") mit neuer Nummer, weil es den Namen dort schon gibt."
        if schon > 0 { t += schon == 1 ? " Eine liegt schon dort." : " \(schon) liegen schon dort." }
        return Plan(ordner: ordner, zuege: zuege, worte: t)
    }
}

/// Was geschehen würde. Der Plan ändert nichts, er wird gezeigt und vorgelesen.
public struct Plan: Equatable, Sendable {
    public let ordner: String, zuege: [Ordnen.Zug]
    /// Was liegen bleibt, je Grund: `ordner`, `laedt`, `frisch`.
    public let bleiben: [String: Int]
    /// In den Papierkorb statt in einen Ordner.
    public var papierkorb = false
    /// Eigener Satz, etwa beim Umbenennen. Dann zeigt die Seite jede Änderung einzeln.
    public var worte: String?

    public init(ordner: String, zuege: [Ordnen.Zug], bleiben: [String: Int] = [:], papierkorb: Bool = false, worte: String? = nil) {
        (self.ordner, self.zuege, self.bleiben, self.papierkorb) = (ordner, zuege, bleiben, papierkorb)
        self.worte = worte
    }

    /// Zielordner mit Anzahl, der größte zuerst.
    public var gruppen: [(name: String, zahl: Int, beispiele: [String])] {
        Dictionary(grouping: zuege) { (($0.nach as NSString).deletingLastPathComponent as NSString).lastPathComponent }
            .map { ($0.key, $0.value.count, $0.value.prefix(3).map { ($0.von as NSString).lastPathComponent }) }.sorted { ($1.1, $0.0) < ($0.1, $1.0) }
    }
    /// Zwei Pläne mit derselben Kennung täten genau dasselbe. Daran hängt das Ja: Weicht sie ab, wird neu gefragt.
    public var kennung: String {
        var h: UInt64 = 0xcbf2_9ce4_8422_2325
        for b in ((papierkorb ? "korb" : "zug") + "\n" + zuege.map { $0.von + "\u{0}" + $0.nach }.joined(separator: "\n")).utf8 { h = (h ^ UInt64(b)) &* 0x100_0000_01b3 }
        return "\(zuege.count)-" + String(h, radix: 16)
    }
    /// Für die Anzeige: welche Datei woher wohin käme. Nur Namen, keine Pfade.
    public func zeigbar(_ hoechstens: Int = 2000) -> [(name: String, quelle: String, ziel: String)] {
        func ordnerVon(_ p: String) -> String { ((p as NSString).deletingLastPathComponent as NSString).lastPathComponent }
        return zuege.prefix(hoechstens).map { (($0.von as NSString).lastPathComponent, ordnerVon($0.von), papierkorb ? "Papierkorb" : ordnerVon($0.nach)) }
    }
    /// Zum Vorlesen, ohne Ja oder Nein.
    public var satz: String {
        if let worte { return worte }
        let n = (ordner as NSString).lastPathComponent, z = zuege.count
        if z == 0 { return papierkorb ? "Dazu finde ich nichts." : "In „\(n)“ gibt es nichts einzuräumen." }
        let d = z == 1 ? "eine Datei" : "\(z) Dateien"
        if papierkorb { return z == 1 ? "„\((zuege[0].von as NSString).lastPathComponent)“ käme in den Papierkorb." : "\(z) Dateien kämen in den Papierkorb." }
        let g = gruppen, t = g.prefix(4).map { "\($0.zahl) nach \($0.name)" }
        let liste = t.count > 1 ? t.dropLast().joined(separator: ", ") + " und " + t[t.count - 1] : t[0]
        return "In „\(n)“ würde ich \(d) einräumen: \(liste)" + (g.count > 4 ? ", dazu \(g.count - 4) weitere Ordner." : ".") + " Gelöscht wird nichts."
    }
}

/// Führt Pläne aus und nimmt sie zurück. Jeder Schritt steht im Tagebuch, bevor der nächste beginnt: Auch nach einem Absturz lässt sich alles zurücknehmen.
public final class Ordnungswerk {
    private struct Lauf: Codable { var zeit: Double, zuege: [Ordnen.Zug], ordner: [String] }
    private let tagebuch: URL, fm: FileManager
    /// Legt etwas in den Papierkorb und nennt, wo es jetzt liegt.
    private let papierkorb: (URL) throws -> URL

    public init(tagebuch: URL, fm: FileManager = .default, papierkorb: @escaping (URL) throws -> URL) { (self.tagebuch, self.fm, self.papierkorb) = (tagebuch, fm, papierkorb) }

    public func da(_ pfad: String) -> Bool { (try? fm.attributesOfItem(atPath: pfad)) != nil }

    /// Alles, was unmittelbar in diesem Ordner liegt. In Unterordner sieht er nicht hinein.
    public func lies(_ ordner: URL) throws -> [Ordnen.Datei] {
        try fm.contentsOfDirectory(at: ordner, includingPropertiesForKeys: [.contentModificationDateKey, .isDirectoryKey, .fileSizeKey, .isSymbolicLinkKey]).map { u in
            let w = try? u.resourceValues(forKeys: [.contentModificationDateKey, .isDirectoryKey, .fileSizeKey, .isSymbolicLinkKey])
            // Pakete und Verweise zählen als Ordner: Sie bleiben, wo sie sind.
            return Ordnen.Datei(u.lastPathComponent, geaendert: w?.contentModificationDate ?? Date(), bytes: w?.fileSize ?? 0, ordner: w?.isDirectory != false || w?.isSymbolicLink == true)
        }
    }
    public func plane(_ ordner: URL, nach: Ordnen.Nach, jetzt: Date = Date()) throws -> Plan {
        var p = ordner.standardizedFileURL.path
        while p.count > 1, p.hasSuffix("/") { p.removeLast() }
        return Ordnen.plane(try lies(ordner), in: p, nach: nach, jetzt: jetzt) { self.da($0) }
    }

    public func nummeriere(_ ordner: URL, stamm: String, gruppe: String?, jetzt: Date = Date()) throws -> Plan {
        var p = ordner.standardizedFileURL.path
        while p.count > 1, p.hasSuffix("/") { p.removeLast() }
        return try Ordnen.nummeriere(try lies(ordner), in: p, stamm: stamm, gruppe: gruppe, jetzt: jetzt) { self.da($0) }
    }

    /// Nur diese Dateien, etwa die im Finder ausgewählten. Sie sind ausdrücklich gemeint, auch wenn sie eben erst entstanden sind.
    public func nummeriere(_ pfade: [String], stamm: String) throws -> Plan {
        let o = (pfade[0] as NSString).deletingLastPathComponent, namen = Set(pfade.map { ($0 as NSString).lastPathComponent })
        guard pfade.allSatisfy({ ($0 as NSString).deletingLastPathComponent == o }) else { throw LeoFehler.nichtErlaubt("Sie liegen in verschiedenen Ordnern. Zusammen umbenennen kann ich nur, was in einem Ordner liegt.") }
        let dateien = try lies(URL(fileURLWithPath: o)).filter { namen.contains($0.name) }
        return try Ordnen.nummeriere(dateien, in: o, stamm: stamm, jetzt: Date().addingTimeInterval(660)) { self.da($0) }
    }

    /// Verschiebt genau das, was im Plan steht. Was inzwischen fehlt oder nicht geht, bleibt liegen und wird gezählt.
    public func fuehreAus(_ p: Plan) throws -> (getan: Int, geblieben: Int) {
        var lauf = Lauf(zeit: Date().timeIntervalSince1970, zuege: [], ordner: []), fehl = 0
        for z in p.zuege {
            guard da(z.von), p.papierkorb || !da(z.nach) || z.von.lowercased() == z.nach.lowercased() else { fehl += 1; continue }
            do {
                if p.papierkorb {
                    let wo = try papierkorb(URL(fileURLWithPath: z.von))
                    lauf.zuege.append(Ordnen.Zug(von: z.von, nach: wo.path))
                } else {
                    let o = (z.nach as NSString).deletingLastPathComponent
                    if !da(o) { try fm.createDirectory(atPath: o, withIntermediateDirectories: false); lauf.ordner.append(o) }
                    // moveItem überschreibt nie, sondern scheitert.
                    try fm.moveItem(atPath: z.von, toPath: z.nach)
                    lauf.zuege.append(z)
                }
                try merke(lauf)
            } catch { fehl += 1 }
        }
        return (lauf.zuege.count, fehl)
    }

    /// Sieht nach dem Ausführen oder Zurücknehmen auf der Platte nach, statt den eigenen Zählern zu glauben: Liegt die Datei am neuen Ort und nicht mehr am alten?
    public func liegtDort(_ p: Plan) -> [Bool] {
        p.zuege.map { z in
            if p.papierkorb { return !da(z.von) }
            // Nur groß und klein geändert: Beide Namen meinen dieselbe Datei, also zählt, wie sie wirklich heißt.
            if z.von.lowercased() == z.nach.lowercased() { return ((try? fm.contentsOfDirectory(atPath: (z.nach as NSString).deletingLastPathComponent)) ?? []).contains((z.nach as NSString).lastPathComponent) }
            return da(z.nach) && !da(z.von)
        }
    }

    public var laesstSichZuruecknehmen: Int { (try? hole())?.zuege.count ?? 0 }
    /// Nimmt den letzten Lauf zurück. Liegt am alten Platz inzwischen etwas anderes, bleibt die Datei, wo sie ist.
    public func nimmZurueck() throws -> (getan: Int, geblieben: Int) {
        guard var l = try? hole(), !l.zuege.isEmpty else { throw LeoFehler.nichtDa("Es gibt nichts zurückzunehmen.") }
        var n = 0
        for z in l.zuege.reversed() {
            guard da(z.nach), !da(z.von) || z.von.lowercased() == z.nach.lowercased(), (try? fm.moveItem(atPath: z.nach, toPath: z.von)) != nil else { continue }
            l.zuege.removeAll { $0 == z }
            n += 1
            try? merke(l)
        }
        // Nur Ordner, die er selbst angelegt hat und die wieder leer sind.
        for o in l.ordner.reversed() where ((try? fm.contentsOfDirectory(atPath: o)) ?? [""]).allSatisfy({ $0 == ".DS_Store" }) { try? fm.removeItem(atPath: o) }
        let rest = l.zuege.count
        try? fm.removeItem(at: tagebuch)
        return (n, rest)
    }

    private func merke(_ l: Lauf) throws {
        try fm.createDirectory(at: tagebuch.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(l).write(to: tagebuch, options: .atomic)
    }
    private func hole() throws -> Lauf { try JSONDecoder().decode(Lauf.self, from: Data(contentsOf: tagebuch)) }
}

/// Welche Ordner Leo aufräumen darf und wie man sie nennt.
public enum Ordnerwahl {
    public static func name(_ t: String) -> String? {
        let w = Set(Namenssuche.woerter(t))
        for (n, l) in [("Downloads", ["downloads", "download", "heruntergeladenes", "ladeordner"]), ("Desktop", ["schreibtisch", "desktop"]), ("Documents", ["dokumente", "documents", "dokumentenordner"])] where !w.isDisjoint(with: l) { return n }
        return nil
    }
    /// Ein eigener Ordner beim Namen genannt, etwa „Urlaub“: gesucht in den großen Ordnern und eine Ebene darunter. Mehrere Treffer heißt: nachfragen, nicht raten.
    public static func finde(_ gesagt: String, zuhause: String, fm: FileManager = .default) -> [String] {
        let egal: Set = ["ordner", "der", "die", "das", "den", "dem", "mein", "meine", "meinen", "meinem"]
        func namen(_ t: String) -> (ganz: String, knapp: String) { let w = Namenssuche.woerter(t); return (w.joined(separator: " "), w.filter { !egal.contains($0) }.joined(separator: " ")) }
        let q = namen(gesagt)
        guard !q.ganz.isEmpty else { return [] }
        func unter(_ o: String) -> [String] {
            ((try? fm.contentsOfDirectory(atPath: o)) ?? []).map { o + "/" + $0 }.filter { var d: ObjCBool = false; return erlaubt($0, zuhause: zuhause) && fm.fileExists(atPath: $0, isDirectory: &d) && d.boolValue && (try? fm.destinationOfSymbolicLink(atPath: $0)) == nil }
        }
        let alle = unter(zuhause).flatMap { [$0] + unter($0) }.map { ($0, namen(($0 as NSString).lastPathComponent)) }
        // „Foto Ordner“ heißt vielleicht genau so, vielleicht nur „Foto“: Der genauere Treffer geht vor.
        for passt in [{ $0.ganz == q.ganz }, { $0.ganz == q.knapp }, { !q.knapp.isEmpty && $0.knapp == q.knapp }] as [((ganz: String, knapp: String)) -> Bool] {
            let t = alle.filter { passt($0.1) }.map(\.0)
            if !t.isEmpty { return t.sorted() }
        }
        return []
    }
    /// Legt einen Ordner an. Gibt es dort schon etwas mit diesem Namen, bleibt alles, wie es ist.
    public static func anlegen(_ name: String, in ort: String, zuhause: String, fm: FileManager = .default) throws -> String {
        guard let n = Ordnen.neuerName("x", name) else { throw LeoFehler.fehler("Dieser Name geht nicht.") }
        let p = (ort as NSString).appendingPathComponent(n)
        guard erlaubt(p, zuhause: zuhause) else { throw LeoFehler.nichtErlaubt("Ordner lege ich nur in deinen eigenen Ordnern an.") }
        guard !fm.fileExists(atPath: p) else { throw LeoFehler.fehler("„\(n)“ gibt es dort schon.") }
        try fm.createDirectory(atPath: p, withIntermediateDirectories: false)
        return p
    }
    /// Nimmt einen selbst angelegten Ordner wieder weg, aber nur, solange er leer ist.
    public static func nimmLeerenWeg(_ p: String, fm: FileManager = .default) throws {
        guard let l = try? fm.contentsOfDirectory(atPath: p) else { throw LeoFehler.nichtDa("Den Ordner gibt es nicht mehr.") }
        guard l.allSatisfy({ $0 == ".DS_Store" }) else { throw LeoFehler.fehler("Darin liegt inzwischen etwas. Deshalb lasse ich ihn stehen.") }
        try fm.removeItem(atPath: p)
    }
    /// Nur eigene Ordner, nie die Bibliothek, nie Verborgenes, nie das ganze Benutzerverzeichnis.
    public static func erlaubt(_ pfad: String, zuhause: String) -> Bool {
        let p = URL(fileURLWithPath: pfad).standardizedFileURL.path, z = URL(fileURLWithPath: zuhause).standardizedFileURL.path
        guard p.hasPrefix(z + "/") else { return false }
        let t = p.dropFirst(z.count + 1).split(separator: "/").map(String.init)
        guard let erst = t.first, erst != "Library", !t.contains(where: { $0.hasPrefix(".") }) else { return false }
        // Pakete sehen aus wie Ordner, sind aber ein Stück.
        return !t.contains { ["app", "photoslibrary", "bundle", "framework", "musiclibrary", "tvlibrary", "xcodeproj", "pages", "numbers", "key", "rtfd", "logicx", "band", "fcpbundle"].contains(Ordnen.endung($0)) }
    }
}

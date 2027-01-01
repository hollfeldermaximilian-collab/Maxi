import Foundation

/// Führt Buch über alles, was ein Arbeitsvorgang an Dateien ändert, und nimmt es auf Wunsch zurück.
/// Gelöscht wird nur in den Papierkorb. Was der Nutzer seitdem selbst angefasst hat, bleibt beim Zurücknehmen, wie es ist.
public final class Werkraum: @unchecked Sendable {
    public struct Schritt: Codable, Equatable, Sendable {
        /// neu, geaendert, verschoben, kopiert, papierkorb, ordner
        public let art: String, pfad: String
        /// verschoben: woher · papierkorb: wo es dort liegt
        public var ort: String?
        /// geaendert: Sicherung der Fassung davor
        var sicher: String?
        /// Woran sich erkennen lässt, ob seitdem jemand daran war.
        var danach: String
    }
    private struct Buch: Codable { var id: String, auftrag: String, zeit: Double, schritte: [Schritt] }
    private let ablage: URL, heim: String, trage: @Sendable (String) throws -> String?, fm = FileManager.default, schloss = NSLock()
    private var buch: Buch?, vor: [String: (war: Bool, sicher: String?)] = [:]
    /// Größeres wird nicht vorher gesichert und deshalb erst nach einem Ja geändert.
    public static let sicherbar = 60_000_000

    /// - Parameters:
    ///   - ablage: eigener Ordner für Sicherungen, außerhalb des Arbeitsbereichs
    ///   - papierkorb: legt etwas in den Papierkorb und sagt, wo es dort liegt
    public init(ablage: URL, heim: String, papierkorb: @escaping @Sendable (String) throws -> String?) {
        (self.ablage, self.heim, trage) = (ablage, heim, papierkorb)
    }
    private func gesperrt<T>(_ f: () throws -> T) rethrows -> T { schloss.lock(); defer { schloss.unlock() }; return try f() }
    private var liste: URL { ablage.appendingPathComponent("buch.json") }
    private func lade() -> Buch? { (try? Data(contentsOf: liste)).flatMap { try? JSONDecoder().decode(Buch.self, from: $0) } }
    private func sichere() { if let buch, let d = try? JSONEncoder().encode(buch) { try? d.write(to: liste, options: .atomic) } }

    /// Ein neuer Auftrag. Zurücknehmen gilt immer dem letzten, der etwas geändert hat.
    public func beginne(_ id: String, _ auftrag: String) { gesperrt { buch = Buch(id: id, auftrag: String(auftrag.prefix(300)), zeit: Date().timeIntervalSince1970, schritte: []); vor = [:] } }
    private func trageEin(_ s: Schritt) throws {
        if buch == nil { buch = Buch(id: UUID().uuidString, auftrag: "", zeit: Date().timeIntervalSince1970, schritte: []) }
        buch?.schritte.append(s)
        try fm.createDirectory(at: ablage, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        sichere()
    }
    /// Was dieser Auftrag geändert hat, in der Reihenfolge, jede Datei einmal.
    public var geaendert: [Schritt] { gesperrt { var l: [Schritt] = []; for s in buch?.schritte ?? [] where !l.contains(where: { $0.pfad == s.pfad && $0.art == s.art }) { l.append(s) }; return l } }

    // MARK: Schreiben eines Werkzeugs

    /// Vor dem Schreiben: Die jetzige Fassung wird gesichert.
    public func vorher(_ pfad: String) throws {
        try gesperrt {
            guard vor[pfad] == nil else { return }
            var ordner: ObjCBool = false
            guard fm.fileExists(atPath: pfad, isDirectory: &ordner) else { vor[pfad] = (false, nil); return }
            guard !ordner.boolValue else { throw LeoFehler.fehler("Das ist ein Ordner.") }
            guard groesse(pfad) <= Self.sicherbar else { throw LeoFehler.nichtErlaubt("Die Datei ist zu groß, um sie vorher zu sichern. Die ändere ich nicht.") }
            let s = ablage.appendingPathComponent("fassungen/" + UUID().uuidString)
            try fm.createDirectory(at: s.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            try fm.copyItem(atPath: pfad, toPath: s.path)
            // Die Kopie trägt sonst das Alter der Datei und ginge beim Aufräumen zu früh.
            try? fm.setAttributes([.modificationDate: Date()], ofItemAtPath: s.path)
            vor[pfad] = (true, s.path)
        }
    }
    /// Danach: Hat es sich wirklich geändert? Gibt zurück, was geschehen ist, oder `nil`.
    @discardableResult public func nachher(_ pfad: String) throws -> Schritt? {
        try gesperrt {
            guard let v = vor.removeValue(forKey: pfad), fm.fileExists(atPath: pfad) else { return nil }
            if v.war, let s = v.sicher, fm.contentsEqual(atPath: s, andPath: pfad) { try? fm.removeItem(atPath: s); return nil }
            // Mehrere Änderungen an derselben Datei: Zurück geht es auf den Stand vor der ersten.
            if let i = buch?.schritte.lastIndex(where: { $0.pfad == pfad && ($0.art == "neu" || $0.art == "geaendert") }) {
                buch?.schritte[i].danach = Dateiwerk.abdruck(pfad)
                if let s = v.sicher { try? fm.removeItem(atPath: s) }
                sichere()
                return buch?.schritte[i]
            }
            let s = Schritt(art: v.war ? "geaendert" : "neu", pfad: pfad, ort: nil, sicher: v.sicher, danach: Dateiwerk.abdruck(pfad))
            try trageEin(s)
            return s
        }
    }
    private func groesse(_ p: String) -> Int { ((try? fm.attributesOfItem(atPath: p))?[.size] as? NSNumber)?.intValue ?? 0 }

    // MARK: Eigene Werkzeuge

    /// Ein Handgriff mit eigener Prüfung und eigenem Weg zurück.
    /// - Returns: was das Modell erfährt, und was geschehen ist, in Worten für den Nutzer
    public func tu(_ name: String, _ e: Wert, _ l: Werkregel.Lage) throws -> (antwort: String, satz: String) {
        func weg(_ f: String, schreiben: Bool = true) throws -> String {
            let p = try e.pflichtfeld(f)
            if let n = Werkregel.verboten(p, l, schreiben: schreiben) { throw LeoFehler.nichtErlaubt(n) }
            return Werkregel.echt(p, l)
        }
        func da(_ p: String) -> Bool { (try? fm.attributesOfItem(atPath: p)) != nil }
        func kurz(_ p: String) -> String { (p as NSString).lastPathComponent }
        switch name {
        case "verschiebe", "kopiere":
            let von = try weg("von", schreiben: name == "verschiebe")
            var nach = try weg("nach")
            guard da(von) else { throw LeoFehler.nichtDa("„\(kurz(von))“ gibt es dort nicht.") }
            var ordner: ObjCBool = false
            if fm.fileExists(atPath: nach, isDirectory: &ordner), ordner.boolValue { nach += "/" + kurz(von) }
            guard !da(nach) else { throw LeoFehler.fehler("„\(kurz(nach))“ gibt es dort schon. Überschrieben wird nichts, nimm einen anderen Namen.") }
            guard !(nach + "/").hasPrefix(von + "/") else { throw LeoFehler.fehler("Ein Ordner passt nicht in sich selbst.") }
            if let n = Werkregel.verboten(nach, l, schreiben: true) { throw LeoFehler.nichtErlaubt(n) }
            try ordnerFuer(nach)
            return try gesperrt {
                if name == "kopiere" { try fm.copyItem(atPath: von, toPath: nach) } else { try fm.moveItem(atPath: von, toPath: nach) }
                try trageEin(Schritt(art: name == "kopiere" ? "kopiert" : "verschoben", pfad: nach, ort: von, sicher: nil, danach: Dateiwerk.abdruck(nach)))
                return ("Erledigt: \(nach)", "„\(kurz(von))“ \(name == "kopiere" ? "kopiert" : kurz(von) == kurz(nach) ? "verschoben" : "in „\(kurz(nach))“ umbenannt")")
            }
        case "papierkorb":
            let l2 = e["pfade"].elemente.compactMap(\.wort) + (e["pfad"].wort.map { [$0] } ?? [])
            guard !l2.isEmpty, l2.count <= 200 else { throw LeoFehler.fehler("Nenne 1 bis 200 Pfade.") }
            let ziele = try l2.map { p -> String in
                if let n = Werkregel.verboten(p, l, schreiben: true) { throw LeoFehler.nichtErlaubt(n) }
                let u = Werkregel.echt(p, l), teile = u.dropFirst(l.heim.count).split(separator: "/")
                guard da(u) else { throw LeoFehler.nichtDa("„\(kurz(u))“ gibt es dort nicht.") }
                // Die großen Ordner selbst bleiben immer.
                guard teile.count > 1 || !Self.grosse.contains(String(teile.first ?? "")) else { throw LeoFehler.nichtErlaubt("Den Ordner „\(kurz(u))“ selbst lösche ich nicht.") }
                return u
            }
            return try gesperrt {
                for u in ziele { let ab = Dateiwerk.abdruck(u), ort = try trage(u); try trageEin(Schritt(art: "papierkorb", pfad: u, ort: ort, sicher: nil, danach: ab)) }
                return ("Im Papierkorb: \(ziele.map(kurz).joined(separator: ", "))", ziele.count == 1 ? "„\(kurz(ziele[0]))“ in den Papierkorb gelegt" : "\(ziele.count) Dinge in den Papierkorb gelegt")
            }
        case "ordner_anlegen":
            let p = try weg("pfad")
            guard !da(p) else { return ("Den Ordner gibt es schon: \(p)", "") }
            try ordnerFuer(p + "/x")
            return ("Erledigt: \(p)", "Ordner „\(kurz(p))“ angelegt")
        case "liste":
            let p = e["pfad"].wort == nil ? l.heim : try weg("pfad", schreiben: false), alle = try fm.contentsOfDirectory(atPath: p).filter { !$0.hasPrefix(".") }.sorted()
            let z = alle.prefix(300).map { n -> String in var o: ObjCBool = false; _ = fm.fileExists(atPath: p + "/" + n, isDirectory: &o); return o.boolValue ? n + "/" : "\(n) (\(groesse(p + "/" + n)) Bytes)" }
            return (z.isEmpty ? "Der Ordner ist leer." : z.joined(separator: "\n") + (alle.count > 300 ? "\n… und \(alle.count - 300) weitere" : ""), "")
        case "lies":
            let p = try weg("pfad", schreiben: false)
            guard da(p) else { throw LeoFehler.nichtDa("„\(kurz(p))“ gibt es dort nicht.") }
            guard groesse(p) <= 2_000_000, let d = try? Data(contentsOf: URL(fileURLWithPath: p)), !d.prefix(4000).contains(0), let t = String(data: d, encoding: .utf8) ?? String(data: d, encoding: .isoLatin1) else { throw LeoFehler.fehler("Das ist kein Text, den ich so lesen kann.") }
            return (t.count > 60_000 ? t.prefix(60_000) + "\n… (gekürzt)" : t, "")
        case "schreibe":
            let p = try weg("pfad"), inhalt = e["inhalt"].alsText ?? ""
            guard inhalt.utf8.count <= 4_000_000 else { throw LeoFehler.fehler("Das ist zu lang.") }
            try ordnerFuer(p)
            try vorher(p)
            try Data(inhalt.utf8).write(to: URL(fileURLWithPath: p), options: .atomic)
            let s = try nachher(p)
            return ("Geschrieben: \(p)", s.map { "„\(kurz(p))“ \($0.art == "neu" ? "angelegt" : "geändert")" } ?? "")
        default: throw LeoFehler.nichtDa("Dieses Werkzeug gibt es hier nicht.")
        }
    }
    static let grosse: Set<String> = ["Desktop", "Documents", "Downloads", "Pictures", "Movies", "Music", "Public", "Videos", "OneDrive", "Contacts", "Favorites", "Applications"]
    /// Legt fehlende Ordner über einem Pfad an und merkt sie sich.
    private func ordnerFuer(_ p: String) throws {
        var neu: [String] = [], o = (p as NSString).deletingLastPathComponent
        while !o.isEmpty, o != "/", !fm.fileExists(atPath: o) { neu.insert(o, at: 0); o = (o as NSString).deletingLastPathComponent }
        try gesperrt { for n in neu { try fm.createDirectory(atPath: n, withIntermediateDirectories: false); try trageEin(Schritt(art: "ordner", pfad: n, ort: nil, sicher: nil, danach: "")) } }
    }

    // MARK: Zurück

    /// Nimmt den letzten Auftrag zurück, rückwärts, Schritt für Schritt.
    /// - Returns: Namen dessen, was wieder ist wie vorher, und dessen, was bleiben musste
    public func nimmZurueck() throws -> (getan: [String], geblieben: [String]) {
        try gesperrt {
            guard let b = (buch?.schritte.isEmpty == false ? buch : lade()), !b.schritte.isEmpty else { throw LeoFehler.nichtDa("Es gibt nichts, was ich zurücknehmen könnte.") }
            var getan: [String] = [], geblieben: [String] = []
            for s in b.schritte.reversed() {
                let n = (s.pfad as NSString).lastPathComponent
                func gleich(_ p: String) -> Bool { Dateiwerk.abdruck(p) == s.danach }
                do {
                    switch s.art {
                    case "neu", "kopiert": guard gleich(s.pfad) else { geblieben.append(n); continue }; _ = try trage(s.pfad)
                    case "geaendert":
                        guard gleich(s.pfad), let a = s.sicher, let d = try? Data(contentsOf: URL(fileURLWithPath: a)) else { geblieben.append(n); continue }
                        try d.write(to: URL(fileURLWithPath: s.pfad), options: .atomic)
                        try? fm.removeItem(atPath: a)
                    case "verschoben", "papierkorb":
                        let von = s.art == "verschoben" ? s.pfad : s.ort ?? "", nach = s.art == "verschoben" ? s.ort ?? "" : s.pfad
                        guard !von.isEmpty, !nach.isEmpty, fm.fileExists(atPath: von), !fm.fileExists(atPath: nach) else { geblieben.append(n); continue }
                        try? fm.createDirectory(atPath: (nach as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
                        try fm.moveItem(atPath: von, toPath: nach)
                    case "ordner":
                        // Nur leer. Was der Nutzer hineingelegt hat, hält ihn fest.
                        guard let l = try? fm.contentsOfDirectory(atPath: s.pfad), l.allSatisfy({ $0 == ".DS_Store" }) else { continue }
                        try fm.removeItem(atPath: s.pfad)
                        continue
                    default: continue
                    }
                    getan.append(n)
                } catch { geblieben.append(n) }
            }
            try? fm.removeItem(at: liste)
            buch = nil
            return (getan, geblieben)
        }
    }
    /// Gibt es etwas zum Zurücknehmen, und wie alt ist es?
    public var zurueckbar: (auftrag: String, zahl: Int, zeit: Date)? {
        gesperrt { (buch?.schritte.isEmpty == false ? buch : lade()).flatMap { $0.schritte.isEmpty ? nil : ($0.auftrag, $0.schritte.count, Date(timeIntervalSince1970: $0.zeit)) } }
    }
    /// Alte Sicherungen gehen nach einer Woche.
    public func raeumeAuf(_ jetzt: Date = Date()) {
        let o = ablage.appendingPathComponent("fassungen")
        for n in (try? fm.contentsOfDirectory(atPath: o.path)) ?? [] {
            let p = o.appendingPathComponent(n).path
            if let z = (try? fm.attributesOfItem(atPath: p))?[.modificationDate] as? Date, jetzt.timeIntervalSince(z) > 7 * 86400 { try? fm.removeItem(atPath: p) }
        }
    }
}

private extension Wert {
    func pflichtfeld(_ n: String) throws -> String { guard let t = self[n].wort else { throw LeoFehler.fehler("Es fehlt: \(n).") }; return t }
}

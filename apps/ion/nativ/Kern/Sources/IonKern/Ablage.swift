import Foundation

/// Die Listen von Ion als Dateien auf diesem Gerät, eine je Liste. Jeder Eintrag trägt `geaendert` (Millisekunden),
/// Gelöschtes bleibt 90 Tage als Marke stehen, damit das gekoppelte Gerät davon erfährt.
public final class Ablage: @unchecked Sendable {
    public typealias Eintrag = [String: Wert]
    public static let haltbar: Double = 90 * 86_400_000

    private let ordner: URL?
    private let jetzt: @Sendable () -> Double
    private let sperre = NSRecursiveLock()
    private let schreiber = DispatchQueue(label: "ion.ablage", qos: .utility)
    private var listen: [String: [String: Eintrag]] = [:]
    private var schmutzig: Set<String> = []
    private var geplant = false
    /// Meldet jede Änderung. `fremd`: kam vom gekoppelten Gerät.
    public var beiAenderung: (@Sendable (_ liste: String, _ fremd: Bool) -> Void)?

    /// - Parameter ordner: `nil` hält alles nur im Speicher (Prüfungen).
    public init(ordner: URL?, jetzt: @escaping @Sendable () -> Double = { Zeit.ms() }) {
        self.ordner = ordner
        self.jetzt = jetzt
        guard let ordner else { return }
        try? FileManager.default.createDirectory(at: ordner, withIntermediateDirectories: true)
        for f in (try? FileManager.default.contentsOfDirectory(at: ordner, includingPropertiesForKeys: nil)) ?? [] where f.pathExtension == "json" {
            let name = f.deletingPathExtension().lastPathComponent
            guard Ablage.erlaubt(name) else { continue }
            if let d = try? Data(contentsOf: f), let w = try? Wert(json: d) {
                let grenze = jetzt() - Ablage.haltbar
                listen[name] = w.felder.compactMapValues { v in
                    guard v.istObjekt else { return nil }
                    return v["weg"].alsJa == true && (v["geaendert"].alsZahl ?? 0) < grenze ? nil : v.felder
                }
            } else {
                // Beschädigte Datei nicht überschreiben, sondern beiseitelegen.
                try? FileManager.default.moveItem(at: f, to: ordner.appendingPathComponent("\(name).beschaedigt-\(Int(jetzt()))"))
            }
        }
    }

    private func mit<T>(_ f: () throws -> T) rethrows -> T { sperre.lock(); defer { sperre.unlock() }; return try f() }

    /// Namen kommen aus der Seite: nur Buchstaben, Ziffern, Strich.
    public static func erlaubt(_ name: String) -> Bool { name.range(of: "^[A-Za-z0-9_-]{1,64}$", options: .regularExpression) != nil }

    public var namen: [String] { mit { listen.keys.sorted() } }

    /// Alle lebenden Einträge einer Liste mit `id`.
    public func lies(_ liste: String) -> [Wert] {
        mit { (listen[liste] ?? [:]).filter { $0.value["weg"]?.alsJa != true }.sorted { $0.key < $1.key }.map { k, v in var e = v; e["id"] = .text(k); return .objekt(e) } }
    }

    public func setze(_ liste: String, _ id: String, _ daten: Eintrag) throws {
        guard Ablage.erlaubt(liste), !id.isEmpty, id.utf8.count <= 200 else { throw IonFehler.fehler("Dieser Eintrag hat keinen gültigen Namen.") }
        mit {
            var e = daten
            e["id"] = nil
            e["weg"] = nil
            // Auch bei nachgehender Uhr ist die neue Fassung jünger als die alte.
            e["geaendert"] = .zahl(max(jetzt(), (listen[liste]?[id]?["geaendert"]?.alsZahl ?? 0) + 1))
            listen[liste, default: [:]][id] = e
            merke(liste)
        }
        beiAenderung?(liste, false)
    }

    public func loesche(_ liste: String, _ id: String) {
        let war: Bool = mit {
            guard let alt = listen[liste]?[id], alt["weg"]?.alsJa != true else { return false }
            listen[liste]?[id] = ["weg": true, "geaendert": .zahl(max(jetzt(), (alt["geaendert"]?.alsZahl ?? 0) + 1))]
            merke(liste)
            return true
        }
        if war { beiAenderung?(liste, false) }
    }

    // MARK: Abgleich

    /// Wann was zuletzt geändert wurde. Das genügt der Gegenseite, um zu wissen, was ihr fehlt.
    public func stand() -> Wert {
        mit { .objekt(listen.mapValues { .objekt($0.mapValues { $0["geaendert"] ?? 0 }) }) }
    }

    /// Alles, was hier neuer ist oder dort fehlt.
    public func neuerAls(_ fremd: Wert) -> Wert {
        mit {
            var aus: [String: Wert] = [:]
            for (l, e) in listen {
                let f = fremd[l].felder
                let neu = e.filter { k, v in f[k]?.alsZahl.map { $0 < (v["geaendert"]?.alsZahl ?? 0) } ?? true }
                if !neu.isEmpty { aus[l] = .objekt(neu.mapValues { .objekt($0) }) }
            }
            return .objekt(aus)
        }
    }

    /// Trägt übertragene Einträge in einen Stand ein, damit dasselbe nicht zweimal über die Leitung geht.
    public static func ergaenze(_ stand: Wert, um daten: Wert) -> Wert {
        var aus = stand.felder
        for (l, e) in daten.felder { aus[l] = .objekt((aus[l]?.felder ?? [:]).merging(e.felder.mapValues { $0["geaendert"] }) { a, b in (a.alsZahl ?? 0) > (b.alsZahl ?? 0) ? a : b }) }
        return .objekt(aus)
    }

    /// Mischt fremde Einträge ein: Je Eintrag gilt die jüngere Fassung, bei gleicher Zeit entscheidet der Inhalt, damit beide Seiten gleich wählen.
    /// Was dabei eine eigene, noch nicht abgeglichene Fassung verdrängt, bleibt in `verdraengt` erhalten.
    @discardableResult
    public func mische(_ fremd: Wert, seit: Double = 0) -> Set<String> {
        var anders: Set<String> = []
        mit {
            for (l, eintraege) in fremd.felder where Ablage.erlaubt(l) && l != Ablage.verdraengt {
                for (id, w) in eintraege.felder where w.istObjekt && !id.isEmpty && id.utf8.count <= 200 {
                    guard let t = w["geaendert"].alsZahl, t > 0, t < jetzt() + 86_400_000 else { continue }
                    let alt = listen[l]?[id], a = alt?["geaendert"]?.alsZahl ?? -1
                    guard t > a || (t == a && Wert.objekt(alt ?? [:]).json(geordnet: true) < w.json(geordnet: true)) else { continue }
                    if let alt, a > seit, alt["weg"]?.alsJa != true, Ablage.inhalt(alt) != Ablage.inhalt(w.felder) { hebeAuf(l, id, alt) }
                    var e = w.felder
                    e["id"] = nil
                    listen[l, default: [:]][id] = e
                    anders.insert(l)
                }
            }
            anders.forEach(merke)
        }
        for l in anders { beiAenderung?(l, true) }
        return anders
    }

    public static let verdraengt = "verdraengt"
    private static func inhalt(_ e: Eintrag) -> Eintrag { e.filter { $0.key != "geaendert" && $0.key != "id" } }
    private func hebeAuf(_ liste: String, _ id: String, _ e: Eintrag) {
        var v = listen[Ablage.verdraengt] ?? [:]
        v["\(liste)-\(id)-\(Int(e["geaendert"]?.alsZahl ?? 0))"] = ["liste": .text(liste), "eintrag": .text(id), "daten": .objekt(e), "geaendert": .zahl(jetzt())]
        if v.count > 200 { for k in v.sorted(by: { ($0.value["geaendert"]?.alsZahl ?? 0) < ($1.value["geaendert"]?.alsZahl ?? 0) }).prefix(v.count - 200).map(\.key) { v[k] = nil } }
        listen[Ablage.verdraengt] = v
        merke(Ablage.verdraengt)
    }

    // MARK: Übernahme aus „Alle Daten sichern“

    /// Liest eine Sicherung der Webseite (`{ion:{liste:[…]}, einstellungen:{…}}`, ältere heißen `orion` oder `jarvis`).
    /// Vorhandenes bleibt, wenn es dieselbe Kennung trägt und jünger ist.
    public func uebernimm(_ sicherung: Wert) throws -> (eintraege: Int, listen: Int) {
        guard let quelle = ["ion", "orion", "jarvis"].map({ sicherung[$0] }).first(where: { $0.istObjekt }) else { throw IonFehler.fehler("Das ist keine Sicherung von Ion.") }
        var n = 0, betroffen: Set<String> = []
        mit {
            for (l, w) in quelle.felder where Ablage.erlaubt(l) {
                for v in w.elemente where v.istObjekt {
                    guard let id = v["id"].wort, id.utf8.count <= 200 else { continue }
                    var e = v.felder
                    e["id"] = nil
                    let t = v["geaendert"].alsZahl ?? v["zeit"].alsZahl ?? jetzt()
                    e["geaendert"] = .zahl(min(max(t, 1), jetzt()))
                    if let a = listen[l]?[id]?["geaendert"]?.alsZahl, a >= min(max(t, 1), jetzt()) { continue }
                    listen[l, default: [:]][id] = e
                    betroffen.insert(l)
                    n += 1
                }
            }
            betroffen.forEach(merke)
        }
        for l in betroffen { beiAenderung?(l, true) }
        return (n, betroffen.count)
    }

    // MARK: Schreiben

    private func merke(_ liste: String) {
        guard ordner != nil else { return }
        schmutzig.insert(liste)
        guard !geplant else { return }
        geplant = true
        schreiber.asyncAfter(deadline: .now() + 0.15) { [weak self] in self?.sichere() }
    }

    /// Schreibt alles Offene. Beim Beenden der App sofort aufrufen.
    public func sichere() {
        guard let ordner else { return }
        let (namen, stand): (Set<String>, [String: [String: Eintrag]]) = mit { geplant = false; defer { schmutzig = [] }; return (schmutzig, listen) }
        for l in namen {
            let d = Wert.objekt((stand[l] ?? [:]).mapValues { .objekt($0) }).daten(geordnet: true)
            var art: Data.WritingOptions = [.atomic]
            #if os(iOS)
            art.insert(.completeFileProtectionUntilFirstUserAuthentication)
            #endif
            do { try d.write(to: ordner.appendingPathComponent("\(l).json"), options: art) } catch { mit { _ = schmutzig.insert(l) } }
        }
    }
}

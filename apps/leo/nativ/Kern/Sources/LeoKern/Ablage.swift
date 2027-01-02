import Foundation

/// Die Listen von Leo als Dateien auf diesem Gerät, eine je Liste. Jeder Eintrag trägt `geaendert` (Millisekunden).
/// Gelöschtes bleibt 90 Tage als Marke stehen, damit ein zweites Gerät es nicht zurückbringt. Derselbe Aufbau wie auf dem PC.
public final class Ablage: @unchecked Sendable {
    public typealias Eintrag = [String: Wert]

    public static let haltbar = 90 * 86_400_000.0
    private let ordner: URL?
    private let jetzt: @Sendable () -> Double
    private let sperre = NSRecursiveLock()
    private let schreiber = DispatchQueue(label: "ion.ablage", qos: .utility)
    private var listen: [String: [String: Eintrag]] = [:]
    private var schmutzig: Set<String> = []
    private var geplant = false
    /// Meldet jede Änderung. `fremd`: kam aus einer Sicherung, die Seite weiß noch nichts davon.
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
                listen[name] = w.felder.compactMapValues { $0.istObjekt && !($0["weg"].alsJa == true && ($0["geaendert"].alsZahl ?? 0) < grenze) ? $0.felder : nil }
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

    private static func weg(_ e: Eintrag?) -> Bool { e?["weg"]?.alsJa == true }

    /// Alle lebenden Einträge einer Liste mit `id`.
    public func lies(_ liste: String) -> [Wert] {
        mit { (listen[liste] ?? [:]).filter { !Ablage.weg($0.value) }.sorted { $0.key < $1.key }.map { k, v in var e = v; e["id"] = .text(k); return .objekt(e) } }
    }

    public func setze(_ liste: String, _ id: String, _ daten: Eintrag) throws {
        guard Ablage.erlaubt(liste), !id.isEmpty, id.utf8.count <= 200 else { throw LeoFehler.fehler("Dieser Eintrag hat keinen gültigen Namen.") }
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
            guard let alt = listen[liste]?[id], !Ablage.weg(alt) else { return false }
            listen[liste]?[id] = ["weg": true, "geaendert": .zahl(max(jetzt(), (alt["geaendert"]?.alsZahl ?? 0) + 1))]
            merke(liste)
            return true
        }
        if war { beiAenderung?(liste, false) }
    }

    // MARK: Übernahme aus „Alle Daten sichern“

    /// Liest eine Sicherung der Webseite (`{ion:{liste:[…]}, einstellungen:{…}}`, ältere heißen `orion` oder `jarvis`).
    /// Vorhandenes bleibt, wenn es dieselbe Kennung trägt und jünger ist.
    public func uebernimm(_ sicherung: Wert) throws -> (eintraege: Int, listen: Int) {
        guard let quelle = ["leo", "ion", "orion", "jarvis"].map({ sicherung[$0] }).first(where: { $0.istObjekt }) else { throw LeoFehler.fehler("Das ist keine Sicherung von L.E.O.") }
        var n = 0, betroffen: Set<String> = []
        mit {
            for (l, w) in quelle.felder where Ablage.erlaubt(l) {
                for v in w.elemente where v.istObjekt && v["weg"].alsJa != true {
                    guard let id = v["id"].wort, id.utf8.count <= 200 else { continue }
                    var e = v.felder
                    e["id"] = nil
                    let t = v["geaendert"].alsZahl ?? v["zeit"].alsZahl ?? jetzt()
                    let alt = listen[l]?[id]
                    // Wer eine Sicherung einspielt, will das Gelöschte wiederhaben. Es zählt dann als neu, sonst nähme es das andere Gerät gleich wieder weg.
                    e["geaendert"] = .zahl(Ablage.weg(alt) ? max(jetzt(), (alt?["geaendert"]?.alsZahl ?? 0) + 1) : min(max(t, 1), jetzt()))
                    if !Ablage.weg(alt), let a = alt?["geaendert"]?.alsZahl, a >= min(max(t, 1), jetzt()) { continue }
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

    // MARK: Abgleich mit dem eigenen zweiten Gerät

    /// Was nur für dieses Gerät gilt und darum nicht mitgeht: Kopplung und Protokoll, was gerade läuft, und was von selbst losgeht. Sonst täten es zwei Geräte doppelt.
    public static let nurHier: Set<String> = ["kopplung", "fernauftraege", "ueberholt", "protokoll", "mitteilungen", "auftraege", "laeufe", "vorgaenge", "warteauf", "arbeitsstand", "routinen", "beobachtungen", "boersenalarme", "spaeher", "rat", "teststaende", "frueher", "postwachen", "arbeit"]
    /// In den Einstellungen: Freigaben erteilt man jedem Gerät selbst, und Standort und Aussehen gehören zum Gerät.
    public static let jeGeraet = ["freigaben", "stufe", "hier", "felderweg", "auftakt"]
    private static func leer(_ w: Wert?) -> Bool { guard let w else { return true }; return w == .nichts || w.alsText == "" || (w.istObjekt && w.felder.isEmpty) || w == .liste([]) }

    /// Die Einstellungen sind EIN Eintrag mit vielen Feldern. Beim ersten Mal gilt, was im Ordner schon steht, und das eigene füllt nur die Lücken: Ein frisch eingerichtetes Gerät soll nichts überschreiben.
    private func einst(_ fremd: Eintrag, _ eigen: Eintrag, erstesMal: Bool, _ nun: Double) -> Eintrag {
        var e = fremd
        for k in Ablage.jeGeraet { e[k] = eigen[k] }
        guard erstesMal else { return e }
        for (k, v) in eigen where Ablage.leer(e[k]) { e[k] = v }
        e["stand"] = .zahl(nun)
        e["geaendert"] = .zahl(nun)
        return e
    }

    /// Alles, was mitgeht, samt den Marken für Gelöschtes.
    public func gesamt() -> Wert {
        mit { .objekt(listen.filter { !Ablage.nurHier.contains($0.key) }.mapValues { .objekt($0.mapValues { .objekt($0) }) }) }
    }

    /// Nimmt auf, was auf dem anderen Gerät neuer ist. Haben beide seit `seit` denselben Eintrag geändert, gilt die jüngere Fassung, und die eigene ältere kommt in die Liste `ueberholt`, damit nichts verloren geht.
    public func mische(_ fremd: Wert, seit: Double = 0) -> (neu: Int, doppelt: Int) {
        var n = 0, doppelt = 0, betroffen: Set<String> = []
        mit {
            let nun = jetzt(), grenze = nun - Ablage.haltbar
            for (l, w) in fremd.felder where Ablage.erlaubt(l) && !Ablage.nurHier.contains(l) {
                for (id, v) in w.felder where v.istObjekt && !id.isEmpty && id.utf8.count <= 200 {
                    // Eine vorgehende Uhr darf nicht auf Dauer gewinnen.
                    let t = min(max(v["geaendert"].alsZahl ?? 1, 1), nun), alt = listen[l]?[id], a = alt?["geaendert"]?.alsZahl ?? 0
                    let erstesMal = l == "einst" && seit == 0 && alt != nil
                    guard t > a || erstesMal else { continue }
                    var e = v.felder
                    e["id"] = nil
                    e["geaendert"] = .zahl(t)
                    if l == "einst", let alt, !Ablage.weg(alt), !Ablage.weg(e) { e = einst(e, alt, erstesMal: erstesMal, nun) }
                    if Ablage.weg(e), alt == nil || t < grenze { continue }
                    if var gleich = alt { gleich["geaendert"] = .zahl(t); if gleich == e { continue } }
                    if let alt, !Ablage.weg(alt), a > seit, seit > 0 || erstesMal {
                        listen["ueberholt", default: [:]]["\(l)~\(id)".prefixUtf8(200)] = ["liste": .text(l), "von": .text(id), "alt": .objekt(alt), "zeit": .zahl(nun), "geaendert": .zahl(nun)]
                        betroffen.insert("ueberholt")
                        doppelt += 1
                    }
                    listen[l, default: [:]][id] = e
                    betroffen.insert(l)
                    n += 1
                }
            }
            if let u = listen["ueberholt"], u.count > 60 {
                for k in u.sorted(by: { ($0.value["zeit"]?.alsZahl ?? 0) > ($1.value["zeit"]?.alsZahl ?? 0) }).dropFirst(60).map(\.key) { listen["ueberholt"]?[k] = nil }
            }
            betroffen.forEach(merke)
        }
        for l in betroffen { beiAenderung?(l, true) }
        return (n, doppelt)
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
            do { try d.write(to: ordner.appendingPathComponent("\(l).json"), options: .atomic) } catch { mit { _ = schmutzig.insert(l) } }
        }
    }
}

private extension String {
    func prefixUtf8(_ n: Int) -> String { utf8.count <= n ? self : String(decoding: utf8.prefix(n), as: UTF8.self) }
}

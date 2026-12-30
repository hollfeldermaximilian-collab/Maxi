import Foundation

/// Die Listen von Leo als Dateien auf diesem Gerät, eine je Liste. Jeder Eintrag trägt `geaendert` (Millisekunden).
public final class Ablage: @unchecked Sendable {
    public typealias Eintrag = [String: Wert]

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
                // Frühere Fassungen ließen von Gelöschtem eine Marke stehen.
                listen[name] = w.felder.compactMapValues { $0.istObjekt && $0["weg"].alsJa != true ? $0.felder : nil }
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

    /// Alle Einträge einer Liste mit `id`.
    public func lies(_ liste: String) -> [Wert] {
        mit { (listen[liste] ?? [:]).sorted { $0.key < $1.key }.map { k, v in var e = v; e["id"] = .text(k); return .objekt(e) } }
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
            guard listen[liste]?.removeValue(forKey: id) != nil else { return false }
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
            do { try d.write(to: ordner.appendingPathComponent("\(l).json"), options: .atomic) } catch { mit { _ = schmutzig.insert(l) } }
        }
    }
}

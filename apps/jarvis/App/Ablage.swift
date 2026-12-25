import Foundation
import Observation
import Security
import JarvisKern

/// Schlüsselbund: Schlüssel bleiben auf diesem iPhone und wandern nicht in Sicherungen.
enum Tresor {
    enum Fach: String { case claude, openjarvis }

    private static func abfrage(_ f: Fach) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "jarvis", kSecAttrAccount as String: f.rawValue]
    }

    static func lies(_ f: Fach) -> String {
        var q = abfrage(f)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var r: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &r) == errSecSuccess, let d = r as? Data else { return "" }
        return String(decoding: d, as: UTF8.self)
    }

    @discardableResult
    static func setze(_ f: Fach, _ wert: String) -> Bool {
        SecItemDelete(abfrage(f) as CFDictionary)
        let w = wert.trimmingCharacters(in: .whitespacesAndNewlines)
        if w.isEmpty { return true }
        var q = abfrage(f)
        q[kSecValueData as String] = Data(w.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }
}

enum Gehirnwahl: String, CaseIterable, Identifiable {
    case automatisch, claude, iphone, openjarvis
    var id: String { rawValue }
    var titel: String {
        switch self {
        case .automatisch: return "Automatisch"
        case .claude: return "Claude"
        case .iphone: return "Nur auf dem iPhone"
        case .openjarvis: return "Mein OpenJarvis"
        }
    }
}

/// Einstellungen und Gedächtnis. Alles liegt nur auf diesem iPhone.
@MainActor @Observable
final class Ablage {
    struct Zeile: Codable, Identifiable, Equatable {
        enum Wer: String, Codable { case nutzer, jarvis, hinweis }
        var id = UUID()
        var wer: Wer
        var text: String
        var zeit = Date()
    }

    private static let d = UserDefaults.standard

    var gehirn: Gehirnwahl { didSet { Self.d.set(gehirn.rawValue, forKey: "gehirn") } }
    var anrede: String { didSet { Self.d.set(anrede, forKey: "anrede") } }
    var name: String { didSet { Self.d.set(name, forKey: "name") } }
    var vorlesen: Bool { didSet { Self.d.set(vorlesen, forKey: "vorlesen") } }
    var imHintergrund: Bool { didSet { Self.d.set(imHintergrund, forKey: "imHintergrund") } }
    var stimme: String { didSet { Self.d.set(stimme, forKey: "stimme") } }
    var tempo: Double { didSet { Self.d.set(tempo, forKey: "tempo") } }
    var openJarvisAdresse: String { didSet { Self.d.set(openJarvisAdresse, forKey: "ojAdresse") } }
    var openJarvisModell: String { didSet { Self.d.set(openJarvisModell, forKey: "ojModell") } }
    var eingerichtet: Bool { didSet { Self.d.set(eingerichtet, forKey: "eingerichtet") } }

    private(set) var gedaechtnis: [String]
    /// Gemerkte Anreden: `papa` → Kennung des Kontakts
    private(set) var spitznamen: [String: String]
    private(set) var zeilen: [Zeile]

    init() {
        let d = Self.d
        gehirn = Gehirnwahl(rawValue: d.string(forKey: "gehirn") ?? "") ?? .automatisch
        anrede = d.string(forKey: "anrede") ?? "Sir"
        name = d.string(forKey: "name") ?? ""
        vorlesen = d.object(forKey: "vorlesen") as? Bool ?? true
        imHintergrund = d.bool(forKey: "imHintergrund")
        stimme = d.string(forKey: "stimme") ?? ""
        tempo = d.object(forKey: "tempo") as? Double ?? 0.5
        openJarvisAdresse = d.string(forKey: "ojAdresse") ?? ""
        openJarvisModell = d.string(forKey: "ojModell") ?? ""
        eingerichtet = d.bool(forKey: "eingerichtet")
        gedaechtnis = Self.lade("gedaechtnis") ?? []
        spitznamen = Self.lade("spitznamen") ?? [:]
        zeilen = Self.lade("verlauf") ?? []
    }

    // MARK: Gedächtnis

    func merke(_ t: String) {
        let s = t.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty, !gedaechtnis.contains(s) else { return }
        gedaechtnis = Array((gedaechtnis + [s]).suffix(200))
        Self.sichere(gedaechtnis, "gedaechtnis")
    }

    func vergiss(_ stelle: Int) -> String? {
        guard gedaechtnis.indices.contains(stelle) else { return nil }
        let t = gedaechtnis.remove(at: stelle)
        Self.sichere(gedaechtnis, "gedaechtnis")
        return t
    }

    func merkeSpitzname(_ spitzname: String, _ kennung: String?) {
        spitznamen[Kontaktsuche.schluessel(spitzname)] = kennung
        Self.sichere(spitznamen, "spitznamen")
    }

    // MARK: Verlauf

    @discardableResult
    func schreibe(_ wer: Zeile.Wer, _ text: String) -> UUID {
        let z = Zeile(wer: wer, text: text)
        zeilen.append(z)
        return z.id
    }

    func ergaenze(_ id: UUID, _ text: String) {
        if let i = zeilen.lastIndex(where: { $0.id == id }) { zeilen[i].text += text }
    }

    /// Nach jeder Antwort: leere Zeilen weg, nur die letzten 200 behalten.
    func sichereVerlauf() {
        zeilen = Array(zeilen.filter { !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }.suffix(200))
        Self.sichere(zeilen, "verlauf")
    }

    func leereVerlauf() {
        zeilen = []
        Self.sichere(zeilen, "verlauf")
    }

    /// Letzte Wortwechsel für ein neues Gespräch, höchstens einen Tag alt.
    func wortwechsel() -> [(frage: String, antwort: String)] {
        var paare: [(frage: String, antwort: String)] = []
        var frage: String?
        for z in zeilen where z.zeit > Date().addingTimeInterval(-86400) {
            switch z.wer {
            case .nutzer: frage = z.text
            case .jarvis: if let f = frage, !z.text.isEmpty { paare.append((f, z.text)); frage = nil }
            case .hinweis: break
            }
        }
        return Array(paare.suffix(8))
    }

    // MARK: Dateien

    private static func datei(_ n: String) -> URL {
        let o = URL.applicationSupportDirectory.appending(path: "Jarvis")
        try? FileManager.default.createDirectory(at: o, withIntermediateDirectories: true)
        return o.appending(path: n + ".json")
    }

    private static func lade<T: Decodable>(_ n: String) -> T? {
        (try? Data(contentsOf: datei(n))).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }

    private static func sichere<T: Encodable>(_ w: T, _ n: String) {
        guard let d = try? JSONEncoder().encode(w) else { return }
        try? d.write(to: datei(n), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}

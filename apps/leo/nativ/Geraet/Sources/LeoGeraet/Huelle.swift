import Foundation
import LeoKern
import os

public let protokoll = Logger(subsystem: "app.ion", category: "ion")

/// Verteiler zwischen Seite und Gerät: Aufrufe der Seite gehen an den Baustein, der sie kann, Ereignisse an alle, die zuhören.
/// Was hier nicht angemeldet ist, nennt `kann` nicht, und die Seite bietet es nicht an.
@MainActor
public final class Huelle {
    public typealias Handlung = @MainActor (Wert) async throws -> Wert

    /// Woran die Seite erkennt, in welcher App sie läuft.
    public let art = "mac"
    private var handlungen: [String: Handlung] = [:]
    private var hoerer: [(String, Wert) -> Void] = []

    public init() {}

    public func biete(_ name: String, _ f: @escaping Handlung) { handlungen[name] = f }
    public var kann: [String] { handlungen.keys.sorted() }

    public func tu(_ name: String, _ args: Wert = .nichts) async throws -> Wert {
        guard let f = handlungen[name] else { throw LeoFehler.nichtDa("Das kann dieses Gerät nicht.") }
        return try await f(args)
    }

    /// Ruft alle Zuhörer in der Reihenfolge ihrer Anmeldung.
    public func melde(_ name: String, _ daten: Wert = [:]) { for f in hoerer { f(name, daten) } }

    public func hoere(_ f: @escaping (String, Wert) -> Void) { hoerer.append(f) }

    /// Für Bausteine auf anderen Fäden.
    nonisolated public func meldeSpaeter(_ name: String, _ daten: Wert = [:]) { Task { @MainActor in self.melde(name, daten) } }
}

/// Kleine Einstellungen dieses Geräts.
public enum Merker {
    nonisolated(unsafe) static let lager = UserDefaults.standard
    public static func text(_ k: String) -> String? { lager.string(forKey: "ion.\(k)") }
    public static func ja(_ k: String) -> Bool { lager.bool(forKey: "ion.\(k)") }
    public static func zahl(_ k: String) -> Double? { lager.object(forKey: "ion.\(k)") as? Double }
    public static func setze(_ k: String, _ v: Any?) { lager.set(v, forKey: "ion.\(k)") }
}

public extension Wert {
    /// Text eines Feldes ohne Leerraum am Rand; leer zählt als fehlend.
    func feld(_ name: String) -> String? {
        let t = self[name].alsText?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return t.isEmpty ? nil : t
    }
    func pflicht(_ name: String, _ was: String) throws -> String {
        guard let t = feld(name) else { throw LeoFehler.fehler("Es fehlt: \(was).") }
        return t
    }
    func zeit(_ name: String) -> Date? { Zeit.lies(self[name]) }
}

/// Die Prüffassung hält sich von den Daten der richtigen App fern.
let pruefung = Bundle.main.bundleIdentifier?.contains(".pruefung") ?? false

public enum Dateien {
    /// Eigener Ordner in Application Support, nur für diesen Benutzer lesbar.
    public static let eigene: URL = {
        let u = URL.applicationSupportDirectory.appending(path: pruefung ? "Leo-Pruefung" : "Leo", directoryHint: .isDirectory)
        // Bis zum 30.12.2026 hieß die App Ion: Ihr Ordner zieht einmal um, damit nichts verloren geht. Die Kennung app.ion bleibt aus demselben Grund.
        let bisher = URL.applicationSupportDirectory.appending(path: "Ion", directoryHint: .isDirectory)
        if !pruefung, FileManager.default.fileExists(atPath: bisher.path), !FileManager.default.fileExists(atPath: u.path) { try? FileManager.default.moveItem(at: bisher, to: u) }
        try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        return u
    }()
}

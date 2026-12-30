import Foundation

/// Verständigung zwischen der App und der Bildschirmübertragung. Die beiden laufen getrennt und teilen nur einen Ordner und kurze Rufe ohne Inhalt.
enum Zuruf {
    enum Ruf: String {
        /// Die App bittet um genau ein Bild.
        case bitte
        /// Die Übertragung hat begonnen oder ist zu Ende.
        case laeuft, zu
    }
    static let gruppe = Bundle.main.object(forInfoDictionaryKey: "IonGruppe") as? String ?? ""
    static var ordner: URL? { gruppe.isEmpty ? nil : FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: gruppe) }
    /// Das eine Bild. Die App liest es und löscht es sofort.
    static var bild: URL? { ordner?.appending(path: "bildschirm.jpg") }
    /// Wird alle zwei Sekunden berührt, solange übertragen wird.
    static var puls: URL? { ordner?.appending(path: "laeuft") }
    static var laeuft: Bool {
        guard let p = puls, let z = (try? FileManager.default.attributesOfItem(atPath: p.path(percentEncoded: false)))?[.modificationDate] as? Date else { return false }
        return z.timeIntervalSinceNow > -7
    }

    private static func name(_ r: Ruf) -> String { "\(gruppe).\(r.rawValue)" }
    static func rufe(_ r: Ruf) { CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(name(r) as CFString), nil, nil, true) }

    private static let schloss = NSLock()
    nonisolated(unsafe) private static var hoerer: [String: @Sendable () -> Void] = [:]
    private static func gerufen(_ n: String) { schloss.withLock { hoerer[n] }?() }
    static func hoere(_ r: Ruf, _ f: @escaping @Sendable () -> Void) {
        let n = name(r)
        schloss.withLock { hoerer[n] = f }
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, wer, _, _ in
            if let n = wer?.rawValue { Zuruf.gerufen(n as String) }
        }, n as CFString, nil, .deliverImmediately)
    }
}

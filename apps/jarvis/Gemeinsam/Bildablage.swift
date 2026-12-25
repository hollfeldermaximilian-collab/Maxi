import Foundation

/// Gemeinsamer Ordner von App und Bildschirmübertragung. Darin liegt immer nur das jüngste Bild, nie ein Verlauf.
enum Bildablage {
    private static var ordner: URL? {
        guard let gruppe = Bundle.main.object(forInfoDictionaryKey: "JarvisGruppe") as? String else { return nil }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: gruppe)
    }
    private static var bild: URL? { ordner?.appendingPathComponent("bildschirm.jpg") }
    private static var puls: URL? { ordner?.appendingPathComponent("puls") }

    // MARK: Übertragung

    static func ablegen(_ jpeg: Data) {
        guard let bild else { return }
        try? jpeg.write(to: bild, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// Lebenszeichen: Ein stehender Bildschirm liefert keine neuen Bilder, freigegeben ist er trotzdem.
    static func lebenszeichen() {
        guard let puls else { return }
        try? Data().write(to: puls, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func leeren() {
        for u in [bild, puls].compactMap({ $0 }) { try? FileManager.default.removeItem(at: u) }
    }

    // MARK: App

    static var laeuft: Bool {
        guard let puls, let a = try? FileManager.default.attributesOfItem(atPath: puls.path),
              let zeit = a[.modificationDate] as? Date else { return false }
        return Date().timeIntervalSince(zeit) < 6
    }

    static func jungstesBild() -> Data? {
        guard laeuft, let bild else { return nil }
        return try? Data(contentsOf: bild)
    }
}

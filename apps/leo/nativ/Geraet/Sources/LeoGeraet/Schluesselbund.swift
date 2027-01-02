import Foundation
import LeoKern
import Security

/// Geheimnisse liegen im Schlüsselbund dieses Geräts, nie in Dateien, nie in der Seite, nie in einer Datensicherung.
public enum Schluesselbund {
    private static let dienst = pruefung ? "app.ion.pruefung" : "app.ion"

    private static func frage(_ name: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: dienst, kSecAttrAccount: name]
    }

    public static func lies(_ name: String) -> Data? {
        var f = frage(name)
        f[kSecReturnData] = true
        f[kSecMatchLimit] = kSecMatchLimitOne
        var r: CFTypeRef?
        return SecItemCopyMatching(f as CFDictionary, &r) == errSecSuccess ? r as? Data : nil
    }

    public static func setze(_ name: String, _ daten: Data?) throws {
        guard let daten else { SecItemDelete(frage(name) as CFDictionary); return }
        let neu: [CFString: Any] = [kSecValueData: daten, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        var s = SecItemUpdate(frage(name) as CFDictionary, neu as CFDictionary)
        if s == errSecItemNotFound { s = SecItemAdd(frage(name).merging(neu) { $1 } as CFDictionary, nil) }
        guard s == errSecSuccess else { throw LeoFehler.fehler("Der Schlüsselbund nimmt den Eintrag nicht an (\(s)).") }
    }

    public static func text(_ name: String) -> String? { lies(name).map { String(decoding: $0, as: UTF8.self) } }
}

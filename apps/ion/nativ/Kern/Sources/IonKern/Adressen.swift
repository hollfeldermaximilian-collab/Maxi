import Foundation

/// Adressen, mit denen Ion andere Programme bittet, etwas zu tun.
public enum Adressen {
    /// Prüft die Nummer und lehnt teure Dienste ab. Notrufe gibt es nur zum Antippen, nie von selbst.
    public static func nummer(_ roh: String, land: String = Locale.current.region?.identifier ?? "DE") throws -> Rufnummer {
        guard let n = Rufnummern.lies(roh, land: land) else { throw IonFehler.fehler("Diese Nummer lässt sich nicht wählen.") }
        guard n.art != .kostenpflichtig else { throw IonFehler.nichtErlaubt("Das ist eine kostenpflichtige Sondernummer. Die wähle ich nicht.") }
        return n
    }

    public static func telefon(_ n: Rufnummer) -> URL { URL(string: "tel:\(n.waehlbar)")! }
    /// Ruft über FaceTime. Ohne Bild, wenn `bild` falsch ist.
    public static func facetime(_ n: String, bild: Bool) throws -> URL {
        guard let k = n.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(.init(charactersIn: "+@._-"))), !k.isEmpty,
              let u = URL(string: (bild ? "facetime://" : "facetime-audio://") + k) else { throw IonFehler.fehler("Diese Adresse kennt FaceTime nicht.") }
        return u
    }
    public static func whatsapp(_ n: Rufnummer, _ text: String) throws -> URL {
        guard n.art == .normal, n.waehlbar.hasPrefix("+") else { throw IonFehler.fehler("WhatsApp braucht die Nummer mit Landesvorwahl.") }
        return URL(string: "whatsapp://send?phone=\(n.ziffern)" + (text.isEmpty ? "" : "&text=\(kodiert(text))"))!
    }

    /// Strenge Kodierung: Ein nacktes „+“ käme sonst als Leerzeichen an, ein „&“ schnitte den Text ab.
    public static func kodiert(_ t: String) -> String {
        t.addingPercentEncoding(withAllowedCharacters: CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")) ?? ""
    }

    /// Adressen, die Ion auf Befehl öffnen darf. Keine Dateien, keine Skripte.
    public static func oeffenbar(_ t: String) throws -> URL {
        let roh = t.trimmingCharacters(in: .whitespacesAndNewlines)
        let mit = roh.contains(":") ? roh : "https://" + roh
        guard let u = URL(string: mit), let s = u.scheme?.lowercased() else { throw IonFehler.fehler("Diese Adresse ist unlesbar.") }
        let erlaubt: Set<String> = ["https", "http", "mailto", "maps", "music", "spotify", "facetime", "facetime-audio", "whatsapp", "message", "webcal", "x-apple.systempreferences", "shortcuts", "x-apple-reminderkit"]
        guard erlaubt.contains(s), s != "http" && s != "https" || u.host?.isEmpty == false else { throw IonFehler.nichtErlaubt("Solche Adressen öffne ich nicht.") }
        return u
    }
}

import Foundation

/// Der Link zu einer Online-Besprechung, wie er im Termin steht. Es zählen nur Adressen der bekannten Anbieter: Einen Termin kann jeder schicken.
public enum Treffpunkt {
    private static let muster = try! NSRegularExpression(pattern: #"https://(?:[a-z0-9-]+\.)*(?:teams\.microsoft\.com|teams\.live\.com|zoom\.us|meet\.google\.com|webex\.com|whereby\.com|meet\.jit\.si|gotomeeting\.com|meet\.goto\.com)/[^\s<>"'„“)\]]+"#, options: .caseInsensitive)

    public static func link(_ texte: String?...) -> String? {
        for t in texte.compactMap({ $0 }) {
            if let m = muster.firstMatch(in: t, range: NSRange(t.startIndex..., in: t)), let r = Range(m.range, in: t) { return t[r].trimmingCharacters(in: CharacterSet(charactersIn: ".,;:!?")) }
        }
        return nil
    }
}

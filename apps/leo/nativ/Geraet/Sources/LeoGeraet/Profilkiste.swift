import CommonCrypto
import CryptoKit
import Foundation
import LeoKern

/// Das persönliche Profil. Öffentlich liegt es nur verschlüsselt (`apps/leo/profil/profil.leo`); das Kennwort vom Herunterladen öffnet es hier auf dem Gerät
/// und wird danach vergessen. Aufbau in `profil/kiste.py`, auf dem PC `Profilkiste.cs`.
public enum Profilkiste {
    @MainActor static func melde(_ h: Huelle) {
        h.biete("profil.oeffnen") { a in
            let wort = try a.pflicht("wort", "das Kennwort")
            guard let u = adresse(a.feld("ablage"), a.feld("zweig")) else { throw LeoFehler.nichtDa("Zu dieser Fassung gehört kein Profil.") }
            let r = try await NetzTransport(leerlauf: 15).senden(URLRequest(url: u))
            guard r.status == 200 else { throw LeoFehler.nichtDa("Das Profil liegt gerade nicht bereit.") }
            let text = await r.zeilen.alles(hoechstens: 400_000)
            guard let kiste = try? Wert(json: text), let p = await Task.detached(operation: { oeffne(kiste, wort) }).value else { throw LeoFehler("kennwort", "Das Kennwort passt nicht.") }
            return ["profil": p]
        }
    }

    /// Gelesen wird nur diese eine Datei in der Ablage, aus der die App gebaut ist.
    public static func adresse(_ ablage: String?, _ zweig: String?) -> URL? {
        guard let ablage, let zweig, !(ablage + zweig).contains(".."),
              ablage.range(of: #"\A[A-Za-z0-9][A-Za-z0-9_.-]{0,60}/[A-Za-z0-9][A-Za-z0-9_.-]{0,100}\z"#, options: .regularExpression) != nil,
              zweig.range(of: #"\A[A-Za-z0-9][A-Za-z0-9_.-]{0,80}(?:/[A-Za-z0-9][A-Za-z0-9_.-]{0,80}){0,4}\z"#, options: .regularExpression) != nil else { return nil }
        return URL(string: "https://raw.githubusercontent.com/\(ablage)/\(zweig)/apps/leo/profil/profil.leo")
    }

    /// Der Inhalt, oder nichts, wenn das Kennwort nicht passt. Groß und klein, Striche und Leerzeichen sind beim Tippen egal.
    public nonisolated static func oeffne(_ kiste: Wert, _ wort: String) -> Wert? {
        let w = wort.lowercased().utf8.filter { (48...57).contains($0) || (97...122).contains($0) }
        guard w.count >= 8, kiste["v"].alsZahl == 1, let r = kiste["runden"].alsZahl, (100_000...5_000_000).contains(r), kiste["wege"].elemente.count <= 400,
              let salz = roh(kiste["salz"]), let kek = ableiten(w, salz, UInt32(r)) else { return nil }
        for weg in kiste["wege"].elemente {
            guard let k = auf(kek, weg, "weg") else { continue }
            return auf(SymmetricKey(data: k), kiste["inhalt"], "inhalt").flatMap { try? Wert(json: $0) }
        }
        return nil
    }
    private nonisolated static func roh(_ w: Wert) -> Data? { w.alsText.flatMap { Data(base64Encoded: $0) } }
    private nonisolated static func ableiten(_ wort: [UInt8], _ salz: Data, _ runden: UInt32) -> SymmetricKey? {
        var aus = [UInt8](repeating: 0, count: 32)
        let wortC = wort.map { CChar(bitPattern: $0) }, salzB = [UInt8](salz)
        let s = CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), wortC, wortC.count, salzB, salzB.count, CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), runden, &aus, aus.count)
        return s == kCCSuccess ? SymmetricKey(data: aus) : nil
    }
    private nonisolated static func auf(_ k: SymmetricKey, _ w: Wert, _ art: String) -> Data? {
        guard let n = roh(w["n"]), n.count == 12, let c = roh(w["c"]), c.count >= 16, let kiste = try? AES.GCM.SealedBox(combined: n + c) else { return nil }
        return try? AES.GCM.open(kiste, using: k, authenticating: Data("leo-profil-1|\(art)".utf8))
    }
}

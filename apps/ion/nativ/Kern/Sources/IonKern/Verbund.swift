import Foundation
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif

/// Verschlüsselte Leitung zwischen Mac und iPhone im selben Netz.
///
/// Kopplung einmalig mit Zahlenvergleich: Beide Seiten tauschen frische Schlüssel, die eine legt sich vorher fest, beide zeigen dieselbe
/// sechsstellige Zahl. Wer dazwischensitzt, bekäme auf beiden Seiten verschiedene Zahlen. Danach hat jede Sitzung eigene Schlüssel
/// aus dem gemeinsamen Geheimnis und einem frischen Austausch; ein später verlorenes Geheimnis öffnet alte Sitzungen nicht.
public enum Verbund {
    public static let dienst = "_ion-verbund._tcp"
    public static let groesstes = 12 << 20

    static func zufall(_ n: Int) -> Data { Data((0..<n).map { _ in UInt8.random(in: 0...255) }) }
    static func summe(_ teile: Data...) -> Data { var h = SHA256(); for t in teile { h.update(data: laenge(t)); h.update(data: t) }; return Data(h.finalize()) }
    static func laenge(_ d: Data) -> Data { withUnsafeBytes(of: UInt32(d.count).bigEndian) { Data($0) } }
    static func b64(_ d: Data) -> Wert { .text(d.base64EncodedString()) }
    static func bytes(_ w: Wert, _ n: Int? = nil) throws -> Data {
        guard let t = w.alsText, let d = Data(base64Encoded: t), n == nil || d.count == n else { throw IonFehler.fehler("Die Gegenstelle spricht eine andere Sprache.") }
        return d
    }

    /// Rahmen auf der Leitung: vier Bytes Länge, dann Inhalt.
    public static func rahmen(_ d: Data) -> Data { laenge(d) + d }
    public static func entnimm(_ puffer: inout Data) throws -> Data? {
        guard puffer.count >= 4 else { return nil }
        let n = puffer.prefix(4).reduce(0) { $0 << 8 | Int($1) }
        guard n <= groesstes else { throw IonFehler.fehler("Die Gegenstelle spricht eine andere Sprache.") }
        guard puffer.count >= 4 + n else { return nil }
        let i = puffer.startIndex
        let d = Data(puffer[(i + 4)..<(i + 4 + n)])
        puffer = Data(puffer[(i + 4 + n)...])
        return d
    }

    /// Zählt jede Nachricht mit, damit nichts wiederholt, vertauscht oder verschluckt werden kann.
    public struct Richtung {
        private let schluessel: SymmetricKey
        private var zaehler: UInt64 = 0
        init(_ s: SymmetricKey) { schluessel = s }
        private mutating func nonce() throws -> ChaChaPoly.Nonce {
            defer { zaehler += 1 }
            return try ChaChaPoly.Nonce(data: Data(count: 4) + withUnsafeBytes(of: zaehler.bigEndian) { Data($0) })
        }
        public mutating func verschliesse(_ d: Data) throws -> Data {
            let b = try ChaChaPoly.seal(d, using: schluessel, nonce: try nonce())
            return b.ciphertext + b.tag
        }
        public mutating func oeffne(_ d: Data) throws -> Data {
            guard d.count >= 16 else { throw IonFehler.nichtErlaubt("Diese Nachricht ist nicht echt.") }
            let box = try ChaChaPoly.SealedBox(nonce: try nonce(), ciphertext: d.dropLast(16), tag: d.suffix(16))
            do { return try ChaChaPoly.open(box, using: schluessel) } catch { throw IonFehler.nichtErlaubt("Diese Nachricht ist nicht echt.") }
        }
    }
    public struct Leitung { public var hin: Richtung, her: Richtung }

    static func leitung(_ geheimnis: SharedSecret, _ k: Data, _ ablauf: Data, anrufer: Bool) -> Leitung {
        let roh = geheimnis.withUnsafeBytes { Data($0) } + k
        func s(_ zweck: String) -> Richtung {
            Richtung(HKDF<SHA256>.deriveKey(inputKeyMaterial: SymmetricKey(data: roh), salt: ablauf, info: Data("ion-verbund-1 \(zweck)".utf8), outputByteCount: 32))
        }
        return anrufer ? Leitung(hin: s("hin"), her: s("her")) : Leitung(hin: s("her"), her: s("hin"))
    }

    // MARK: Sitzung zwischen gekoppelten Geräten

    /// Das iPhone ruft an.
    public struct Anrufer {
        private let k: Data, eigen = Curve25519.KeyAgreement.PrivateKey()
        public let gruss: Data
        public init(ich: String, geheimnis: Data) {
            k = geheimnis
            gruss = Wert.objekt(["v": 1, "art": "sitzung", "wer": .text(ich), "e": b64(eigen.publicKey.rawRepresentation), "z": b64(zufall(16))]).daten(geordnet: true)
        }
        public func fertig(_ antwort: Data) throws -> Leitung {
            let w = try Wert(json: antwort)
            if let f = w["fehler"].wort { throw IonFehler.nichtErlaubt(f) }
            let g = try eigen.sharedSecretFromKeyAgreement(with: .init(rawRepresentation: bytes(w["e"], 32)))
            return leitung(g, k, summe(gruss, antwort), anrufer: true)
        }
    }

    /// Der Mac nimmt ab. `geheimnis` schlägt das Gerät nach; unbekannte Geräte bekommen keine Leitung.
    public static func nimmAb(_ gruss: Data, geheimnis: (String) -> Data?) throws -> (wer: String, antwort: Data, leitung: Leitung) {
        let w = try Wert(json: gruss)
        guard w["v"].alsGanz == 1, let wer = w["wer"].wort, let k = geheimnis(wer) else { throw IonFehler.nichtErlaubt("Dieses Gerät ist nicht gekoppelt.") }
        let eigen = Curve25519.KeyAgreement.PrivateKey()
        let antwort = Wert.objekt(["v": 1, "e": b64(eigen.publicKey.rawRepresentation), "z": b64(zufall(16))]).daten(geordnet: true)
        let g = try eigen.sharedSecretFromKeyAgreement(with: .init(rawRepresentation: bytes(w["e"], 32)))
        return (wer, antwort, leitung(g, k, summe(gruss, antwort), anrufer: false))
    }

    // MARK: Kopplung

    public struct Kopplung {
        public let zahl: String
        public let geheimnis: Data
        public var leitung: Leitung
        /// Kennung und Name der Gegenseite.
        public let wer: String, name: String
    }

    private static func abschluss(_ g: SharedSecret, _ ablauf: Data, anrufer: Bool, wer: String, name: String) -> Kopplung {
        let z = summe(Data("ion-zahl".utf8), ablauf).prefix(8).reduce(UInt64(0)) { $0 << 8 | UInt64($1) } % 1_000_000
        let k = HKDF<SHA256>.deriveKey(inputKeyMaterial: g.withUnsafeBytes { SymmetricKey(data: Data($0)) }, salt: ablauf, info: Data("ion-kopplung-1".utf8), outputByteCount: 32).withUnsafeBytes { Data($0) }
        return Kopplung(zahl: String(format: "%06d", Int(z)), geheimnis: k, leitung: leitung(g, k, ablauf, anrufer: anrufer), wer: wer, name: String(name.prefix(60)))
    }

    /// Das iPhone bittet um Kopplung und legt sich zuerst fest.
    public struct Bittsteller {
        private let eigen = Curve25519.KeyAgreement.PrivateKey(), z = zufall(32)
        public let bitte: Data
        public init(ich: String, name: String) {
            bitte = Wert.objekt(["v": 1, "art": "koppeln", "wer": .text(ich), "name": .text(name), "c": b64(summe(eigen.publicKey.rawRepresentation, z))]).daten(geordnet: true)
        }
        /// Antwort des Macs lesen, den eigenen Schlüssel offenlegen, die Zahl zeigen.
        public func weiter(_ antwort: Data) throws -> (offen: Data, kopplung: Kopplung) {
            let w = try Wert(json: antwort)
            if let f = w["fehler"].wort { throw IonFehler.nichtErlaubt(f) }
            guard let wer = w["wer"].wort else { throw IonFehler.fehler("Die Gegenstelle spricht eine andere Sprache.") }
            let offen = Wert.objekt(["e": b64(eigen.publicKey.rawRepresentation), "z": b64(z)]).daten(geordnet: true)
            let g = try eigen.sharedSecretFromKeyAgreement(with: .init(rawRepresentation: bytes(w["e"], 32)))
            return (offen, abschluss(g, summe(bitte, antwort, offen), anrufer: true, wer: wer, name: w["name"].wort ?? "Mac"))
        }
    }

    /// Der Mac antwortet und prüft, dass sich das iPhone nicht umentschieden hat.
    public struct Gastgeber {
        private let eigen = Curve25519.KeyAgreement.PrivateKey()
        private let bitte: Data, festlegung: Data
        public let antwort: Data, wer: String, name: String
        public init(bitte: Data, ich: String, name eigenerName: String) throws {
            let w = try Wert(json: bitte)
            guard w["v"].alsGanz == 1, let wer = w["wer"].wort else { throw IonFehler.fehler("Die Gegenstelle spricht eine andere Sprache.") }
            self.bitte = bitte
            festlegung = try bytes(w["c"], 32)
            self.wer = wer
            name = w["name"].wort ?? "iPhone"
            antwort = Wert.objekt(["v": 1, "wer": .text(ich), "name": .text(eigenerName), "e": b64(eigen.publicKey.rawRepresentation), "z": b64(zufall(32))]).daten(geordnet: true)
        }
        public func fertig(_ offen: Data) throws -> Kopplung {
            let w = try Wert(json: offen), e = try bytes(w["e"], 32), z = try bytes(w["z"], 32)
            guard summe(e, z) == festlegung else { throw IonFehler.nichtErlaubt("Die Kopplung wurde gestört.") }
            let g = try eigen.sharedSecretFromKeyAgreement(with: .init(rawRepresentation: e))
            return abschluss(g, summe(bitte, antwort, offen), anrufer: false, wer: wer, name: name)
        }
    }
}

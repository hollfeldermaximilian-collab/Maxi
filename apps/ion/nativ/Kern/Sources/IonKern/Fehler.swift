import Foundation

/// Ein Fehler, wie ihn die Seite versteht: Kennung für den Ablauf, Satz für den Nutzer.
public struct IonFehler: Error, LocalizedError, Equatable, Sendable {
    public let code: String
    public let satz: String
    public init(_ code: String, _ satz: String) { self.code = code; self.satz = satz }

    /// `code|Satz`, so liest `00-huelle.js` ihn.
    public var meldung: String { "\(code)|\(satz)" }
    public var errorDescription: String? { satz }

    public static func nichtErlaubt(_ satz: String) -> IonFehler { .init("nicht_erlaubt", satz) }
    public static func nichtDa(_ satz: String) -> IonFehler { .init("nicht_da", satz) }
    public static func fehler(_ satz: String) -> IonFehler { .init("fehler", satz) }
    public static let abgebrochen = IonFehler("abgebrochen", "Abgebrochen.")

    /// Jeder andere Fehler wird zu einem Satz ohne Technik; die Einzelheit gehört ins Protokoll, nicht in den Mund.
    public static func aus(_ e: Error) -> IonFehler {
        if let e = e as? IonFehler { return e }
        if e is CancellationError { return .abgebrochen }
        return .fehler((e as NSError).localizedDescription)
    }
}

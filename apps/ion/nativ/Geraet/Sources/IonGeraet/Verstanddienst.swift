import Foundation
import IonKern

/// Verbindet die Seite mit dem Verstand. Welche Quelle antwortet, entscheidet `Verstand` nach fester Reihenfolge.
@MainActor
public final class Verstanddienst {
    public let verstand: Verstand
    private let huelle: Huelle
    private let schluessel: Schluesselquelle
    #if os(macOS)
    private let claude: ClaudeCodeQuelle
    #endif
    /// Läufe des gekoppelten iPhones tragen diese Marke. Ihre Ereignisse gehen über die Leitung, nicht in diese Seite.
    nonisolated static let fremd = "i:"
    private let weiter = Weiche()

    /// - Parameter weitere: Quellen nach dem eigenen Schlüssel (iPhone: Mac, dann das Modell auf dem Gerät)
    init(_ h: Huelle, ordner: URL, weitere: [any Verstandsquelle] = []) {
        huelle = h
        schluessel = Schluesselquelle { Schluesselbund.text("api") }
        #if os(macOS)
        claude = ClaudeCodeQuelle(ordner: ordner.appending(path: "Claude", directoryHint: .isDirectory))
        let quellen: [any Verstandsquelle] = [claude, schluessel] + weitere
        #else
        let quellen: [any Verstandsquelle] = [schluessel] + weitere
        #endif
        verstand = Verstand(quellen: quellen) { [weiter] name, daten in
            if let l = daten["lauf"].alsText, l.hasPrefix(Verstanddienst.fremd) { weiter.ziel?(name, daten) } else { h.meldeSpaeter(name, daten) }
        }
        h.biete("verstand.stand") { [self] _ in await verstand.stand().wert }
        h.biete("verstand.senden") { [self] a in try await verstand.senden(try a.pflicht("lauf", "eine Kennung"), a["anfrage"]) }
        h.biete("verstand.antwort") { [self] a in
            verstand.antwort(try a.pflicht("lauf", "eine Kennung"), id: a["id"].alsText ?? "", inhalt: a["inhalt"].alsText ?? "", fehler: a["fehler"].alsJa ?? false)
            return [:]
        }
        h.biete("verstand.halt") { [self] a in verstand.halt(try a.pflicht("lauf", "eine Kennung")); return [:] }
        h.biete("verstand.vorwaermen") { [self] a in await verstand.vorwaermen(a); return [:] }
        h.biete("verstand.einrichten") { [self] a in try await richteEin(a) }
    }

    /// Wohin Ereignisse fremder Läufe gehen.
    func leite(_ f: (@Sendable (String, Wert) -> Void)?) { weiter.ziel = f }
    private final class Weiche: @unchecked Sendable {
        private let sperre = NSLock()
        private var _ziel: (@Sendable (String, Wert) -> Void)?
        var ziel: (@Sendable (String, Wert) -> Void)? { get { sperre.withLock { _ziel } } set { sperre.withLock { _ziel = newValue } } }
    }

    private func richteEin(_ a: Wert) async throws -> Wert {
        switch a.feld("art") {
        case "claude-code":
            #if os(macOS)
            try await claude.anmelden()
            #else
            throw IonFehler.nichtDa("Claude Code gibt es nur auf dem Mac.")
            #endif
        case "schluessel":
            // Ein Schlüssel aus der Seite wird nicht angenommen: Er gehört nur in das verdeckte Feld des Systems.
            guard let k = await Dialoge.geheim("API-Schlüssel von Claude", "Den Schlüssel erstellen Sie auf platform.claude.com. Er liegt danach nur im Schlüsselbund dieses Geräts und geht an niemanden außer Anthropic.") else { throw IonFehler.abgebrochen }
            try await schluessel.pruefe(k)
            try Schluesselbund.setze("api", Data(k.utf8))
        case "vergessen":
            try Schluesselbund.setze("api", nil)
        default:
            throw IonFehler.fehler("Diese Quelle kenne ich nicht.")
        }
        await neu()
        return ["bereit": .ja(await verstand.stand().bereit)]
    }

    /// Eine Quelle kam dazu oder ging weg.
    func neu() async { verstand.vergiss(); huelle.melde("verstand.neu", [:]) }

    public func schliesse() {
        #if os(macOS)
        claude.schliesse()
        #endif
    }
}

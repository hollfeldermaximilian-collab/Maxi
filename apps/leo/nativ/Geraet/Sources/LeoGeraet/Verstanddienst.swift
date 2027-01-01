import Foundation
import LeoKern

/// Verbindet die Seite mit dem Verstand. Welche Quelle antwortet, entscheidet `Verstand` nach fester Reihenfolge.
@MainActor
public final class Verstanddienst {
    public let verstand: Verstand
    private let huelle: Huelle
    private let schluessel: Schluesselquelle
    private let claude: ClaudeCodeQuelle
    private let konto: Konnektoren

    init(_ h: Huelle, ordner: URL) {
        huelle = h
        schluessel = Schluesselquelle { Schluesselbund.text("api") }
        claude = ClaudeCodeQuelle(ordner: ordner.appending(path: "Claude", directoryHint: .isDirectory))
        konto = Konnektoren(claude)
        verstand = Verstand(quellen: [claude, schluessel]) { name, daten in h.meldeSpaeter(name, daten) }
        h.biete("verstand.stand") { [self] _ in await verstand.stand().wert }
        h.biete("verstand.senden") { [self] a in try await verstand.senden(try a.pflicht("lauf", "eine Kennung"), a["anfrage"]) }
        h.biete("verstand.antwort") { [self] a in
            verstand.antwort(try a.pflicht("lauf", "eine Kennung"), id: a["id"].alsText ?? "", inhalt: a["inhalt"].alsText ?? "", fehler: a["fehler"].alsJa ?? false)
            return [:]
        }
        h.biete("verstand.halt") { [self] a in verstand.halt(try a.pflicht("lauf", "eine Kennung")); return [:] }
        h.biete("verstand.vorwaermen") { [self] a in await verstand.vorwaermen(a); return [:] }
        h.biete("verstand.einrichten") { [self] a in try await richteEin(a) }
        // Was im Claude-Konto verbunden ist: Gmail, Kalender, Spotify … Claude Code bringt es mit, die Seite ruft es wie im Artefakt.
        h.biete("konto.stand") { [self] a in await konto.stand(frisch: a["frisch"].alsJa == true) }
        h.biete("konto.ruf") { [self] a in try await konto.ruf(a) }
        h.biete("konto.halt") { [self] a in await konto.halt(try a.pflicht("lauf", "eine Kennung")); return [:] }
    }

    private func richteEin(_ a: Wert) async throws -> Wert {
        switch a.feld("art") {
        case "claude-code":
            try await claude.anmelden()
        case "schluessel":
            // Ein Schlüssel aus der Seite wird nicht angenommen: Er gehört nur in das verdeckte Feld des Systems.
            guard let k = await Dialoge.geheim("API-Schlüssel von Claude", "Den Schlüssel erstellen Sie auf platform.claude.com. Er liegt danach nur im Schlüsselbund dieses Geräts und geht an niemanden außer Anthropic.") else { throw LeoFehler.abgebrochen }
            try await schluessel.pruefe(k)
            try Schluesselbund.setze("api", Data(k.utf8))
        case "vergessen":
            try Schluesselbund.setze("api", nil)
        default:
            throw LeoFehler.fehler("Diese Quelle kenne ich nicht.")
        }
        await neu()
        return ["bereit": .ja(await verstand.stand().bereit)]
    }

    /// Eine Quelle kam dazu oder ging weg.
    func neu() async { verstand.vergiss(); await konto.vergiss(); huelle.melde("verstand.neu", [:]) }

    public func schliesse() {
        claude.schliesse()
        Task { [konto] in await konto.vergiss() }
    }
}

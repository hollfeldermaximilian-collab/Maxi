import ActivityKit
import AppIntents

/// Was auf dem Sperrbildschirm und in der Dynamic Island steht. Gehört zur App und zur Anzeige, deshalb ohne Abhängigkeiten.
struct IonAktivitaet: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// `bereit`, `hoert`, `denkt`, `spricht`, `stumm`, `zu`
        var lage: String
        var satz: String
        /// Der Satz kam vom Nutzer.
        var vonIhnen: Bool
        /// Der Bildschirm wird gerade geteilt.
        var geteilt: Bool
    }
}

/// Die Knöpfe laufen im Prozess der App. Was sie tun, trägt die App beim Start hier ein.
@MainActor
enum Aktivknoepfe {
    static var stumm: () async -> Void = {}
    static var beende: () async -> Void = {}
}

/// Schaltet das Mikrofon ab und wieder an. Weil danach eine Aufnahme beginnen kann, muss iOS das von diesem Knopf wissen.
struct StummKnopf: AudioRecordingIntent, LiveActivityIntent {
    static let title: LocalizedStringResource = "Mikrofon von Ion aus oder an"
    static let isDiscoverable = false

    @MainActor func perform() async throws -> some IntentResult {
        await Aktivknoepfe.stumm()
        return .result()
    }
}

/// Beendet das Gespräch. Läuft gerade keines, hört Ion auf zuzuhören, und die Anzeige verschwindet.
struct BeendenKnopf: LiveActivityIntent {
    static let title: LocalizedStringResource = "Gespräch mit Ion beenden"
    static let isDiscoverable = false

    @MainActor func perform() async throws -> some IntentResult {
        await Aktivknoepfe.beende()
        return .result()
    }
}

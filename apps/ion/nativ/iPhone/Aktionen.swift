import AppIntents
import IonGeraet

// Für Siri, die Aktionstaste und Kurzbefehle.

struct MitIonSprechen: AppIntent {
    static let title: LocalizedStringResource = "Mit Ion sprechen"
    static let description = IntentDescription("Öffnet Ion und hört sofort zu. Gut für die Aktionstaste.")
    static let supportedModes: IntentModes = .foreground(.immediate)

    @MainActor func perform() async throws -> some IntentResult {
        // Hat Ion den Ruf schon selbst gehört, läuft das Gespräch bereits.
        if Leitung.eine.ion.ohr.zuletztGerufen.timeIntervalSinceNow < -4 { Leitung.eine.ion.huelle.melde("taste.sprich") }
        return .result()
    }
}

struct IonStumm: AppIntent {
    static let title: LocalizedStringResource = "Ion stumm schalten"
    static let description = IntentDescription("Schließt das Mikrofon. Zum Aufheben Ion öffnen.")

    @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
        let o = Leitung.eine.ion.ohr
        if o.modus != .stumm { o.schalteStumm() }
        return .result(dialog: "Ion hört nicht mehr zu.")
    }
}

struct IonAnrufen: AppIntent {
    static let title: LocalizedStringResource = "Mit Ion anrufen"
    static let description = IntentDescription("Ruft auf Ihren Befehl jemanden aus Ihren Kontakten an.")
    static let supportedModes: IntentModes = .foreground(.immediate)

    @Parameter(title: "Wen", requestValueDialog: "Wen darf ich anrufen?") var wen: String

    @MainActor func perform() async throws -> some IntentResult {
        Leitung.eine.sage("Rufe \(wen) an")
        return .result()
    }
}

struct IonFragen: AppIntent {
    static let title: LocalizedStringResource = "Ion fragen"
    static let description = IntentDescription("Übergibt Ion eine Frage oder einen Auftrag.")
    static let supportedModes: IntentModes = .foreground(.immediate)

    @Parameter(title: "Frage", requestValueDialog: "Was möchten Sie wissen?") var frage: String

    @MainActor func perform() async throws -> some IntentResult {
        Leitung.eine.sage(frage)
        return .result()
    }
}

struct IonAktionen: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: MitIonSprechen(), phrases: ["Mit \(.applicationName) sprechen", "Sprich mit \(.applicationName)"], shortTitle: "Sprechen", systemImageName: "waveform")
        AppShortcut(intent: IonAnrufen(), phrases: ["Mit \(.applicationName) anrufen", "\(.applicationName), rufe jemanden an"], shortTitle: "Anrufen", systemImageName: "phone")
        AppShortcut(intent: IonStumm(), phrases: ["\(.applicationName) stumm schalten", "\(.applicationName) stumm"], shortTitle: "Stumm", systemImageName: "mic.slash")
        AppShortcut(intent: TagesberichtAktion(), phrases: ["\(.applicationName) Tagesbericht", "Tagesbericht von \(.applicationName)"], shortTitle: "Tagesbericht", systemImageName: "sun.horizon")
        AppShortcut(intent: BildschirmAnIon(), phrases: ["Zeig \(.applicationName) ein Bild", "Bild an \(.applicationName)"], shortTitle: "Bild zeigen", systemImageName: "photo.badge.magnifyingglass")
        AppShortcut(intent: IonFragen(), phrases: ["\(.applicationName) fragen", "Frag \(.applicationName)"], shortTitle: "Fragen", systemImageName: "text.bubble")
    }
}

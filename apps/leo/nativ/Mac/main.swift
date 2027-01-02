import AppKit

// Nur nachsehen, ob der Bildschirm zu sehen ist (siehe `Recht`). Kein Fenster, keine Dienste.
if CommandLine.arguments.contains(Recht.frage) {
    print(Recht.frischeAntwort())
    exit(0)
}

// Der Einstieg läuft immer auf dem Hauptfaden, nur weiß Swift das hier nicht.
MainActor.assumeIsolated {
    let app = NSApplication.shared, leitung = Leitung()
    app.delegate = leitung
    withExtendedLifetime(leitung) { app.run() }
}

import AppKit

// Der Einstieg läuft immer auf dem Hauptfaden, nur weiß Swift das hier nicht.
MainActor.assumeIsolated {
    let app = NSApplication.shared, leitung = Leitung()
    app.delegate = leitung
    withExtendedLifetime(leitung) { app.run() }
}

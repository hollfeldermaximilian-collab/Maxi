import Foundation
import IonGeraet
import IonKern
import ServiceManagement

/// Ion geht mit dem Mac an. Vorgabe an, jederzeit abschaltbar: in der Einrichtung, in der Menüleiste und in den Systemeinstellungen.
@MainActor
final class Anmeldung {
    init(_ h: Huelle) {
        // Nur vom festen Platz aus. Eine Fassung aus dem Bauordner soll nicht bei jedem Anmelden mitstarten.
        if Merker.text("anmeldung") == nil, Self.amPlatz { try? Self.stelle(true) }
        h.biete("anmeldung.start") { a in
            if let an = a["an"].alsJa { try Self.stelle(an) }
            return ["an": .ja(Self.an)]
        }
    }
    static var amPlatz: Bool { Bundle.main.bundlePath.contains("/Applications/") }
    static var an: Bool { SMAppService.mainApp.status == .enabled }

    static func stelle(_ an: Bool) throws {
        Merker.setze("anmeldung", an ? "an" : "aus")
        let dienst = SMAppService.mainApp
        guard an else { if dienst.status != .notRegistered { try? dienst.unregister() }; return }
        do { try dienst.register() } catch {
            if dienst.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
            throw IonFehler.nichtErlaubt("macOS möchte das noch von Ihnen bestätigt haben: Systemeinstellungen, Allgemein, Anmeldeobjekte.")
        }
    }
}

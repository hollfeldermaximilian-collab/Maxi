import AppKit
import LeoGeraet
import LeoKern
import ServiceManagement

/// Leo geht mit dem Mac an. Vorgabe an, jederzeit abschaltbar: in der Einrichtung, in der Menüleiste und in den Systemeinstellungen.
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

    /// Hat der Mac Leo eben bei der Anmeldung geöffnet? Meist sagt er es dazu. Sonst verrät es die Zeit: Als Anmeldeobjekt läuft Leo schon, ehe ihn jemand von Hand öffnen könnte.
    static var eben: Bool {
        let e = NSAppleEventManager.shared().currentAppleEvent
        let gesagt = e?.eventID == AEEventID(kAEOpenApplication) && e?.paramDescriptor(forKeyword: AEKeyword(keyAEPropData))?.enumCodeValue == OSType(keyAELaunchedAsLogInItem)
        return Anmeldestart.war(gesagt: gesagt, angemeldet: an, seit: seitAnmeldung)
    }
    /// Sekunden seit der Anmeldung: Das Dock startet mit ihr.
    static var seitAnmeldung: Double? {
        guard let dock = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.dock").first?.processIdentifier else { return nil }
        var i = proc_bsdinfo()
        let g = Int32(MemoryLayout<proc_bsdinfo>.size)
        guard proc_pidinfo(dock, PROC_PIDTBSDINFO, 0, &i, g) == g, i.pbi_start_tvsec > 0 else { return nil }
        return Date().timeIntervalSince1970 - Double(i.pbi_start_tvsec)
    }

    static func stelle(_ an: Bool) throws {
        Merker.setze("anmeldung", an ? "an" : "aus")
        let dienst = SMAppService.mainApp
        guard an else { if dienst.status != .notRegistered { try? dienst.unregister() }; return }
        do { try dienst.register() } catch {
            if dienst.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
            throw LeoFehler.nichtErlaubt("macOS möchte das noch von Ihnen bestätigt haben: Systemeinstellungen, Allgemein, Anmeldeobjekte.")
        }
    }
}

import AppKit
import LeoGeraet
import LeoKern

/// Führt ein AppleScript aus. Was der Nutzer oder das Modell beisteuert, geht als Argument hinüber und kann den Ablauf nicht verändern.
enum Skript {
    static func lauf(_ text: String, _ argumente: [String] = [], fuer programm: String, frist: Double = 25) async throws -> String {
        do {
            let r = try await Programm.lauf("/usr/bin/osascript", ["-e", text, "--"] + argumente, frist: frist)
            return r.hasSuffix("\n") ? String(r.dropLast()) : r
        } catch let f as LeoFehler {
            throw f.satz.contains("(-") ? Skriptfehler.deute(f.satz, programm) : f
        }
    }
    @MainActor static func laeuft(_ kennung: String) -> Bool { !NSRunningApplication.runningApplications(withBundleIdentifier: kennung).isEmpty }
    /// Darf Leo dieses Programm schon steuern? Fragt nicht nach.
    @MainActor static func darf(_ kennung: String) -> Bool {
        let ziel = NSAppleEventDescriptor(bundleIdentifier: kennung)
        guard laeuft(kennung), let d = ziel.aeDesc else { return false }
        return AEDeterminePermissionToAutomateTarget(d, AEEventClass(typeWildCard), AEEventID(typeWildCard), false) == noErr
    }
    @MainActor static func da(_ kennung: String) -> Bool { NSWorkspace.shared.urlForApplication(withBundleIdentifier: kennung) != nil }
}

import Foundation
import IonKern
#if os(macOS)
import AppKit
#else
import UIKit
#endif

/// Erlaubnisse des Systems, jede für sich. Gefragt wird nur in der Einrichtung oder wenn ein Befehl eine braucht.
@MainActor
public final class Freigaben {
    public static let alle = ["mikrofon", "mitteilungen", "kalender", "kontakte", "gesundheit", "bildschirm", "bedienung", "haus", "standort"]
    /// `offen` (noch nie gefragt), `erlaubt`, `abgelehnt`
    public typealias Auskunft = @MainActor () async -> String
    private var arten: [String: (stand: Auskunft, frage: Auskunft)] = [:]

    init(_ h: Huelle) {
        h.biete("freigabe.stand") { [self] _ in
            var w: [String: Wert] = [:]
            for a in Self.alle { if let e = arten[a] { w[a] = .text(await e.stand()) } else { w[a] = "fehlt" } }
            return .objekt(w)
        }
        h.biete("freigabe.frage") { [self] a in
            guard let e = arten[try a.pflicht("art", "welche Erlaubnis")] else { throw IonFehler.nichtDa("Das gibt es auf diesem Gerät nicht.") }
            return ["stand": .text(await e.frage())]
        }
        h.biete("freigabe.oeffne") { a in Self.oeffne(try a.pflicht("art", "welche Erlaubnis")); return [:] }
    }

    public func nimm(_ art: String, stand: @escaping Auskunft, frage: @escaping Auskunft) { arten[art] = (stand, frage) }
    public func stand(_ art: String) async -> String { if let e = arten[art] { return await e.stand() }; return "fehlt" }

    /// Öffnet die Einstellungen des Systems an der passenden Stelle.
    public static func oeffne(_ art: String) {
        #if os(macOS)
        let schutz = ["mikrofon": "Microphone", "sprache": "SpeechRecognition", "kalender": "Calendars", "kontakte": "Contacts", "bildschirm": "ScreenCapture", "bedienung": "Accessibility", "standort": "LocationServices", "steuern": "Automation", "festplatte": "AllFiles"]
        let t = art == "mitteilungen" ? "x-apple.systempreferences:com.apple.Notifications-Settings.extension" : "x-apple.systempreferences:com.apple.preference.security?Privacy_\(schutz[art] ?? "")"
        if let u = URL(string: t) { NSWorkspace.shared.open(u) }
        #else
        let t = art == "mitteilungen" ? UIApplication.openNotificationSettingsURLString : art == "gesundheit" ? "x-apple-health://" : UIApplication.openSettingsURLString
        if let u = URL(string: t) { UIApplication.shared.open(u) }
        #endif
    }
}

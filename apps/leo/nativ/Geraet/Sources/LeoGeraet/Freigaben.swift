import AppKit
import LeoKern

/// Erlaubnisse des Systems, jede für sich. Gefragt wird nur in der Einrichtung oder wenn ein Befehl eine braucht.
@MainActor
public final class Freigaben {
    public static let alle = ["mikrofon", "mitteilungen", "kalender", "kontakte", "bildschirm", "bedienung", "standort"]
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
            let art = try a.pflicht("art", "welche Erlaubnis")
            guard let e = arten[art] else { throw LeoFehler.nichtDa("Das gibt es auf diesem Gerät nicht.") }
            let s = await e.frage()
            // Die Seite liest dann gleich, was eben noch verschlossen war.
            h.melde("freigabe.neu", ["art": .text(art), "stand": .text(s)])
            return ["stand": .text(s)]
        }
        h.biete("freigabe.oeffne") { a in Self.oeffne(try a.pflicht("art", "welche Erlaubnis")); return [:] }
    }

    public func nimm(_ art: String, stand: @escaping Auskunft, frage: @escaping Auskunft) { arten[art] = (stand, frage) }
    public func stand(_ art: String) async -> String { if let e = arten[art] { return await e.stand() }; return "fehlt" }

    /// Öffnet die Einstellungen des Systems an der passenden Stelle.
    public static func oeffne(_ art: String) {
        let schutz = ["mikrofon": "Microphone", "sprache": "SpeechRecognition", "kalender": "Calendars", "kontakte": "Contacts", "bildschirm": "ScreenCapture", "bedienung": "Accessibility", "standort": "LocationServices", "steuern": "Automation", "festplatte": "AllFiles"]
        let t = art == "mitteilungen" ? "x-apple.systempreferences:com.apple.Notifications-Settings.extension" : "x-apple.systempreferences:com.apple.preference.security?Privacy_\(schutz[art] ?? "")"
        if let u = URL(string: t) { NSWorkspace.shared.open(u) }
    }
}

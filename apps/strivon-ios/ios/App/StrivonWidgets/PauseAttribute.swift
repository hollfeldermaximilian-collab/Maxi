import Foundation
#if canImport(ActivityKit)
import ActivityKit

/// Pause im Training als Live Activity (Sperrbildschirm und Dynamic Island).
/// Diese Datei gehört zu BEIDEN Zielen (App und StrivonWidgets): ActivityKit ordnet die Anzeige über den Typnamen zu.
/// Die App startet, aktualisiert und beendet sie (PauseAnzeige.swift), die Widget-Erweiterung zeichnet sie (PauseLiveActivity.swift).
@available(iOS 16.1, *)
struct StrivonPauseAttribute: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// Ende der Pause (der Countdown läuft im System weiter, auch wenn die App ruht)
        var ende: Date
        /// Länge der ganzen Pause in Sekunden (für den Fortschrittsbalken)
        var gesamt: Int
        /// Nächste Übung und Satz („Satz 3 von 4“), danach folgende Übung (leer = keine)
        var uebung: String
        var satz: String
        var naechste: String
    }
    /// Titel des Trainings („Push-Tag“)
    var titel: String
}
#endif

import Foundation
import Capacitor
#if canImport(ActivityKit)
import ActivityKit
#endif

/// Pause im Training auf dem Sperrbildschirm und in der Dynamic Island (Live Activity, ab iOS 16.1).
/// JS: StrivonNative.pauseZeigen({ ende (Unix-Sekunden), gesamt, titel, uebung, satz, naechste }) → { aktiv }
///     StrivonNative.pauseBeenden() → { ok }. Ohne iOS 16.1 oder bei abgeschalteten Live-Aktivitäten: { aktiv: false }.
extension StrivonNativePlugin {
    @objc func pauseZeigen(_ call: CAPPluginCall) {
        #if canImport(ActivityKit)
        guard #available(iOS 16.1, *) else { call.resolve(["aktiv": false, "grund": "ios"]); return }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { call.resolve(["aktiv": false, "grund": "aus"]); return }
        guard let ende = call.getDouble("ende"), ende > 0 else { call.reject("Ende der Pause fehlt.", "ungueltig"); return }
        let zustand = StrivonPauseAttribute.ContentState(
            ende: Date(timeIntervalSince1970: ende),
            gesamt: max(1, min(3600, call.getInt("gesamt") ?? 60)),
            uebung: String((call.getString("uebung") ?? "").prefix(60)),
            satz: String((call.getString("satz") ?? "").prefix(30)),
            naechste: String((call.getString("naechste") ?? "").prefix(60)))
        let titel = String((call.getString("titel") ?? "Training").prefix(60))
        Task {
            let aktiv = await PauseAktivitaet.zeigen(titel: titel, zustand: zustand)
            call.resolve(["aktiv": aktiv])
        }
        #else
        call.resolve(["aktiv": false, "grund": "ios"])
        #endif
    }

    @objc func pauseBeenden(_ call: CAPPluginCall) {
        #if canImport(ActivityKit)
        if #available(iOS 16.1, *) {
            Task {
                await PauseAktivitaet.alleBeenden()
                call.resolve(["ok": true])
            }
            return
        }
        #endif
        call.resolve(["ok": true])
    }
}

#if canImport(ActivityKit)
@available(iOS 16.1, *)
enum PauseAktivitaet {
    /// Eine Pause gleichzeitig: laufende aktualisieren (Reste beenden), sonst neu anfragen.
    static func zeigen(titel: String, zustand: StrivonPauseAttribute.ContentState) async -> Bool {
        let laufend = Activity<StrivonPauseAttribute>.activities
        if let erste = laufend.first {
            for rest in laufend.dropFirst() { await beenden(rest) }
            await aktualisieren(erste, zustand)
            return true
        }
        do {
            if #available(iOS 16.2, *) {
                _ = try Activity.request(attributes: StrivonPauseAttribute(titel: titel),
                                         content: ActivityContent(state: zustand, staleDate: zustand.ende.addingTimeInterval(1)),
                                         pushType: nil)
            } else {
                _ = try Activity.request(attributes: StrivonPauseAttribute(titel: titel), contentState: zustand, pushType: nil)
            }
            return true
        } catch {
            return false
        }
    }

    static func aktualisieren(_ a: Activity<StrivonPauseAttribute>, _ zustand: StrivonPauseAttribute.ContentState) async {
        if #available(iOS 16.2, *) {
            await a.update(ActivityContent(state: zustand, staleDate: zustand.ende.addingTimeInterval(1)))
        } else {
            await a.update(using: zustand)
        }
    }

    static func beenden(_ a: Activity<StrivonPauseAttribute>) async {
        if #available(iOS 16.2, *) {
            await a.end(nil, dismissalPolicy: .immediate)
        } else {
            await a.end(using: nil, dismissalPolicy: .immediate)
        }
    }

    static func alleBeenden() async {
        for a in Activity<StrivonPauseAttribute>.activities { await beenden(a) }
    }
}
#endif

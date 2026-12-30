import ActivityKit
import IonGeraet
import IonKern
import UIKit

/// Live-Aktivität: Ion auf dem Sperrbildschirm und in der Dynamic Island, solange er im Hintergrund zuhört.
/// Beginnen darf sie nur, wenn die App zu sehen ist; ändern lässt sie sich auch danach. Nach acht Stunden beendet iOS sie, beim nächsten Öffnen kommt sie wieder.
@MainActor
final class Aktivitaetsdienst {
    private let ion: Ion, wache: Gespraechswache
    private var da: Activity<IonAktivitaet>?, seit = Date.distantPast
    private var gezeigt: IonAktivitaet.ContentState?, zuletzt = Date.distantPast, spaeter: Task<Void, Never>?, puls: Task<Void, Never>?
    private var an: Bool { Merker.ja("aktivitaet", sonst: true) }

    init(_ i: Ion, _ w: Gespraechswache) {
        (ion, wache) = (i, w)
        w.beiAenderung.append { [weak self] ruf in self?.zeige(ruf: ruf) }
        i.huelle.biete("aktivitaet.stand") { [weak self] a in
            guard let self else { return .nichts }
            if let an = a["an"].alsJa { Merker.setze("aktivitaet", an); if an { self.beginne() } else { await self.ende() } }
            return ["an": .ja(self.an), "erlaubt": .ja(ActivityAuthorizationInfo().areActivitiesEnabled), "laeuft": .ja(self.da?.activityState == .active)]
        }
        Aktivknoepfe.stumm = { [weak self] in
            guard let self else { return }
            self.ion.ohr.schalteStumm()
            // So lange, bis feststeht, ob das Mikrofon wirklich wieder offen ist.
            try? await Task.sleep(for: .milliseconds(700))
            await self.sende()
        }
        Aktivknoepfe.beende = { [weak self] in
            guard let self else { return }
            if self.wache.stand.imGespraech {
                _ = try? await self.ion.huelle.tu("stimme.stopp")
                self.ion.huelle.melde("taste.halt")
                try? await Task.sleep(for: .milliseconds(300))
                await self.sende()
            } else {
                if self.ion.ohr.modus != .stumm { self.ion.ohr.schalteStumm() }
                await self.ende()
            }
        }
    }

    /// Immer, wenn die App nach vorn kommt.
    func beginne() {
        guard UIApplication.shared.applicationState != .background else { return }
        guard an, ion.ohr.immer, ion.ohr.erlaubt, ActivityAuthorizationInfo().areActivitiesEnabled else { Task { await ende() }; return }
        // Eine frische hält wieder acht Stunden.
        if let da, da.activityState == .active, seit.timeIntervalSinceNow > -3600 { return zeige(ruf: false) }
        let alte = Activity<IonAktivitaet>.activities, s = inhalt()
        do {
            let neu = try Activity.request(attributes: IonAktivitaet(), content: ActivityContent(state: s, staleDate: frist(s)), pushType: nil)
            (da, seit, gezeigt, zuletzt) = (neu, Date(), s, Date())
            Task { for a in alte where a.id != neu.id { await a.end(nil, dismissalPolicy: .immediate) } }
        } catch { protokoll.info("Live-Aktivität nicht möglich: \(error.localizedDescription, privacy: .public)") }
        puls?.cancel()
        // Bleibt dieses Lebenszeichen aus, weil iOS die App beendet hat oder keine Änderungen annimmt, steht dort „Stand unbekannt“ statt etwas Falschem.
        puls = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(45))
                guard let self, self.da != nil, !Task.isCancelled else { return }
                if self.zuletzt.timeIntervalSinceNow < (self.wache.stand.imGespraech ? -40 : -480) { await self.sende() }
            }
        }
    }

    private func inhalt() -> IonAktivitaet.ContentState { .init(lage: wache.stand.lage.rawValue, satz: wache.stand.satz, vonIhnen: wache.stand.vonIhnen, geteilt: Zuruf.laeuft) }
    /// Stumm bleibt stumm, auch wenn die App dann schläft.
    private func frist(_ s: IonAktivitaet.ContentState) -> Date? { s.lage == "stumm" ? nil : Date().addingTimeInterval(["hoert", "denkt", "spricht"].contains(s.lage) ? 100 : 1200) }

    /// Höchstens gut einmal in der Sekunde, sonst bremst iOS. Das Letzte kommt immer an.
    func zeige(ruf: Bool) {
        guard da != nil else { return }
        if ruf { spaeter?.cancel(); spaeter = nil; Task { await sende(ruf: true) }; return }
        guard spaeter == nil else { return }
        let warte = max(0.05, 0.8 + zuletzt.timeIntervalSinceNow)
        spaeter = Task { [weak self] in
            try? await Task.sleep(for: .seconds(warte))
            guard let self, !Task.isCancelled else { return }
            self.spaeter = nil
            if self.inhalt() != self.gezeigt { await self.sende() }
        }
    }
    private func sende(ruf: Bool = false) async {
        guard let da else { return }
        guard da.activityState == .active || da.activityState == .stale else { self.da = nil; return }
        let s = inhalt(), c = ActivityContent(state: s, staleDate: frist(s))
        (gezeigt, zuletzt) = (s, Date())
        if ruf, UIApplication.shared.applicationState != .active {
            // Auf „Hey Ion“ klappt die Dynamic Island auf, und der Sperrbildschirm wird hell. Der Ton dazu ist eine stille Datei, denn gleich spricht er selbst.
            await da.update(c, alertConfiguration: AlertConfiguration(title: "Ion hört zu", body: "", sound: .named("still.wav")))
        } else { await da.update(c) }
    }
    private func ende() async {
        puls?.cancel()
        spaeter?.cancel()
        spaeter = nil
        da = nil
        for a in Activity<IonAktivitaet>.activities { await a.end(nil, dismissalPolicy: .immediate) }
    }
    /// Die App wird beendet: Nichts stehen lassen, was nicht mehr stimmt.
    nonisolated static func raeumeWeg() {
        let s = DispatchSemaphore(value: 0)
        Task.detached { for a in Activity<IonAktivitaet>.activities { await a.end(nil, dismissalPolicy: .immediate) }; s.signal() }
        _ = s.wait(timeout: .now() + 1.5)
    }
}

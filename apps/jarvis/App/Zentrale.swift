import SwiftUI
import UserNotifications
import JarvisKern

/// Ein laufendes Gespräch, gleich welches Gehirn dahintersteckt.
protocol Dialog: Sendable {
    func frage(_ text: String, lage: String, bild: Data?, ereignis: @escaping @Sendable (GespraechsEreignis) -> Void) async throws -> String
}

extension Gespraech: Dialog {}

/// Hält alles zusammen: Zuhören, Denken, Sprechen, Handeln.
@MainActor @Observable
final class Zentrale: NSObject {
    static let eine = Zentrale()

    enum Zustand: Equatable { case ruhe, hoert, denkt, spricht }

    let ablage = Ablage()
    private(set) var zustand: Zustand = .ruhe
    private(set) var mitlesen = ""
    private(set) var taetigkeit = ""
    private(set) var gehirnName = ""
    private(set) var dauerhaft = false
    private(set) var bildschirmFrei = false

    @ObservationIgnored let ohr = Ohr()
    @ObservationIgnored let stimme = Stimme()
    @ObservationIgnored private let hand: Handgriffe
    @ObservationIgnored private var dialog: (any Dialog)?
    @ObservationIgnored private var siehtBilder = false
    @ObservationIgnored private var lauf: Task<Void, Never>?
    @ObservationIgnored private var laufNummer = 0
    @ObservationIgnored private var antwortFertig = true
    /// Es wurde schon etwas gesagt oder getan. Dann springt kein anderes Gehirn ein, sonst geschähe es doppelt.
    @ObservationIgnored private var begonnen = false
    @ObservationIgnored private var teiler = Satzteiler()

    /// Kann das gewählte Gehirn Bilder sehen?
    var hatAugen: Bool { siehtBilder }

    /// Lautstärke des Mikrofons für die Kugel. Kein beobachteter Wert: Die Kugel zeichnet ohnehin laufend neu.
    var pegel: Float { ohr.pegel }

    private override init() {
        hand = Handgriffe(ablage)
        super.init()
        hand.siehtBilder = { [weak self] in self?.siehtBilder ?? false }
        ohr.beiMitlesen = { [weak self] in self?.mitlesen = $0 }
        ohr.beiFrage = { [weak self] in self?.gehoert($0) }
        ohr.beiEnde = { [weak self] h in
            guard let self else { return }
            self.dauerhaft = false
            self.mitlesen = ""
            if let h { self.melde(h.satz) }
            self.ordne()
        }
        stimme.beiRuhe = { [weak self] in self?.ausgesprochen() }
        UNUserNotificationCenter.current().delegate = self
        neuesGehirn()
    }

    // MARK: Gehirn

    private static let claude = "Claude", openJarvis = "OpenJarvis", iphone = "auf dem iPhone"

    /// Nach jeder Änderung der Einstellungen: neues Gespräch, das die letzten Wortwechsel kennt.
    func neuesGehirn() {
        let schluessel = Tresor.lies(.claude)
        siehtBilder = false
        switch ablage.gehirn {
        case .claude, .automatisch:
            guard ablage.gehirn == .claude || !schluessel.isEmpty else { break }
            (dialog, gehirnName, siehtBilder) = (gespraech(ClaudeGehirn(schluessel: schluessel)), Self.claude, true)
            return
        case .openjarvis:
            guard let u = OpenJarvisGehirn.pruefeAdresse(ablage.openJarvisAdresse), !ablage.openJarvisModell.isEmpty else { break }
            let g = OpenJarvisGehirn(adresse: u, schluessel: Tresor.lies(.openjarvis), modell: ablage.openJarvisModell)
            (dialog, gehirnName) = (gespraech(g), Self.openJarvis)
            return
        case .iphone: break
        }
        let e = aufDemGeraet() ?? bordwissen()
        (dialog, gehirnName) = (e.dialog, e.name)
    }

    private func gespraech(_ g: any Gehirn) -> Gespraech {
        Gespraech(system: Persona.system(anrede: ablage.anrede), werkzeuge: Werkzeuge.alle, gehirn: g, kasten: hand, vorher: ablage.wortwechsel())
    }

    private func aufDemGeraet() -> (dialog: any Dialog, name: String)? {
        AufDemGeraet.dialog(system: Persona.system(anrede: ablage.anrede, knapp: true), kasten: hand, vorher: ablage.wortwechsel()).map { ($0, Self.iphone) }
    }

    private func bordwissen() -> (dialog: any Dialog, name: String) { (gespraech(Einfachgehirn()), "Bordwissen") }

    // MARK: Fragen

    private func gehoert(_ text: String) {
        if Weckwort.istStopp(text) { stopp(); return }
        frage(text, gesprochen: true)
    }

    func frage(_ text: String, gesprochen: Bool = false, bild: Data? = nil) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, let dialog else { return }
        let vorige = lauf
        vorige?.cancel()
        stimme.schweig()
        laufNummer += 1
        let nummer = laufNummer
        antwortFertig = false
        teiler = Satzteiler()
        ablage.schreibe(.nutzer, t)
        let zeile = ablage.schreibe(.jarvis, "")
        zustand = .denkt
        taetigkeit = ""
        let lage = Persona.lage(gedaechtnis: ablage.gedaechtnis, bildschirm: Bildablage.laeuft, gesprochen: gesprochen, name: ablage.name)
        lauf = Task {
            await vorige?.value
            guard nummer == laufNummer else { return }
            var (wer, gehirn, bild, zeile) = (dialog, gehirnName, bild, zeile)
            while true {
                do { try await stelle(wer, t, lage, bild, zeile, nummer); break } catch is CancellationError { break } catch {
                    guard nummer == laufNummer else { return }
                    guard !begonnen, let e = ersatz(fuer: gehirn, error) else { scheitert(error, nummer); break }
                    if gehirn != Self.iphone { ablage.schreibe(.hinweis, "Keine Verbindung. Diese Antwort kommt vom iPhone selbst.") }
                    (wer, gehirn, bild, zeile) = (e.dialog, e.name, nil, ablage.schreibe(.jarvis, ""))
                }
            }
            guard nummer == laufNummer else { return }
            if let r = teiler.rest() { vortragen(r) }
            ablage.sichereVerlauf()
            taetigkeit = ""
            antwortFertig = true
            if !stimme.spricht { ausgesprochen() }
        }
    }

    /// Wer einspringt, wenn ein Gehirn ausfällt: erst Apples Modell, dann die festen Befehle. „Ruf Papa an“ geht immer.
    private func ersatz(fuer gehirn: String, _ fehler: Error) -> (dialog: any Dialog, name: String)? {
        switch fehler as? JarvisFehler {
        case .offline? where gehirn == Self.claude || gehirn == Self.openJarvis: return aufDemGeraet() ?? bordwissen()
        case .nichtVerfuegbar? where gehirn == Self.iphone: return bordwissen()
        default: return nil
        }
    }

    private func stelle(_ d: any Dialog, _ t: String, _ lage: String, _ bild: Data?, _ zeile: UUID, _ nummer: Int) async throws {
        // Über einen Strom, damit die Textstücke garantiert in der richtigen Reihenfolge ankommen.
        begonnen = false
        let (folge, fort) = AsyncStream<GespraechsEreignis>.makeStream()
        let zuhoerer = Task {
            for await e in folge where nummer == laufNummer {
                begonnen = true
                switch e {
                case .text(let s):
                    ablage.ergaenze(zeile, s)
                    for satz in teiler.fuege(s) { vortragen(satz) }
                case .werkzeugBeginnt(let w): taetigkeit = Werkzeuge.anzeige(w)
                case .werkzeugFertig: taetigkeit = ""
                }
            }
        }
        defer { fort.finish() }
        do { _ = try await d.frage(t, lage: lage, bild: bild) { fort.yield($0) } } catch { fort.finish(); await zuhoerer.value; throw error }
        fort.finish()
        await zuhoerer.value
    }

    private func scheitert(_ fehler: Error, _ nummer: Int) {
        guard nummer == laufNummer, !(fehler is CancellationError) else { return }
        melde((fehler as? JarvisFehler)?.satz ?? "Da ging etwas schief: \(fehler.localizedDescription)")
    }

    private func melde(_ satz: String) {
        ablage.schreibe(.hinweis, satz)
        vortragen(satz)
    }

    // MARK: Sprechen

    private func vortragen(_ satz: String) {
        guard ablage.vorlesen else { return }
        if !stimme.spricht {
            if dauerhaft { ohr.weghoeren(true) } else { Ton.sprechen() }
        }
        stimme.kennung = ablage.stimme
        stimme.tempo = ablage.tempo
        stimme.sprich(satz)
        if stimme.spricht { zustand = .spricht }
    }

    private func ausgesprochen() {
        guard antwortFertig else { zustand = .denkt; return }
        if dauerhaft { ohr.weghoeren(false) } else if ohr.art == nil { Ton.ruhe() }
        ordne()
    }

    private func ordne() {
        guard antwortFertig, !stimme.spricht else { return }
        zustand = ohr.art == .einmal ? .hoert : .ruhe
    }

    func hoerprobe() {
        stopp()
        vortragen("Guten Tag. Ich stehe zu Ihrer Verfügung, sofern die Umstände es erlauben.")
    }

    // MARK: Tasten

    /// Die große Taste: zuhören, oder das Laufende beenden.
    func taste() {
        switch zustand {
        case .ruhe: hoereZu()
        default: stopp()
        }
    }

    func hoereZu() {
        stopp()
        dauerhaft = false
        zustand = .hoert
        Task { await beginne(.einmal) }
    }

    func setzeDauerhaft(_ an: Bool) {
        if an {
            dauerhaft = true
            Task { await beginne(.dauerhaft) }
        } else {
            dauerhaft = false
            ohr.beende()
            ordne()
        }
    }

    private func beginne(_ art: Ohr.Art) async {
        do {
            try await ohr.beginne(art)
            ordne()
        } catch {
            dauerhaft = false
            zustand = .ruhe
            melde((error as? Ohr.Hindernis)?.satz ?? Ohr.Hindernis.technik.satz)
        }
    }

    func stopp() {
        lauf?.cancel()
        laufNummer += 1
        antwortFertig = true
        taetigkeit = ""
        mitlesen = ""
        teiler = Satzteiler()
        stimme.schweig()
        if ohr.art == .einmal { ohr.beende() }
        ablage.sichereVerlauf()
        ausgesprochen()
    }

    // MARK: Vorder- und Hintergrund

    func phase(_ p: ScenePhase) {
        switch p {
        case .active: hand.wiederVorn()
        case .background: if dauerhaft, !ablage.imHintergrund { setzeDauerhaft(false) }
        default: break
        }
    }

    /// Prüft jede Sekunde, ob die Bildschirmübertragung läuft; iOS meldet das der App nicht.
    func wacheUeberBildschirm() async {
        while !Task.isCancelled {
            let an = Bildablage.laeuft
            if an != bildschirmFrei { bildschirmFrei = an }
            try? await Task.sleep(for: .seconds(1))
        }
    }
}

extension Zentrale: UNUserNotificationCenterDelegate {
    /// Ist Jarvis gerade offen, trägt er die Erinnerung selbst vor.
    nonisolated func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions {
        let text = n.request.content.body, id = n.request.identifier
        if id.hasPrefix("jarvis-erinnerung-") {
            await MainActor.run { if self.zustand == .ruhe { self.melde("Sie baten um eine Erinnerung: \(text)") } }
        }
        return [.banner, .list, .sound]
    }
}

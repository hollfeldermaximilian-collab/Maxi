import AVFoundation
import IonKern

/// Hört zu. `stumm`: Mikrofon aus und freigegeben. `bereit`: nur „Hey Ion …“, alles andere wird sofort verworfen. `offen`: alles, wie am Telefon.
/// Was hier verworfen wird, verlässt diese Datei nicht: Es wird weder gemeldet noch gespeichert noch protokolliert.
@MainActor
public final class Ohr {
    private let huelle: Huelle, werk: Tonwerk, stimme: Stimme
    public private(set) var modus: Ohrmodus
    /// Die Seite möchte gerade alles hören: nach einem Ruf, einem Tipp aufs Mikrofon, einer Rückfrage.
    private var auf = false
    private var laedt = false
    private var sprache = "de-DE"
    /// Bis dahin bleibt die Gesprächslage stehen, damit nicht nach jedem Satz umgebaut wird.
    private var lageBis = Date.distantPast
    /// Seit die Seite zuhört, ist mindestens ein Satz zu Ende: Jetzt darf umgebaut werden, ohne dass ein Wort verloren geht.
    private var reif = false

    /// Was über einen laufenden Satz schon feststeht.
    private struct Satz { var gerufen = false, vielleicht = false, letzter = "", offen = "", fertig = false }
    private var saetze: [Int: Satz] = [:]
    private var bedenke: Task<Void, Never>?

    private var erkennung = "", bau: Task<Void, Never>?
    /// Sprachen, die dieses Gerät nicht selbst versteht. Dafür darf Apple helfen, aber nur, solange Ion wirklich gemeint ist.
    private var nurFern: Set<String> = []
    private var pegeltakt: Task<Void, Never>?, spaeter: Task<Void, Never>?
    private var gemeldet: Wert = .nichts
    private var grund: String?
    /// Das Mikrofon ist offen, aber niemand hier versteht die gewünschte Sprache. Das muss die Seite wissen, sonst wartet sie vergeblich.
    private var ohneSprache = false
    /// iPhone: Im Hintergrund und bei gesperrtem Gerät hört Ion weiter auf „Hey Ion“, wenn `immer` gilt. Sonst nur, solange ein Gespräch läuft.
    public var imHintergrund = false { didSet { if imHintergrund != oldValue { richte() } } }
    public private(set) var immer = Merker.ja("immer", sonst: true)
    /// Wann zuletzt jemand „Hey Ion“ gesagt hat.
    public private(set) var zuletztGerufen = Date.distantPast
    /// Im Hintergrund ist das Mikrofon zugegangen, obwohl Ion zuhören soll. `nil`: Es ist alles, wie es sein soll.
    public private(set) var taub: String?
    public var beiTaub: (String?) -> Void = { _ in }
    /// Jemand hat den Modus geändert, etwa über die Menüleiste.
    public var beiModus: (Ohrmodus) -> Void = { _ in }

    /// - Parameter wache: sparsamer Baustein für „Hey Ion“. Ohne ihn sucht die Spracherkennung des Geräts den Ruf im Text.
    init(_ h: Huelle, _ w: Tonwerk, _ s: Stimme, wache: (any Rufwache)? = nil) {
        huelle = h
        werk = w
        stimme = s
        modus = Merker.text("ohr").flatMap(Ohrmodus.init) ?? .bereit
        w.beiMikrofon = { [weak self] _, g in self?.grund = g; self?.meldeStand() }
        w.aufnahme.setze(wache: wache) { [weak self] n, sicher in Task { @MainActor in self?.geweckt(n, sicher) } }
        s.beiWechsel = { [weak self] an in
            guard let self else { return }
            if !an { self.lageBis = max(self.lageBis, Date().addingTimeInterval(5)) }
            self.richte()
        }
        h.biete("ohr.modus") { [self] a in
            if let t = a.feld("modus") {
                guard let m = Ohrmodus(rawValue: t) else { throw IonFehler.fehler("Diesen Zustand kenne ich nicht.") }
                if m != modus { stelle(m) }
            }
            return ["modus": .text(modus.rawValue)]
        }
        h.biete("ohr.auf") { [self] a in
            // Beim Aufheben von stumm kommt dieser Aufruf kurz vor dem neuen Zustand an.
            for _ in 0..<20 where modus == .stumm { try? await Task.sleep(for: .milliseconds(20)) }
            guard modus != .stumm else { throw IonFehler.nichtErlaubt("Ich bin stumm geschaltet.") }
            await frage()
            guard erlaubt else { throw IonFehler.nichtErlaubt("Das Mikrofon darf ich noch nicht benutzen.") }
            sprache = a.feld("sprache") ?? "de-DE"
            if !auf {
                auf = true
                reif = false
                // Was vorher gesagt wurde, ohne Ion zu rufen, galt nicht Ion.
                if werk.aufnahme.spricht, saetze[werk.aufnahme.satz]?.gerufen != true { saetze[werk.aufnahme.satz] = nil; werk.aufnahme.beginneNeu() }
            }
            richte()
            guard werk.mikrofonOffen else { auf = false; throw IonFehler.nichtDa("Das Mikrofon lässt sich gerade nicht öffnen.") }
            holeNach()
            return ["offen": true]
        }
        #if os(iOS)
        h.biete("ohr.immer") { [self] a in
            if let an = a["an"].alsJa, an != immer { immer = an; Merker.setze("immer", an); richte() }
            return ["an": .ja(immer)]
        }
        #endif
        // Das Sprachpaket von Apple hört genauer. Es kommt nur, wenn der Nutzer es will: `laden` schickt die Seite erst nach einem Ja.
        h.biete("ohr.paket") { [self] a in
            let s = a.feld("sprache") ?? "de-DE"
            if laedt { return ["stand": "laedt"] }
            if a["laden"].alsJa == true {
                laedt = true
                defer { laedt = false }
                try await Erkennung.lade(s)
                erneuere()
            }
            let stand = await Erkennung.paket(s)
            return ["stand": .text(stand)]
        }
        h.biete("ohr.zu") { [self] _ in
            auf = false
            sprache = "de-DE"
            werk.aufnahme.schneide()
            richte()
            return ["offen": .ja(werk.mikrofonOffen)]
        }
    }

    public var erlaubt: Bool { Tonwerk.mikrofonErlaubt && Erkennung.stand != .denied && Erkennung.stand != .restricted }
    /// `offen`, solange eine der beiden Fragen noch aussteht.
    public var freigabe: String {
        let m = AVAudioApplication.shared.recordPermission
        if m == .undetermined || m == .granted && Erkennung.stand == .notDetermined { return "offen" }
        return erlaubt ? "erlaubt" : "abgelehnt"
    }
    /// Fragt nur, was noch nie gefragt wurde.
    public func frage() async {
        if AVAudioApplication.shared.recordPermission == .undetermined { _ = await AVAudioApplication.requestRecordPermission() }
        if Tonwerk.mikrofonErlaubt, Erkennung.stand == .notDetermined { _ = await Erkennung.frage() }
    }
    /// Ohne den sparsamen Baustein müsste die Spracherkennung den ganzen Tag laufen, das hält kein Akku aus.
    private var lauschtImmer: Bool { immer && werk.aufnahme.hatWache }
    /// Bekommt die Seite gerade alles zu hören?
    private var alles: Bool { modus == .offen || modus == .bereit && auf }

    public func stelle(_ m: Ohrmodus) {
        modus = m
        Merker.setze("ohr", m.rawValue)
        if m == .stumm {
            auf = false
            reif = false
            lageBis = .distantPast
            bedenke?.cancel()
            saetze = [:]
            werk.aufnahme.vergiss()
        }
        richte()
        meldeStand()
        beiModus(m)
    }
    /// Kürzel und Menüleiste. Wirkt auch, wenn die Seite gerade nicht antwortet.
    public func schalteStumm() {
        stelle(modus == .stumm ? .bereit : .stumm)
        huelle.melde("taste.stumm", ["an": .ja(modus == .stumm)])
    }

    // MARK: Mikrofon und Erkennung

    /// Stellt Motor und Erkennung auf das ein, was gerade gelten soll.
    public func richte() {
        spaeter?.cancel()
        let hoert = modus != .stumm && erlaubt && (!imHintergrund || alles || lauschtImmer)
        werk.amStueck = imHintergrund && hoert
        var soll: Tonwerk.Lage = stimme.spricht ? (hoert ? .gespraech : .stimme) : !hoert ? .aus : alles ? .gespraech : .lauschen
        var warte: Double?
        if werk.laeuft, !stimme.spricht {
            switch (werk.lage, soll) {
            // Nie mitten im Satz umbauen: Dabei fehlt für einen Augenblick der Ton.
            case (.lauschen, .gespraech) where !reif || werk.aufnahme.spricht: soll = .lauschen; if reif { warte = 0.3 }
            case (.gespraech, .lauschen):
                let rest = lageBis.timeIntervalSinceNow
                if rest > 0 || werk.aufnahme.spricht { soll = .gespraech; warte = max(0.4, rest) }
            // Was der Lautsprecher noch nicht gespielt hat, soll ausklingen.
            case (.stimme, .aus) where lageBis.timeIntervalSinceNow > 4.2: soll = .stimme; warte = 0.8
            default: break
            }
        }
        if let warte { spaeter = Task { [weak self] in try? await Task.sleep(for: .seconds(warte)); if !Task.isCancelled { self?.richte() } } }
        werk.aufnahme.nurRuf = !alles && werk.aufnahme.hatWache
        werk.aufnahme.grundruhe = alles ? 0.7 : 0.6
        if hoert { holeErkennung() }
        do { try werk.stelle(soll) } catch {
            protokoll.error("Ton: \(error.localizedDescription, privacy: .public)")
            // Ohne Mikrofon soll Ion wenigstens sprechen können.
            if soll == .gespraech, stimme.spricht { try? werk.stelle(.stimme) }
        }
        meldeStand()
        zeigePegel()
    }

    private func holeErkennung() {
        let s = sprache, fern = nurFern.contains(s) && alles, was = nurFern.contains(s) ? "\(s)|\(fern)" : s
        guard erkennung != was else { return }
        erkennung = was
        ohneSprache = false
        bau?.cancel()
        bau = Task { [weak self] in
            let e = await Erkennung.waehle(s, nurHier: !fern) { n, t, f in Task { @MainActor in self?.hoerte(n, t, f) } }
            guard let self, !Task.isCancelled, self.erkennung == was else { return }
            self.werk.aufnahme.erkenner = e
            if e == nil, self.nurFern.insert(s).inserted {
                protokoll.error("Keine Erkennung auf dem Gerät für \(s, privacy: .public)")
                if self.alles { return self.holeErkennung() }
            }
            self.ohneSprache = e == nil
            self.grund = e == nil ? "sprache" : nil
            self.meldeStand()
        }
    }
    /// Das bessere Sprachpaket ist geladen.
    private func erneuere() {
        guard !werk.aufnahme.spricht else { Task { try? await Task.sleep(for: .seconds(2)); erneuere() }; return }
        erkennung = ""
        nurFern = []
        if modus != .stumm { holeErkennung() }
    }

    // MARK: Gehörtes

    /// Der sparsame Baustein hat „Hey Ion“ gehört.
    private func geweckt(_ n: Int, _ sicher: Bool) {
        guard modus == .bereit, !auf else { return }
        // Sagt Ion selbst gerade „Hey Ion“, war niemand sonst gemeint.
        if stimme.spricht, Rufwort.enthalten(stimme.zuletztGesagt) { return }
        // Mitten in fremder Rede genügt der Baustein nicht, dann muss es auch im Text stehen.
        if sicher, !Rufwort.mitten(saetze[n]?.letzter ?? "") { rufe(n) } else { saetze[n, default: Satz()].vielleicht = true }
    }

    private func hoerte(_ n: Int, _ roh: String, _ fertig: Bool) {
        guard modus != .stumm else { return }
        var s = saetze[n] ?? Satz()
        s.fertig = fertig
        let t = roh.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty { s.letzter = t }
        saetze[n] = s
        defer {
            if fertig {
                if saetze[n]?.offen.isEmpty ?? true { saetze[n] = nil }
                if alles, !s.letzter.isEmpty { reif = true; richte() }
            }
            for k in saetze.keys where k < n - 3 { saetze[k] = nil }
        }
        guard !s.letzter.isEmpty else { return }

        if s.gerufen {
            let rest = Rufwort.ohne(s.letzter)
            werk.aufnahme.geduld(n, Geduld.sekunden(rest))
            sende(n, rest, fertig)
        } else if alles {
            werk.aufnahme.geduld(n, Geduld.sekunden(s.letzter))
            sende(n, s.letzter, fertig)
        } else if let rest = Rufwort.imText(s.letzter) ?? (s.vielleicht && Rufwort.enthalten(s.letzter) ? Rufwort.ohne(s.letzter) : nil) {
            if stimme.spricht, Echo.istEigenes(s.letzter, stimme.zuletztGesagt) { return }
            werk.aufnahme.geduld(n, Geduld.sekunden(rest))
            // Kommt schon mehr als der Ruf, steht er fest. Sonst kurz warten, ob daraus noch ein anderes Wort wird.
            if fertig || !rest.isEmpty { rufe(n); sende(n, rest, fertig) } else {
                bedenke?.cancel()
                bedenke = Task { [weak self] in
                    try? await Task.sleep(for: .milliseconds(260))
                    guard let self, !Task.isCancelled, let s = self.saetze[n], !s.gerufen, Rufwort.imText(s.letzter) != nil else { return }
                    self.rufe(n)
                }
            }
        }
        // Alles andere galt nicht Ion: vergessen.
        else if fertig { saetze[n] = nil }
    }

    private func rufe(_ n: Int) {
        guard saetze[n]?.gerufen != true else { return }
        saetze[n, default: Satz()].gerufen = true
        zuletztGerufen = Date()
        lageBis = Date().addingTimeInterval(20)
        huelle.melde("ohr.ruf", [:])
        zeigePegel()
    }
    /// Die Seite nimmt Text erst an, wenn sie ihr Ohr geöffnet hat. Bis dahin wartet er hier.
    private func sende(_ n: Int, _ t: String, _ fertig: Bool) {
        guard alles else { saetze[n]?.offen = t; saetze[n]?.fertig = fertig; return }
        saetze[n]?.offen = ""
        if !t.isEmpty { huelle.melde("ohr.text", ["text": .text(t), "fertig": .ja(fertig)]) }
    }
    private func holeNach() {
        for n in saetze.keys.sorted() {
            guard let s = saetze[n], !s.offen.isEmpty else { continue }
            sende(n, s.offen, s.fertig)
            if s.fertig { saetze[n] = nil }
        }
    }

    /// Für den Selbsttest: gibt Ton aus einer Datei wie vom Mikrofon hinein.
    func probe(_ ton: [Float]) async {
        for i in stride(from: 0, to: ton.count, by: 320) { werk.aufnahme.nimm(Array(ton[i..<min(ton.count, i + 320)])); try? await Task.sleep(for: .milliseconds(15)) }
    }
    func probeErkennung(_ e: any Erkenner) { erkennung = sprache; werk.aufnahme.erkenner = e }

    // MARK: Melden

    private func meldeStand() {
        let offen = werk.mikrofonOffen
        let zu = imHintergrund && lauschtImmer && modus != .stumm && erlaubt && !offen ? grund ?? "technik" : nil
        if zu != taub { taub = zu; beiTaub(zu) }
        var g: Wert = .nichts
        if offen { if ohneSprache { g = "sprache" } } else { g = modus == .stumm ? "stumm" : !erlaubt ? "nicht_erlaubt" : grund.map { .text($0) } ?? .nichts }
        let neu = Wert.aus(["offen": .ja(offen), "modus": .text(modus.rawValue), "alles": .ja(offen && alles), "grund": g])
        guard neu != gemeldet else { return }
        gemeldet = neu
        huelle.melde("ohr.stand", neu)
    }

    /// Pegel nur, solange jemand etwas davon hat: Vorher ist niemand gemeint, also zeigt auch nichts, dass jemand spricht.
    private func zeigePegel() {
        guard pegeltakt == nil, werk.mikrofonOffen, alles else { return }
        pegeltakt = Task { [weak self] in
            var letzter: Float = -1
            while let self, self.werk.mikrofonOffen, self.alles {
                let p = (self.werk.aufnahme.pegel * 100).rounded() / 100
                if p != letzter { letzter = p; self.huelle.melde("ohr.pegel", ["wert": .zahl(Double(p))]) }
                try? await Task.sleep(for: .milliseconds(50))
            }
            self?.pegeltakt = nil
            self?.huelle.melde("ohr.pegel", ["wert": 0])
        }
    }
}

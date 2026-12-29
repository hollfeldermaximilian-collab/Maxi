import Foundation
import IonKern
import Network

/// Eine Leitung zum anderen Gerät. Nach dem Handschlag geht nichts mehr unverschlüsselt darüber.
actor Draht {
    private let n: NWConnection
    private var puffer = Data()
    private var l: Verbund.Leitung?
    init(_ n: NWConnection) { self.n = n }

    func verschluessle(_ neu: Verbund.Leitung) { l = neu }
    func sende(_ d: Data) async throws {
        // Verschlüsseln und übergeben ohne Unterbrechung dazwischen, sonst geriete die Zählung durcheinander.
        let roh = Verbund.rahmen(l == nil ? d : try l!.hin.verschliesse(d))
        try await withCheckedThrowingContinuation { (f: CheckedContinuation<Void, Error>) in
            n.send(content: roh, completion: .contentProcessed { e in if let e { f.resume(throwing: e) } else { f.resume() } })
        }
    }
    func sende(_ w: Wert) async throws { try await sende(w.daten()) }

    /// Nur ein Leser zugleich.
    func empfange() async throws -> Data {
        while true {
            if let r = try Verbund.entnimm(&puffer) { return l == nil ? r : try l!.her.oeffne(r) }
            puffer += try await stueck()
        }
    }
    private func stueck() async throws -> Data {
        try await withCheckedThrowingContinuation { f in
            n.receive(minimumIncompleteLength: 1, maximumLength: 1 << 18) { d, _, zu, e in
                if let d, !d.isEmpty { f.resume(returning: d) } else { f.resume(throwing: e ?? IonFehler("netz", zu ? "Die Verbindung ist zu." : "Es kam nichts.")) }
            }
        }
    }
    nonisolated func schliesse() { n.cancel() }

    /// Wartet, bis die Verbindung steht.
    static func oeffne(_ n: NWConnection, frist: Double = 6) async throws -> Draht {
        let einmal = Einmal()
        try await withCheckedThrowingContinuation { (f: CheckedContinuation<Void, Error>) in
            n.stateUpdateHandler = { s in
                switch s {
                case .ready: if einmal.nimm() { f.resume() }
                case .failed(let e): if einmal.nimm() { f.resume(throwing: e) }
                case .cancelled: if einmal.nimm() { f.resume(throwing: IonFehler("netz", "Die Verbindung kam nicht zustande.")) }
                default: break
                }
            }
            n.start(queue: .global(qos: .userInitiated))
            DispatchQueue.global().asyncAfter(deadline: .now() + frist) { if einmal.nimm() { n.cancel(); f.resume(throwing: IonFehler("netz", "Das andere Gerät antwortet nicht.")) } }
        }
        n.stateUpdateHandler = nil
        return Draht(n)
    }
    private final class Einmal: @unchecked Sendable {
        private let sperre = NSLock()
        private var weg = false
        func nimm() -> Bool { sperre.withLock { if weg { return false }; weg = true; return true } }
    }
}

/// Mac und iPhone im selben Netz: einmal koppeln, danach gleichen sie Listen ab, und das iPhone darf den Verstand des Macs mitbenutzen.
@MainActor
public final class Verbunddienst {
    private let huelle: Huelle, ablage: Ablage
    private let istMac: Bool
    private let ich: String
    private var hoerer: NWListener?, sucher: NWBrowser?
    private var gefunden: [NWEndpoint] = []
    private var sitzung: (draht: Draht, aufgabe: Task<Void, Never>)?
    /// Was die Gegenseite nach unserem Wissen hat.
    private var dort: Wert = .nichts
    private var kopplung: Kopplungslauf?
    private var wieder: Task<Void, Never>?, schickt: Task<Void, Never>?
    private var aktiv = false
    /// Nimmt auf dem Mac Anfragen des iPhones entgegen.
    var beiFrage: (Wert, @escaping @Sendable (Wert) -> Void) -> Void = { _, _ in }
    var beiEnde: () -> Void = {}
    /// Liefert auf dem iPhone, was der Mac über seinen Verstand sagt.
    var beiMeldung: (Wert) -> Void = { _ in }
    /// Etwas zum Mitgeben beim Verbinden (Mac: Stand seines Verstands).
    var begruessung: () async -> [Wert] = { [] }

    public struct Partner: Sendable { public let id: String, name: String }
    public private(set) var partner: Partner?
    public var verbunden: Bool { sitzung != nil }

    init(_ h: Huelle, _ a: Ablagedienst) {
        huelle = h
        ablage = a.ablage
        istMac = h.art == "mac"
        if let i = Merker.text("verbund.ich") { ich = i } else { let i = UUID().uuidString; Merker.setze("verbund.ich", i); ich = i }
        if let id = Merker.text("verbund.partner"), Schluesselbund.lies("verbund.\(id)") != nil { partner = Partner(id: id, name: Merker.text("verbund.name") ?? (istMac ? "iPhone" : "Mac")) }
        a.beiAenderung.append { [weak self] _, fremd in if !fremd { self?.schickeBald() } }
        h.biete("abgleich.stand") { [self] _ in
            .aus(["gekoppelt": .ja(partner != nil), "geraet": partner.map { .text($0.name) }, "verbunden": .ja(verbunden), "zuletzt": Merker.zahl("verbund.zuletzt").map { .zahl($0) }])
        }
        h.biete("abgleich.trennen") { [self] _ in trenne(); return ["gekoppelt": false] }
        h.biete("kopplung.beginne") { [self] _ in beginneKopplung(); return [:] }
        h.biete("kopplung.bestaetige") { [self] a in kopplung?.antworte(a["ja"].alsJa == true); return [:] }
    }

    // MARK: Leben

    /// Der Mac wartet auf das iPhone, das iPhone sucht den Mac. Nur wenn es einen Partner gibt oder gekoppelt wird.
    public func starte() { aktiv = true; if partner != nil { istMac ? oeffneHoerer() : suche() } }
    /// iPhone im Hintergrund: Leitung schließen, nichts suchen.
    public func ruhe() {
        aktiv = false
        wieder?.cancel()
        sucher?.cancel()
        sucher = nil
        gefunden = []
        beende()
    }

    private static func parameter() -> NWParameters {
        let t = NWProtocolTCP.Options()
        t.enableKeepalive = true
        t.keepaliveIdle = 20
        t.noDelay = true
        return NWParameters(tls: nil, tcp: t)
    }
    /// Der Name im Netz verrät weder Person noch Rechner.
    private static func dienstname(_ id: String) -> String { "Ion-" + id.prefix(8) }

    private func oeffneHoerer() {
        guard hoerer == nil else { return }
        guard let l = try? NWListener(using: Self.parameter()) else { protokoll.error("Verbund: kein Anschluss"); return }
        l.service = NWListener.Service(name: Self.dienstname(ich), type: Verbund.dienst)
        l.newConnectionHandler = { [weak self] n in Task { @MainActor in await self?.nimmAn(n) } }
        l.stateUpdateHandler = { [weak self] s in
            if case .failed(let e) = s {
                protokoll.error("Verbund: \(e.localizedDescription, privacy: .public)")
                Task { @MainActor in self?.hoerer = nil; try? await Task.sleep(for: .seconds(10)); if self?.aktiv == true, self?.partner != nil { self?.oeffneHoerer() } }
            }
        }
        l.start(queue: .global(qos: .userInitiated))
        hoerer = l
    }
    private func schliesseHoerer() { if partner == nil { hoerer?.cancel(); hoerer = nil } }

    private func suche() {
        guard sucher == nil else { return }
        let s = NWBrowser(for: .bonjour(type: Verbund.dienst, domain: nil), using: Self.parameter())
        s.browseResultsChangedHandler = { [weak self] r, _ in
            let e = r.map(\.endpoint)
            Task { @MainActor in
                guard let self else { return }
                self.gefunden = e
                self.kopplung?.neueZiele()
                if self.partner != nil, self.kopplung == nil { self.verbinde() }
            }
        }
        s.start(queue: .global(qos: .userInitiated))
        sucher = s
    }

    // MARK: Sitzung

    /// iPhone: ruft den gekoppelten Mac.
    private func verbinde() {
        guard aktiv, sitzung == nil, let p = partner, let k = Schluesselbund.lies("verbund.\(p.id)"),
              let ziel = gefunden.first(where: { if case .service(let n, _, _, _) = $0 { return n.hasPrefix(Self.dienstname(p.id)) }; return false }) else { return }
        wieder?.cancel()
        wieder = Task { [weak self, ich] in
            var pause = 2.0
            while !Task.isCancelled {
                do {
                    let d = try await Draht.oeffne(NWConnection(to: ziel, using: Self.parameter()))
                    let a = Verbund.Anrufer(ich: ich, geheimnis: k)
                    try await d.sende(a.gruss)
                    await d.verschluessle(try a.fertig(try await d.empfange()))
                    guard let self, self.aktiv else { d.schliesse(); return }
                    await self.halte(d)
                    return
                } catch {
                    protokoll.info("Verbund: \(error.localizedDescription, privacy: .public)")
                    try? await Task.sleep(for: .seconds(pause))
                    pause = min(60, pause * 2)
                }
            }
        }
    }

    /// Mac: Jemand ruft an. Nur das gekoppelte Gerät kommt herein, oder eines, das gerade koppelt.
    private func nimmAn(_ n: NWConnection) async {
        guard let d = try? await Draht.oeffne(n) else { return }
        do {
            let erste = try await d.empfange()
            if try Wert(json: erste)["art"].alsText == "koppeln" {
                guard let kopplung else { try? await d.sende(["fehler": "Bitte öffnen Sie auf dem Mac in der Menüleiste „iPhone verbinden“."]); d.schliesse(); return }
                await kopplung.gastgeber(d, erste)
                return
            }
            let p = partner
            let r = try Verbund.nimmAb(erste) { $0 == p?.id ? Schluesselbund.lies("verbund.\($0)") : nil }
            try await d.sende(r.antwort)
            await d.verschluessle(r.leitung)
            await halte(d)
        } catch {
            try? await d.sende(["fehler": .text(IonFehler.aus(error).satz)])
            d.schliesse()
        }
    }

    private func halte(_ d: Draht) async {
        beende()
        dort = .nichts
        let t = Task { [weak self] in
            do {
                try await d.sende(["t": "stand", "s": self?.ablage.stand() ?? .nichts])
                for w in await self?.begruessung() ?? [] { try await d.sende(w) }
                while !Task.isCancelled { let w = try Wert(json: try await d.empfange()); await self?.nimm(w, d) }
            } catch { protokoll.info("Verbund endet: \(error.localizedDescription, privacy: .public)") }
            self?.ende(d)
        }
        sitzung = (d, t)
        huelle.melde("abgleich.neu", ["verbunden": true])
    }
    private func ende(_ d: Draht) {
        d.schliesse()
        guard let s = sitzung, s.draht === d else { return }
        sitzung = nil
        beiEnde()
        huelle.melde("abgleich.neu", ["verbunden": false])
        if !istMac, aktiv, kopplung == nil { Task { try? await Task.sleep(for: .seconds(2)); self.verbinde() } }
    }
    private func beende() { if let s = sitzung { sitzung = nil; s.aufgabe.cancel(); s.draht.schliesse(); beiEnde() } }

    private func nimm(_ w: Wert, _ d: Draht) async {
        switch w["t"].alsText {
        case "stand":
            dort = w["s"]
            await schicke()
        case "daten":
            ablage.mische(w["d"], seit: Merker.zahl("verbund.zuletzt") ?? 0)
            dort = Ablage.ergaenze(dort, um: w["d"])
            Merker.setze("verbund.zuletzt", Zeit.ms())
        case "frage":
            beiFrage(w) { a in Task { try? await d.sende(a) } }
        default: beiMeldung(w)
        }
    }
    /// Nach einer Änderung kurz sammeln, dann nur das Geänderte schicken.
    private func schickeBald() {
        guard sitzung != nil, schickt == nil else { return }
        schickt = Task { try? await Task.sleep(for: .milliseconds(400)); self.schickt = nil; await self.schicke() }
    }
    private func schicke() async {
        guard let d = sitzung?.draht else { return }
        let neu = ablage.neuerAls(dort)
        if neu.felder.isEmpty { Merker.setze("verbund.zuletzt", Zeit.ms()); return }
        do {
            try await d.sende(["t": "daten", "d": neu])
            dort = Ablage.ergaenze(dort, um: neu)
            Merker.setze("verbund.zuletzt", Zeit.ms())
        } catch { ende(d) }
    }
    /// Schickt der Gegenseite etwas. Falsch, wenn gerade keine Leitung steht.
    func sage(_ w: Wert) -> Bool { guard let d = sitzung?.draht else { return false }; Task { try? await d.sende(w) }; return true }

    // MARK: Kopplung

    /// Öffnet die Kopplung für zwei Minuten. Der Mac wartet, das iPhone sucht.
    public func beginneKopplung() {
        kopplung?.ende(nil)
        let k = Kopplungslauf(self)
        kopplung = k
        melde(["stand": "sucht"])
        if istMac { oeffneHoerer() } else { sucher?.cancel(); sucher = nil; gefunden = []; suche(); k.neueZiele() }
    }
    private func melde(_ w: Wert) { huelle.melde("kopplung.neu", w) }
    private func trenne() {
        if let p = partner { try? Schluesselbund.setze("verbund.\(p.id)", nil) }
        for m in ["partner", "name", "zuletzt"] { Merker.setze("verbund.\(m)", nil) }
        partner = nil
        beende()
        schliesseHoerer()
        beiEnde()
    }
    private func merke(_ k: Verbund.Kopplung) throws {
        if let alt = partner, alt.id != k.wer { trenne() }
        try Schluesselbund.setze("verbund.\(k.wer)", k.geheimnis)
        Merker.setze("verbund.partner", k.wer)
        Merker.setze("verbund.name", k.name)
        partner = Partner(id: k.wer, name: k.name)
    }

    /// Ein Versuch zu koppeln, vom Suchen bis zum Ja auf beiden Seiten.
    @MainActor
    private final class Kopplungslauf {
        private unowned let dienst: Verbunddienst
        private var antwort: CheckedContinuation<Bool, Never>?
        private var laeuft = false, vorbei = false
        private var draht: Draht?
        private var frist: Task<Void, Never>?

        init(_ d: Verbunddienst) {
            dienst = d
            frist = Task { [weak self] in try? await Task.sleep(for: .seconds(150)); if !Task.isCancelled { self?.ende("Es hat sich kein Gerät gemeldet. Sind beide im selben WLAN?") } }
        }
        func antworte(_ ja: Bool) { if let a = antwort { antwort = nil; a.resume(returning: ja) } else if !ja { ende(nil) } }

        /// - Parameter satz: warum es scheiterte; nil bleibt still
        func ende(_ satz: String?) {
            guard !vorbei else { return }
            vorbei = true
            frist?.cancel()
            draht?.schliesse()
            if let a = antwort { antwort = nil; a.resume(returning: false) }
            if dienst.kopplung === self { dienst.kopplung = nil }
            if let satz { dienst.melde(["stand": "gescheitert", "satz": .text(satz)]) }
            dienst.schliesseHoerer()
        }

        /// iPhone: fragt gefundene Macs der Reihe nach, bis einer gerade koppeln möchte.
        func neueZiele() {
            guard !dienst.istMac, !laeuft, !vorbei, !dienst.gefunden.isEmpty else { return }
            laeuft = true
            Task {
                while !vorbei {
                    for z in dienst.gefunden where !vorbei {
                        do {
                            let d = try await Draht.oeffne(NWConnection(to: z, using: Verbunddienst.parameter()), frist: 4)
                            let b = Verbund.Bittsteller(ich: dienst.ich, name: "iPhone")
                            try await d.sende(b.bitte)
                            let (offen, k) = try b.weiter(try await d.empfange())
                            try await d.sende(offen)
                            draht = d
                            await pruefe(d, k)
                            return
                        } catch { protokoll.info("Kopplung: \(error.localizedDescription, privacy: .public)") }
                    }
                    try? await Task.sleep(for: .seconds(2))
                }
            }
        }

        /// Mac: Ein iPhone bittet um Kopplung.
        func gastgeber(_ d: Draht, _ bitte: Data) async {
            guard !laeuft, !vorbei else { d.schliesse(); return }
            laeuft = true
            do {
                let g = try Verbund.Gastgeber(bitte: bitte, ich: dienst.ich, name: "Mac")
                try await d.sende(g.antwort)
                draht = d
                await pruefe(d, try g.fertig(try await d.empfange()))
            } catch { ende("Die Verbindung wurde gestört. Bitte noch einmal.") }
        }

        /// Beide zeigen dieselbe Zahl; erst zwei Ja zählen.
        private func pruefe(_ d: Draht, _ k: Verbund.Kopplung) async {
            guard !vorbei else { return }
            await d.verschluessle(k.leitung)
            dienst.melde(["stand": "zahl", "zahl": .text(k.zahl), "name": .text(k.name)])
            let dort = Task { try Wert(json: try await d.empfange())["ja"].alsJa == true }
            // Sagt die Gegenseite Nein oder geht sie weg, muss hier niemand mehr antworten.
            Task { if (try? await dort.value) != true { self.antworte(false) } }
            let ja = await withCheckedContinuation { antwort = $0 }
            try? await d.sende(["ja": .ja(ja)])
            guard !vorbei else { return }
            guard ja, (try? await dort.value) == true else { return ende("Die Verbindung wurde nicht auf beiden Geräten bestätigt.") }
            do { try dienst.merke(k) } catch { return ende(IonFehler.aus(error).satz) }
            vorbei = true
            frist?.cancel()
            dienst.kopplung = nil
            dienst.melde(["stand": "gekoppelt", "name": .text(k.name)])
            // Dieselbe Leitung dient gleich als erste Sitzung.
            dienst.aktiv = true
            await dienst.halte(d)
        }
    }
}

/// Der Verstand des gekoppelten Macs, benutzt vom iPhone.
public final class Macquelle: Verstandsquelle, @unchecked Sendable {
    public let art = "mac"
    private let sperre = NSLock()
    private var laeufe: [String: @Sendable (Laufereignis) -> Void] = [:]
    private var _stand: Wert = .nichts, fuehrt = false
    private var sende: (@Sendable (Wert) -> Void)?

    public init() {}
    public var seiteFuehrt: Bool { sperre.withLock { fuehrt } }

    /// Neue Leitung oder keine mehr. Offene Läufe enden dann ehrlich.
    func leitung(_ f: (@Sendable (Wert) -> Void)?) {
        let alt: [@Sendable (Laufereignis) -> Void] = sperre.withLock { sende = f; if f != nil { return [] }; _stand = .nichts; defer { laeufe = [:] }; return Array(laeufe.values) }
        alt.forEach { $0(.ende(Lauffehler("netz", "Die Verbindung zum Mac riss ab."))) }
    }
    /// Nachricht vom Mac. Wahr, wenn sich sein Verstand geändert hat.
    func nimm(_ w: Wert) -> Bool {
        let l = w["lauf"].alsText ?? ""
        switch w["t"].alsText {
        case "verstand":
            return sperre.withLock { let neu = w["stand"] != _stand; _stand = w["stand"]; fuehrt = w["fuehrt"].alsJa ?? false; return neu }
        case "verstand.strom": let m = sperre.withLock { laeufe[l] }; w["e"].elemente.forEach { m?(.strom($0)) }
        case "verstand.werkzeug": sperre.withLock { laeufe[l] }?(.werkzeug(id: w["id"].alsText ?? "", name: w["name"].alsText ?? "", eingabe: w["eingabe"]))
        case "verstand.ende":
            let f = w["fehler"]
            sperre.withLock { laeufe.removeValue(forKey: l) }?(.ende(f.istObjekt ? Lauffehler(f["code"].alsText ?? "", f["satz"].alsText ?? "") : nil))
        default: break
        }
        return false
    }
    private func sage(_ was: String, _ w: [String: Wert]) -> Bool {
        guard let f = sperre.withLock({ sende }) else { return false }
        f(.objekt(w.merging(["t": "frage", "was": .text(was)]) { $1 }))
        return true
    }

    public func stand() async -> Verstandsstand {
        let (s, da) = sperre.withLock { (_stand, sende != nil) }
        guard da, s["bereit"].alsJa == true else { return .init(art: "", name: "", bereit: false) }
        return .init(art: art, name: s["name"].alsText ?? "", bereit: true, hinweis: "über Ihren Mac")
    }
    public func beginne(_ lauf: String, _ anfrage: Wert, _ melde: @escaping @Sendable (Laufereignis) -> Void) {
        sperre.withLock { laeufe[lauf] = melde }
        if !sage("senden", ["lauf": .text(lauf), "anfrage": anfrage]) { sperre.withLock { _ = laeufe.removeValue(forKey: lauf) }; melde(.ende(Lauffehler("netz", "Der Mac ist gerade nicht erreichbar."))) }
    }
    public func antwort(_ lauf: String, id: String, inhalt: String, fehler: Bool) { _ = sage("antwort", ["lauf": .text(lauf), "id": .text(id), "inhalt": .text(inhalt), "fehler": .ja(fehler)]) }
    public func halt(_ lauf: String) {
        _ = sage("halt", ["lauf": .text(lauf)])
        sperre.withLock { laeufe.removeValue(forKey: lauf) }?(.ende(.abgebrochen))
    }
    public func vorwaermen(_ anfrage: Wert) { _ = sage("warm", ["anfrage": anfrage]) }
}

public extension Verbunddienst {
    /// Mac: beantwortet Anfragen des iPhones mit dem eigenen Verstand.
    func vermittle(_ v: Verstanddienst) {
        let kunde = Verstanddienst.fremd
        v.leite { [weak self] name, daten in
            var w = daten.felder
            w["t"] = .text(name)
            w["lauf"] = .text(String((daten["lauf"].alsText ?? "").dropFirst(kunde.count)))
            let fertig = Wert.objekt(w)
            Task { @MainActor in _ = self?.sage(fertig) }
        }
        begruessung = { await [Self.verstandsmeldung(v)] }
        beiFrage = { w, zurueck in
            let l = kunde + (w["lauf"].alsText ?? "")
            Task { @MainActor in
                switch w["was"].alsText {
                case "senden":
                    do { _ = try await v.verstand.senden(l, w["anfrage"]) } catch {
                        zurueck(["t": "verstand.ende", "lauf": w["lauf"], "fehler": Lauffehler.aus(error).wert])
                    }
                case "antwort": v.verstand.antwort(l, id: w["id"].alsText ?? "", inhalt: w["inhalt"].alsText ?? "", fehler: w["fehler"].alsJa ?? false)
                case "halt": v.verstand.halt(l)
                case "warm": await v.verstand.vorwaermen(w["anfrage"])
                default: break
                }
            }
        }
    }
    /// Sagt dem iPhone, welcher Verstand hier bereitsteht.
    func meldeVerstand(_ v: Verstanddienst) { Task { _ = sage(await Self.verstandsmeldung(v)) } }
    private static func verstandsmeldung(_ v: Verstanddienst) async -> Wert { let s = await v.verstand.stand(); return ["t": "verstand", "stand": s.wert, "fuehrt": .ja(s.art == "schluessel")] }

    /// iPhone: nutzt den Verstand des Macs, solange die Leitung steht.
    func nutze(_ q: Macquelle, _ v: Verstanddienst) {
        beiMeldung = { [weak self] w in
            if w["t"].alsText == "verstand" { q.leitung { m in Task { @MainActor in _ = self?.sage(m) } } }
            if q.nimm(w) { Task { await v.neu() } }
        }
        beiEnde = { q.leitung(nil); Task { await v.neu() } }
    }
}

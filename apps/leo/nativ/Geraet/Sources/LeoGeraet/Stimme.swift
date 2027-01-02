import AVFoundation
import LeoKern
import os

/// Leo spricht. Aufträge hängen sich hintereinander, das erste Stück klingt, während das zweite noch gerechnet wird.
@MainActor
public final class Stimme {
    private let huelle: Huelle, werk: Tonwerk
    let band = Band()
    private let rechner = DispatchQueue(label: "ion.stimme", qos: .userInteractive)
    private let apfel = Apfelstimme()
    private var sprecher: Sprecher?
    private var laden: Task<Sprecher?, Never>?, laedt = false

    private var eigen: Float = 1, gedaempft = false
    private struct Auftrag { let id: String, stimme: Wert, tempo: Double, hoehe: Double, sprache: String; var stuecke: [Saetze.Stueck] }
    private struct Spur { let id: String, stueck: Saetze.Stueck, ton: Range<Int>, letztes: Bool }
    private struct Fertig { let id: String, stueck: Saetze.Stueck, ton: [Float], pause: Double, letztes: Bool }
    private var offen: [Auftrag] = []
    /// Gerechnet, aber noch nicht auf dem Band: Rechnet das Gerät knapp, sammelt sich hier der Vorrat für einen Anfang ohne Haken.
    private var bereit: [Fertig] = []
    /// Rechenzeit je Sekunde Ton, gemessen; Beginn der laufenden Rechnung; Pause des letzten Stücks auf dem Band; seit wann der Ton auf Vorrat wartet.
    private var je = 0.0, seit = Date(), letztePause: Double?, wartet: Date?
    private var gleich: Task<Void, Never>?
    private var spuren: [Spur] = []
    private var lauf = 0
    private var rechnet = false, begonnen: Set<String> = [], gemeldet = -1
    private var takt: Task<Void, Never>?
    private var gesagt: [(zeit: Date, text: String)] = []
    private var haelt = false
    /// Warum das Sprachmodell nicht lädt. Leer, solange alles gut ist.
    private var grund = ""

    /// Leo beginnt oder hört auf zu sprechen. Das Ohr richtet sich danach.
    var beiWechsel: (Bool) -> Void = { _ in }
    public private(set) var spricht = false { didSet { if spricht != oldValue { beiWechsel(spricht) } } }

    init(_ h: Huelle, _ w: Tonwerk, modell: URL?) {
        huelle = h
        werk = w
        w.knoten = { [band] in band.knoten() }
        if let modell { lade(modell) }
        h.biete("stimme.sprich") { [self] a in
            await werk.warte()
            try sprich(a.feld("id") ?? "", a["text"].alsText ?? "", tempo: a["tempo"].alsZahl ?? 1, hoehe: a["hoehe"].alsZahl ?? 1, stimme: a["sprecher"], sprache: Sprachen.kuerzel(a.feld("sprache") ?? "de"))
            if let l = a["laut"].alsZahl { stelle(l) }
            return ["id": a["id"]]
        }
        // Die Seite spielt Töne und das Auftaktlied selbst ab. Antwortet der Ton dieses Macs nicht, steht sie dabei minutenlang still, darum fragt sie vorher.
        // So ist es auch, solange macOS noch nach dem Mikrofon fragt und Lautsprecher und Mikrofon ein einziges Gerät sind.
        h.biete("ton.frei") { _ in
            await w.warte()
            return ["frei": .ja(w.bereit)]
        }
        h.biete("stimme.stopp") { [self] _ in stopp(); return [:] }
        h.biete("stimme.leise") { [self] a in
            gedaempft = a["an"].alsJa ?? true
            stelle(a["laut"].alsZahl ?? Double(eigen))
            return [:]
        }
        h.biete("stimme.halt") { [self] _ in halt(); return [:] }
        h.biete("stimme.weiter") { [self] _ in weiter(); return [:] }
        h.biete("stimme.liste") { [self] _ in
            let s = await laden?.value
            let sprachen = Apfelstimme.sprachen.union(s == nil ? [] : Sprachen.eigene)
            return .aus(["stimmen": .liste(s?.wahl.stimmen.map { .text($0.name) } ?? []), "art": s == nil ? "geraet" : "ion", "grund": .text(s == nil && laden == nil ? "Das Sprachmodell liegt nicht bei." : grund), "sprachen": .liste(sprachen.sorted().map { .text($0) })])
        }
    }

    private func lade(_ ordner: URL) {
        laedt = true
        laden = Task { [weak self, rechner] in
            let (s, warum): (Sprecher?, String) = await withCheckedContinuation { f in
                rechner.async {
                    do {
                        let s = try Sprecher(ordner)
                        // Einmal leer rechnen, dann ist beim ersten Satz alles warm.
                        _ = s.rede("Ja.", stimme: 0, tempo: 1, hoehe: 1, sprache: "de", schritte: 2)
                        f.resume(returning: (s, ""))
                    } catch {
                        protokoll.error("Sprachmodell: \(error.localizedDescription, privacy: .public)")
                        f.resume(returning: (nil, error.localizedDescription))
                    }
                }
            }
            self?.sprecher = s
            self?.grund = warum
            self?.laedt = false
            return s
        }
    }

    /// Für den Selbsttest: rechnet einen Satz mit der eigenen Stimme, ohne ihn abzuspielen.
    public func probe(_ text: String) async -> (ton: [Float], rate: Double, dauer: Double)? {
        guard let s = await laden?.value else { return nil }
        let von = Date()
        let ton: [Float] = await withCheckedContinuation { f in rechner.async { f.resume(returning: Saetze.teile(text).flatMap { Klang.naht(s.rede($0.text, stimme: 0, tempo: 1, hoehe: 1, sprache: "de"), pause: Fluss.pause($0.pause, tempo: 1), rate: Band.rate).ton }) } }
        return (ton, Band.rate, -von.timeIntervalSinceNow)
    }

    /// Für den Selbsttest: Geht der Ton hier überhaupt auf? Rechner ohne Lautsprecher antworten manchmal gar nicht.
    public func tonGehtAuf(_ sekunden: Double) async -> Bool {
        for _ in 0..<Int(sekunden * 20) where !werk.bereit { try? await Task.sleep(for: .milliseconds(50)) }
        return werk.geht
    }

    // MARK: Befehle

    func sprich(_ id: String, _ text: String, tempo: Double = 1, hoehe: Double = 1, stimme: Wert = .nichts, sprache: String = "de") throws {
        // Lieber sagen, dass es nicht geht, als Thailändisch mit einer deutschen Stimme vorzulesen.
        let selbst = Sprachen.eigene.contains(sprache) && (sprecher != nil || laedt)
        guard selbst || sprache == "de" || Apfelstimme.wahl(sprache) != nil else { throw LeoFehler.nichtDa("Für diese Sprache hat dieses Gerät keine Stimme.") }
        // Das allererste Stück kurz halten: Dann klingt es, bevor der Rest gerechnet ist.
        let s = Saetze.teile(text, zuerst: offen.isEmpty && bereit.isEmpty && spuren.isEmpty ? 110 : nil)
        guard !s.isEmpty else { huelle.melde("stimme.beginnt", ["id": .text(id)]); huelle.melde("stimme.ende", ["id": .text(id)]); return }
        offen.append(Auftrag(id: id, stimme: stimme, tempo: min(1.6, max(0.6, tempo)), hoehe: min(1.25, max(0.8, hoehe)), sprache: sprache, stuecke: s))
        spricht = true
        guard werk.laeuft else { stopp(); throw LeoFehler.nichtDa("Der Ton lässt sich gerade nicht öffnen.") }
        rechne()
        ticke()
    }

    func stopp() {
        lauf += 1
        offen = []
        bereit = []
        spuren = []
        letztePause = nil
        wartet = nil
        gleich?.cancel()
        gleich = nil
        begonnen = []
        gemeldet = -1
        haelt = false
        rechnet = false
        band.verwirf()
        leise(false)
        takt?.cancel()
        takt = nil
        spricht = false
    }
    /// So laut spricht Leo selbst, unabhängig vom Lautsprecher. Redet jemand dazwischen, wird es davon noch einmal deutlich leiser.
    private func stelle(_ laut: Double) {
        eigen = Float(min(1, max(0.05, laut)))
        band.stelleStaerke(gedaempft ? 0.22 * eigen : eigen)
    }
    func leise(_ an: Bool) { gedaempft = an; stelle(Double(eigen)) }
    func halt() { guard spricht else { return }; haelt = true; band.halte(true) }
    func weiter() {
        guard haelt else { return }
        haelt = false
        if let s = spuren.first(where: { $0.ton.upperBound > band.stelle }) { band.holeAus(nichtVor: s.ton.lowerBound) }
        band.halte(false)
        leise(false)
    }

    /// Was in den letzten fünfzehn Sekunden zu hören war, für den Vergleich mit dem Mikrofon.
    var zuletztGesagt: String { let g = Date().addingTimeInterval(-15); return gesagt.filter { $0.zeit > g }.map(\.text).joined(separator: " ") }

    // MARK: Rechnen

    /// Rechnet Stück für Stück voraus, höchstens eine halbe Minute.
    private func rechne() {
        guard !rechnet, !offen.isEmpty else { return }
        rechnet = true
        let n = lauf
        Task { [weak self] in
            while let self, n == self.lauf, var a = self.offen.first {
                if self.band.vorrat > 30 { try? await Task.sleep(for: .milliseconds(300)); continue }
                let s = a.stuecke.removeFirst()
                self.seit = Date()
                let ton = await self.ton(s, a)
                guard n == self.lauf else { return }
                if a.stuecke.isEmpty { self.offen.removeFirst() } else { self.offen[0] = a }
                self.seit = Date()
                self.bereit.append(Fertig(id: a.id, stueck: s, ton: ton, pause: Fluss.pause(s.pause, tempo: a.tempo), letztes: a.stuecke.isEmpty))
                self.gibFrei()
            }
            if let self, n == self.lauf { self.rechnet = false; if !self.offen.isEmpty { self.rechne() } }
        }
    }

    /// Bringt Gerechnetes auf das Band. Käme das Gerät sonst nicht nach, werden erst die Pausen zwischen den Sätzen etwas länger, dann beginnt die Rede später: lieber einmal warten als mittendrin abreißen.
    private func gibFrei() {
        gleich?.cancel()
        gleich = nil
        while let b = bereit.first {
            let vorrat = band.vorrat, steht = vorrat < 0.03, satz = letztePause.map { Fluss.satz($0) } ?? true
            var atem = 0.0
            if satz {
                let l = bereit.map { Fluss.Stueck(dauer: Double($0.ton.count) / Band.rate, pause: $0.pause, fertig: true) }
                    + offen.flatMap { a in a.stuecke.map { Fluss.Stueck(dauer: Fluss.dauer($0.text, tempo: a.tempo), pause: Fluss.pause($0.pause, tempo: a.tempo), fertig: false) } }
                let p = Fluss.plan(l, je: je * 1.15, gerechnet: -seit.timeIntervalSinceNow, ab: steht ? 0 : vorrat, nachSatz: !steht && letztePause != nil)
                if steht {
                    let von = wartet ?? Date()
                    wartet = von
                    if p.warte > 0.04, -von.timeIntervalSinceNow < Fluss.warten { return spaeter(min(0.12, p.warte)) }
                } else { atem = p.atem }
            }
            let t = Klang.naht(b.ton, pause: b.pause, rate: Band.rate), davor = Int(atem * Band.rate)
            guard let r = band.schreibe([Float](repeating: 0, count: davor) + t.ton) else { return spaeter(0.2) }
            spuren.append(Spur(id: b.id, stueck: b.stueck, ton: r.lowerBound + davor..<r.upperBound - t.pause, letztes: b.letztes))
            bereit.removeFirst()
            letztePause = b.pause
            wartet = nil
        }
    }
    private func spaeter(_ s: Double) {
        let n = lauf
        gleich = Task { [weak self] in
            try? await Task.sleep(for: .seconds(s))
            guard let self, !Task.isCancelled, n == self.lauf else { return }
            self.gibFrei()
        }
    }

    private func ton(_ s: Saetze.Stueck, _ a: Auftrag) async -> [Float] {
        // Beim Start höchstens vier Sekunden auf das Modell warten.
        for _ in 0..<80 where laedt { try? await Task.sleep(for: .milliseconds(50)) }
        // Was das eigene Modell nicht kann, etwa Chinesisch, Norwegisch oder Thai, spricht eine Stimme von Apple.
        guard let sprecher, Sprachen.eigene.contains(a.sprache) else { return await apfel.rede(s.text, tempo: a.tempo, hoehe: a.hoehe, sprache: a.sprache) }
        let nr = sprecher.wahl.nummer(a.stimme)
        // Liegt genug auf dem Band, um notfalls zweimal zu rechnen, bekommt jedes Stück dasselbe Tempo.
        let laenge = Fluss.dauer(s.text, tempo: a.tempo) + Fluss.rand, ruhe = je > 0 && band.vorrat > 0.5 + 2.5 * je * laenge
        let (ton, zeit): ([Float], Double) = await withCheckedContinuation { f in
            rechner.async {
                let von = Date(), t = sprecher.rede(s.text, stimme: nr, tempo: a.tempo, hoehe: a.hoehe, sprache: a.sprache, angleichen: ruhe)
                f.resume(returning: (t, -von.timeIntervalSinceNow))
            }
        }
        // Ein langsames Stück zählt sofort, danach klingt die Vorsicht langsam ab. Doppelt Gerechnetes misst nichts Neues.
        if !ruhe, !ton.isEmpty { je = max(zeit / (Double(ton.count) / Band.rate + Fluss.rand), je * 0.9) }
        return ton
    }

    // MARK: Melden

    /// Zwanzigmal in der Sekunde: Stelle im Text, Pegel, Anfang und Ende.
    private func ticke() {
        guard takt == nil else { return }
        let n = lauf
        takt = Task { [weak self] in
            var stille = false, tot = 0
            while let self, n == self.lauf, !Task.isCancelled {
                // Bleibt der Motor drei Sekunden weg, wartet niemand vergeblich auf das Ende.
                tot = self.werk.laeuft ? 0 : tot + 1
                if tot > 60 { let ids = Set(self.spuren.map(\.id) + self.offen.map(\.id)); self.stopp(); ids.forEach { self.huelle.melde("stimme.ende", ["id": .text($0)]) }; return }
                let p = self.band.stelle
                while let s = self.spuren.first, p >= s.ton.lowerBound {
                    if self.begonnen.insert(s.id).inserted { self.gemeldet = -1; self.huelle.melde("stimme.beginnt", ["id": .text(s.id)]) }
                    if self.gesagt.last?.text != s.stueck.text { self.gesagt.append((Date(), s.stueck.text)); if self.gesagt.count > 40 { self.gesagt.removeFirst(20) } } else { self.gesagt[self.gesagt.count - 1].zeit = Date() }
                    let anteil = s.ton.isEmpty ? 1 : Double(p - s.ton.lowerBound) / Double(s.ton.count)
                    let z = Saetze.stelle(s.stueck, anteil: anteil)
                    if z != self.gemeldet { self.gemeldet = z; self.huelle.melde("stimme.stelle", ["id": .text(s.id), "zeichen": .zahl(Double(z))]) }
                    guard anteil >= 1 else { break }
                    self.spuren.removeFirst()
                    if s.letztes { self.begonnen.remove(s.id); self.huelle.melde("stimme.ende", ["id": .text(s.id)]) }
                }
                let l = self.haelt ? 0 : self.band.pegel
                if l > 0.01 || !stille { self.huelle.melde("stimme.pegel", ["wert": .zahl(Double((l * 100).rounded() / 100))]); stille = l <= 0.01 }
                if self.spuren.isEmpty, self.bereit.isEmpty, self.offen.isEmpty, !self.rechnet { self.takt = nil; self.spricht = false; return }
                try? await Task.sleep(for: .milliseconds(50))
            }
        }
    }
}

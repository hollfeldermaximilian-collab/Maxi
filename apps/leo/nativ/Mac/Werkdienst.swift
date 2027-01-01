import AppKit
import LeoGeraet
import LeoKern

/// Arbeiten am Rechner mit Dateien und Befehlen, in einem eigenen Vorgang neben dem Gespräch. Was er darf, steht in `Werkregel`, was er tat, in `Werkraum`.
/// Ohne installiertes Claude Code führt die Seite die Schleife selbst und nutzt nur die Handgriffe über `werk.tu`; Befehle gibt es dann keine.
@MainActor
final class Werkdienst {
    private let raum: Werkraum
    private var lauf: (id: String, vorgang: Werkvorgang)?
    private var buch = ""
    private var gefunden: (pfad: String, schalter: Set<String>, um: Date)?
    private unowned let huelle: Huelle

    init(_ h: Huelle, _ ordner: URL) {
        huelle = h
        raum = Werkraum(ablage: ordner.appending(path: "werk", directoryHint: .isDirectory), heim: NSHomeDirectory()) { p in
            var ort: NSURL?
            try FileManager.default.trashItem(at: URL(filePath: p), resultingItemURL: &ort)
            return (ort as URL?)?.path(percentEncoded: false)
        }
        raum.raeumeAuf()
        h.biete("werk.stand") { [self] _ in
            let p = await programm()
            var w: [String: Wert] = ["claude": .ja(p != nil), "laeuft": .ja(lauf != nil)]
            if let z = raum.zurueckbar { w["zurueck"] = .objekt(["auftrag": .text(z.auftrag), "zahl": .zahl(Double(z.zahl)), "zeit": .zahl(z.zeit.timeIntervalSince1970 * 1000)]) }
            return .objekt(w)
        }
        h.biete("werk.beginne") { [self] a in
            let id = try a.pflicht("id", "die Kennung"), t = try a.pflicht("auftrag", "der Auftrag"), r = try a.pflicht("regeln", "die Anweisung")
            guard let p = await programm() else { throw LeoFehler.nichtDa("Claude Code ist auf diesem Mac nicht eingerichtet.") }
            lauf?.vorgang.halt()
            raum.beginne(id, t)
            buch = id
            try beginne(id, .init(text: t, regeln: r, lage: lage(a)), (p.pfad, p.schalter), 0)
            return [:]
        }
        h.biete("werk.antwort") { [self] a in lauf?.vorgang.antworte(try a.pflicht("frage", "welche Frage"), ja: a["ja"].alsJa == true, text: a["text"].alsText ?? ""); return [:] }
        h.biete("werk.dazu") { [self] a in
            guard let l = lauf else { return ["angekommen": false] }
            l.vorgang.dazu(try a.pflicht("text", "was dazukommt"))
            return ["angekommen": true]
        }
        // Was gerade läuft, läuft zu Ende. Danach wartet alles, bis es weitergeht.
        h.biete("werk.pause") { [self] a in lauf?.vorgang.pause(a["an"].alsJa ?? true); return ["laeuft": .ja(lauf != nil)] }
        h.biete("werk.halt") { [self] _ in lauf?.vorgang.halt(); lauf = nil; return [:] }
        h.biete("werk.tu") { [self] a in
            let id = try a.pflicht("id", "die Kennung"), n = try a.pflicht("name", "welcher Handgriff"), l = lage(a), e = a["eingabe"], r = raum
            if buch != id { r.beginne(id, a.feld("auftrag") ?? ""); buch = id }
            let w = try await Self.abseits { try r.tu(n, e, l) }
            return ["antwort": .text(w.antwort), "satz": .text(w.satz)]
        }
        h.biete("werk.zurueck") { [self] _ in
            guard lauf == nil else { throw LeoFehler.fehler("Ich arbeite noch daran.") }
            let r = raum, z = try await Self.abseits { try r.nimmZurueck() }
            return ["getan": .liste(z.getan.map(Wert.text)), "geblieben": .liste(z.geblieben.map(Wert.text))]
        }
    }

    private func lage(_ a: Wert) -> Werkregel.Lage { .init(heim: NSHomeDirectory(), streng: a["streng"].alsJa == true, netz: a["netz"].alsJa == true) }

    private func beginne(_ id: String, _ a: Werkvorgang.Auftrag, _ p: (String, Set<String>), _ modell: Int) throws {
        let h = huelle
        let v = Werkvorgang(programm: p, umgebung: Werkzeugsuche.umgebung(), auftrag: a, raum: raum, modell: modell) { [weak self] e in
            func sag(_ art: String, _ w: [String: Wert]) { h.meldeSpaeter("werk.neu", .objekt(w.merging(["id": .text(id), "art": .text(art)]) { $1 })) }
            switch e {
            case .schritt(let t): sag("schritt", ["text": .text(t)])
            case .sagt(let t): sag("sagt", ["text": .text(t)])
            case .frage(let f, let was, let art): sag("frage", ["frage": .text(f), "was": .text(was), "worum": .text(art)])
            case .werkzeug(let f, let n, let w): sag("werkzeug", ["frage": .text(f), "name": .text(n), "eingabe": w])
            case .ende(let t, let f):
                Task { @MainActor in
                    guard let self, self.lauf?.id == id else { return }
                    self.lauf = nil
                    // Nicht jedes Konto hat jedes Modell. Dann das nächste, von vorn: Getan ist da noch nichts.
                    if f?.code == "modell", modell + 1 < Werkvorgang.modelle, (try? self.beginne(id, a, p, modell + 1)) != nil { return }
                    let neu: [Wert] = self.raum.geaendert.map { s in .objekt(["art": .text(s.art), "pfad": .text(s.pfad)]) }
                    h.melde("werk.neu", .objekt(["id": .text(id), "art": .text("ende"), "text": .text(t), "fehler": f?.wert ?? .nichts, "geaendert": .liste(neu)]))
                }
            }
        }
        lauf = (id, v)
        do { try v.beginne() } catch { lauf = nil; throw error }
    }
    /// Wo Claude Code liegt und was es versteht. Nachgesehen wird höchstens alle zehn Minuten.
    private func programm() async -> (pfad: String, schalter: Set<String>)? {
        if let g = gefunden, -g.um.timeIntervalSinceNow < 600, FileManager.default.isExecutableFile(atPath: g.pfad) { return (g.pfad, g.schalter) }
        guard let p = await Task.detached(operation: { Werkzeugsuche.finde() }).value, let t = try? await Programm.lauf(p, ["--help"], frist: 20) else { return nil }
        let s = Werkzeugsuche.schalter(t)
        guard Werkvorgang.reicht(s) else { return nil }
        gefunden = (p, s, Date())
        return (p, s)
    }
    private static func abseits<T: Sendable>(_ f: @escaping @Sendable () throws -> T) async throws -> T { try await Task.detached(priority: .userInitiated, operation: f).value }
}

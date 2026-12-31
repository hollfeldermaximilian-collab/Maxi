import AppKit
import LeoGeraet
import LeoKern

/// Sichert Spielstände und holt sie zurück: `spielstand.finde`, `.sichern`, `.liste`, `.zurueck`, `.zeigen`. Die Seite nennt nur ein Spiel aus der Liste und eine Sicherung, nie einen Ort.
/// Kopien liegen in den Dokumenten. Vor dem Zurückholen wird der jetzige Stand immer selbst gesichert.
@MainActor
final class Spielstanddienst {
    private let spiele: Spieldienst
    /// Immer nur eine Arbeit an Spielständen, die nächste wartet.
    private var letzte: Task<Void, Never>?

    init(_ h: Huelle, _ spiele: Spieldienst) {
        self.spiele = spiele
        h.biete("spielstand.finde") { [self] a in
            try await mit(a) { s in
                let o = Self.suche(s), u = Spielstand.miss(o)
                let zuletzt: Wert = u.zuletzt.map { .zahl(Self.ms($0)) } ?? .nichts
                return ["name": .text(s.name), "orte": .liste(Set(o.map(\.wo)).sorted().map { .text($0) }), "zahl": .zahl(Double(u.zahl)), "groesse": .zahl(u.groesse), "zuletzt": zuletzt, "wolke": .ja(Self.wolke(o))]
            }
        }
        h.biete("spielstand.sichern") { [self] a in
            let selbst = a["selbst"].alsJa == true
            return try await mit(a) { s in
                let o = Self.suche(s)
                if selbst, let alt = Spielstand.liste(Self.ziel, s.name).first, Spielstand.gleich(alt, Spielstand.miss(o)) { return ["name": .text(s.name), "gleich": true, "stand": .text(alt.kennung)] }
                let k = try Spielstand.sichere(Self.ziel, s.name, o, Date(), von: selbst ? "selbst" : "nutzer")
                if selbst { Spielstand.raeume(Self.ziel, s.name) }
                return Self.wert(k)
            }
        }
        h.biete("spielstand.liste") { [self] a in
            try await mit(a) { s in ["name": .text(s.name), "staende": .liste(Spielstand.liste(Self.ziel, s.name).map(Self.wert))] }
        }
        h.biete("spielstand.zurueck") { [self] a in
            let stand = try a.pflicht("stand", "welche Sicherung"), s = try await spiele.genannt(a)
            guard !Spieldienst.laeuft(s) else { throw LeoFehler.fehler("\(s.name) läuft noch. Beende es erst, sonst überschreibt es den Stand gleich wieder.") }
            return try await mit(a) { s in
                guard let k = Spielstand.liste(Self.ziel, s.name).first(where: { $0.kennung == stand }) else { throw LeoFehler.nichtDa("Diese Sicherung gibt es nicht mehr.") }
                let o = Self.suche(s)
                // Der jetzige Stand kann der bessere sein. Erst wenn er gesichert ist, wird getauscht.
                let vorher = Spielstand.miss(o).zahl > 0 ? try Spielstand.sichere(Self.ziel, s.name, o, Date(), von: "vorher") : nil
                let n = try Spielstand.holZurueck(k) { p in o.contains { $0.pfad == p } || Self.bekannt(p, s) }
                return ["name": .text(s.name), "zahl": .zahl(Double(n)), "stand": .text(k.kennung), "vorher": vorher.map { .text($0.kennung) } ?? .nichts, "wolke": .ja(Self.wolke(k.orte))]
            }
        }
        h.biete("spielstand.zeigen") { _ in
            guard FileManager.default.fileExists(atPath: Self.ziel) else { throw LeoFehler.nichtDa("Gesichert ist noch nichts.") }
            NSWorkspace.shared.open(URL(fileURLWithPath: Self.ziel))
            return [:]
        }
    }

    private func mit(_ a: Wert, _ f: @escaping @Sendable (Spiel) throws -> Wert) async throws -> Wert {
        let s = try await spiele.genannt(a), davor = letzte
        let arbeit = Task { () async throws -> Wert in
            await davor?.value
            return try await Abseits.tu { try f(s) }
        }
        letzte = Task { _ = try? await arbeit.value }
        return try await arbeit.value
    }

    nonisolated private static let heim = NSHomeDirectory()
    nonisolated private static let ziel = heim + "/Documents/" + Spielstand.haus
    nonisolated private static let steam = heim + "/Library/Application Support/Steam"
    nonisolated private static let wurzeln = [Spielstand.Ort(heim + "/Documents/My Games", "Dokumente"), Spielstand.Ort(heim + "/Documents", "Dokumente", rein: false), Spielstand.Ort(heim + "/Library/Application Support", "Programmdaten", rein: false)]
    nonisolated private static func ms(_ d: Date) -> Double { (d.timeIntervalSince1970 * 1000).rounded() }
    nonisolated private static func wert(_ k: Spielstand.Kopie) -> Wert { ["name": .text(k.spiel), "stand": .text(k.kennung), "zeit": .zahl(ms(k.zeit)), "zahl": .zahl(Double(k.zahl)), "groesse": .zahl(k.groesse), "von": .text(k.von)] }
    nonisolated private static func wolke(_ o: [Spielstand.Ort]) -> Bool { o.contains { $0.wo == "Steam" } }
    nonisolated private static func steamNr(_ s: Spiel) -> String? { s.id.hasPrefix("steam:") ? String(s.id.dropFirst(6)) : nil }
    /// Ein Programm unter macOS ist selbst ein Ordner. Darin liegt nie ein Stand, daneben bei Steam manchmal schon.
    nonisolated private static func suche(_ s: Spiel) -> [Spielstand.Ort] { Spielstand.suche(s.name, steamNr: steamNr(s), wurzeln: wurzeln, steam: steam, spielordner: s.ordner.hasSuffix(".app") ? "" : s.ordner) }
    /// Ist der Stand gelöscht, findet ihn die Suche nicht mehr. Dann genügt, dass der Ort in einem Ordner für Spielstände und unter dem Namen dieses Spiels lag.
    nonisolated private static func bekannt(_ pfad: String, _ s: Spiel) -> Bool {
        let namen = Spielstand.namen(s.name)
        if s.ordner.count > 3, !s.ordner.hasSuffix(".app"), Spielfund.drin(s.ordner, pfad) { return true }
        if let nr = steamNr(s), Spielfund.drin(steam + "/userdata", pfad), pfad.hasSuffix("/\(nr)/remote") { return true }
        return wurzeln.contains { w in Spielfund.drin(w.pfad, pfad) && pfad.dropFirst(w.pfad.count).split(separator: "/").contains { t in namen.contains(Spielstand.eng(String(t))) } }
    }
}

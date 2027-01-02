import AppKit
import LeoGeraet
import LeoKern

/// Programmieren in einem Ordner, den der Nutzer selbst im Fenster des Systems wählt. Die Seite kann keinen Pfad nennen, nur Dateien darin.
/// Geschrieben wird allein, was als Vorschau vorlag; geprüft allein mit dem, was das Projekt selbst dafür vorsieht.
@MainActor
final class Projektdienst {
    private var werk: Projektwerk?
    private var vorschlaege: [String: (v: Projekt.Vorschlag, zeit: Date)] = [:]
    private var lauf: Prueflauf?
    private let ablage: URL

    init(_ h: Huelle, _ ordner: URL) {
        ablage = ordner.appending(path: "projekt.json")
        h.biete("projekt.waehlen") { [self] _ in
            let t = NSOpenPanel()
            t.canChooseDirectories = true
            t.canChooseFiles = false
            t.message = "Welches Projekt? Ich arbeite nur in diesem Ordner."
            t.prompt = "Öffnen"
            NSApp.activate()
            guard await t.begin() == .OK, let u = t.url else { throw LeoFehler.abgebrochen }
            let w = try Projektwerk(ordner: u, ablage: ablage, git: Self.git)
            lauf?.halt()
            (werk, vorschlaege) = (w, [:])
            Merker.setze("projekt", w.ordner.path)
            return try await Self.abseits { w.uebersicht() }
        }
        h.biete("projekt.stand") { [self] _ in
            let w = try offenes()
            return try await Self.abseits { w.uebersicht() }
        }
        h.biete("projekt.zu") { [self] _ in
            lauf?.halt()
            (werk, vorschlaege) = (nil, [:])
            Merker.setze("projekt", nil)
            return [:]
        }
        h.biete("projekt.lies") { [self] a in
            let w = try offenes(), d = try a.pflicht("datei", "welche Datei"), von = a["von"].alsGanz ?? 1, bis = a["bis"].alsGanz ?? 0
            return try await Self.abseits { try w.lies(d, von: von, bis: bis) }
        }
        h.biete("projekt.suche") { [self] a in
            let w = try offenes(), t = try a.pflicht("text", "wonach ich suchen soll")
            return try await Self.abseits { try w.suche(t) }
        }
        h.biete("projekt.vorschlag") { [self] a in
            let w = try offenes(), l = a["aenderungen"].elemente.map { Projekt.Aenderung($0["datei"].alsText ?? "", alt: $0["alt"].alsText ?? "", neu: $0["neu"].alsText ?? "") }
            let (v, eigene) = try await Self.abseits { (try w.schlageVor(l), w.offen() ?? []) }
            let id = UUID().uuidString
            vorschlaege = vorschlaege.filter { $0.value.zeit.timeIntervalSinceNow > -1800 }
            vorschlaege[id] = (v, Date())
            let stellen: [Wert] = v.stellen.map { s in
                let weg: [Wert] = s.weg.prefix(400).map { .text($0) }, dazu: [Wert] = s.dazu.prefix(400).map { .text($0) }
                return ["datei": .text(s.datei), "zeile": .zahl(Double(s.zeile)), "weg": .liste(weg), "dazu": .liste(dazu), "neu": .ja(s.angelegt)]
            }
            let auch: [Wert] = v.dateien.filter { eigene.contains($0) }.map { .text($0) }
            return ["id": .text(id), "stellen": .liste(stellen), "eigene": .liste(auch)]
        }
        h.biete("projekt.schreibe") { [self] a in
            let w = try offenes(), id = try a.pflicht("id", "die Vorschau")
            guard let v = vorschlaege.removeValue(forKey: id), v.zeit.timeIntervalSinceNow > -1800 else { throw LeoFehler.nichtDa("Diese Vorschau gilt nicht mehr. Bitte noch einmal ansehen.") }
            try await Self.abseits { try w.schreibe(v.v) }
            return ["dateien": .liste(v.v.dateien.map { .text($0) })]
        }
        h.biete("projekt.zurueck") { [self] _ in
            let w = try offenes(), r = try await Self.abseits { try w.nimmZurueck() }
            return ["zurueck": .liste(r.zurueck.map { .text($0) }), "geblieben": .liste(r.geblieben.map { .text($0) })]
        }
        h.biete("projekt.pruefe") { [self] a in
            let w = try offenes(), b = try a.pflicht("befehl", "welche Prüfung")
            // Nur Befehle aus der eigenen Liste, nie freier Text.
            guard let p = w.pruefungen().first(where: { $0.befehl.joined(separator: " ") == b }) else { throw LeoFehler.nichtErlaubt("Diese Prüfung sieht das Projekt nicht vor.") }
            guard lauf == nil else { throw LeoFehler.fehler("Es läuft schon eine Prüfung.") }
            let l = Prueflauf(), beginn = Date()
            lauf = l
            defer { lauf = nil }
            let e = try await Self.abseits { try l.laufe(p.befehl, in: w.ordner) }
            return ["code": .zahl(Double(e.code)), "aus": .text(String(e.aus.suffix(24_000))), "sekunden": .zahl((-beginn.timeIntervalSinceNow).rounded())]
        }
        h.biete("projekt.halt") { [self] _ in
            let lief = lauf != nil
            lauf?.halt()
            return ["lief": .ja(lief)]
        }
    }

    /// Das offene Projekt, nach einem Neustart das zuletzt gewählte.
    private func offenes() throws -> Projektwerk {
        if let werk { return werk }
        guard let p = Merker.text("projekt") else { throw LeoFehler.nichtDa("Es ist noch kein Projekt offen.") }
        let w = try Projektwerk(ordner: URL(fileURLWithPath: p, isDirectory: true), ablage: ablage, git: Self.git)
        werk = w
        return w
    }

    /// `/usr/bin/git` ist auf einem frischen Mac nur ein Platzhalter und öffnete ein Fenster zum Nachladen. Deshalb nur, wo wirklich eines liegt.
    private static var git: String? {
        let l = ["/Library/Developer/CommandLineTools/usr/bin/git", "/Applications/Xcode.app/Contents/Developer/usr/bin/git", "/opt/homebrew/bin/git", "/usr/local/bin/git"]
        return l.first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    private static func abseits<T: Sendable>(_ f: @escaping @Sendable () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { fort in
            DispatchQueue.global(qos: .userInitiated).async { fort.resume(with: Result { try f() }) }
        }
    }
}

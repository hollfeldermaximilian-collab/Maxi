import AppIntents
import IonGeraet
import IonKern
import UIKit

/// Spricht den Tagesbericht, auch wenn Ion nicht offen ist. Einmal als Automation angelegt („Wecker gestoppt“, sofort ausführen), kommt er jeden Morgen von selbst.
/// Von sich aus darf auf dem iPhone keine App beim Entsperren losreden; dieser Weg ist der, den iOS dafür vorsieht.
struct TagesberichtAktion: AudioPlaybackIntent {
    static let title: LocalizedStringResource = "Tagesbericht"
    static let description = IntentDescription("Ion begrüßt Sie und nennt Wetter, Termine und Fälliges. Höchstens einmal am Tag, gut für eine Automation am Morgen.")
    static let supportedModes: IntentModes = .background

    @MainActor func perform() async throws -> some IntentResult {
        await Tagesbericht.sprich()
        return .result()
    }
}

@MainActor
enum Tagesbericht {
    private static let kennung = "morgen"

    /// Höchstens einmal am Tag und über beide Geräte zusammen.
    static func sprich() async {
        let ion = Leitung.eine.ion, tag = Tagwaechter.tag()
        guard !ion.tag.erledigt(tag), aus(ion) == false else { return }
        // Ist Ion offen, macht es die Seite selbst, samt Bild.
        if UIApplication.shared.applicationState == .active { return ion.tag.angegangen() }
        ion.tag.erledige(tag)
        let t = await text(ion), id = "tagesbericht-\(tag)"
        try? ion.ablage.ablage.setze("mitteilungen", id, ["text": .text(t), "quelle": "Tagesbericht", "rang": 2, "neu": false, "fach": "", "zeit": .zahl(Zeit.ms())])
        ion.ablage.ablage.sichere()
        guard await ion.tag.grund() == nil else { return zeige(ion, t) }
        await withCheckedContinuation { (f: CheckedContinuation<Void, Never>) in
            var fertig = false, nummer = 0
            func ende() { guard !fertig else { return }; fertig = true; ion.huelle.hoereNicht(nummer); f.resume() }
            nummer = ion.huelle.hoere { n, d in if n == "stimme.ende", d["id"].alsText == id { ende() } }
            Task { @MainActor in
                do { _ = try await ion.huelle.tu("stimme.sprich", ["id": .text(id), "text": .text(t)]) } catch { zeige(ion, t); ende() }
                try? await Task.sleep(for: .seconds(90))
                ende()
            }
        }
    }

    private static func text(_ ion: Ion) async -> String {
        let k = Calendar.current, heute = k.startOfDay(for: Date()), morgen = k.date(byAdding: .day, value: 1, to: heute) ?? heute
        let einst = ion.ablage.ablage.lies("einst").first { $0["id"].alsText == "haupt" } ?? .nichts
        async let w = hoechstens(7) { try await ion.huelle.tu("wetter.lesen", einst.feld("ort").map { ["ort": .text($0)] } ?? [:]) }
        async let t = hoechstens(4) { try await ion.huelle.tu("kalender.lesen", ["von": .text(Zeit.text(heute)), "bis": .text(Zeit.text(morgen))]) }
        let (wetter, termine) = await (w, t)
        return Bericht.text(wetter: wetter ?? .nichts, termine: termine?.elemente) { ion.ablage.ablage.lies($0) }
    }
    private static func hoechstens(_ s: Double, _ f: @escaping @MainActor () async throws -> Wert) async -> Wert? {
        await withTaskGroup(of: Wert?.self) { g in
            g.addTask { try? await f() }
            g.addTask { try? await Task.sleep(for: .seconds(s)); return nil }
            defer { g.cancelAll() }
            return await g.next() ?? nil
        }
    }
    /// Passt Reden gerade nicht, steht der Bericht nur da.
    private static func zeige(_ ion: Ion, _ t: String) { Task { try? await ion.mitteiler.plane("tagesbericht", "Tagesbericht", t, nil) } }

    /// Der Nutzer hat den Bericht abgestellt.
    private static func aus(_ ion: Ion) -> Bool { ion.ablage.ablage.lies("einst").first { $0["id"].alsText == "haupt" }?["tagesbericht"].alsText == "aus" }

    /// Für alle ohne Automation: eine Mitteilung am nächsten Morgen. Ein Tippen öffnet Ion, und dann kommt der Bericht. Entfällt, sobald er da war.
    static func planeMorgen(_ ion: Ion) async {
        ion.mitteiler.loesche([kennung])
        let k = Calendar.current, jetzt = Date()
        guard !aus(ion), var d = k.date(bySettingHour: 7, minute: 0, second: 0, of: jetzt) else { return }
        if d <= jetzt || ion.tag.erledigt(Tagwaechter.tag(d)) { d = k.date(byAdding: .day, value: 1, to: d) ?? d }
        try? await ion.mitteiler.plane(kennung, "Guten Morgen", "Ihr Tagesbericht ist bereit.", d)
    }
}

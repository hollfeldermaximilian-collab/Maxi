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
        let ende = Merkmal(), nummer = ion.huelle.hoere { n, d in if n == "stimme.ende", d["id"].alsText == id { ende.da = true } }
        do { _ = try await ion.huelle.tu("stimme.sprich", ["id": .text(id), "text": .text(t)]) } catch { zeige(ion, t); ende.da = true }
        for _ in 0..<900 where !ende.da { try? await Task.sleep(for: .milliseconds(100)) }
        ion.huelle.hoereNicht(nummer)
    }

    private static func text(_ ion: Ion) async -> String {
        let k = Calendar.current, heute = k.startOfDay(for: Date()), morgen = k.date(byAdding: .day, value: 1, to: heute) ?? heute
        let einst = ion.ablage.ablage.lies("einst").first { $0["id"].alsText == "haupt" } ?? .nichts
        async let w = wetter(ion, einst)
        async let t = hoechstens(4) { try await ion.huelle.tu("kalender.lesen", ["von": .text(Zeit.text(heute)), "bis": .text(Zeit.text(morgen))]) }
        let (wetter, termine) = await (w, t)
        return Bericht.text(wetter: wetter ?? .nichts, termine: termine?.elemente) { ion.ablage.ablage.lies($0) }
    }
    /// Wo der Nutzer gerade ist: erst das Gerät, dann der gesagte Aufenthaltsort (höchstens drei Tage alt oder bis zum genannten Tag), dann der Wohnort. Wie `hierOrt` in 08-ort.js.
    private static func wetter(_ ion: Ion, _ einst: Wert) async -> Wert? {
        if let w = await hoechstens(7, { try await ion.huelle.tu("wetter.lesen", [:]) }) { return w }
        let h = einst["hier"], jetzt = Zeit.ms(), bis = h["bis"].alsZahl ?? 0
        let gilt = bis > 0 ? jetzt < bis : jetzt - (h["zeit"].alsZahl ?? 0) < 3 * 86_400_000
        let wohnt = einst.feld("ort")
        guard let ort = gilt || wohnt == nil ? h.feld("ort") ?? wohnt : wohnt else { return nil }
        return await hoechstens(7) { try await ion.huelle.tu("wetter.lesen", ["ort": .text(ort)]) }
    }
    private final class Merkmal { var da = false, wert: Wert? }
    private static func hoechstens(_ s: Double, _ f: @escaping @MainActor () async throws -> Wert) async -> Wert? {
        // Keine Gruppe: Die wartete am Ende doch auf den, der trödelt.
        let da = Merkmal()
        Task { da.wert = try? await f(); da.da = true }
        for _ in 0..<Int(s * 20) where !da.da { try? await Task.sleep(for: .milliseconds(50)) }
        return da.wert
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

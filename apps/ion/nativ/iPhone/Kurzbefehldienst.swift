import IonGeraet
import IonKern
import UIKit

/// Startet Kurzbefehle und wartet auf ihre Rückkehr. Über den Kurzbefehl „Ion“ ruft das iPhone auf Befehl wirklich an und verschickt Nachrichten;
/// einer App allein erlaubt iOS das nicht. Der Nutzer fügt ihn einmal selbst hinzu.
@MainActor
final class Kurzbefehldienst {
    static let name = "Ion"
    typealias Rueckkehr = (lauf: String, ende: String, ergebnis: String)
    private var wartet: [String: CheckedContinuation<Rueckkehr?, Never>] = [:]
    private var probeSteht = false

    init(_ h: Huelle) {
        h.biete("kurzbefehl.starten") { [self] a in
            let r = try await starte(try a.pflicht("name", "der Name"), a["eingabe"].alsText)
            return .aus(["stand": "fertig", "ausgabe": r.isEmpty ? nil : .text(r)])
        }
        h.biete("kurzbefehl.einrichten") { [self] _ in
            if bereit { return ["stand": "bereit"] }
            try await bieteAn()
            return ["stand": "tippen"]
        }
    }

    /// Der Kurzbefehl „Ion“ hat schon einmal geantwortet.
    var bereit: Bool { Merker.ja("kurzbefehl") }

    /// Führt einen Kurzbefehl aus und liefert seine Ausgabe.
    func starte(_ name: String, _ eingabe: String?) async throws -> String {
        guard UIApplication.shared.applicationState == .active else { throw IonFehler.nichtErlaubt("Dafür muss Ion geöffnet sein.") }
        let lauf = UUID().uuidString
        guard await UIApplication.shared.open(Adressen.kurzbefehl(name, eingabe: eingabe, schema: "ion", kennung: lauf)) else { throw IonFehler.nichtDa("Die App Kurzbefehle fehlt auf diesem iPhone.") }
        let r = await withCheckedContinuation { f in wartet[lauf] = f }
        switch r?.ende {
        case "fertig": return r?.ergebnis ?? ""
        case "abbruch": throw IonFehler.abgebrochen
        case "fehler": throw IonFehler.nichtDa("Der Kurzbefehl „\(name)“ ist nicht da oder hat abgebrochen.")
        default: throw IonFehler.fehler("Der Kurzbefehl „\(name)“ hat sich nicht zurückgemeldet.")
        }
    }

    /// Der Auftrag für den Kurzbefehl „Ion“ als JSON.
    func auftrag(_ art: String, nummer: String = "", text: String = "") async throws -> String {
        do {
            let r = try await starte(Self.name, Wert.objekt(["art": .text(art), "nummer": .text(nummer), "text": .text(text)]).json())
            return r.trimmingCharacters(in: .whitespacesAndNewlines)
        } catch let f as IonFehler where f.code == "nicht_da" {
            // Gelöscht oder umbenannt: Beim nächsten Mal geht es wieder über den Fingertipp.
            Merker.setze("kurzbefehl", false)
            throw f
        }
    }

    func kamZurueck(_ r: Rueckkehr) { wartet.removeValue(forKey: r.lauf)?.resume(returning: r) }

    /// Ion ist wieder vorn. Kommt in den nächsten Sekunden keine Rückmeldung, wartet niemand länger darauf.
    func wiederDa() {
        let offen = Array(wartet.keys)
        if !offen.isEmpty {
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(3))
                for k in offen { wartet.removeValue(forKey: k)?.resume(returning: nil) }
            }
        } else if probeSteht {
            probeSteht = false
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(1))
                if (try? await auftrag("probe")) == "bereit" { Merker.setze("kurzbefehl", true) }
            }
        }
    }

    // MARK: Hinzufügen

    /// Die unterschriebene Datei liegt der App bei, wenn beim Bauen eine erzeugt wurde.
    private static var datei: URL? { Bundle.main.url(forResource: "Ion", withExtension: "shortcut") }

    private func bieteAn() async throws {
        guard let d = Self.datei else { throw IonFehler.nichtDa("Dieser Fassung liegt der Kurzbefehl nicht bei.") }
        guard let oben = Oben.ansicht() else { throw IonFehler.nichtErlaubt("Dafür muss Ion geöffnet sein.") }
        let v = UIActivityViewController(activityItems: [d], applicationActivities: nil)
        v.popoverPresentationController?.sourceView = oben.view
        v.completionWithItemsHandler = { [weak self] _, fertig, _, _ in if fertig { MainActor.assumeIsolated { self?.probeSteht = true } } }
        oben.present(v, animated: true)
    }
}

@MainActor
enum Oben {
    /// Die oberste Ansicht, auf der sich etwas zeigen lässt.
    static func ansicht() -> UIViewController? {
        let s = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive }
        var v = s?.keyWindow?.rootViewController
        while let n = v?.presentedViewController, !n.isBeingDismissed { v = n }
        return v
    }
}

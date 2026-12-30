import Foundation
import IonKern

/// Alles, was Ion auf diesem Gerät kann, in der richtigen Reihenfolge zusammengesetzt.
/// Eigene Dienste einer App melden sich an `huelle` an, bevor sie `oeffneSeite()` ruft: Danach steht fest, was `kann` nennt.
@MainActor
public final class Ion {
    public let huelle: Huelle, freigaben: Freigaben, ablage: Ablagedienst
    public let kalender: Kalenderdienst, kontakte: Kontaktdienst, mitteiler: Mitteiler, wetter: Wetterdienst, system: Systemdienst
    public let stimme: Stimme, ohr: Ohr, verstand: Verstanddienst, verbund: Verbunddienst, tag: Tagdienst
    let werk = Tonwerk()
    public private(set) var seite: Seite?
    private var plant: Task<Void, Never>?
    #if os(macOS)
    /// Hält das System davon ab, Ion ohne sichtbares Fenster einzuschläfern. Der Mac selbst darf schlafen.
    private let wach = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Ion hört auf seinen Namen und hält Uhren ein")
    #endif

    /// - Parameters:
    ///   - art: `mac` oder `iphone`
    ///   - ordner: wo Ion seine Listen ablegt
    public init(art: String, ordner: URL = Dateien.eigene) {
        let h = Huelle(art: art), teile = Bundle.main.resourceURL ?? Bundle.main.bundleURL
        huelle = h
        freigaben = Freigaben(h)
        ablage = Ablagedienst(h, ordner: ordner.appending(path: "Ablage", directoryHint: .isDirectory))
        kalender = Kalenderdienst(h)
        kontakte = Kontaktdienst(h)
        mitteiler = Mitteiler(h)
        wetter = Wetterdienst(h)
        system = Systemdienst(h)
        let modell = teile.appending(path: "Stimme", directoryHint: .isDirectory)
        stimme = Stimme(h, werk, modell: FileManager.default.fileExists(atPath: modell.appending(path: "stimme.json").path(percentEncoded: false)) ? modell : nil)
        ohr = Ohr(h, werk, stimme, wache: Rufkern(teile.appending(path: "ruf.bin")))
        #if os(macOS)
        verstand = Verstanddienst(h, ordner: ordner)
        #else
        let mac = Macquelle()
        verstand = Verstanddienst(h, ordner: ordner, weitere: [mac, Geraetemodell()])
        #endif
        verbund = Verbunddienst(h, ablage)
        tag = Tagdienst(h, ablage.ablage, kalender)
        #if os(macOS)
        verbund.vermittle(verstand)
        h.hoere { [verbund, verstand] name, _ in if name == "verstand.neu" { verbund.meldeVerstand(verstand) } }
        #else
        verbund.nutze(mac, verstand)
        #endif

        let (ohr, kalender, kontakte, mitteiler, wetter) = (self.ohr, self.kalender, self.kontakte, self.mitteiler, self.wetter)
        freigaben.nimm("mikrofon", stand: { ohr.freigabe }, frage: { await ohr.frage(); ohr.richte(); return ohr.freigabe })
        freigaben.nimm("mitteilungen", stand: { await mitteiler.stand() }, frage: { await mitteiler.frage() })
        freigaben.nimm("kalender", stand: { Kalenderdienst.stand() }, frage: { await kalender.frage() })
        freigaben.nimm("kontakte", stand: { Kontaktdienst.stand() }, frage: { await kontakte.frage() })
        freigaben.nimm("standort", stand: { wetter.stand() }, frage: { await wetter.frage() })

        // Verdeckte Seiten bekommen vom Browserkern kaum noch Zeit für ihre Uhren. Diese hier geht genau.
        h.biete("takt.warte") { a in
            try await Task.sleep(for: .milliseconds(Int(min(60_000, max(0, a["ms"].alsZahl ?? 0)))))
            return [:]
        }
        ablage.beiAenderung.append { [weak self] liste, _ in if ["erinnerungen", "fristen"].contains(liste) { self?.planeBald() } }
    }

    /// Erzeugt die Oberfläche. Was danach noch angeboten wird, erfährt sie nicht mehr.
    @discardableResult
    public func oeffneSeite(zusatz: String = "") -> Seite {
        let ordner = (Bundle.main.resourceURL ?? Bundle.main.bundleURL).appending(path: "Seite", directoryHint: .isDirectory)
        Auftaktlied.melde(huelle, seite: ordner)
        Papier.melde(huelle)
        let s = Seite(huelle, ordner: ordner, zusatz: zusatz)
        seite = s
        s.lade()
        return s
    }
    /// Beginnt mit allem, was von selbst läuft: zuhören, das gekoppelte Gerät finden, Fristen im Blick behalten.
    public func starte() {
        ohr.richte()
        verbund.starte()
        planeBald()
    }
    /// Vor dem Beenden: Nichts Geschriebenes geht verloren, kein Hilfsprogramm bleibt übrig.
    public func beende() {
        ablage.ablage.sichere()
        verstand.schliesse()
    }

    /// Stellt die Mitteilungen des Systems auf den Stand der Listen, damit sie auch ohne Ion kommen.
    private func planeBald() {
        plant?.cancel()
        plant = Task { [mitteiler, ablage] in
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { await mitteiler.planeAus(ablage.ablage) }
        }
    }
}

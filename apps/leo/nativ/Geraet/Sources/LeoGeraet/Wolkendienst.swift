import AppKit
import CommonCrypto
import CryptoKit
import LeoKern

/// Das gemeinsame Gedächtnis von Mac und PC (`Wolke` im Kern). Den Ordner wählt der Nutzer im Fenster des Systems, die Seite kann keinen Pfad nennen.
/// Das Kennwort liegt nur im Schlüsselbund und erscheint nur in Fenstern des Systems: nie in der Seite, nie im Chat, nie im Ordner.
@MainActor
public final class Wolkendienst {
    private let h: Huelle, ablage: Ablage
    private var wolke: Wolke?, lauf: Wolke.Lauf?, fehler = "", zuletzt: Double = 0
    private var gleicht = false, nochmal = false, uhr: Task<Void, Never>?, bald: Task<Void, Never>?, laden: Task<Void, Never>?
    private var geschrieben = Date.distantPast

    init(_ h: Huelle, _ dienst: Ablagedienst) {
        (self.h, ablage) = (h, dienst.ablage)
        h.biete("wolke.stand") { [self] _ in stand() }
        h.biete("wolke.waehlen") { [self] _ in try await waehle(); return stand() }
        h.biete("wolke.jetzt") { [self] _ in
            guard wolke != nil else { throw LeoFehler.nichtDa("Es ist noch kein gemeinsamer Ordner gewählt.") }
            await gleiche()
            return stand()
        }
        h.biete("wolke.kennwort") { [self] _ in
            guard let k = Schluesselbund.text("wolke") else { throw LeoFehler.nichtDa("Es ist noch kein gemeinsamer Ordner gewählt.") }
            zeige(k, neu: false)
            return stand()
        }
        h.biete("wolke.aus") { [self] a in try aus(loeschen: a["loeschen"].alsJa == true); return stand() }
        dienst.beiAenderung.append { [weak self] liste, fremd in if !fremd, !Ablage.nurHier.contains(liste) { self?.gleicheBald() } }
    }

    /// Nach dem Start: an der Stelle weiter, an der es zuletzt aufgehört hat.
    func starte() {
        guard let pfad = Merker.text("wolke.ordner"), let wort = Schluesselbund.text("wolke") else { return }
        laden = Task {
            guard let k = await Task.detached(operation: { Wolkenschloss.schluessel(wort) }).value, !Task.isCancelled else { return }
            richte(URL(filePath: pfad, directoryHint: .isDirectory), k)
            await gleiche()
        }
    }
    /// Vor dem Beenden wird nichts mehr hochgeladen: Der Rest geht beim nächsten Start mit.
    func schliesse() { uhr?.cancel(); bald?.cancel(); laden?.cancel() }

    private func stand() -> Wert {
        guard let w = wolke else { return ["an": .ja(false), "fehler": .text(fehler)] }
        let andere: [Wert] = (lauf?.andere ?? []).map { ["name": .text($0.name), "stand": .zahl($0.stand)] }
        let wartet = Double(lauf?.wartet ?? 0), fremd = Double(lauf?.fremd ?? 0), ort = Wolkendienst.ort(w.ordner)
        return ["an": .ja(true), "ort": .text(ort), "andere": .liste(andere), "zuletzt": .zahl(zuletzt), "wartet": .zahl(wartet), "fremd": .zahl(fremd), "fehler": .text(fehler)]
    }
    /// „iCloud Drive“ statt eines Pfades: Der verriete der Seite den Namen des Nutzers.
    public nonisolated static func ort(_ u: URL) -> String {
        let p = u.path
        for (teil, name) in [("com~apple~CloudDocs", "iCloud Drive"), ("OneDrive", "OneDrive"), ("GoogleDrive", "Google Drive"), ("Google Drive", "Google Drive"), ("Dropbox", "Dropbox"), ("Nextcloud", "Nextcloud")] where p.contains(teil) { return name }
        return "ein Ordner auf diesem Mac"
    }

    private func waehle() async throws {
        let t = NSOpenPanel()
        t.canChooseDirectories = true
        t.canChooseFiles = false
        t.canCreateDirectories = true
        t.message = "Welchen Cloud-Ordner haben beide Geräte? Darin lege ich den Ordner „\(Wolke.ordnername)“ an."
        t.prompt = "Auswählen"
        let icloud = URL.homeDirectory.appending(path: "Library/Mobile Documents/com~apple~CloudDocs", directoryHint: .isDirectory)
        if FileManager.default.fileExists(atPath: icloud.path) { t.directoryURL = icloud }
        NSApp.activate()
        guard await t.begin() == .OK, let u = t.url else { throw LeoFehler.abgebrochen }
        let ordner = Wolke.platz(u)
        do { try FileManager.default.createDirectory(at: ordner, withIntermediateDirectories: true) } catch { throw LeoFehler.nichtErlaubt("In diesen Ordner darf ich nicht schreiben.") }
        // Liegt dort schon das Gedächtnis des anderen Geräts, gilt dessen Kennwort.
        let da = Wolke.andere(in: ordner, ausser: "gedaechtnis-\(kennung()).leo")
        var wort = Wolke.kennwort(), neu = true
        if !da.isEmpty {
            guard let k = await Dialoge.geheim("Kennwort des gemeinsamen Gedächtnisses", "In diesem Ordner liegt schon das Gedächtnis eines anderen Geräts. Dort zeigt L.E.O. das Kennwort, wenn Sie sagen: „Zeig mir das Kennwort vom gemeinsamen Gedächtnis.“", muster: "xxxx-xxxx-xxxx-xxxx") else { throw LeoFehler.abgebrochen }
            (wort, neu) = (k, false)
        }
        guard let k = await Task.detached(operation: { [wort] in Wolkenschloss.schluessel(wort) }).value else { throw LeoFehler("kennwort", "Das Kennwort ist zu kurz.") }
        // Geprüft wird, bevor etwas gilt. Liegen die Dateien noch nicht auf dem Gerät, zeigt es der erste Abgleich.
        if !neu {
            let lesbar = await Task.detached { da.filter { Wolkendienst.liegtHier($0) }.compactMap { u in (try? Data(contentsOf: u)).map { Wolkenschloss.auf(k, $0, u.lastPathComponent) != nil } } }.value
            if !lesbar.isEmpty, !lesbar.contains(true) { throw LeoFehler("kennwort", "Dieses Kennwort öffnet das Gedächtnis dort nicht.") }
        }
        try Schluesselbund.setze("wolke", Data(wort.utf8))
        Merker.setze("wolke.ordner", ordner.path)
        (fehler, lauf) = ("", nil)
        richte(ordner, k)
        await gleiche()
        if neu { zeige(wort, neu: true) }
    }
    private func zeige(_ wort: String, neu: Bool) {
        let a = NSAlert()
        a.messageText = wort
        a.informativeText = (neu ? "Das ist das Kennwort für Ihr gemeinsames Gedächtnis. " : "") + "Auf dem anderen Gerät wählen Sie denselben Cloud-Ordner und geben dort dieses Kennwort einmal ein. Ohne das Kennwort kann niemand die Dateien im Ordner lesen."
        a.addButton(withTitle: "Fertig")
        a.addButton(withTitle: "Kopieren")
        a.window.level = .floating
        NSApp.activate()
        guard a.runModal() == .alertSecondButtonReturn else { return }
        let b = NSPasteboard.general
        b.clearContents()
        // Programme, die sich Kopiertes merken, lassen so Gekennzeichnetes aus.
        b.setString("", forType: NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType"))
        b.setString(wort, forType: .string)
    }

    private func aus(loeschen: Bool) throws {
        schliesse()
        if loeschen, let w = wolke {
            let u = w.ordner.appending(path: w.eigene)
            if FileManager.default.fileExists(atPath: u.path) { try FileManager.default.trashItem(at: u, resultingItemURL: nil) }
        }
        try Schluesselbund.setze("wolke", nil)
        for k in ["wolke.ordner", "wolke.fuer", "wolke.abdruck", "wolke.zeit", "wolke.zuletzt"] { Merker.setze(k, nil) }
        (wolke, lauf, fehler, zuletzt) = (nil, nil, "", 0)
    }
    private func kennung() -> String {
        if let k = Merker.text("wolke.kennung"), Wolke.istDatei("gedaechtnis-\(k).leo") { return k }
        let k = String(UUID().uuidString.lowercased().filter { $0 != "-" }.prefix(10))
        Merker.setze("wolke.kennung", k)
        return k
    }

    // MARK: Takt

    private func richte(_ ordner: URL, _ k: Data) {
        let alt = Merker.text("wolke.fuer") == ordner.path, zettel = Wolke.Merkzettel(abdruck: alt ? Merker.text("wolke.abdruck") ?? "" : "", zeit: alt ? Merker.zahl("wolke.zeit") ?? 0 : 0)
        Merker.setze("wolke.fuer", ordner.path)
        zuletzt = alt ? Merker.zahl("wolke.zuletzt") ?? 0 : 0
        wolke = Wolke(ordner: ordner, kennung: kennung(), geraet: "Mac", ablage: ablage, zettel: zettel, zu: { Wolkenschloss.zu(k, $0, $1) }, auf: { Wolkenschloss.auf(k, $0, $1) }, geladen: { Wolkendienst.liegtHier($0) })
        uhr?.cancel()
        uhr = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(60))
                if Task.isCancelled { return }
                await self?.gleiche()
            }
        }
    }
    /// Eigene Änderungen gehen gesammelt hoch: zwanzig Sekunden nach der letzten, höchstens einmal in der Minute.
    private func gleicheBald() {
        guard wolke != nil else { return }
        bald?.cancel()
        let warte = max(20, 60 + geschrieben.timeIntervalSinceNow)
        bald = Task { [weak self] in
            try? await Task.sleep(for: .seconds(warte))
            if !Task.isCancelled { await self?.gleiche() }
        }
    }
    private func gleiche() async {
        guard let w = wolke else { return }
        if gleicht { nochmal = true; return }
        gleicht = true
        let vorher = stand()
        let r = await Task.detached { Result { try w.gleiche() } }.value
        gleicht = false
        guard wolke === w else { return }
        switch r {
        case .success(let l):
            (lauf, fehler, zuletzt) = (l, "", Zeit.ms())
            if l.geschrieben { geschrieben = Date() }
            Merker.setze("wolke.zuletzt", zuletzt)
            Merker.setze("wolke.abdruck", w.zettel.abdruck)
            Merker.setze("wolke.zeit", w.zettel.zeit)
            if l.neu > 0 || l.doppelt > 0 || vorher["andere"].elemente.count != l.andere.count || vorher["fehler"].alsText != "" || Int(vorher["fremd"].alsZahl ?? 0) != l.fremd { h.melde("wolke.neu", stand()) }
        case .failure(let e):
            let satz = (e as? LeoFehler)?.satz ?? "Der Abgleich ging gerade nicht."
            if satz != fehler { fehler = satz; h.melde("wolke.neu", stand()) }
        }
        if nochmal { nochmal = false; gleicheBald() }
    }
    /// Cloud-Ordner zeigen auch Dateien, die noch nicht geladen sind. Lesen hielte dann alles auf: Hier wird nur das Laden angestoßen, gelesen wird beim nächsten Mal.
    private nonisolated static func liegtHier(_ u: URL) -> Bool {
        guard let v = try? u.resourceValues(forKeys: [.isUbiquitousItemKey, .ubiquitousItemDownloadingStatusKey]), v.isUbiquitousItem == true, let s = v.ubiquitousItemDownloadingStatus, s != .current else { return true }
        try? FileManager.default.startDownloadingUbiquitousItem(at: u)
        return false
    }
}

/// AES-256-GCM, gebunden an den Dateinamen; der Schlüssel kommt mit PBKDF2 aus dem Kennwort. Auf dem PC dasselbe in `Wolke.cs`.
public enum Wolkenschloss {
    public nonisolated static let salz = "L.E.O. Gedaechtnis 1", runden: UInt32 = 600_000

    public nonisolated static func schluessel(_ wort: String) -> Data? {
        let w = Wolke.sauber(wort).map { CChar(bitPattern: $0) }, s = [UInt8](salz.utf8)
        guard w.count >= 16 else { return nil }
        var aus = [UInt8](repeating: 0, count: 32)
        return CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), w, w.count, s, s.count, CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), runden, &aus, aus.count) == kCCSuccess ? Data(aus) : nil
    }
    private nonisolated static func bindung(_ name: String) -> Data { Data("leo-wolke-1|\(name)".utf8) }
    public nonisolated static func zu(_ k: Data, _ daten: Data, _ name: String) -> Data? {
        let n = AES.GCM.Nonce()
        guard let s = try? AES.GCM.seal(daten, using: SymmetricKey(data: k), nonce: n, authenticating: bindung(name)) else { return nil }
        return Wert.objekt(["v": 1, "n": .text(Data(n).base64EncodedString()), "c": .text((s.ciphertext + s.tag).base64EncodedString())]).daten(geordnet: true)
    }
    public nonisolated static func auf(_ k: Data, _ datei: Data, _ name: String) -> Data? {
        guard let w = try? Wert(json: datei), w["v"].alsZahl == 1, let n = w["n"].alsText.flatMap({ Data(base64Encoded: $0) }), n.count == 12, let c = w["c"].alsText.flatMap({ Data(base64Encoded: $0) }), c.count >= 16, let s = try? AES.GCM.SealedBox(combined: n + c) else { return nil }
        return try? AES.GCM.open(s, using: SymmetricKey(data: k), authenticating: bindung(name))
    }
}

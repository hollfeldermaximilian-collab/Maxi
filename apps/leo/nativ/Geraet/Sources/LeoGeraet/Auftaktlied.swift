import AVFoundation
import LeoKern

/// Das Lied zum Hochfahren, immer „Back in Black“. L.E.O. sucht die Datei selbst auf dem Mac und behält davon den Anfang als eigene Kopie.
/// Die gefundene Datei bleibt, wie sie ist. Ohne Lied läuft alles genauso, nur still.
public enum Auftaktlied {
    /// Der Auftakt spielt höchstens neunzehn Sekunden. Mehr aufzuheben kostet nur Speicher.
    static let laenge = 20.0
    static let eigenes = Dateien.eigene.appending(path: "auftakt.wav")

    /// Was gespielt wird: die eigene Kopie vor der beim Bauen beigelegten.
    static func datei(_ seite: URL) -> URL? {
        [eigenes, seite.appending(path: "klang/auftakt.mp3")].first { FileManager.default.fileExists(atPath: $0.path(percentEncoded: false)) }
    }

    /// `auftakt.lied {tun?: 'suchen'}` → `{da, eigenes, fest, neu}`. `fest`: Die Kopie stammt aus dieser Suche. `neu`: gerade eben gefunden.
    @MainActor static func melde(_ h: Huelle, seite: URL) {
        h.biete("auftakt.lied") { a in
            var neu = false
            if a.feld("tun") == "suchen", !Merker.ja("lied.fest") || !FileManager.default.fileExists(atPath: eigenes.path(percentEncoded: false)) {
                neu = await Task.detached(priority: .utility) { await suche() }.value
                if neu { Merker.setze("lied.fest", true) }
            }
            let d = datei(seite)
            return ["da": .ja(d != nil), "eigenes": .ja(d == eigenes), "fest": .ja(d == eigenes && Merker.ja("lied.fest")), "neu": .ja(neu)]
        }
    }

    /// Fragt Spotlight nach Namen und Titel. Erst wenn es einen Treffer gibt, wird eine Datei gelesen; liegt sie in „Downloads“, fragt macOS dafür einmal nach.
    private static func suche() async -> Bool {
        let w = "*back*in*black*", frage = "kMDItemContentTypeTree == \"public.audio\" && (kMDItemDisplayName == \"\(w)\"cd || kMDItemTitle == \"\(w)\"cd)"
        guard let aus = try? await Programm.lauf("/usr/bin/mdfind", ["-onlyin", NSHomeDirectory(), frage], frist: 8) else { return false }
        let weg = NSHomeDirectory() + "/Library/"
        let funde = aus.split(separator: "\n").map(String.init).filter { !$0.hasPrefix(weg) && !$0.contains("/.") }.prefix(200)
        guard let p = Liedwahl.beste(funde.map { ($0, NSMetadataItem(url: URL(filePath: $0))?.value(forAttribute: "kMDItemTitle") as? String) }) else { return false }
        do { try uebernimm(URL(filePath: p)); return true } catch { protokoll.error("Auftaktlied nicht lesbar"); return false }
    }

    /// Nur die eigene Kopie, nie das Lied selbst. Braucht der Selbsttest.
    public static func entferne() { try? FileManager.default.removeItem(at: eigenes); Merker.setze("lied.fest", nil) }

    /// Erst daneben schreiben, dann tauschen: Misslingt es, bleibt das bisherige Lied.
    public static func uebernimm(_ u: URL) throws {
        let neu = Dateien.eigene.appending(path: "auftakt-neu.wav")
        defer { try? FileManager.default.removeItem(at: neu) }
        try? FileManager.default.removeItem(at: neu)
        do { try kopiere(u, neu) } catch {
            protokoll.error("Auftaktlied: \(error.localizedDescription, privacy: .public)")
            throw LeoFehler.fehler("Diese Datei kann ich nicht abspielen.")
        }
        if FileManager.default.fileExists(atPath: eigenes.path(percentEncoded: false)) { _ = try FileManager.default.replaceItemAt(eigenes, withItemAt: neu) } else { try FileManager.default.moveItem(at: neu, to: eigenes) }
    }

    private static func kopiere(_ von: URL, _ nach: URL) throws {
        let q = try AVAudioFile(forReading: von), f = q.processingFormat
        let ganz = AVAudioFrameCount(min(Double(q.length), laenge * f.sampleRate))
        guard ganz > 0, let p = AVAudioPCMBuffer(pcmFormat: f, frameCapacity: 32768) else { throw LeoFehler.fehler("leer") }
        let z = try AVAudioFile(forWriting: nach, settings: [
            AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: f.sampleRate, AVNumberOfChannelsKey: f.channelCount,
            AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false
        ], commonFormat: f.commonFormat, interleaved: f.isInterleaved)
        var rest = ganz
        while rest > 0 {
            try q.read(into: p, frameCount: min(rest, p.frameCapacity))
            guard p.frameLength > 0 else { break }
            try z.write(from: p)
            rest -= min(rest, p.frameLength)
        }
        guard rest < ganz else { throw LeoFehler.fehler("leer") }
    }
}

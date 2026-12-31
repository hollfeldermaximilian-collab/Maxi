import AVFoundation
import LeoKern
import UniformTypeIdentifiers

/// Das Lied zum Hochfahren. Der Nutzer wählt eine Datei, Leo behält davon den Anfang als eigene Kopie auf diesem Gerät.
/// Die gewählte Datei bleibt, wie sie ist. Ohne Lied läuft alles genauso, nur still.
public enum Auftaktlied {
    static let arten: [UTType] = [.mp3, .mpeg4Audio, .wav, .aiff]
    /// Der Auftakt spielt höchstens sechzehn Sekunden. Mehr aufzuheben kostet nur Speicher.
    static let laenge = 20.0
    static let eigenes = Dateien.eigene.appending(path: "auftakt.wav")

    /// Was gespielt wird: das selbst gewählte vor dem beim Bauen beigelegten.
    static func datei(_ seite: URL) -> URL? {
        [eigenes, seite.appending(path: "klang/auftakt.mp3")].first { FileManager.default.fileExists(atPath: $0.path(percentEncoded: false)) }
    }

    /// `auftakt.lied {tun?: 'waehlen' | 'weg'}` → `{da, eigenes}`
    @MainActor static func melde(_ h: Huelle, seite: URL) {
        h.biete("auftakt.lied") { a in
            switch a.feld("tun") {
            case "waehlen":
                let u = try await Dialoge.waehle(arten, "Ein Lied zum Hochfahren. L.E.O. behält davon nur den Anfang.")
                try await Task.detached(priority: .userInitiated) { try uebernimm(u) }.value
            case "weg":
                // Nur die eigene Kopie, nie das Lied selbst.
                try? FileManager.default.removeItem(at: eigenes)
            default: break
            }
            return ["da": .ja(datei(seite) != nil), "eigenes": .ja(datei(seite) == eigenes)]
        }
    }

    /// Erst daneben schreiben, dann tauschen: Misslingt es, bleibt das bisherige Lied.
    public static func uebernimm(_ u: URL) throws {
        let neu = Dateien.eigene.appending(path: "auftakt-neu.wav")
        defer { try? FileManager.default.removeItem(at: neu) }
        try? FileManager.default.removeItem(at: neu)
        do { try kopiere(u, neu) } catch {
            protokoll.error("Auftaktlied: \(error.localizedDescription, privacy: .public)")
            throw LeoFehler.fehler("Diese Datei kann ich nicht abspielen. MP3, M4A, WAV und AIFF gehen, gekaufte Lieder mit Kopierschutz nicht.")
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

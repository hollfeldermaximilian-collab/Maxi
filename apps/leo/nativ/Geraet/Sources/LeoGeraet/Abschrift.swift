import AVFoundation
import LeoKern
import Speech

/// `ohr.abschrift`: schreibt ein Stück aus einer Aufnahme ab, auf dem Gerät. Wo geschnitten wird, entscheidet die Seite, sie kennt die Pausen. Der Ton wird nicht abgelegt.
@MainActor
enum Abschrift {
    /// Neben dem laufenden Zuhören ein eigener Erkenner, sonst käme das eine dem anderen ins Wort.
    private static var bereit: (sprache: String, erkenner: any Erkenner)?
    private static var wartet: [Int: CheckedContinuation<String?, Never>] = [:], nr = 0
    /// Ein Stück dauert höchstens 40 Sekunden und rechnet weit schneller. Kommt so lange nichts, kommt nichts mehr.
    private static let geduld = Duration.seconds(45)
    private static let stumm = LeoFehler.fehler("Die Spracherkennung von macOS antwortet gerade nicht. Versuchen Sie es in ein paar Minuten noch einmal.")

    static func melde(_ h: Huelle) {
        h.biete("ohr.abschrift") { a in
            let d = Data(base64Encoded: a["ton"].alsText ?? "") ?? Data(), sprache = a.feld("sprache") ?? "de-DE"
            guard d.count >= 640, d.count <= Int(Aufnahme.rate) * 2 * 40 else { throw LeoFehler.fehler("Mit diesem Stück Ton kann ich nichts anfangen.") }
            if !Erkennung.erlaubt {
                guard await Erkennung.frage() else { throw LeoFehler.nichtErlaubt("Zum Abschreiben brauche ich die Spracherkennung. Systemeinstellungen, Datenschutz und Sicherheit, Spracherkennung, dort Leo einschalten.") }
            }
            let ton: [Float] = d.withUnsafeBytes { r in (0..<d.count / 2).map { Float(Int16(littleEndian: r.loadUnaligned(fromByteOffset: $0 * 2, as: Int16.self))) / 32_768 } }
            return ["text": .text(try await schreibe(ton, sprache))]
        }
    }

    private static func schreibe(_ ton: [Float], _ sprache: String) async throws -> String {
        if #available(macOS 26, *) {
            if bereit?.sprache != sprache {
                bereit = nil
                if let e = await Satzerkenner.baue(sprache, { n, t, fertig in if fertig { Task { @MainActor in nimm(n, t) } } }) { bereit = (sprache, e) }
            }
            if let e = bereit?.erkenner {
                nr += 1
                let n = nr
                let t: String? = await withCheckedContinuation { f in
                    wartet[n] = f
                    e.beginne(n, ton)
                    e.ende()
                    Task { try? await Task.sleep(for: geduld); nimm(n, nil) }
                }
                guard let t else {
                    // Beim nächsten Stück ein frischer Erkenner.
                    e.verwirf()
                    bereit = nil
                    throw stumm
                }
                return t
            }
        }
        return try await alt(ton, sprache)
    }
    private static func nimm(_ n: Int, _ t: String?) { wartet.removeValue(forKey: n)?.resume(returning: t) }

    /// Die ältere Erkennung, nur wenn sie auf dem Gerät rechnet: Eine fremde Aufnahme geht nicht an Apple.
    private static func alt(_ ton: [Float], _ sprache: String) async throws -> String {
        guard let e = SFSpeechRecognizer(locale: Locale(identifier: sprache)), e.supportsOnDeviceRecognition, let p = Aufnahme.puffer(ton) else {
            throw LeoFehler.nichtDa("Zum Abschreiben fehlt auf diesem Mac noch das Sprachpaket von Apple. In den Einstellungen unter „Genauer zuhören“ laden Sie es, danach geht alles auf dem Gerät.")
        }
        let r = SFSpeechAudioBufferRecognitionRequest()
        r.requiresOnDeviceRecognition = true
        r.shouldReportPartialResults = false
        r.addsPunctuation = true
        r.taskHint = .dictation
        r.append(p)
        r.endAudio()
        let einmal = Einmal(e)
        let t: String? = await withCheckedContinuation { f in
            // Ein Fehler heißt hier meist nur: In diesem Stück spricht niemand.
            let auftrag = e.recognitionTask(with: r) { @Sendable g, fehler in
                if let g, g.isFinal { einmal.tu { f.resume(returning: g.bestTranscription.formattedString) } } else if fehler != nil { einmal.tu { f.resume(returning: "") } }
            }
            Task { try? await Task.sleep(for: geduld); einmal.tu { auftrag.cancel(); f.resume(returning: nil) } }
        }
        guard let t else { throw stumm }
        return t
    }
    private final class Einmal: @unchecked Sendable {
        private let sperre = NSLock()
        private var getan = false
        /// Lebt der Erkenner nicht bis zum Ergebnis, kommt keins.
        private let halt: AnyObject
        init(_ h: AnyObject) { halt = h }
        func tu(_ f: () -> Void) { if sperre.withLock({ () -> Bool in defer { getan = true }; return !getan }) { f() } }
    }
}

import Foundation
import IonKern
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Apples Sprachmodell auf dem Gerät: ohne Schlüssel, ohne Netz, aber klein. Es antwortet kurz und benutzt weder Werkzeuge noch das Internet.
final class Geraetemodell: Verstandsquelle, @unchecked Sendable {
    let art = "geraet"
    let seiteFuehrt = true
    private let sperre = NSLock()
    private var laeufe: [String: Task<Void, Never>] = [:]
    /// Es fasst wenig Text. Mehr als das hier geht nicht hinein.
    static let hoechstens = 6000

    func stand() async -> Verstandsstand {
        func s(_ bereit: Bool, _ hinweis: String) -> Verstandsstand { .init(art: "geraet", name: "Apples Modell auf diesem Gerät", bereit: bereit, hinweis: hinweis) }
        #if canImport(FoundationModels)
        if #available(macOS 26, iOS 26, *) {
            let m = SystemLanguageModel.default
            switch m.availability {
            case .available:
                return m.supportsLocale(Locale(identifier: "de_DE")) ? s(true, "Kurze Antworten ohne Internet. Für mehr fehlt noch Claude.") : s(false, "Das Modell auf diesem Gerät spricht noch kein Deutsch.")
            case .unavailable(.appleIntelligenceNotEnabled): return s(false, "Apple Intelligence ist in den Einstellungen ausgeschaltet.")
            case .unavailable(.modelNotReady): return s(false, "Das Modell auf diesem Gerät wird noch geladen.")
            default: return s(false, "Dieses Gerät hat kein eigenes Sprachmodell.")
            }
        }
        #endif
        return s(false, "Dieses Gerät hat kein eigenes Sprachmodell.")
    }

    /// Kürzt auf das, was hineinpasst: die Regeln gekürzt, vom Gespräch das Ende.
    static func eingabe(_ anfrage: Wert) -> (regeln: String, frage: String) {
        let text: (Wert) -> String = { n in n["content"].alsText ?? n["content"].elemente.compactMap { $0["text"].alsText }.joined(separator: "\n") }
        let regeln = """
        Du bist Ion, ein ruhiger, höflicher Assistent. Du sprichst Deutsch und siezt. Antworte in ein bis drei kurzen Sätzen, ohne Aufzählungen und Sonderzeichen, denn du wirst vorgelesen.
        Du hast weder Internet noch Zugriff auf Programme. Weißt du etwas nicht sicher oder ist es aktuell, sage das. Behaupte nie, etwas erledigt zu haben.
        """ + "\n" + (anfrage["wechselnd"].alsText ?? "").prefix(1200)
        var l = anfrage["messages"].elemente
        guard let letzte = l.popLast() else { return (regeln, "") }
        var vorher = "", rest = hoechstens - 1500
        for n in l.reversed() {
            let t = (n["role"].alsText == "user" ? "Nutzer: " : "Ion: ") + text(n).prefix(400)
            rest -= t.count
            if rest < 2500 { break }
            vorher = t + "\n" + vorher
        }
        return (regeln, (vorher.isEmpty ? "" : "Bisher:\n\(vorher)\nJetzt:\n") + text(letzte).prefix(3500))
    }

    func beginne(_ lauf: String, _ anfrage: Wert, _ melde: @escaping @Sendable (Laufereignis) -> Void) {
        sperre.withLock { laeufe[lauf] = Task { [weak self] in
            defer { self?.sperre.withLock { _ = self?.laeufe.removeValue(forKey: lauf) } }
            #if canImport(FoundationModels)
            if #available(macOS 26, iOS 26, *) {
                let e = Self.eingabe(anfrage)
                var bisher = ""
                melde(.strom(["type": "message_start", "message": [:]]))
                melde(.strom(["type": "content_block_start", "index": 0, "content_block": ["type": "text", "text": ""]]))
                do {
                    let s = LanguageModelSession(instructions: e.regeln)
                    for try await teil in s.streamResponse(to: e.frage) {
                        try Task.checkCancellation()
                        let ganz = teil.content
                        guard ganz.count > bisher.count, ganz.hasPrefix(bisher) else { continue }
                        melde(.strom(["type": "content_block_delta", "index": 0, "delta": ["type": "text_delta", "text": .text(String(ganz.dropFirst(bisher.count)))]]))
                        bisher = ganz
                    }
                    melde(.strom(["type": "content_block_stop", "index": 0]))
                    melde(.strom(["type": "message_delta", "delta": ["stop_reason": "end_turn"]]))
                    melde(.ende(nil))
                } catch {
                    melde(.ende(Task.isCancelled ? .abgebrochen : Self.fehler(String(describing: error))))
                }
                return
            }
            #endif
            melde(.ende(Lauffehler("", "Dieses Gerät hat kein eigenes Sprachmodell.")))
        } }
    }
    func halt(_ lauf: String) { sperre.withLock { laeufe[lauf] }?.cancel() }

    /// Die Namen der Fehlerfälle unterscheiden sich je nach Fassung des Systems, deshalb der Blick in den Text.
    static func fehler(_ t: String) -> Lauffehler {
        if t.contains("ontextWindowSize") || t.contains("contextSizeExceeded") { return Lauffehler("", "Das ist für das Modell auf diesem Gerät zu lang.") }
        if t.contains("guardrailViolation") || t.contains("refusal") { return Lauffehler("refused", "Dabei kann ich nicht behilflich sein.") }
        if t.contains("rateLimited") || t.contains("concurrentRequests") { return Lauffehler("rate_limited", "Das Modell auf diesem Gerät ist gerade ausgelastet.") }
        if t.contains("unsupportedLanguage") { return Lauffehler("", "Das Modell auf diesem Gerät spricht noch kein Deutsch.") }
        return Lauffehler("", "Das Modell auf diesem Gerät kam damit nicht zurecht.")
    }
}

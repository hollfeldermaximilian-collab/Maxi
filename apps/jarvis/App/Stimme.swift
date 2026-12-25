import AVFoundation
import JarvisKern

/// Spricht Satz für Satz, damit die Antwort beginnt, während der Rest noch entsteht.
@MainActor
final class Stimme: NSObject, AVSpeechSynthesizerDelegate {
    private let sprecher = AVSpeechSynthesizer()
    private var offen = 0
    var kennung = ""
    var tempo = 0.5
    /// Wird gerufen, wenn alles gesprochen ist.
    var beiRuhe: () -> Void = {}

    override init() {
        super.init()
        sprecher.delegate = self
    }

    var spricht: Bool { offen > 0 }

    func sprich(_ satz: String) {
        let t = Satzteiler.vorlesbar(satz)
        guard t.contains(where: { $0.isLetter || $0.isNumber }) else { return }
        let a = AVSpeechUtterance(string: t)
        a.voice = Self.waehle(kennung)
        a.rate = Float(tempo)
        a.pitchMultiplier = 0.95
        a.postUtteranceDelay = 0.05
        offen += 1
        sprecher.speak(a)
    }

    func schweig() {
        guard offen > 0 else { return }
        offen = 0
        sprecher.stopSpeaking(at: .immediate)
    }

    /// Deutsche Stimmen, beste zuerst. Die hochwertigen lädt der Nutzer einmal in den iOS-Einstellungen.
    static func stimmen() -> [AVSpeechSynthesisVoice] {
        AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("de") }.sorted {
            ($0.quality.rawValue, $0.gender == .male ? 1 : 0, $1.name) > ($1.quality.rawValue, $1.gender == .male ? 1 : 0, $0.name)
        }
    }

    private static func waehle(_ kennung: String) -> AVSpeechSynthesisVoice? {
        (kennung.isEmpty ? nil : AVSpeechSynthesisVoice(identifier: kennung)) ?? stimmen().first ?? AVSpeechSynthesisVoice(language: "de-DE")
    }

    private func einsFertig() {
        guard offen > 0 else { return }
        offen -= 1
        if offen == 0 { beiRuhe() }
    }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        Task { @MainActor in self.einsFertig() }
    }
}

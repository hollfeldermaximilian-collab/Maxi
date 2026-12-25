import AVFoundation

/// Eine Stelle für die Tonsitzung, damit Zuhören und Sprechen sich nicht gegenseitig umstellen.
enum Ton {
    static func hoeren() throws {
        let s = AVAudioSession.sharedInstance()
        // Mitmischen: Musik und Videos laufen weiter, während Jarvis im Hintergrund auf seinen Namen wartet.
        try s.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker, .allowBluetoothHFP, .allowBluetoothA2DP])
        try s.setActive(true)
    }

    static func sprechen() {
        let s = AVAudioSession.sharedInstance()
        try? s.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try? s.setActive(true)
    }

    static func ruhe() {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

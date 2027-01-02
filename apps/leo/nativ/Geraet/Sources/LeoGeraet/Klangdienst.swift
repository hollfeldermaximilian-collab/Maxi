import CoreAudio
import Foundation
import LeoKern

/// Worüber der Ton läuft: `ton.geraete`, `ton.waehle`. Nach dem Wechsel liest er nach und meldet, was wirklich gilt.
/// Die Lautstärke einzelner Programme gibt macOS nicht her, deshalb fehlt `ton.programme` hier.
@MainActor
public final class Klangdienst {
    init(_ h: Huelle) {
        h.biete("ton.geraete") { _ in
            guard Tongeraete.antwortet else { throw LeoFehler.nichtDa("Der Ton dieses Macs antwortet gerade nicht.") }
            let jetzt = Tongeraete.ausgabe
            return ["geraete": .liste(Tongeraete.ausgaben.map { ["id": .text($0.uid), "name": .text($0.name), "an": .ja($0.id == jetzt), "art": .text(Tongeraete.bauart($0.id))] })]
        }
        h.biete("ton.waehle") { a in
            let uid = try a.pflicht("id", "das Gerät")
            guard Tongeraete.antwortet else { throw LeoFehler.nichtDa("Der Ton dieses Macs antwortet gerade nicht.") }
            guard let g = Tongeraete.ausgaben.first(where: { $0.uid == uid }) else { throw LeoFehler.nichtDa("Dieses Tongerät ist gerade nicht angeschlossen.") }
            guard Tongeraete.waehle(g.id) else { throw LeoFehler.fehler("macOS hat das Tongerät nicht gewechselt.") }
            for _ in 0..<12 where Tongeraete.ausgabe != g.id { try await Task.sleep(for: .milliseconds(80)) }
            return ["id": .text(uid), "name": .text(g.name), "an": .ja(Tongeraete.ausgabe == g.id)]
        }
    }
}

extension Tongeraete {
    private static func text(_ id: AudioObjectID, _ was: AudioObjectPropertySelector) -> String? {
        let v: Unmanaged<CFString>?? = lies(id, was, kAudioObjectPropertyScopeGlobal, nil)
        return (v ?? nil).map { $0.takeRetainedValue() as String }
    }
    /// Was sich als Ausgabe wählen lässt. Die Kennung bleibt auch nach einem Neustart dieselbe, die Nummer nicht.
    static var ausgaben: [(id: AudioObjectID, uid: String, name: String)] {
        alle.compactMap { id in
            guard lies(id, kAudioDevicePropertyDeviceCanBeDefaultDevice, kAudioDevicePropertyScopeOutput, UInt32(0)) == 1, let uid = text(id, kAudioDevicePropertyDeviceUID), let name = text(id, kAudioObjectPropertyName), !name.isEmpty else { return nil }
            return (id, uid, name)
        }
    }
    static func bauart(_ id: AudioObjectID) -> String {
        switch art(id) {
        case kAudioDeviceTransportTypeBuiltIn: lies(id, kAudioDevicePropertyDataSource, kAudioDevicePropertyScopeOutput, UInt32(0)) == 0x6864_706E ? "kopfhoerer" : "lautsprecher"
        case kAudioDeviceTransportTypeBluetooth, kAudioDeviceTransportTypeBluetoothLE: "funk"
        case kAudioDeviceTransportTypeHDMI, kAudioDeviceTransportTypeDisplayPort: "bildschirm"
        case kAudioDeviceTransportTypeAirPlay: "airplay"
        default: "sonst"
        }
    }
    static func waehle(_ id: AudioObjectID) -> Bool {
        var a = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain), v = id
        return AudioObjectSetPropertyData(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, UInt32(MemoryLayout<AudioObjectID>.size), &v) == noErr
    }
}

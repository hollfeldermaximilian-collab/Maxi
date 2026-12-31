import CoreGraphics
import Foundation
import LeoKern

/// Wie hell die Bildschirme sind. Offen bietet macOS das nicht an, darum fragt er dieselbe Stelle, die auch die Tasten benutzen; fehlt sie einmal, sagt er das.
/// Eingebaute Bildschirme und die von Apple machen mit, fremde am Kabel meist nicht. Sie fehlen dann hier.
@MainActor
public enum Helligkeit {
    private typealias Lies = @convention(c) (CGDirectDisplayID, UnsafeMutablePointer<Float>) -> Int32
    private typealias Setze = @convention(c) (CGDirectDisplayID, Float) -> Int32
    private static let zugang: (lies: Lies, setze: Setze)? = {
        guard let b = dlopen("/System/Library/PrivateFrameworks/DisplayServices.framework/DisplayServices", RTLD_LAZY), let l = dlsym(b, "DisplayServicesGetBrightness"), let s = dlsym(b, "DisplayServicesSetBrightness") else { return nil }
        return (unsafeBitCast(l, to: Lies.self), unsafeBitCast(s, to: Setze.self))
    }()

    /// Ganz dunkel wäre der eingebaute Bildschirm aus, und dann findet man nicht mehr zurück.
    private static func grenze(_ w: Double) -> Double { min(100, max(5, w.rounded())) }

    /// {wert} für alle gleich, {plus} je Bildschirm vom jetzigen aus, {werte} einzeln der Reihe nach (zum Zurücknehmen), nichts davon liest nur.
    public static func stelle(_ a: Wert) throws -> Wert {
        var kennungen = [CGDirectDisplayID](repeating: 0, count: 16), zahl: UInt32 = 0
        CGGetActiveDisplayList(16, &kennungen, &zahl)
        let fest = a["wert"].alsZahl, plus = a["plus"].alsZahl, einzeln = a["werte"].elemente
        var werte: [Wert] = [], vorher: [Wert] = []
        for k in kennungen.prefix(Int(zahl)) {
            var w: Float = -1
            guard let zugang, zugang.lies(k, &w) == 0, (0...1).contains(w) else { continue }
            let ist = (Double(w) * 100).rounded(), i = werte.count
            var jetzt = ist
            if let neu = fest ?? plus.map({ ist + $0 }) ?? (i < einzeln.count ? einzeln[i].alsZahl : nil) {
                guard zugang.setze(k, Float(grenze(neu) / 100)) == 0 else { continue }
                jetzt = zugang.lies(k, &w) == 0 ? (Double(w) * 100).rounded() : grenze(neu)
            }
            werte.append(.zahl(jetzt))
            vorher.append(.zahl(ist))
        }
        guard !werte.isEmpty else { throw LeoFehler.nichtDa("Diesen Bildschirm kann ich nicht heller oder dunkler stellen. Es geht beim eingebauten und bei denen von Apple, bei anderen an den Tasten am Gerät.") }
        return ["werte": .liste(werte), "vorher": .liste(vorher)]
    }
}

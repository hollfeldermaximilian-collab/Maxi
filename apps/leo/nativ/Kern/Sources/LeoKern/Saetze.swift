import Foundation

/// Teilt einen Text in Stücke, die einzeln gesprochen werden. Stellen zählen wie in der Seite (UTF-16).
public enum Saetze {
    public struct Stueck: Equatable, Sendable {
        public let text: String
        /// Beginn und Ende im ganzen Text, in UTF-16-Zeichen.
        public let von: Int, bis: Int
        /// So lange soll es danach still sein, in Sekunden (`Satzzeichen.ruhe`). Negativ, wo kein Zeichen steht: Dort greifen die stillen Ränder ineinander. `Fluss.pause` rechnet die Ränder ab.
        public let pause: Double
    }

    private static let kurz: Set<String> = ["z", "b", "u", "a", "d", "h", "o", "s", "ä", "dr", "prof", "nr", "st", "bzw", "ca", "etc", "evtl", "ggf", "inkl", "usw", "vgl", "zzgl", "mr", "mrs", "str", "tel", "min", "max", "mio", "mrd", "abs", "art", "jh", "geb", "ing"]

    private static let absatz = 0.64, bindewort: Set<String> = ["und", "aber", "oder", "denn", "sondern", "dass", "weil", "wenn", "damit", "sobald", "bis", "während", "obwohl", "sodass", "doch", "danach", "dann", "falls", "nachdem", "bevor"]
    private static func pause(_ t: String) -> Double {
        guard let k = t.last(where: { !"“”\"»)』」）".contains($0) }), ".!?…。！？:：,;–—，、；".contains(k) else { return -0.055 }
        return Satzzeichen.ruhe(k, satz: Satzzeichen.buchstaben(t))
    }

    /// - Parameter zuerst: Obergrenze für das erste Stück. Kurz gehalten klingt es, bevor der Rest gerechnet ist.
    public static func teile(_ text: String, hoechstens: Int = 220, zuerst: Int? = nil) -> [Stueck] {
        let z = Array(text.utf16)
        var aus: [Stueck] = [], von = 0, i = 0
        func ist(_ c: UInt16, _ s: String) -> Bool { s.utf16.contains(c) }
        func leer(_ c: UInt16) -> Bool { c == 0x20 || c == 0x0A || c == 0x0D || c == 0x09 || c == 0xA0 }
        func ziffer(_ c: UInt16) -> Bool { (0x30...0x39).contains(c) }
        func nimm(bis: Int, _ fest: Double? = nil) {
            var a = von, e = bis
            while a < e, leer(z[a]) { a += 1 }
            while e > a, leer(z[e - 1]) { e -= 1 }
            von = bis
            guard a < e else { return }
            let t = String(decoding: z[a..<e], as: UTF16.self)
            // Nur Zeichensetzung gehört zum Satz davor.
            guard t.rangeOfCharacter(from: .alphanumerics) != nil else { return }
            aus.append(Stueck(text: t, von: a, bis: e, pause: fest ?? pause(t)))
        }
        func satzende(_ p: Int) -> Bool {
            guard z[p] == 0x2E else { return true }                              // ! ? … :
            var a = p
            while a > von, !leer(z[a - 1]), !ist(z[a - 1], ".(„\"") { a -= 1 }
            let wort = String(decoding: z[a..<p], as: UTF16.self)
            if wort.isEmpty { return true }
            if wort.utf16.allSatisfy(ziffer) {                                    // „3. Mai“, aber „um 9. Dann“
                var n = p + 1
                while n < z.count, leer(z[n]) { n += 1 }
                let folgt = String(decoding: z[min(n, z.count)..<min(n + 12, z.count)], as: UTF16.self).lowercased()
                let monate = ["januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"]
                return !(monate.contains { folgt.hasPrefix($0) } || folgt.first?.isLowercase == true && folgt.first != nil && String(decoding: z[min(n, z.count)..<min(n + 1, z.count)], as: UTF16.self).first?.isLowercase == true)
            }
            return !kurz.contains(wort.lowercased())
        }
        while i < z.count {
            let c = z[i]
            if c == 0x0A { nimm(bis: i + 1, absatz); i += 1; continue }
            // Chinesisch und Japanisch: Nach dem Satzzeichen kommt kein Leerraum.
            if ist(c, "。！？") {
                var e = i + 1
                while e < z.count, ist(z[e], "。！？」』”）") { e += 1 }
                nimm(bis: e); i = e; continue
            }
            if ist(c, ".!?…"), i + 1 == z.count || leer(z[i + 1]) || ist(z[i + 1], "“”\"»)") {
                var e = i + 1
                while e < z.count, ist(z[e], ".!?…“”\"»)") { e += 1 }
                if (e == z.count || leer(z[e])), satzende(i) { nimm(bis: e); i = e; continue }
            }
            // Zu langes Stück: am letzten Komma trennen, sonst vor einem Bindewort, zur Not an einem Leerraum.
            let grenze = aus.isEmpty ? zuerst ?? hoechstens : hoechstens
            if i - von >= grenze {
                let fenster = (von + grenze / 3)..<i
                // Ein einzelnes Wort zwischen zwei Kommas, etwa die Anrede, bleibt am Satzteil davor.
                func allein(_ p: Int) -> Bool { let w = z[(p + 1)...].drop { leer($0) }.prefix { !leer($0) }; return w.last.map { ist($0, ",;.!?") } ?? true }
                let komma = fenster.last { ist(z[$0], ",;:–") && $0 + 1 < z.count && leer(z[$0 + 1]) && !allein($0) || ist(z[$0], "，、；：") }
                func wort(_ p: Int) -> String { String(decoding: z[(p + 1)..<i].prefix { !leer($0) }, as: UTF16.self) }
                func davor(_ p: Int) -> String { String(decoding: z[von..<p].reversed().prefix { !leer($0) }.reversed(), as: UTF16.self) }
                // „und danach“ bleibt zusammen.
                let platz = fenster.last { leer(z[$0]) && bindewort.contains(wort($0)) && !bindewort.contains(davor($0)) } ?? fenster.last { leer(z[$0]) }
                if let t = komma.map({ $0 + 1 }) ?? platz { nimm(bis: t); continue }
            }
            i += 1
        }
        nimm(bis: z.count)
        // Hier ist der Text zu Ende, auch wenn kein Satzzeichen steht.
        if let l = aus.last, l.pause < 0.2 { aus[aus.count - 1] = Stueck(text: l.text, von: l.von, bis: l.bis, pause: 0.2) }
        return aus
    }

    /// Stelle im ganzen Text, wenn von einem Stück `anteil` (0 bis 1) gesprochen ist. Springt nur auf Wortgrenzen, nie mitten in ein Zeichen.
    public static func stelle(_ s: Stueck, anteil: Double) -> Int {
        if anteil >= 1 { return s.bis }
        let z = Array(s.text.utf16)
        var n = Int((Double(z.count) * max(0, anteil)).rounded(.down))
        while n > 0, n < z.count, z[n - 1] != 0x20 { n -= 1 }
        return s.von + n
    }
}

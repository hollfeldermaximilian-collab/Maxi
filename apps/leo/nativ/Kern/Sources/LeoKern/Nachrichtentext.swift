import Foundation

/// Text aus dem Verlauf von Nachrichten. Neuere Fassungen von macOS legen ihn nur noch formatiert ab, die Spalte „text“ bleibt dann leer.
public enum Nachrichtentext {
    /// Liest den reinen Text aus dem formatierten Eintrag („streamtyped“). `nil`, wenn dort keiner zu erkennen ist.
    public static func aus(_ d: [UInt8]) -> String? {
        let marke = Array("NSString".utf8)
        guard d.count > marke.count, let i = (0...(d.count - marke.count)).first(where: { d[$0..<($0 + marke.count)].elementsEqual(marke) }) else { return nil }
        // Nach dem Namen folgen ein paar Kennbytes, dann „+“, die Länge und der Text.
        let ab = i + marke.count
        guard var p = d[ab..<min(ab + 12, d.count)].firstIndex(of: 0x2B).map({ $0 + 1 }), p < d.count else { return nil }
        var n = Int(d[p])
        p += 1
        if n == 0x81 || n == 0x82 {
            let b = n == 0x81 ? 2 : 4
            guard p + b <= d.count else { return nil }
            n = (0..<b).reduce(0) { $0 | Int(d[p + $1]) << (8 * $1) }
            p += b
        } else if n > 0x7F { return nil }
        guard n >= 0, n <= d.count - p else { return nil }
        return String(bytes: d[p..<(p + n)], encoding: .utf8)
    }
    public static func ausHex(_ h: String) -> String? {
        let z = Array(h.utf8)
        guard z.count > 1, z.count.isMultiple(of: 2) else { return nil }
        func wert(_ c: UInt8) -> UInt8? { switch c { case 48...57: return c - 48; case 65...70: return c - 55; case 97...102: return c - 87; default: return nil } }
        var d: [UInt8] = []
        d.reserveCapacity(z.count / 2)
        for i in stride(from: 0, to: z.count, by: 2) { guard let a = wert(z[i]), let b = wert(z[i + 1]) else { return nil }; d.append(a << 4 | b) }
        return aus(d)
    }
    /// Was vorgelesen wird: ohne die Platzhalter für Bilder. Bleibt nichts übrig, war es nur ein Anhang.
    public static func lesbar(_ text: String?, _ hex: String?) -> String {
        let roh = [text ?? "", hex.flatMap(ausHex) ?? ""].first { !$0.isEmpty } ?? ""
        let t = roh.replacingOccurrences(of: "\u{FFFC}", with: "").trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? "(Bild oder Anhang)" : t
    }
}

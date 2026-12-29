import Foundation

/// JSON als Wert: das gemeinsame Format zwischen Seite, App, Modell und gekoppeltem Gerät.
/// Eigenes Lesen und Schreiben, weil Foundation auf Apple und Linux Wahrheitswerte und Zahlen verschieden vermischt.
public enum Wert: Hashable, Sendable {
    case nichts
    case ja(Bool)
    case zahl(Double)
    case text(String)
    case liste([Wert])
    case objekt([String: Wert])
}

public extension Wert {
    subscript(_ feld: String) -> Wert {
        get { if case .objekt(let o) = self { return o[feld] ?? .nichts }; return .nichts }
        set {
            var o = felder
            if case .nichts = newValue { o[feld] = nil } else { o[feld] = newValue }
            self = .objekt(o)
        }
    }
    subscript(_ stelle: Int) -> Wert {
        if case .liste(let l) = self, l.indices.contains(stelle) { return l[stelle] }
        return .nichts
    }
    /// Text, auch aus einer Zahl. Leere Texte gelten als vorhanden.
    var alsText: String? {
        switch self {
        case .text(let t): return t
        case .zahl(let z): return Wert.schreib(z)
        default: return nil
        }
    }
    /// Text ohne Ränder, `nil`, wenn nichts übrig bleibt.
    var wort: String? {
        guard let t = alsText?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty else { return nil }
        return t
    }
    var alsZahl: Double? {
        switch self {
        case .zahl(let z): return z
        case .text(let t): return Double(t.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: "."))
        default: return nil
        }
    }
    var alsGanz: Int? { alsZahl.flatMap { $0.isFinite && abs($0) < 9e15 ? Int($0) : nil } }
    var alsJa: Bool? { if case .ja(let j) = self { return j }; return nil }
    var elemente: [Wert] { if case .liste(let l) = self { return l }; return [] }
    var felder: [String: Wert] { if case .objekt(let o) = self { return o }; return [:] }
    var istNichts: Bool { if case .nichts = self { return true }; return false }
    var istObjekt: Bool { if case .objekt = self { return true }; return false }

    /// Baut ein Objekt und lässt Leeres weg.
    static func aus(_ paare: KeyValuePairs<String, Wert?>) -> Wert {
        var o: [String: Wert] = [:]
        for (k, v) in paare { if let v, !v.istNichts { o[k] = v } }
        return .objekt(o)
    }
}

extension Wert: ExpressibleByStringLiteral, ExpressibleByStringInterpolation, ExpressibleByBooleanLiteral, ExpressibleByIntegerLiteral,
    ExpressibleByFloatLiteral, ExpressibleByArrayLiteral, ExpressibleByDictionaryLiteral, ExpressibleByNilLiteral {
    public init(stringLiteral v: String) { self = .text(v) }
    public init(booleanLiteral v: Bool) { self = .ja(v) }
    public init(integerLiteral v: Int) { self = .zahl(Double(v)) }
    public init(floatLiteral v: Double) { self = .zahl(v) }
    public init(arrayLiteral v: Wert...) { self = .liste(v) }
    public init(dictionaryLiteral v: (String, Wert)...) { self = .objekt(Dictionary(v, uniquingKeysWith: { $1 })) }
    public init(nilLiteral: ()) { self = .nichts }
    public init(_ v: String) { self = .text(v) }
    public init(_ v: Int) { self = .zahl(Double(v)) }
    public init(_ v: Double) { self = .zahl(v) }
    public init(_ v: Bool) { self = .ja(v) }
}

// MARK: Schreiben

public extension Wert {
    /// Kompaktes JSON. `geordnet` schreibt Felder alphabetisch, damit gleiche Werte gleich aussehen (Vergleich, Prüfsumme, Zwischenspeicher).
    func json(geordnet: Bool = false) -> String {
        var z: [UInt8] = []
        z.reserveCapacity(256)
        schreib(in: &z, geordnet)
        return String(decoding: z, as: UTF8.self)
    }
    func daten(geordnet: Bool = false) -> Data {
        var z: [UInt8] = []
        schreib(in: &z, geordnet)
        return Data(z)
    }

    internal static func schreib(_ z: Double) -> String {
        guard z.isFinite else { return "null" }
        if z == z.rounded(), abs(z) < 9_007_199_254_740_992 { return String(Int64(z)) }
        return "\(z)"
    }

    private func schreib(in z: inout [UInt8], _ geordnet: Bool) {
        switch self {
        case .nichts: z += "null".utf8
        case .ja(let j): z += (j ? "true" : "false").utf8
        case .zahl(let n): z += Wert.schreib(n).utf8
        case .text(let t): Wert.zitat(t, &z)
        case .liste(let l):
            z.append(0x5B)
            for (i, w) in l.enumerated() { if i > 0 { z.append(0x2C) }; w.schreib(in: &z, geordnet) }
            z.append(0x5D)
        case .objekt(let o):
            z.append(0x7B)
            var erst = true
            func feld(_ k: String, _ w: Wert) {
                if !erst { z.append(0x2C) }
                erst = false
                Wert.zitat(k, &z); z.append(0x3A); w.schreib(in: &z, geordnet)
            }
            if geordnet { for k in o.keys.sorted() { feld(k, o[k]!) } } else { for (k, w) in o { feld(k, w) } }
            z.append(0x7D)
        }
    }

    private static func zitat(_ t: String, _ z: inout [UInt8]) {
        z.append(0x22)
        for b in t.utf8 {
            switch b {
            case 0x22: z += [0x5C, 0x22]
            case 0x5C: z += [0x5C, 0x5C]
            case 0x0A: z += [0x5C, 0x6E]
            case 0x0D: z += [0x5C, 0x72]
            case 0x09: z += [0x5C, 0x74]
            case 0x3C: z += "\\u003C".utf8            // „<“: Text darf in der Seite nie als Markierung enden
            case 0..<0x20: z += "\\u00".utf8; z += [hex[Int(b >> 4)], hex[Int(b & 15)]]
            default: z.append(b)
            }
        }
        z.append(0x22)
    }
    private static let hex = Array("0123456789abcdef".utf8)
}

// MARK: Lesen

public extension Wert {
    struct Unlesbar: Error { public let stelle: Int }

    init(json: String) throws { self = try Wert.lies(Array(json.utf8)) }
    init(json: Data) throws { self = try Wert.lies([UInt8](json)) }

    private static func lies(_ b: [UInt8]) throws -> Wert {
        var l = Leser(b: b)
        l.leer()
        let w = try l.wert(0)
        l.leer()
        guard l.i == b.count else { throw Unlesbar(stelle: l.i) }
        return w
    }

    private struct Leser {
        let b: [UInt8]
        var i = 0

        mutating func leer() { while i < b.count, b[i] == 0x20 || b[i] == 0x0A || b[i] == 0x0D || b[i] == 0x09 { i += 1 } }
        func falsch() -> Unlesbar { Unlesbar(stelle: i) }

        mutating func genau(_ w: StaticString, _ v: Wert) throws -> Wert {
            let n = w.utf8CodeUnitCount
            guard i + n <= b.count else { throw falsch() }
            let gleich = w.withUTF8Buffer { p in (0..<n).allSatisfy { p[$0] == b[i + $0] } }
            guard gleich else { throw falsch() }
            i += n
            return v
        }

        mutating func wert(_ tiefe: Int) throws -> Wert {
            guard i < b.count, tiefe < 256 else { throw falsch() }
            switch b[i] {
            case 0x6E: return try genau("null", .nichts)
            case 0x74: return try genau("true", .ja(true))
            case 0x66: return try genau("false", .ja(false))
            case 0x22: return .text(try zeichenkette())
            case 0x5B:
                i += 1; leer()
                var l: [Wert] = []
                if i < b.count, b[i] == 0x5D { i += 1; return .liste(l) }
                while true {
                    leer(); l.append(try wert(tiefe + 1)); leer()
                    guard i < b.count else { throw falsch() }
                    if b[i] == 0x2C { i += 1; continue }
                    if b[i] == 0x5D { i += 1; return .liste(l) }
                    throw falsch()
                }
            case 0x7B:
                i += 1; leer()
                var o: [String: Wert] = [:]
                if i < b.count, b[i] == 0x7D { i += 1; return .objekt(o) }
                while true {
                    leer()
                    guard i < b.count, b[i] == 0x22 else { throw falsch() }
                    let k = try zeichenkette()
                    leer()
                    guard i < b.count, b[i] == 0x3A else { throw falsch() }
                    i += 1; leer()
                    o[k] = try wert(tiefe + 1)
                    leer()
                    guard i < b.count else { throw falsch() }
                    if b[i] == 0x2C { i += 1; continue }
                    if b[i] == 0x7D { i += 1; return .objekt(o) }
                    throw falsch()
                }
            default: return try zahl()
            }
        }

        mutating func zahl() throws -> Wert {
            let a = i
            func ziffer(_ j: Int) -> Bool { j < b.count && b[j] >= 0x30 && b[j] <= 0x39 }
            if i < b.count, b[i] == 0x2D { i += 1 }
            guard ziffer(i) else { throw falsch() }
            if b[i] == 0x30 { i += 1 } else { while ziffer(i) { i += 1 } }
            if i < b.count, b[i] == 0x2E { i += 1; guard ziffer(i) else { throw falsch() }; while ziffer(i) { i += 1 } }
            if i < b.count, b[i] | 0x20 == 0x65 {
                i += 1
                if i < b.count, b[i] == 0x2B || b[i] == 0x2D { i += 1 }
                guard ziffer(i) else { throw falsch() }
                while ziffer(i) { i += 1 }
            }
            guard let z = Double(String(decoding: b[a..<i], as: UTF8.self)) else { throw falsch() }
            return .zahl(z)
        }

        mutating func vier() throws -> UInt32 {
            guard i + 4 <= b.count else { throw falsch() }
            var v: UInt32 = 0
            for _ in 0..<4 {
                let c = b[i]
                switch c {
                case 0x30...0x39: v = v << 4 | UInt32(c - 0x30)
                case 0x41...0x46: v = v << 4 | UInt32(c - 0x41 + 10)
                case 0x61...0x66: v = v << 4 | UInt32(c - 0x61 + 10)
                default: throw falsch()
                }
                i += 1
            }
            return v
        }

        mutating func zeichenkette() throws -> String {
            i += 1
            var a = i, z: [UInt8] = []
            while true {
                guard i < b.count else { throw falsch() }
                let c = b[i]
                if c == 0x22 {
                    // Der häufige Fall ohne Umschreibung kommt ohne Zwischenspeicher aus.
                    if z.isEmpty { let t = String(decoding: b[a..<i], as: UTF8.self); i += 1; return t }
                    z += b[a..<i]; i += 1
                    return String(decoding: z, as: UTF8.self)
                }
                guard c >= 0x20 else { throw falsch() }
                guard c == 0x5C else { i += 1; continue }
                z += b[a..<i]
                i += 1
                guard i < b.count else { throw falsch() }
                let e = b[i]
                i += 1
                switch e {
                case 0x22, 0x5C, 0x2F: z.append(e)
                case 0x62: z.append(8)
                case 0x66: z.append(12)
                case 0x6E: z.append(10)
                case 0x72: z.append(13)
                case 0x74: z.append(9)
                case 0x75:
                    var u = try vier()
                    if (0xD800..<0xDC00).contains(u), i + 1 < b.count, b[i] == 0x5C, b[i + 1] == 0x75 {
                        let merk = i
                        i += 2
                        let v = try vier()
                        if (0xDC00..<0xE000).contains(v) { u = 0x10000 + (u - 0xD800) << 10 + (v - 0xDC00) } else { i = merk }
                    }
                    z += Array(String(Character(Unicode.Scalar(u) ?? "\u{FFFD}")).utf8)
                default: throw falsch()
                }
                a = i
            }
        }
    }
}

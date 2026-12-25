import Foundation

/// Beliebiger JSON-Wert. Claude-Antworten werden damit unverändert in den Verlauf übernommen: Denkblöcke müssen genau so
/// zurückgeschickt werden, wie sie kamen, auch mit Feldern, die diese App nicht kennt.
public enum JSONWert: Equatable, Sendable {
    case null
    case wahr(Bool)
    case ganz(Int)
    case zahl(Double)
    case text(String)
    case liste([JSONWert])
    case objekt([String: JSONWert])

    public subscript(_ schluessel: String) -> JSONWert? {
        if case .objekt(let o) = self { return o[schluessel] }
        return nil
    }

    public var alsText: String? { if case .text(let t) = self { return t }; return nil }
    public var alsListe: [JSONWert]? { if case .liste(let l) = self { return l }; return nil }
    public var alsObjekt: [String: JSONWert]? { if case .objekt(let o) = self { return o }; return nil }
    public var alsBool: Bool? { if case .wahr(let b) = self { return b }; return nil }
    public var alsZahl: Double? {
        switch self {
        case .ganz(let i): return Double(i)
        case .zahl(let d): return d
        default: return nil
        }
    }
    public var alsGanz: Int? {
        switch self {
        case .ganz(let i): return i
        case .zahl(let d) where d == d.rounded() && abs(d) < 1e15: return Int(d)
        default: return nil
        }
    }

    public static func lesen(_ text: String) throws -> JSONWert {
        try JSONDecoder().decode(JSONWert.self, from: Data(text.utf8))
    }

    /// Schlüssel sortiert: Gleicher Inhalt ergibt immer gleiche Bytes, sonst greift der Zwischenspeicher der API nicht.
    public func daten() throws -> Data {
        let e = JSONEncoder()
        e.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return try e.encode(self)
    }

    public func alsJSONText() -> String {
        (try? daten()).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
    }
}

extension JSONWert: Codable {
    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .wahr(b) }
        else if let i = try? c.decode(Int.self) { self = .ganz(i) }
        else if let d = try? c.decode(Double.self) { self = .zahl(d) }
        else if let t = try? c.decode(String.self) { self = .text(t) }
        else if let l = try? c.decode([JSONWert].self) { self = .liste(l) }
        else { self = .objekt(try c.decode([String: JSONWert].self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .wahr(let b): try c.encode(b)
        case .ganz(let i): try c.encode(i)
        case .zahl(let d): try c.encode(d)
        case .text(let t): try c.encode(t)
        case .liste(let l): try c.encode(l)
        case .objekt(let o): try c.encode(o)
        }
    }
}

extension JSONWert: ExpressibleByStringLiteral, ExpressibleByIntegerLiteral, ExpressibleByFloatLiteral,
                    ExpressibleByBooleanLiteral, ExpressibleByArrayLiteral, ExpressibleByDictionaryLiteral {
    public init(stringLiteral value: String) { self = .text(value) }
    public init(integerLiteral value: Int) { self = .ganz(value) }
    public init(floatLiteral value: Double) { self = .zahl(value) }
    public init(booleanLiteral value: Bool) { self = .wahr(value) }
    public init(arrayLiteral elements: JSONWert...) { self = .liste(elements) }
    public init(dictionaryLiteral elements: (String, JSONWert)...) {
        self = .objekt(Dictionary(elements, uniquingKeysWith: { _, neu in neu }))
    }
}

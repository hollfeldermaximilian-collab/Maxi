import Foundation

/// Was während eines Laufs zur Seite geht.
public enum Laufereignis: Sendable, Equatable {
    /// Rohes Ereignis des Modells, wie es die Schnittstelle liefert (`content_block_delta` …).
    case strom(Wert)
    /// Das Modell möchte ein Werkzeug der Seite benutzen. Die Antwort kommt über `antwort`.
    case werkzeug(id: String, name: String, eingabe: Wert)
    /// Ende, mit Fehler oder ohne. `code` wie bei `sample` auf claude.ai; leer heißt: nur der Satz zählt.
    case ende(Lauffehler?)
}

public struct Lauffehler: Error, Equatable, Sendable {
    public let code: String, satz: String
    public init(_ code: String, _ satz: String) { self.code = code; self.satz = satz }
    public var wert: Wert { ["code": .text(code), "satz": .text(satz)] }

    public static let abgebrochen = Lauffehler("cancelled", "Abgebrochen.")
    public static let kontingent = Lauffehler("rate_limited", "Das Kontingent ist vorerst erschöpft.")
    public static func aus(_ e: Error) -> Lauffehler {
        if let e = e as? Lauffehler { return e }
        if e is CancellationError { return .abgebrochen }
        if let e = e as? IonFehler { return e.code == "abgebrochen" ? .abgebrochen : Lauffehler(e.code == "netz" ? "netz" : "", e.satz) }
        return Lauffehler("", (e as NSError).localizedDescription)
    }
}

public struct Verstandsstand: Equatable, Sendable {
    public var art: String, name: String, bereit: Bool, hinweis: String
    public init(art: String, name: String, bereit: Bool, hinweis: String = "") {
        self.art = art; self.name = name; self.bereit = bereit; self.hinweis = hinweis
    }
    public var wert: Wert { ["art": .text(art), "name": .text(name), "bereit": .ja(bereit), "hinweis": .text(hinweis)] }
    public static let keiner = Verstandsstand(art: "", name: "", bereit: false, hinweis: "Noch kein Verstand eingerichtet. Feste Befehle gehen auch so.")
}

/// Eine Quelle für Antworten: Claude Code, der eigene Schlüssel, der gekoppelte Mac, das Modell auf dem Gerät.
public protocol Verstandsquelle: AnyObject, Sendable {
    var art: String { get }
    /// `true`: Die Seite führt Werkzeuge aus und fragt selbst weiter. `false`: Die Quelle führt die Schleife und meldet Werkzeugrufe.
    var seiteFuehrt: Bool { get }
    func stand() async -> Verstandsstand
    func beginne(_ lauf: String, _ anfrage: Wert, _ melde: @escaping @Sendable (Laufereignis) -> Void)
    func antwort(_ lauf: String, id: String, inhalt: String, fehler: Bool)
    func halt(_ lauf: String)
    func vorwaermen(_ anfrage: Wert)
}
public extension Verstandsquelle {
    func antwort(_ lauf: String, id: String, inhalt: String, fehler: Bool) {}
    func vorwaermen(_ anfrage: Wert) {}
}

/// Wählt die beste bereite Quelle, führt Buch über laufende Anfragen und bündelt Ereignisse für die Seite.
public final class Verstand: @unchecked Sendable {
    public typealias Melder = @Sendable (_ name: String, _ daten: Wert) -> Void
    private let sperre = NSLock()
    private let bote = DispatchQueue(label: "ion.verstand", qos: .userInitiated)
    private var quellen: [any Verstandsquelle]
    private var laeufe: [String: Lauf] = [:]
    private var zuletztBereit: (quelle: (any Verstandsquelle)?, stand: Verstandsstand, zeit: Date)?
    private let melde: Melder
    /// So lange sammelt ein Bündel, bevor es zur Seite geht. Der erste Text geht sofort.
    private let buendel: TimeInterval

    private final class Lauf {
        let quelle: any Verstandsquelle
        var wartend: [Wert] = []
        var geplant = false
        var kam = false
        init(_ q: any Verstandsquelle) { quelle = q }
    }

    public init(quellen: [any Verstandsquelle], buendel: TimeInterval = 0.025, melde: @escaping Melder) {
        self.quellen = quellen
        self.buendel = buendel
        self.melde = melde
    }

    private func mit<T>(_ f: () -> T) -> T { sperre.lock(); defer { sperre.unlock() }; return f() }

    public func vergiss() { mit { zuletztBereit = nil } }

    /// Erste bereite Quelle in der festgelegten Reihenfolge; ist keine bereit, der Stand der ersten mit ihrem Hinweis.
    public func stand(frisch: Bool = true) async -> Verstandsstand { await waehle(frisch: frisch).1 }

    private func waehle(frisch: Bool) async -> ((any Verstandsquelle)?, Verstandsstand) {
        if !frisch, let z = mit({ zuletztBereit }), z.quelle != nil, Date().timeIntervalSince(z.zeit) < 600 { return (z.quelle, z.stand) }
        var erste: Verstandsstand?
        for q in mit({ quellen }) {
            let s = await q.stand()
            if s.bereit { mit { zuletztBereit = (q, s, Date()) }; return (q, s) }
            if erste == nil, !s.art.isEmpty { erste = s }
        }
        let s = erste ?? .keiner
        mit { zuletztBereit = (nil, s, Date()) }
        return (nil, s)
    }

    /// Beginnt einen Lauf und kehrt sofort zurück. Alles Weitere kommt als Ereignis.
    public func senden(_ lauf: String, _ anfrage: Wert) async throws -> Wert {
        guard !lauf.isEmpty, mit({ laeufe[lauf] == nil }) else { throw IonFehler.fehler("Diese Anfrage läuft schon.") }
        let (q, s) = await waehle(frisch: false)
        guard let q else { throw IonFehler.nichtDa(s.hinweis.isEmpty ? Verstandsstand.keiner.hinweis : s.hinweis) }
        beginne(lauf, anfrage, q)
        return ["art": .text(q.art), "schleife": q.seiteFuehrt ? "seite" : "dort", "name": .text(s.name)]
    }

    public func beginne(_ lauf: String, _ anfrage: Wert, _ q: any Verstandsquelle) {
        mit { laeufe[lauf] = Lauf(q) }
        q.beginne(lauf, anfrage) { [weak self] e in self?.bote.async { [weak self] in self?.nimm(lauf, e) } }
    }

    /// Läuft nur auf `bote`, damit die Reihenfolge der Bündel stimmt.
    private func nimm(_ lauf: String, _ e: Laufereignis) {
        guard let l = mit({ laeufe[lauf] }) else { return }
        switch e {
        case .strom(let w):
            l.wartend.append(w)
            if !l.kam, w["type"].alsText == "content_block_delta" { l.kam = true; leere(lauf, l); return }
            guard !l.geplant else { return }
            l.geplant = true
            bote.asyncAfter(deadline: .now() + buendel) { [weak self] in self?.leere(lauf, l) }
        case .werkzeug(let id, let name, let eingabe):
            leere(lauf, l)
            melde("verstand.werkzeug", ["lauf": .text(lauf), "id": .text(id), "name": .text(name), "eingabe": eingabe])
        case .ende(let f):
            leere(lauf, l)
            mit { _ = laeufe.removeValue(forKey: lauf) }
            melde("verstand.ende", .aus(["lauf": .text(lauf), "fehler": f?.wert]))
        }
    }

    private func leere(_ lauf: String, _ l: Lauf) {
        l.geplant = false
        guard !l.wartend.isEmpty else { return }
        melde("verstand.strom", ["lauf": .text(lauf), "e": .liste(l.wartend)])
        l.wartend = []
    }

    public func antwort(_ lauf: String, id: String, inhalt: String, fehler: Bool) {
        mit { laeufe[lauf]?.quelle }?.antwort(lauf, id: id, inhalt: inhalt, fehler: fehler)
    }
    public func halt(_ lauf: String) { mit { laeufe[lauf]?.quelle }?.halt(lauf) }
    public func vorwaermen(_ anfrage: Wert) async { await waehle(frisch: false).0?.vorwaermen(anfrage) }
}

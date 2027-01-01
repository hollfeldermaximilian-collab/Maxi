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
        if let e = e as? LeoFehler { return e.code == "abgebrochen" ? .abgebrochen : Lauffehler(e.code == "netz" ? "netz" : "", e.satz) }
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

/// Eine Quelle für Antworten: Claude Code, der eigene Schlüssel für Claude oder der für OpenAI.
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
    private var zuletztBereit: [String: (quelle: any Verstandsquelle, stand: Verstandsstand, zeit: Date)] = [:]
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

    public func vergiss() { mit { zuletztBereit = [:] } }

    /// Zu welchem Anbieter eine Quelle gehört.
    private static func gehirn(_ q: any Verstandsquelle) -> String { q.art == "openai" ? "openai" : "claude" }

    /// Erste bereite Quelle in der festgelegten Reihenfolge; ist keine bereit, der Stand der ersten mit ihrem Hinweis.
    public func stand(frisch: Bool = true) async -> Verstandsstand { await waehle(frisch: frisch).1 }

    /// Dasselbe, dazu beide Anbieter einzeln. So weiß die Seite, wen sie womit beauftragen kann.
    public func standAlle() async -> Wert {
        async let o = waehle(frisch: true, "openai", nur: true).1, c = waehle(frisch: true, "claude", nur: true).1
        let (openai, claude) = await (o, c)
        var w = (claude.bereit ? claude : openai.bereit ? openai : claude).wert
        w["gehirne"] = ["openai": openai.wert, "claude": claude.wert]
        return w
    }

    /// - Parameter gehirn: Der gewünschte Anbieter kommt zuerst an die Reihe; der andere nur, wenn er nicht kann und `nur` es nicht verbietet.
    private func waehle(frisch: Bool, _ gehirn: String = "", nur: Bool = false) async -> ((any Verstandsquelle)?, Verstandsstand) {
        // OpenAI steht nie im Gedächtnis: Das Tageslimit kann jederzeit erreicht sein, und nachsehen kostet nichts.
        if !frisch, gehirn != "openai", let z = mit({ zuletztBereit[gehirn] }), Date().timeIntervalSince(z.zeit) < 600 { return (z.quelle, z.stand) }
        let alle = mit { quellen }, zuerst = gehirn.isEmpty ? alle : alle.filter { Self.gehirn($0) == gehirn }
        var erste: Verstandsstand?
        for q in zuerst + (nur || gehirn.isEmpty ? [] : alle.filter { Self.gehirn($0) != gehirn }) {
            let s = await q.stand()
            if s.bereit {
                if q.art != "openai", gehirn.isEmpty || Self.gehirn(q) == gehirn { mit { zuletztBereit[gehirn] = (q, s, Date()) } }
                return (q, s)
            }
            if erste == nil, !s.art.isEmpty { erste = s }
        }
        mit { zuletztBereit[gehirn] = nil }
        return (nil, erste ?? .keiner)
    }

    /// Beginnt einen Lauf und kehrt sofort zurück. Alles Weitere kommt als Ereignis.
    /// `anfrage.gehirn` nennt den gewünschten Anbieter, `anfrage.nur` verbietet den anderen.
    public func senden(_ lauf: String, _ anfrage: Wert) async throws -> Wert {
        guard !lauf.isEmpty, mit({ laeufe[lauf] == nil }) else { throw LeoFehler.fehler("Diese Anfrage läuft schon.") }
        let g = anfrage["gehirn"].alsText ?? ""
        let (q, s) = await waehle(frisch: false, g == "openai" || g == "claude" ? g : "", nur: anfrage["nur"].alsJa == true)
        guard let q else { throw LeoFehler.nichtDa(s.hinweis.isEmpty ? Verstandsstand.keiner.hinweis : s.hinweis) }
        beginne(lauf, anfrage, q)
        return ["art": .text(q.art), "schleife": q.seiteFuehrt ? "seite" : "dort", "name": .text(s.name), "gehirn": .text(Self.gehirn(q))]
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
    public func vorwaermen(_ anfrage: Wert) async { await waehle(frisch: false, anfrage["gehirn"].alsText ?? "").0?.vorwaermen(anfrage) }
}

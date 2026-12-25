import Foundation

public struct WerkzeugAusgabe: Equatable, Sendable {
    public var text: String
    public var erfolg: Bool
    /// JPEG für Modelle, die Bilder sehen (Bildschirm).
    public var bild: Data?
    public init(_ text: String, erfolg: Bool = true, bild: Data? = nil) {
        self.text = text
        self.erfolg = erfolg
        self.bild = bild
    }
    public static func fehler(_ text: String) -> WerkzeugAusgabe { WerkzeugAusgabe(text, erfolg: false) }
}

public protocol Werkzeugkasten: Sendable {
    func ausfuehren(_ name: String, _ eingabe: JSONWert) async -> WerkzeugAusgabe
}

public enum GespraechsEreignis: Equatable, Sendable {
    case text(String)
    case werkzeugBeginnt(String)
    case werkzeugFertig(String, Bool)
}

/// Führt ein Gespräch: fragt das Gehirn, führt Werkzeuge aus, hält den Verlauf.
/// Der Verlauf wird nur verlängert, nie umgeschrieben: Claude weist sonst seine eigenen Denkblöcke zurück.
/// Scheitert eine Runde, verschwindet sie ganz, damit die nächste Frage nicht über Reste stolpert.
public actor Gespraech {
    public static let hoechstRunden = 8
    /// Ab dieser Größe beginnt still ein neuer Verlauf mit einer Kurzfassung des alten.
    public static let hoechstTokens = 60_000

    private let system: String
    private let werkzeuge: [Werkzeug]
    private let gehirn: Gehirn
    private let kasten: Werkzeugkasten
    private var verlauf: [Nachricht] = []
    private var wortwechsel: [(frage: String, antwort: String)]
    private var tokens = 0
    private var beschaeftigt = false
    /// Was in einer abgebrochenen Runde trotzdem schon geschehen ist (z. B. eine gestellte Erinnerung), damit es nicht doppelt geschieht.
    private var geschehen: [String] = []

    public init(system: String, werkzeuge: [Werkzeug], gehirn: Gehirn, kasten: Werkzeugkasten, vorher: [(frage: String, antwort: String)] = []) {
        self.system = system
        self.werkzeuge = werkzeuge
        self.gehirn = gehirn
        self.kasten = kasten
        self.wortwechsel = Array(vorher.suffix(8))
    }

    var nachrichten: [Nachricht] { verlauf }

    /// - Parameter lage: Aktuelles (Uhrzeit, Gedächtnis, …). Kommt als Systemhinweis hinter die Frage, nicht in den Systemtext,
    ///   damit der Zwischenspeicher gültig bleibt und niemand den Hinweis in einer Nachricht fälschen kann.
    @discardableResult
    public func frage(_ text: String, lage: String, bild: Data? = nil,
                      ereignis: @escaping @Sendable (GespraechsEreignis) -> Void) async throws -> String {
        guard !beschaeftigt else { throw JarvisFehler.beschaeftigt }
        beschaeftigt = true
        defer { beschaeftigt = false }
        if tokens > Self.hoechstTokens { verlauf = []; tokens = 0 }
        let sicherung = verlauf, alteTokens = tokens
        do {
            var hinweis = lage
            if !geschehen.isEmpty {
                hinweis += "\n\nBereits ausgeführt, obwohl die vorige Antwort abbrach (nicht wiederholen): " + geschehen.joined(separator: "; ")
            }
            if verlauf.isEmpty, !wortwechsel.isEmpty {
                hinweis += "\n\nZuletzt besprochen (Wortlaut gekürzt):\n" + wortwechsel.map {
                    "Nutzer: \($0.frage.prefix(400))\nJarvis: \($0.antwort.prefix(600))"
                }.joined(separator: "\n")
            }
            var bloecke: [JSONWert] = []
            if let bild { bloecke.append(Self.bildblock(bild)) }
            bloecke.append(["type": "text", "text": .text(text)])
            verlauf.append(Nachricht(.user, bloecke))
            if !hinweis.isEmpty { verlauf.append(.text(.system, hinweis)) }
            let antwort = try await runden(ereignis)
            wortwechsel = Array((wortwechsel + [(text, antwort)]).suffix(8))
            geschehen = []
            return antwort
        } catch {
            verlauf = sicherung
            tokens = alteTokens
            throw error
        }
    }

    private func runden(_ ereignis: @escaping @Sendable (GespraechsEreignis) -> Void) async throws -> String {
        var gesagt: [String] = []
        for runde in 1...Self.hoechstRunden {
            try Task.checkCancellation()
            // In der letzten Runde ohne Werkzeuge wäre der Verlauf nicht mehr derselbe; stattdessen endet sie mit einem Hinweis.
            let a = try await gehirn.antworte(GehirnAnfrage(system: system, verlauf: verlauf, werkzeuge: werkzeuge)) {
                ereignis(.text($0))
            }
            tokens = max(tokens, a.eingabeTokens + a.ausgabeTokens)
            if a.stop == .abgelehnt { throw JarvisFehler.abgelehnt }
            let rufe = a.bloecke.filter { $0["type"]?.alsText == "tool_use" }
            if a.stop == .laenge, !rufe.isEmpty { throw JarvisFehler.zuLang }
            if case .sonstig = a.stop, !rufe.isEmpty { throw JarvisFehler.unlesbar }

            let text = Nachricht(.assistant, a.bloecke).text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty { gesagt.append(text) }
            guard !a.bloecke.isEmpty else { throw JarvisFehler.unlesbar }
            verlauf.append(Nachricht(.assistant, a.bloecke))

            if a.stop == .pause { continue }
            guard a.stop == .werkzeug, !rufe.isEmpty else {
                if gesagt.isEmpty { throw JarvisFehler.unlesbar }
                return gesagt.joined(separator: "\n\n")
            }
            var ergebnisse: [JSONWert] = []
            for r in rufe { ergebnisse.append(await ausfuehren(r, letzteRunde: runde == Self.hoechstRunden, ereignis)) }
            try Task.checkCancellation()
            verlauf.append(Nachricht(.user, ergebnisse))
            if !text.isEmpty { ereignis(.text("\n\n")) }
        }
        throw JarvisFehler.nichtVerfuegbar("Ich habe mich darin verlaufen und lieber angehalten. Bitte fragen Sie in kleineren Schritten.")
    }

    private func ausfuehren(_ ruf: JSONWert, letzteRunde: Bool,
                            _ ereignis: @escaping @Sendable (GespraechsEreignis) -> Void) async -> JSONWert {
        let id = ruf["id"] ?? "", name = ruf["name"]?.alsText ?? "", eingabe = ruf["input"] ?? [:]
        func ergebnis(_ inhalt: JSONWert, fehler: Bool) -> JSONWert {
            var o: [String: JSONWert] = ["type": "tool_result", "tool_use_id": id, "content": inhalt]
            if fehler { o["is_error"] = true }
            return .objekt(o)
        }
        if Task.isCancelled || letzteRunde { return ergebnis("Nicht ausgeführt.", fehler: true) }
        if let roh = eingabe["INVALID_JSON"] { return ergebnis(.text(JSONWert.objekt(["INVALID_JSON": roh]).alsJSONText()), fehler: true) }
        guard let w = werkzeuge.first(where: { $0.name == name }) else { return ergebnis("Dieses Werkzeug gibt es nicht.", fehler: true) }
        if let mangel = w.pruefe(eingabe) { return ergebnis(.text("Eingabe ungültig: \(mangel)"), fehler: true) }
        ereignis(.werkzeugBeginnt(name))
        let a = await kasten.ausfuehren(name, eingabe)
        ereignis(.werkzeugFertig(name, a.erfolg))
        if a.erfolg, w.wirkt { geschehen.append("\(name) \(eingabe.alsJSONText().prefix(300))") }
        if let bild = a.bild, gehirn.siehtBilder {
            return ergebnis([Self.bildblock(bild), ["type": "text", "text": .text(a.text)]], fehler: !a.erfolg)
        }
        return ergebnis(.text(a.text), fehler: !a.erfolg)
    }

    static func bildblock(_ jpeg: Data) -> JSONWert {
        ["type": "image", "source": ["type": "base64", "media_type": "image/jpeg", "data": .text(jpeg.base64EncodedString())]]
    }
}

import Foundation

/// Eine Nachricht im Verlauf. Die Blöcke haben die Form der Claude-Schnittstelle (`text`, `tool_use`, `tool_result`, …);
/// andere Gehirne übersetzen sie.
public struct Nachricht: Codable, Equatable, Sendable {
    public enum Rolle: String, Codable, Sendable { case user, assistant, system }
    public var rolle: Rolle
    public var bloecke: [JSONWert]

    public init(_ rolle: Rolle, _ bloecke: [JSONWert]) {
        self.rolle = rolle
        self.bloecke = bloecke
    }

    public static func text(_ rolle: Rolle, _ text: String) -> Nachricht {
        Nachricht(rolle, [["type": "text", "text": .text(text)]])
    }

    public var text: String {
        bloecke.filter { $0["type"]?.alsText == "text" }.compactMap { $0["text"]?.alsText }.joined()
    }
}

public enum StopGrund: Equatable, Sendable {
    case fertig, werkzeug, laenge, abgelehnt, pause
    case sonstig(String)

    init(claude: String?) {
        switch claude {
        case "end_turn", "stop_sequence", nil: self = .fertig
        case "tool_use": self = .werkzeug
        case "max_tokens", "model_context_window_exceeded": self = .laenge
        case "refusal": self = .abgelehnt
        case "pause_turn": self = .pause
        case .some(let s): self = .sonstig(s)
        }
    }
}

public struct GehirnAnfrage: Sendable {
    public var system: String
    public var verlauf: [Nachricht]
    public var werkzeuge: [Werkzeug]
    public init(system: String, verlauf: [Nachricht], werkzeuge: [Werkzeug]) {
        self.system = system
        self.verlauf = verlauf
        self.werkzeuge = werkzeuge
    }
}

public struct GehirnAntwort: Equatable, Sendable {
    public var bloecke: [JSONWert]
    public var stop: StopGrund
    public var eingabeTokens: Int
    public var ausgabeTokens: Int
    public var modell: String
    public init(bloecke: [JSONWert], stop: StopGrund, eingabeTokens: Int = 0, ausgabeTokens: Int = 0, modell: String = "") {
        self.bloecke = bloecke
        self.stop = stop
        self.eingabeTokens = eingabeTokens
        self.ausgabeTokens = ausgabeTokens
        self.modell = modell
    }
}

/// Austauschbares Sprachmodell: Claude (mit Schlüssel), das eigene OpenJarvis zu Hause oder Apples Modell auf dem iPhone.
public protocol Gehirn: Sendable {
    /// Kann das Modell Bilder sehen? Sonst liest das iPhone den Bildschirm selbst und liefert Text.
    var siehtBilder: Bool { get }
    func antworte(_ anfrage: GehirnAnfrage, beiText: @escaping @Sendable (String) -> Void) async throws -> GehirnAntwort
}

public enum JarvisFehler: Error, Equatable, Sendable {
    case schluesselFehlt
    case schluesselFalsch
    case guthabenLeer
    case zuVieleAnfragen
    case ueberlastet
    case offline
    case zeitlimit
    case abgelehnt
    case zuLang
    case beschaeftigt
    case unlesbar
    case server(Int, String)
    case nichtVerfuegbar(String)

    /// Was Jarvis dazu sagt. Ohne Fachbegriffe, mit dem nächsten Schritt.
    public var satz: String {
        switch self {
        case .schluesselFehlt: return "Mir fehlt der Schlüssel für Claude. Er lässt sich in den Einstellungen unter „Gehirn“ hinterlegen."
        case .schluesselFalsch: return "Claude weist den hinterlegten Schlüssel zurück. Bitte prüfen Sie ihn in den Einstellungen unter „Gehirn“."
        case .guthabenLeer: return "Das Guthaben Ihres Claude-Kontos ist erschöpft. Aufladen lässt es sich in der Claude Console."
        case .zuVieleAnfragen: return "Claude bittet um etwas Geduld: zu viele Anfragen in kurzer Zeit. In einer Minute sollte es wieder gehen."
        case .ueberlastet: return "Claude ist derzeit überlastet. Ein zweiter Versuch in Kürze genügt meist."
        case .offline: return "Ich erreiche den Server nicht. Die Internetverbindung wäre mein erster Verdacht."
        case .zeitlimit: return "Die Antwort blieb aus. Ich habe den Versuch abgebrochen."
        case .abgelehnt: return "Diese Anfrage hat Claude abgelehnt. Eine andere Formulierung hilft gelegentlich."
        case .zuLang: return "Die Antwort wurde zu lang und bricht hier ab."
        case .beschaeftigt: return "Einen Moment noch, ich bin bei der vorigen Frage."
        case .unlesbar: return "Die Antwort kam beschädigt an. Bitte noch einmal."
        case .server(let code, let text):
            let kurz = text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200)
            return "Der Server meldet einen Fehler (\(code))." + (kurz.isEmpty ? "" : " Im Wortlaut: \(kurz)")
        case .nichtVerfuegbar(let grund): return grund
        }
    }
}

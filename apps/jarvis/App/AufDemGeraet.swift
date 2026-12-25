import Foundation
import JarvisKern
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Apples eingebautes Sprachmodell (Apple Intelligence, ab iOS 26): ohne Schlüssel, ohne Kosten, ohne Internet.
enum AufDemGeraet {
    /// nil, wenn dieses iPhone es nicht hat.
    @MainActor
    static func dialog(system: String, kasten: any Werkzeugkasten, vorher: [(frage: String, antwort: String)]) -> (any Dialog)? {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *), case .available = SystemLanguageModel.default.availability,
           SystemLanguageModel.default.supportsLocale(Locale(identifier: "de_DE")) {
            return LokalerDialog(system: system, kasten: kasten, vorher: vorher)
        }
        #endif
        return nil
    }

    /// Für die Einstellungen: Warum geht es nicht?
    static var stand: String {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            switch SystemLanguageModel.default.availability {
            case .available: return "Bereit. Kostenlos und ohne Internet."
            case .unavailable(.deviceNotEligible): return "Dieses iPhone hat kein eingebautes Sprachmodell. Feste Befehle wie „Ruf Papa an“ gehen trotzdem."
            case .unavailable(.appleIntelligenceNotEnabled): return "Bitte schalten Sie Apple Intelligence in den iOS-Einstellungen ein."
            case .unavailable(.modelNotReady): return "iOS lädt das Modell noch. Später erneut versuchen."
            default: return "Derzeit nicht verfügbar."
            }
        }
        #endif
        return "Dafür ist iOS 26 nötig. Feste Befehle wie „Ruf Papa an“ gehen trotzdem."
    }
}

#if canImport(FoundationModels)
@available(iOS 26.0, *)
actor LokalerDialog: Dialog {
    private let system: String
    private let kasten: any Werkzeugkasten
    private var wortwechsel: [(frage: String, antwort: String)]
    private var sitzung: LanguageModelSession?
    private let melder = Melder()

    init(system: String, kasten: any Werkzeugkasten, vorher: [(frage: String, antwort: String)]) {
        self.system = system
        self.kasten = kasten
        self.wortwechsel = Array(vorher.suffix(2))
    }

    /// Das Modell fasst wenig Text. Ist es voll, beginnt ein neues Gespräch mit einer Kurzfassung.
    private func neu() throws -> LanguageModelSession {
        var anweisung = system
        if !wortwechsel.isEmpty {
            anweisung += "\n\nZuletzt:\n" + wortwechsel.map { "Nutzer: \($0.frage.prefix(200))\nJarvis: \($0.antwort.prefix(200))" }.joined(separator: "\n")
        }
        let werkzeuge: [any Tool] = try Werkzeuge.knapp.map { try LokalesWerkzeug($0, kasten, melder) }
        return LanguageModelSession(tools: werkzeuge, instructions: anweisung)
    }

    func frage(_ text: String, lage: String, bild: Data?, ereignis: @escaping @Sendable (GespraechsEreignis) -> Void) async throws -> String {
        melder.ereignis = ereignis
        let eingabe = "\(lage.prefix(1200))\n\nFrage: \(text)"
        for versuch in 0..<2 {
            let s: LanguageModelSession
            if let da = sitzung { s = da } else { s = try neu() }
            sitzung = s
            var bisher = ""
            do {
                for try await teil in s.streamResponse(to: eingabe) {
                    let ganz = teil.content
                    if ganz.count > bisher.count { ereignis(.text(String(ganz.dropFirst(bisher.count)))) }
                    bisher = ganz
                }
                wortwechsel = Array((wortwechsel + [(text, bisher)]).suffix(2))
                return bisher
            } catch is CancellationError {
                sitzung = nil
                throw CancellationError()
            } catch {
                sitzung = nil
                // iOS 26 und 27 melden dasselbe mit verschiedenen Fehlertypen; die Namen der Fälle überschneiden sich.
                let f = String(describing: error)
                #if DEBUG
                NSLog("Apples Modell: %@", f)
                #endif
                if f.contains("ontextWindowSize") || f.contains("contextSizeExceeded") {
                    if versuch == 0, bisher.isEmpty { continue }
                    throw JarvisFehler.zuLang
                }
                if f.contains("guardrailViolation") || f.contains("refusal") { throw JarvisFehler.abgelehnt }
                if f.contains("unsupportedLanguage") { throw JarvisFehler.nichtVerfuegbar("Apples Modell spricht auf diesem iPhone noch kein Deutsch.") }
                throw JarvisFehler.nichtVerfuegbar("Das eingebaute Modell kam nicht zurecht. Mit Claude ginge es vermutlich.")
            }
        }
        throw JarvisFehler.zuLang
    }
}

/// Die Werkzeuge gehören zur Sitzung, die Meldungen zur jeweiligen Frage.
@available(iOS 26.0, *)
private final class Melder: @unchecked Sendable {
    private let sperre = NSLock()
    private var _ereignis: (@Sendable (GespraechsEreignis) -> Void)?
    var ereignis: (@Sendable (GespraechsEreignis) -> Void)? {
        get { sperre.withLock { _ereignis } }
        set { sperre.withLock { _ereignis = newValue } }
    }
}

/// Reicht unsere Werkzeuge an Apples Modell weiter; das Schema entsteht zur Laufzeit aus derselben Beschreibung wie für Claude.
@available(iOS 26.0, *)
private struct LokalesWerkzeug: Tool {
    typealias Arguments = GeneratedContent
    let name: String
    let description: String
    let parameters: GenerationSchema
    private let werkzeug: Werkzeug
    private let kasten: any Werkzeugkasten
    private let melder: Melder

    init(_ w: Werkzeug, _ kasten: any Werkzeugkasten, _ melder: Melder) throws {
        name = w.name
        description = w.beschreibung
        werkzeug = w
        self.kasten = kasten
        self.melder = melder
        let pflicht = Set((w.schema["required"]?.alsListe ?? []).compactMap(\.alsText))
        let felder = (w.schema["properties"]?.alsObjekt ?? [:]).sorted { $0.key < $1.key }.map { n, f in
            let s: DynamicGenerationSchema
            if let auswahl = f["enum"]?.alsListe?.compactMap(\.alsText) { s = DynamicGenerationSchema(name: "\(w.name)_\(n)", anyOf: auswahl) }
            else if f["type"]?.alsText == "integer" { s = DynamicGenerationSchema(type: Int.self) }
            else { s = DynamicGenerationSchema(type: String.self) }
            return DynamicGenerationSchema.Property(name: n, description: f["description"]?.alsText, schema: s, isOptional: !pflicht.contains(n))
        }
        parameters = try GenerationSchema(root: DynamicGenerationSchema(name: w.name, properties: felder), dependencies: [])
    }

    func call(arguments: GeneratedContent) async throws -> String {
        guard let e = try? JSONWert.lesen(arguments.jsonString) else { return "Eingabe unlesbar." }
        // Leere Angaben lässt dieses Modell gern stehen; sie zählen als weggelassen.
        let sauber = JSONWert.objekt((e.alsObjekt ?? [:]).filter { $0.value != .null && $0.value != "" })
        if let mangel = werkzeug.pruefe(sauber) { return "Eingabe ungültig: \(mangel)" }
        melder.ereignis?(.werkzeugBeginnt(name))
        let a = await kasten.ausfuehren(name, sauber)
        melder.ereignis?(.werkzeugFertig(name, a.erfolg))
        return a.text
    }
}
#endif

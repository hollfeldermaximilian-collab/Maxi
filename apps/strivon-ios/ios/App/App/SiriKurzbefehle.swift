import Foundation
import UIKit
import AppIntents
import Capacitor
import WidgetKit

// Siri-Kurzbefehle (App Intents, ab iOS 16): „Wasser eintragen“, „Training starten“, „Essen fotografieren“,
// „Barcode scannen“ und „Wie viele Kalorien habe ich noch“.
// - Wasser geht ohne die App zu öffnen: Die Menge landet in einer Warteschlange im App-Group-Speicher (und sofort im
//   Datenstand der Widgets); beim nächsten Öffnen übernimmt die Web-App sie (core/siri.js → StrivonSiri.abholen/bestaetigen).
// - Kurzbefehle, die die App brauchen, öffnen sie und legen eine Aktion ab, die die Web-App beim Start/Fortsetzen abholt.
// - „Kalorien übrig“ liest nur den Datenstand der Widgets (Ziel + Bewegung − Gegessenes). Nichts verlässt das iPhone.

enum StrivonSiriSpeicher {
    static let wasserKey = "strivon.siri.wasser"
    static let aktionKey = "strivon.siri.aktion"
    static let widgetDatenKey = "strivon.widget.daten"
    static let geaendert = Notification.Name("StrivonSiriAusstehend")

    /// App-Group-Speicher (geteilt mit den Widgets); fehlt er, bleibt es beim Speicher der App.
    static var speicher: UserDefaults {
        if let id = Bundle.main.object(forInfoDictionaryKey: "StrivonAppGroup") as? String,
           id.hasPrefix("group."), !id.contains("$("), let s = UserDefaults(suiteName: id) {
            return s
        }
        return UserDefaults.standard
    }

    static func tag(_ d: Date = Date()) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone.current
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: d)
    }

    static func isoJetzt() -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.string(from: Date())
    }

    static func wasserListe() -> [[String: Any]] {
        guard let text = speicher.string(forKey: wasserKey), let data = text.data(using: .utf8),
              let liste = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else { return [] }
        return liste
    }

    static func wasserSpeichern(_ liste: [[String: Any]]) {
        if liste.isEmpty {
            speicher.removeObject(forKey: wasserKey)
        } else if let data = try? JSONSerialization.data(withJSONObject: liste), let text = String(data: data, encoding: .utf8) {
            speicher.set(text, forKey: wasserKey)
        }
    }

    /// Wasser in die Warteschlange und – wenn der Datenstand von heute ist – gleich in die Widgets. Rückgabe: Summe heute (ml) oder nil.
    @discardableResult
    static func wasserEintragen(_ ml: Int) -> Double? {
        var liste = wasserListe()
        liste.append(["id": UUID().uuidString, "ml": ml, "zeit": isoJetzt(), "tag": tag()])
        if liste.count > 200 { liste.removeFirst(liste.count - 200) }
        wasserSpeichern(liste)
        var summe: Double? = nil
        if let text = speicher.string(forKey: widgetDatenKey), let data = text.data(using: .utf8),
           var objekt = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
           (objekt["tag"] as? String) == tag() {
            var heute = objekt["heute"] as? [String: Any] ?? [:]
            let neu = ((heute["wasser_ml"] as? NSNumber)?.doubleValue ?? 0) + Double(ml)
            heute["wasser_ml"] = neu
            objekt["heute"] = heute
            if let neuData = try? JSONSerialization.data(withJSONObject: objekt), let neuText = String(data: neuData, encoding: .utf8) {
                speicher.set(neuText, forKey: widgetDatenKey)
                summe = neu
            }
        }
        WidgetCenter.shared.reloadAllTimelines()
        NotificationCenter.default.post(name: geaendert, object: nil)
        return summe
    }

    static func aktionAblegen(_ aktion: String) {
        speicher.set(["aktion": aktion, "zeit": isoJetzt()], forKey: aktionKey)
        NotificationCenter.default.post(name: geaendert, object: nil)
    }

    static func zahl(_ v: Double) -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "de_DE")
        f.numberStyle = .decimal
        f.maximumFractionDigits = 0
        return f.string(from: NSNumber(value: v.rounded())) ?? String(Int(v.rounded()))
    }

    static func liter(_ ml: Double) -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "de_DE")
        f.numberStyle = .decimal
        f.minimumFractionDigits = 0
        f.maximumFractionDigits = 2
        return (f.string(from: NSNumber(value: ml / 1000)) ?? "\(ml / 1000)") + " l"
    }

    /// Antwort auf „Wie viele Kalorien habe ich noch?“ aus dem Datenstand der Widgets.
    static func kalorienAntwort() -> String {
        guard let text = speicher.string(forKey: widgetDatenKey), let data = text.data(using: .utf8),
              let objekt = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            return "Dazu habe ich noch keine Daten. Öffne STRIVON einmal, dann kann ich es dir sagen."
        }
        if let module = objekt["module"] as? [String: Any], (module["essen"] as? Bool) == false {
            return "Das Essen-Tagebuch ist in STRIVON ausgeschaltet."
        }
        let heuteTag = tag()
        let standHeute = (objekt["tag"] as? String) == heuteTag
        let heute = standHeute ? (objekt["heute"] as? [String: Any] ?? [:]) : [:]
        let gegessen = (heute["kcal"] as? NSNumber)?.doubleValue ?? 0
        let bewegung = max(0, (heute["bewegung_kcal"] as? NSNumber)?.doubleValue ?? 0)
        let tage = objekt["tage"] as? [[String: Any]] ?? []
        let ziele = tage.first(where: { ($0["datum"] as? String) == heuteTag })?["ziele"] as? [String: Any]
        guard let ziel = (ziele?["kcal"] as? NSNumber)?.doubleValue, ziel > 0 else {
            return standHeute ? "Heute hast du \(zahl(gegessen)) kcal gegessen. Ein Kalorienziel ist nicht eingestellt."
                : "Heute ist noch nichts eingetragen, und ein Kalorienziel ist nicht eingestellt."
        }
        let budget = ziel + bewegung
        let rest = budget - gegessen
        let woraus = bewegung > 0 ? " (Ziel \(zahl(ziel)) plus \(zahl(bewegung)) Bewegung)" : ""
        if !standHeute { return "Heute ist noch nichts eingetragen – du hast \(zahl(budget)) kcal\(woraus)." }
        if rest >= 0 { return "Du hast heute noch \(zahl(rest)) kcal übrig\(woraus)." }
        return "Du bist heute \(zahl(-rest)) kcal über deinem Budget\(woraus)."
    }
}

// MARK: - Plugin: Web-App holt Siri-Wasser und -Aktionen ab

@objc(StrivonSiriPlugin)
public class StrivonSiriPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StrivonSiriPlugin"
    public let jsName = "StrivonSiri"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "abholen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "bestaetigen", returnType: CAPPluginReturnPromise)
    ]
    private var beobachter: NSObjectProtocol?

    override public func load() {
        beobachter = NotificationCenter.default.addObserver(forName: StrivonSiriSpeicher.geaendert, object: nil, queue: .main) { [weak self] _ in
            self?.notifyListeners("ausstehend", data: [:], retainUntilConsumed: true)
        }
    }

    deinit {
        if let b = beobachter { NotificationCenter.default.removeObserver(b) }
    }

    /// Offenes Siri-Wasser (bleibt bis „bestaetigen“) und die zuletzt abgelegte Aktion (wird beim Abholen entfernt).
    @objc func abholen(_ call: CAPPluginCall) {
        let s = StrivonSiriSpeicher.speicher
        var res: [String: Any] = ["wasser": StrivonSiriSpeicher.wasserListe()]
        if let a = s.dictionary(forKey: StrivonSiriSpeicher.aktionKey) {
            s.removeObject(forKey: StrivonSiriSpeicher.aktionKey)
            res["aktion"] = a
        }
        call.resolve(res)
    }

    /// Übernommenes Wasser aus der Warteschlange entfernen (ids).
    @objc func bestaetigen(_ call: CAPPluginCall) {
        let ids = Set((call.getArray("ids") as? [String]) ?? [])
        if !ids.isEmpty {
            StrivonSiriSpeicher.wasserSpeichern(StrivonSiriSpeicher.wasserListe().filter { !ids.contains(($0["id"] as? String) ?? "") })
        }
        call.resolve(["ok": true])
    }
}

// MARK: - Kurzbefehle

@available(iOS 16.0, *)
struct WasserEintragenIntent: AppIntent {
    static let title: LocalizedStringResource = "Wasser eintragen"
    static let description: IntentDescription? = IntentDescription("Trägt Wasser in STRIVON ein, ohne die App zu öffnen.")
    static let openAppWhenRun: Bool = false

    @Parameter(title: "Menge in ml", default: 250)
    var menge: Int

    static var parameterSummary: some ParameterSummary {
        Summary("\(\.$menge) ml Wasser eintragen")
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let ml = min(3000, max(50, menge))
        let summe = StrivonSiriSpeicher.wasserEintragen(ml)
        let heute = summe.map { " Heute insgesamt \(StrivonSiriSpeicher.liter($0))." } ?? ""
        return .result(dialog: "\(ml) ml Wasser eingetragen.\(heute)")
    }
}

@available(iOS 16.0, *)
struct TrainingStartenIntent: AppIntent {
    static let title: LocalizedStringResource = "Training starten"
    static let description: IntentDescription? = IntentDescription("Öffnet STRIVON und startet das heutige Training aus deinem Plan.")
    static let openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        StrivonSiriSpeicher.aktionAblegen("training")
        return .result()
    }
}

@available(iOS 16.0, *)
struct EssenFotografierenIntent: AppIntent {
    static let title: LocalizedStringResource = "Essen fotografieren"
    static let description: IntentDescription? = IntentDescription("Öffnet die Kamera von STRIVON, um eine Mahlzeit zu fotografieren.")
    static let openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        StrivonSiriSpeicher.aktionAblegen("essen")
        return .result()
    }
}

@available(iOS 16.0, *)
struct BarcodeScannenIntent: AppIntent {
    static let title: LocalizedStringResource = "Barcode scannen"
    static let description: IntentDescription? = IntentDescription("Öffnet den Barcode-Scanner von STRIVON.")
    static let openAppWhenRun: Bool = true

    @MainActor
    func perform() async throws -> some IntentResult {
        StrivonSiriSpeicher.aktionAblegen("barcode")
        return .result()
    }
}

@available(iOS 16.0, *)
struct KalorienUebrigIntent: AppIntent {
    static let title: LocalizedStringResource = "Kalorien übrig"
    static let description: IntentDescription? = IntentDescription("Sagt, wie viele Kalorien heute noch übrig sind (Ziel plus Bewegung minus Gegessenes).")
    static let openAppWhenRun: Bool = false

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let antwort = StrivonSiriSpeicher.kalorienAntwort()
        return .result(dialog: "\(antwort)")
    }
}

@available(iOS 16.0, *)
struct StrivonKurzbefehle: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: WasserEintragenIntent(), phrases: [
            "Wasser in \(.applicationName) eintragen",
            "Trag Wasser in \(.applicationName) ein",
            "\(.applicationName) Wasser eintragen"
        ])
        AppShortcut(intent: TrainingStartenIntent(), phrases: [
            "Training in \(.applicationName) starten",
            "Starte mein Training in \(.applicationName)",
            "\(.applicationName) Training starten"
        ])
        AppShortcut(intent: EssenFotografierenIntent(), phrases: [
            "Essen mit \(.applicationName) fotografieren",
            "\(.applicationName) Essen fotografieren"
        ])
        AppShortcut(intent: BarcodeScannenIntent(), phrases: [
            "Barcode mit \(.applicationName) scannen",
            "\(.applicationName) Barcode scannen"
        ])
        AppShortcut(intent: KalorienUebrigIntent(), phrases: [
            "Wie viele Kalorien habe ich noch in \(.applicationName)",
            "Kalorien übrig in \(.applicationName)",
            "\(.applicationName) Kalorien übrig"
        ])
    }
}

import Foundation
import UIKit
import AVFoundation
import Capacitor
import HealthKit
import AuthenticationServices
import Security
import CryptoKit
import Vision
import ImageIO
import WidgetKit

/// Natives STRIVON-Plugin: Apple Health (nur lesen), „Mit Apple anmelden“,
/// Web-Anmeldung (ASWebAuthenticationSession), ein kleiner Schlüsselbund-Tresor, die geschützte Anzeige von
/// Einmal-Fotos aus den Freunde-Chats (EinmalFoto.swift), der Strichcode-Scanner (BarcodeScanner.swift) und der
/// Datenstand für die Home-Bildschirm-Widgets (StrivonWidgets).
/// Vertrag mit der Web-App: siehe docs/IOS.md („Natives Plugin“). Aufruf in JS: registerPlugin('StrivonNative').
@objc(StrivonNativePlugin)
public class StrivonNativePlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding, ASWebAuthenticationPresentationContextProviding {

    public let identifier = "StrivonNativePlugin"
    public let jsName = "StrivonNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "healthVerfuegbar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "healthErlauben", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "healthLesen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "healthHintergrund", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "appleAnmelden", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "webAnmelden", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tresorSetzen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tresorLesen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tresorLoeschen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "einmalFotoZeigen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "essenErkennen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "textErkennen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "barcodeScannen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "widgetDatenSetzen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pauseZeigen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pauseBeenden", returnType: CAPPluginReturnPromise)
    ]

    private let healthStore = HKHealthStore()
    private var observerQueries: [HKObserverQuery] = []
    private var appleCall: CAPPluginCall?
    private var webSession: ASWebAuthenticationSession?
    private weak var einmalFoto: EinmalFotoViewController?
    private weak var scanner: BarcodeScannerViewController?
    private static let hintergrundKey = "strivon.health.hintergrund"

    override public func load() {
        if UserDefaults.standard.bool(forKey: StrivonNativePlugin.hintergrundKey) {
            startObservers()
        }
    }

    // MARK: - Apple Health

    private static let quantityIds: [HKQuantityTypeIdentifier] = [
        .stepCount, .activeEnergyBurned, .distanceWalkingRunning, .restingHeartRate,
        .heartRateVariabilitySDNN, .bodyMass, .bodyFatPercentage, .vo2Max
    ]

    private var readTypes: Set<HKObjectType> {
        var types = Set<HKObjectType>()
        for id in StrivonNativePlugin.quantityIds {
            if let type = HKObjectType.quantityType(forIdentifier: id) { types.insert(type) }
        }
        if let sleep = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) { types.insert(sleep) }
        types.insert(HKObjectType.workoutType())
        return types
    }

    @objc func healthVerfuegbar(_ call: CAPPluginCall) {
        call.resolve(["verfuegbar": HKHealthStore.isHealthDataAvailable()])
    }

    @objc func healthErlauben(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("Apple Health ist auf diesem Gerät nicht verfügbar.", "nicht_verfuegbar")
            return
        }
        healthStore.requestAuthorization(toShare: Set<HKSampleType>(), read: readTypes) { ok, error in
            if let error = error {
                call.reject(error.localizedDescription, "health_fehler", error)
                return
            }
            call.resolve(["ok": ok])
        }
    }

    private static func dayFormatter() -> DateFormatter {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone.current
        f.dateFormat = "yyyy-MM-dd"
        return f
    }

    @objc func healthLesen(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("Apple Health ist auf diesem Gerät nicht verfügbar.", "nicht_verfuegbar")
            return
        }
        let tage = max(1, min(14, call.getInt("tage") ?? 1))
        let calendar = Calendar.current
        let now = Date()
        let today = calendar.startOfDay(for: now)
        guard let start = calendar.date(byAdding: .day, value: -(tage - 1), to: today) else {
            call.reject("Datum ungültig.", "health_fehler")
            return
        }
        let fmt = StrivonNativePlugin.dayFormatter()
        let lock = DispatchQueue(label: "de.strivon.health.sammeln")
        var days: [String: [String: Any]] = [:]
        var workouts: [[String: Any]] = []
        let group = DispatchGroup()

        func put(_ date: Date, _ key: String, _ value: Double) {
            guard value.isFinite else { return }
            let rounded = (value * 100).rounded() / 100
            lock.sync {
                var entry = days[fmt.string(from: date)] ?? [:]
                entry[key] = rounded
                days[fmt.string(from: date)] = entry
            }
        }

        // Summen und Tageswerte über HKStatisticsCollectionQuery (ein Eintrag je Kalendertag)
        func collect(_ id: HKQuantityTypeIdentifier, _ options: HKStatisticsOptions, _ unit: HKUnit, _ key: String,
                     _ factor: Double = 1) {
            guard let type = HKQuantityType.quantityType(forIdentifier: id) else { return }
            group.enter()
            let predicate = HKQuery.predicateForSamples(withStart: start, end: now, options: .strictStartDate)
            let query = HKStatisticsCollectionQuery(quantityType: type, quantitySamplePredicate: predicate,
                                                    options: options, anchorDate: today,
                                                    intervalComponents: DateComponents(day: 1))
            query.initialResultsHandler = { _, results, _ in
                results?.enumerateStatistics(from: start, to: now) { stats, _ in
                    var quantity: HKQuantity?
                    if options.contains(.cumulativeSum) {
                        quantity = stats.sumQuantity()
                    } else if options.contains(.mostRecent) {
                        quantity = stats.mostRecentQuantity()
                    } else {
                        quantity = stats.averageQuantity()
                    }
                    if let q = quantity, q.is(compatibleWith: unit) {
                        put(stats.startDate, key, q.doubleValue(for: unit) * factor)
                    }
                }
                group.leave()
            }
            healthStore.execute(query)
        }

        collect(.stepCount, .cumulativeSum, .count(), "schritte")
        collect(.activeEnergyBurned, .cumulativeSum, .kilocalorie(), "aktive_energie")
        collect(.distanceWalkingRunning, .cumulativeSum, .meterUnit(with: .kilo), "gehstrecke_km")
        collect(.restingHeartRate, .mostRecent, HKUnit.count().unitDivided(by: .minute()), "ruhepuls")
        collect(.heartRateVariabilitySDNN, .discreteAverage, .secondUnit(with: .milli), "hrv")
        collect(.bodyMass, .mostRecent, .gramUnit(with: .kilo), "gewicht")
        collect(.bodyFatPercentage, .mostRecent, .percent(), "koerperfett", 100)
        collect(.vo2Max, .mostRecent, HKUnit(from: "ml/kg*min"), "vo2max")

        // Schlaf: nur echte Schlafphasen (nicht „Im Bett“, nicht „Wach“), Überschneidungen mehrerer Quellen
        // (iPhone + Watch) zusammenführen, dem Tag des Aufwachens zuordnen. Zusätzlich je Nacht: Beginn/Ende
        // (Minuten relativ zur Mitternacht des Aufwachtags, Blöcke mit Ende vor 14 Uhr) und Phasen (Kern/Tief/REM/Wach)
        // aus der Quelle mit den meisten Phasen-Minuten – nie aus mehreren Quellen addiert.
        if let sleepType = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) {
            group.enter()
            let sleepStart = start.addingTimeInterval(-12 * 3600)
            let predicate = HKQuery.predicateForSamples(withStart: sleepStart, end: now, options: [])
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
            let query = HKSampleQuery(sampleType: sleepType, predicate: predicate, limit: HKObjectQueryNoLimit,
                                      sortDescriptors: [sort]) { _, samples, _ in
                // 1 = schlafend (ohne Phase), 2 = wach, 3 = Kern, 4 = Tief, 5 = REM (iOS 16)
                let asleep: Set<Int> = [1, 3, 4, 5]
                let phases: Set<Int> = [3, 4, 5]
                func merge(_ list: [(Date, Date)]) -> [(Date, Date)] {
                    var merged: [(Date, Date)] = []
                    for interval in list.sorted(by: { $0.0 < $1.0 }) {
                        if let last = merged.last, interval.0 <= last.1 {
                            merged[merged.count - 1].1 = max(last.1, interval.1)
                        } else {
                            merged.append(interval)
                        }
                    }
                    return merged
                }
                var intervals: [(Date, Date)] = []
                var staged: [String: [Int: [(Date, Date)]]] = [:]
                var awake: [String: [(Date, Date)]] = [:]
                for case let sample as HKCategorySample in samples ?? [] {
                    let source = sample.sourceRevision.source.bundleIdentifier
                    let span = (sample.startDate, sample.endDate)
                    if asleep.contains(sample.value) { intervals.append(span) }
                    if phases.contains(sample.value) { staged[source, default: [:]][sample.value, default: []].append(span) }
                    if sample.value == 2 { awake[source, default: []].append(span) }
                }
                let merged = merge(intervals)
                var perDay: [Date: Double] = [:]
                var night: [Date: (Date, Date)] = [:]
                for (from, to) in merged {
                    let day = calendar.startOfDay(for: to)
                    guard day >= start else { continue }
                    perDay[day, default: 0] += to.timeIntervalSince(from) / 60
                    if to.timeIntervalSince(day) < 14 * 3600 {
                        if let current = night[day] {
                            night[day] = (min(current.0, from), max(current.1, to))
                        } else {
                            night[day] = (from, to)
                        }
                    }
                }
                for (day, minutes) in perDay where minutes > 0 {
                    put(day, "schlaf_min", minutes.rounded())
                }
                for (day, span) in night {
                    put(day, "schlaf_beginn_min", (span.0.timeIntervalSince(day) / 60).rounded())
                    put(day, "schlaf_ende_min", (span.1.timeIntervalSince(day) / 60).rounded())
                }
                var phaseMinutes: [Date: [String: [Int: Double]]] = [:]
                for (source, byValue) in staged {
                    for (value, list) in byValue {
                        for (from, to) in merge(list) {
                            let day = calendar.startOfDay(for: to)
                            guard day >= start else { continue }
                            phaseMinutes[day, default: [:]][source, default: [:]][value, default: 0] += to.timeIntervalSince(from) / 60
                        }
                    }
                }
                for (day, perSource) in phaseMinutes {
                    guard let best = perSource.max(by: { $0.value.values.reduce(0, +) < $1.value.values.reduce(0, +) }) else {
                        continue
                    }
                    put(day, "schlaf_kern_min", (best.value[3] ?? 0).rounded())
                    put(day, "schlaf_tief_min", (best.value[4] ?? 0).rounded())
                    put(day, "schlaf_rem_min", (best.value[5] ?? 0).rounded())
                    var wach = 0.0
                    for (from, to) in merge(awake[best.key] ?? []) where calendar.startOfDay(for: to) == day {
                        wach += to.timeIntervalSince(from) / 60
                    }
                    put(day, "schlaf_wach_min", wach.rounded())
                }
                group.leave()
            }
            healthStore.execute(query)
        }

        // Quellen: welche Apps und Geräte in Apple Health schreiben (für „Daten von Garmin erhalten“)
        var sources: [String: [String: String]] = [:]
        let sourcePredicate = HKQuery.predicateForSamples(withStart: start, end: now, options: [])
        for type in readTypes {
            guard let sampleType = type as? HKSampleType else { continue }
            group.enter()
            let sourceQuery = HKSourceQuery(sampleType: sampleType, samplePredicate: sourcePredicate) { _, found, _ in
                lock.sync {
                    for source in found ?? [] {
                        sources[source.bundleIdentifier] = ["name": source.name, "bundle": source.bundleIdentifier]
                    }
                }
                group.leave()
            }
            healthStore.execute(sourceQuery)
        }

        // Trainings (auch von der Apple Watch)
        group.enter()
        let workoutPredicate = HKQuery.predicateForSamples(withStart: start, end: now, options: [])
        let workoutSort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
        let workoutQuery = HKSampleQuery(sampleType: HKObjectType.workoutType(), predicate: workoutPredicate,
                                         limit: 200, sortDescriptors: [workoutSort]) { _, samples, _ in
            let iso = ISO8601DateFormatter()
            iso.formatOptions = [.withInternetDateTime]
            var list: [[String: Any]] = []
            for case let workout as HKWorkout in samples ?? [] {
                var entry: [String: Any] = [
                    "art": StrivonNativePlugin.workoutName(workout.workoutActivityType),
                    "start": iso.string(from: workout.startDate),
                    "ende": iso.string(from: workout.endDate),
                    "quelle": workout.sourceRevision.source.name,
                    // App, die das Training aufgezeichnet hat (z. B. com.garmin.connect.mobile) – für die Anzeige und gegen Doppelte
                    "bundle": workout.sourceRevision.source.bundleIdentifier
                ]
                if let distance = workout.totalDistance?.doubleValue(for: .meterUnit(with: .kilo)), distance > 0 {
                    entry["distanz_km"] = (distance * 100).rounded() / 100
                }
                var kcal: Double?
                if let stats = workout.statistics(for: HKQuantityType(.activeEnergyBurned)),
                   let sum = stats.sumQuantity() {
                    kcal = sum.doubleValue(for: .kilocalorie())
                } else if let total = workout.totalEnergyBurned {
                    kcal = total.doubleValue(for: .kilocalorie())
                }
                if let kcal = kcal, kcal > 0 { entry["kcal"] = kcal.rounded() }
                list.append(entry)
            }
            lock.sync { workouts = list }
            group.leave()
        }
        healthStore.execute(workoutQuery)

        group.notify(queue: .main) {
            let result: [[String: Any]] = lock.sync {
                days.keys.sorted().map { key in
                    var entry = days[key] ?? [:]
                    entry["datum"] = key
                    return entry
                }
            }
            let trainings = lock.sync { workouts }
            let quellen = lock.sync { sources.keys.sorted().compactMap { sources[$0] } }
            call.resolve(["tage": result, "trainings": trainings, "quellen": quellen])
        }
    }

    static func workoutName(_ type: HKWorkoutActivityType) -> String {
        switch type {
        case .running: return "Laufen"
        case .walking: return "Gehen"
        case .hiking: return "Wandern"
        case .cycling: return "Radfahren"
        case .swimming: return "Schwimmen"
        case .rowing: return "Rudern"
        case .elliptical: return "Crosstrainer"
        case .traditionalStrengthTraining: return "Krafttraining"
        case .functionalStrengthTraining: return "Funktionelles Krafttraining"
        case .highIntensityIntervalTraining: return "HIIT"
        case .yoga: return "Yoga"
        case .pilates: return "Pilates"
        case .coreTraining: return "Core-Training"
        case .stairClimbing, .stairs: return "Treppensteigen"
        case .crossTraining: return "Cross-Training"
        case .mixedCardio: return "Cardio"
        case .socialDance, .cardioDance: return "Tanzen"
        case .soccer: return "Fußball"
        case .basketball: return "Basketball"
        case .tennis: return "Tennis"
        case .boxing, .kickboxing: return "Boxen"
        case .climbing: return "Klettern"
        case .downhillSkiing: return "Skifahren"
        case .crossCountrySkiing: return "Langlauf"
        case .snowboarding: return "Snowboarden"
        case .snowSports: return "Wintersport"
        case .skatingSports: return "Eislaufen"
        default: return "Training"
        }
    }

    @objc func healthHintergrund(_ call: CAPPluginCall) {
        let on = call.getBool("an") ?? false
        UserDefaults.standard.set(on, forKey: StrivonNativePlugin.hintergrundKey)
        if on {
            startObservers()
        } else {
            stopObservers()
            healthStore.disableAllBackgroundDelivery { _, _ in }
        }
        call.resolve(["ok": true])
    }

    private func startObservers() {
        guard HKHealthStore.isHealthDataAvailable(), observerQueries.isEmpty else { return }
        var types: [HKSampleType] = [HKObjectType.workoutType()]
        for id in [HKQuantityTypeIdentifier.stepCount, .bodyMass] {
            if let type = HKObjectType.quantityType(forIdentifier: id) { types.append(type) }
        }
        if let sleep = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) { types.append(sleep) }
        for type in types {
            let query = HKObserverQuery(sampleType: type, predicate: nil) { [weak self] _, completion, error in
                guard error == nil, let self = self else {
                    completion()
                    return
                }
                self.notifyListeners("healthGeaendert", data: ["typ": type.identifier], retainUntilConsumed: true)
                if type.identifier == HKQuantityTypeIdentifier.stepCount.rawValue {
                    self.widgetSchritteAuffrischen(fertig: completion)
                } else {
                    completion()
                }
            }
            observerQueries.append(query)
            healthStore.execute(query)
            healthStore.enableBackgroundDelivery(for: type, frequency: .hourly) { _, _ in }
        }
    }

    private func stopObservers() {
        for query in observerQueries { healthStore.stop(query) }
        observerQueries.removeAll()
    }

    // MARK: - Mit Apple anmelden

    private static func sha256Hex(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    @objc func appleAnmelden(_ call: CAPPluginCall) {
        let nonce = call.getString("nonce") ?? ""
        DispatchQueue.main.async {
            if let previous = self.appleCall {
                previous.reject("Anmeldung abgebrochen.", "abgebrochen")
            }
            self.appleCall = call
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName, .email]
            if !nonce.isEmpty { request.nonce = StrivonNativePlugin.sha256Hex(nonce) }
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    public func authorizationController(controller: ASAuthorizationController,
                                        didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = appleCall else { return }
        appleCall = nil
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let token = String(data: tokenData, encoding: .utf8) else {
            call.reject("Apple hat keine Anmeldedaten geliefert.", "apple_fehler")
            return
        }
        var result: [String: Any] = ["identity_token": token]
        if let codeData = credential.authorizationCode, let code = String(data: codeData, encoding: .utf8) {
            result["code"] = code
        }
        if let email = credential.email { result["email"] = email }
        if let fullName = credential.fullName {
            let name = PersonNameComponentsFormatter().string(from: fullName).trimmingCharacters(in: .whitespaces)
            if !name.isEmpty { result["name"] = name }
        }
        call.resolve(result)
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = appleCall else { return }
        appleCall = nil
        if let authError = error as? ASAuthorizationError, authError.code == .canceled {
            call.reject("Anmeldung abgebrochen.", "abgebrochen")
        } else {
            call.reject(error.localizedDescription, "apple_fehler", error)
        }
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        anchorWindow()
    }

    // MARK: - Web-Anmeldung (Google u. a.) über ASWebAuthenticationSession

    @objc func webAnmelden(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw), url.scheme == "https" else {
            call.reject("Ungültige Adresse.", "web_fehler")
            return
        }
        let scheme = call.getString("schema") ?? "strivon"
        DispatchQueue.main.async {
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] callback, error in
                self?.webSession = nil
                if let callback = callback {
                    call.resolve(["url": callback.absoluteString])
                    return
                }
                if let sessionError = error as? ASWebAuthenticationSessionError, sessionError.code == .canceledLogin {
                    call.reject("Anmeldung abgebrochen.", "abgebrochen")
                    return
                }
                call.reject(error?.localizedDescription ?? "Anmeldung fehlgeschlagen.", "web_fehler", error)
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            self.webSession = session
            if !session.start() {
                self.webSession = nil
                call.reject("Anmeldefenster konnte nicht geöffnet werden.", "web_fehler")
            }
        }
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        anchorWindow()
    }

    private func currentScene() -> UIWindowScene? {
        if let scene = bridge?.viewController?.view.window?.windowScene { return scene }
        return UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
    }

    private func anchorWindow() -> ASPresentationAnchor {
        if let window = bridge?.viewController?.view.window { return window }
        if let window = currentScene()?.windows.first(where: { $0.isKeyWindow }) ?? currentScene()?.windows.first {
            return window
        }
        return ASPresentationAnchor()
    }

    // MARK: - Einmal-Foto (Freunde-Chat)

    /// Zeigt ein Einmal-Foto im Vollbild (sicherer Behälter, Countdown, Melden). Löst erst nach dem Schließen auf:
    /// `{geschlossen, gemeldet, geschuetzt, screenshot}`. Ereignisse währenddessen: `screenshot`, `aufnahme {aktiv}`
    /// (beide mit `id`, falls mitgegeben). Die Bilddaten werden nirgends gespeichert.
    @objc func einmalFotoZeigen(_ call: CAPPluginCall) {
        guard var text = call.getString("bild"), !text.isEmpty else {
            call.reject("Bild fehlt.", "bild_ungueltig")
            return
        }
        if text.hasPrefix("data:"), let komma = text.firstIndex(of: ",") {
            text = String(text[text.index(after: komma)...])
        }
        guard let daten = Data(base64Encoded: text, options: .ignoreUnknownCharacters), let bild = UIImage(data: daten) else {
            call.reject("Bild konnte nicht gelesen werden.", "bild_ungueltig")
            return
        }
        let dauer = min(max(call.getInt("dauer") ?? 10, 0), 60)
        let name = call.getString("name") ?? ""
        let id = call.getString("id") ?? ""
        DispatchQueue.main.async {
            if let alt = self.einmalFoto, alt.offen {
                call.reject("Es ist schon ein Einmal-Foto offen.", "belegt")
                return
            }
            let zeigen = {
                guard var oben = self.bridge?.viewController else {
                    call.reject("Kein Fenster verfügbar.", "nicht_verfuegbar")
                    return
                }
                while let darueber = oben.presentedViewController, !darueber.isBeingDismissed { oben = darueber }
                let ansicht = EinmalFotoViewController(bild: bild, dauer: dauer, absender: name, ereignis: { [weak self] typ, daten in
                    var nutzlast = daten
                    if !id.isEmpty { nutzlast["id"] = id }
                    self?.notifyListeners(typ, data: nutzlast)
                }, abschluss: { gemeldet, screenshot, geschuetzt in
                    call.resolve(["geschlossen": true, "gemeldet": gemeldet, "geschuetzt": geschuetzt, "screenshot": screenshot])
                })
                self.einmalFoto = ansicht
                oben.present(ansicht, animated: true)
            }
            // Wird das vorige Einmal-Foto gerade noch ausgeblendet, erst danach das nächste zeigen
            if let koordinator = self.einmalFoto?.transitionCoordinator {
                _ = koordinator.animate(alongsideTransition: nil) { _ in zeigen() }
            } else {
                zeigen()
            }
        }
    }

    // MARK: - Strichcode-Scanner (BarcodeScanner.swift): AVFoundation statt Einzelbildern in der Web-Ansicht

    /// Öffnet den nativen Scanner → { code, typ } · { manuell: true } („Nummer eintippen“) · Fehler „abgebrochen“,
    /// „kamera_verweigert“, „belegt“, „kamera_fehler“. Es wird kein Bild gespeichert oder verschickt.
    @objc func barcodeScannen(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.scanner != nil {
                call.reject("Der Scanner ist schon offen.", "belegt")
                return
            }
            let status = AVCaptureDevice.authorizationStatus(for: .video)
            if status == .denied || status == .restricted {
                call.reject("Kamera nicht freigegeben. Erlaube sie in den iPhone-Einstellungen unter STRIVON.",
                            "kamera_verweigert")
                return
            }
            guard var oben = self.bridge?.viewController else {
                call.reject("Kein Fenster verfügbar.", "nicht_verfuegbar")
                return
            }
            while let darueber = oben.presentedViewController, !darueber.isBeingDismissed { oben = darueber }
            let ansicht = BarcodeScannerViewController { ergebnis in
                switch ergebnis {
                case .code(let code, let typ):
                    call.resolve(["code": code, "typ": typ])
                case .manuell:
                    call.resolve(["manuell": true])
                case .abgebrochen:
                    call.reject("Abgebrochen.", "abgebrochen")
                case .fehler(let text, let code):
                    call.reject(text, code)
                }
            }
            self.scanner = ansicht
            oben.present(ansicht, animated: true)
        }
    }

    // MARK: - Erkennung auf dem Gerät (Vision): Essensfoto und Nährwerttabelle, ohne Server und ohne Kosten

    private static let erkennenQueue = DispatchQueue(label: "de.strivon.erkennen", qos: .userInitiated)

    /// base64-JPEG (auch als data:-URL) → CGImage samt Ausrichtung des Fotos
    private func erkennenBild(_ call: CAPPluginCall) -> (CGImage, CGImagePropertyOrientation)? {
        guard var text = call.getString("bild"), !text.isEmpty else {
            call.reject("Kein Foto übergeben.", "bild_ungueltig")
            return nil
        }
        if text.hasPrefix("data:"), let komma = text.firstIndex(of: ",") {
            text = String(text[text.index(after: komma)...])
        }
        guard let daten = Data(base64Encoded: text, options: .ignoreUnknownCharacters), let bild = UIImage(data: daten) else {
            call.reject("Das Foto konnte nicht gelesen werden.", "bild_ungueltig")
            return nil
        }
        guard let cg = bild.cgImage else {
            call.reject("Das Foto hat ein unbekanntes Format.", "bild_ungueltig")
            return nil
        }
        return (cg, StrivonNativePlugin.ausrichtung(bild.imageOrientation))
    }

    private static func ausrichtung(_ o: UIImage.Orientation) -> CGImagePropertyOrientation {
        switch o {
        case .up: return .up
        case .down: return .down
        case .left: return .left
        case .right: return .right
        case .upMirrored: return .upMirrored
        case .downMirrored: return .downMirrored
        case .leftMirrored: return .leftMirrored
        case .rightMirrored: return .rightMirrored
        @unknown default: return .up
        }
    }

    /// Was ist auf dem Foto? Apples eingebaute Bildklassifizierung (Top 20 ab 3 % Sicherheit)
    @objc func essenErkennen(_ call: CAPPluginCall) {
        guard let geladen = erkennenBild(call) else { return }
        let (bild, richtung) = geladen
        StrivonNativePlugin.erkennenQueue.async {
            let anfrage = VNClassifyImageRequest()
            let handler = VNImageRequestHandler(cgImage: bild, orientation: richtung, options: [:])
            do {
                try handler.perform([anfrage])
                let treffer = (anfrage.results ?? [])
                    .filter { $0.confidence >= 0.03 }
                    .sorted { $0.confidence > $1.confidence }
                    .prefix(20)
                    .map { ["id": $0.identifier, "conf": Double($0.confidence)] as [String: Any] }
                call.resolve(["labels": Array(treffer)])
            } catch {
                call.reject("Das Foto konnte auf dem iPhone nicht ausgewertet werden.", "erkennen_fehler", error)
            }
        }
    }

    /// Text auf dem Foto (z. B. Nährwerttabelle): Zeilen mit Position, Ursprung oben links, normalisiert 0…1
    @objc func textErkennen(_ call: CAPPluginCall) {
        guard let geladen = erkennenBild(call) else { return }
        let (bild, richtung) = geladen
        StrivonNativePlugin.erkennenQueue.async {
            let anfrage = VNRecognizeTextRequest()
            anfrage.recognitionLevel = .accurate
            anfrage.usesLanguageCorrection = false // Zahlen nicht „korrigieren“
            anfrage.recognitionLanguages = ["de-DE", "en-US"]
            let handler = VNImageRequestHandler(cgImage: bild, orientation: richtung, options: [:])
            do {
                try handler.perform([anfrage])
                var zeilen: [[String: Any]] = []
                for beobachtung in anfrage.results ?? [] {
                    guard let kandidat = beobachtung.topCandidates(1).first else { continue }
                    let box = beobachtung.boundingBox
                    zeilen.append([
                        "text": kandidat.string,
                        "conf": Double(kandidat.confidence),
                        "x": Double(box.origin.x),
                        "y": Double(1 - box.origin.y - box.size.height),
                        "w": Double(box.size.width),
                        "h": Double(box.size.height)
                    ])
                }
                call.resolve(["zeilen": zeilen])
            } catch {
                call.reject("Der Text auf dem Foto konnte nicht gelesen werden.", "erkennen_fehler", error)
            }
        }
    }

    // MARK: - Tresor (Schlüsselbund)

    private func keychainQuery(_ key: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: (Bundle.main.bundleIdentifier ?? "de.strivon.app") + ".tresor",
            kSecAttrAccount as String: key
        ]
    }

    @objc func tresorSetzen(_ call: CAPPluginCall) {
        guard let key = call.getString("schluessel"), !key.isEmpty, let value = call.getString("wert") else {
            call.reject("Schlüssel oder Wert fehlt.", "tresor_fehler")
            return
        }
        let query = keychainQuery(key)
        SecItemDelete(query as CFDictionary)
        var add = query
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(add as CFDictionary, nil)
        if status == errSecSuccess {
            call.resolve()
        } else {
            call.reject("Speichern im Schlüsselbund fehlgeschlagen (\(status)).", "tresor_fehler")
        }
    }

    @objc func tresorLesen(_ call: CAPPluginCall) {
        guard let key = call.getString("schluessel"), !key.isEmpty else {
            call.reject("Schlüssel fehlt.", "tresor_fehler")
            return
        }
        var query = keychainQuery(key)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecSuccess, let data = item as? Data, let value = String(data: data, encoding: .utf8) {
            call.resolve(["wert": value])
        } else if status == errSecItemNotFound || status == errSecSuccess {
            call.resolve(["wert": NSNull()])
        } else {
            call.reject("Lesen aus dem Schlüsselbund fehlgeschlagen (\(status)).", "tresor_fehler")
        }
    }

    @objc func tresorLoeschen(_ call: CAPPluginCall) {
        guard let key = call.getString("schluessel"), !key.isEmpty else {
            call.reject("Schlüssel fehlt.", "tresor_fehler")
            return
        }
        let status = SecItemDelete(keychainQuery(key) as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound {
            call.resolve()
        } else {
            call.reject("Löschen im Schlüsselbund fehlgeschlagen (\(status)).", "tresor_fehler")
        }
    }

    // MARK: - Home-Bildschirm-Widgets (StrivonWidgets)
    // Die Web-App schickt einen kleinen Datenstand (JSON), der im App-Group-Speicher auf diesem iPhone landet; die Widgets
    // lesen nur dort. Nichts davon geht an einen Server.

    private static let widgetDatenKey = "strivon.widget.daten"
    private static let widgetHealthKey = "strivon.widget.health"

    private static var widgetSpeicher: UserDefaults? {
        guard let id = Bundle.main.object(forInfoDictionaryKey: "StrivonAppGroup") as? String,
              id.hasPrefix("group."), !id.contains("$(") else { return nil }
        return UserDefaults(suiteName: id)
    }

    @objc func widgetDatenSetzen(_ call: CAPPluginCall) {
        guard let speicher = StrivonNativePlugin.widgetSpeicher else {
            call.reject("Der gemeinsame Speicher für Widgets fehlt in dieser App-Version.", "nicht_verfuegbar")
            return
        }
        if let text = call.getString("daten"), !text.isEmpty {
            guard text.utf8.count <= 300_000, let data = text.data(using: .utf8),
                  let objekt = try? JSONSerialization.jsonObject(with: data), objekt is [String: Any] else {
                call.reject("Widget-Daten ungültig.", "ungueltig")
                return
            }
            speicher.set(text, forKey: StrivonNativePlugin.widgetDatenKey)
        } else {
            speicher.removeObject(forKey: StrivonNativePlugin.widgetDatenKey)
            speicher.removeObject(forKey: StrivonNativePlugin.widgetHealthKey)
        }
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve(["ok": true])
    }

    /// Apple Health meldet neue Schritte (auch im Hintergrund): heutige Schritte und aktive Kalorien für die Widgets
    /// nachtragen – nur wenn der Datenstand der App Apple Health für die Widgets freigibt (module.health).
    private func widgetSchritteAuffrischen(fertig: @escaping () -> Void) {
        guard let speicher = StrivonNativePlugin.widgetSpeicher,
              let text = speicher.string(forKey: StrivonNativePlugin.widgetDatenKey),
              let data = text.data(using: .utf8),
              let objekt = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let module = objekt["module"] as? [String: Any],
              (module["health"] as? Bool) == true else {
            fertig()
            return
        }
        let jetzt = Date()
        let start = Calendar.current.startOfDay(for: jetzt)
        let predicate = HKQuery.predicateForSamples(withStart: start, end: jetzt, options: .strictStartDate)
        let arten: [(HKQuantityTypeIdentifier, HKUnit, String)] = [
            (.stepCount, HKUnit.count(), "schritte"),
            (.activeEnergyBurned, HKUnit.kilocalorie(), "kcal_aktiv")
        ]
        let gruppe = DispatchGroup()
        let lock = NSLock()
        var werte: [String: Double] = [:]
        for (id, einheit, schluessel) in arten {
            guard let typ = HKQuantityType.quantityType(forIdentifier: id) else { continue }
            gruppe.enter()
            let abfrage = HKStatisticsQuery(quantityType: typ, quantitySamplePredicate: predicate, options: .cumulativeSum) { _, stats, _ in
                if let wert = stats?.sumQuantity()?.doubleValue(for: einheit), wert.isFinite, wert >= 0 {
                    lock.lock()
                    werte[schluessel] = wert.rounded()
                    lock.unlock()
                }
                gruppe.leave()
            }
            healthStore.execute(abfrage)
        }
        gruppe.notify(queue: .main) {
            lock.lock()
            let ergebnis = werte
            lock.unlock()
            guard !ergebnis.isEmpty else {
                fertig()
                return
            }
            var neu: [String: Any] = [
                "tag": StrivonNativePlugin.dayFormatter().string(from: start),
                "stand": ISO8601DateFormatter().string(from: Date())
            ]
            for (k, v) in ergebnis { neu[k] = v }
            if let json = try? JSONSerialization.data(withJSONObject: neu),
               let zeile = String(data: json, encoding: .utf8) {
                speicher.set(zeile, forKey: StrivonNativePlugin.widgetHealthKey)
                WidgetCenter.shared.reloadAllTimelines()
            }
            fertig()
        }
    }
}

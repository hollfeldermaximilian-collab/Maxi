import Foundation
import UIKit
import Capacitor
import HealthKit
import StoreKit
import AuthenticationServices
import Security
import CryptoKit

/// Natives STRIVON-Plugin: Apple Health (nur lesen), In-App-Käufe (StoreKit 2), „Mit Apple anmelden“,
/// Web-Anmeldung (ASWebAuthenticationSession) und ein kleiner Schlüsselbund-Tresor.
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
        CAPPluginMethod(name: "iapProdukte", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "iapKaufen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "iapWiederherstellen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "iapVerwalten", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "appleAnmelden", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "webAnmelden", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tresorSetzen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tresorLesen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tresorLoeschen", returnType: CAPPluginReturnPromise)
    ]

    private let healthStore = HKHealthStore()
    private var observerQueries: [HKObserverQuery] = []
    private var updatesTask: Task<Void, Never>?
    private var appleCall: CAPPluginCall?
    private var webSession: ASWebAuthenticationSession?
    private static let hintergrundKey = "strivon.health.hintergrund"

    override public func load() {
        // Käufe, die außerhalb eines Kaufvorgangs ankommen (Verlängerung, „Ask to Buy“, anderes Gerät)
        updatesTask = Task.detached { [weak self] in
            for await result in Transaction.updates {
                if case .verified(let transaction) = result {
                    await transaction.finish()
                }
                self?.notifyListeners("iapAktualisiert", data: ["jws": result.jwsRepresentation], retainUntilConsumed: true)
            }
        }
        if UserDefaults.standard.bool(forKey: StrivonNativePlugin.hintergrundKey) {
            startObservers()
        }
    }

    deinit {
        updatesTask?.cancel()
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
        // (iPhone + Watch) zusammenführen, dem Tag des Aufwachens zuordnen.
        if let sleepType = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) {
            group.enter()
            let sleepStart = start.addingTimeInterval(-12 * 3600)
            let predicate = HKQuery.predicateForSamples(withStart: sleepStart, end: now, options: [])
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
            let query = HKSampleQuery(sampleType: sleepType, predicate: predicate, limit: HKObjectQueryNoLimit,
                                      sortDescriptors: [sort]) { _, samples, _ in
                // 1 = schlafend (ohne Phase), 3 = Kern, 4 = Tief, 5 = REM
                let asleep: Set<Int> = [1, 3, 4, 5]
                var intervals: [(Date, Date)] = []
                for case let sample as HKCategorySample in samples ?? [] where asleep.contains(sample.value) {
                    intervals.append((sample.startDate, sample.endDate))
                }
                intervals.sort { $0.0 < $1.0 }
                var merged: [(Date, Date)] = []
                for interval in intervals {
                    if let last = merged.last, interval.0 <= last.1 {
                        merged[merged.count - 1].1 = max(last.1, interval.1)
                    } else {
                        merged.append(interval)
                    }
                }
                var perDay: [Date: Double] = [:]
                for (from, to) in merged {
                    let day = calendar.startOfDay(for: to)
                    guard day >= start else { continue }
                    perDay[day, default: 0] += to.timeIntervalSince(from) / 60
                }
                for (day, minutes) in perDay where minutes > 0 {
                    put(day, "schlaf_min", minutes.rounded())
                }
                group.leave()
            }
            healthStore.execute(query)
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
                    "quelle": workout.sourceRevision.source.name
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
            call.resolve(["tage": result, "trainings": trainings])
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
        case .downhillSkiing, .crossCountrySkiing: return "Skifahren"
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
                if error == nil {
                    self?.notifyListeners("healthGeaendert", data: ["typ": type.identifier], retainUntilConsumed: true)
                }
                completion()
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

    // MARK: - In-App-Käufe (StoreKit 2)

    private static func period(_ period: Product.SubscriptionPeriod) -> String {
        switch period.unit {
        case .day: return "P\(period.value)D"
        case .week: return "P\(period.value)W"
        case .month: return "P\(period.value)M"
        case .year: return "P\(period.value)Y"
        @unknown default: return "P\(period.value)M"
        }
    }

    @objc func iapProdukte(_ call: CAPPluginCall) {
        let ids = (call.getArray("ids") ?? []).compactMap { $0 as? String }
        Task {
            do {
                let products = try await Product.products(for: ids)
                let list: [[String: Any]] = products.map { product in
                    var entry: [String: Any] = [
                        "id": product.id,
                        "titel": product.displayName,
                        "beschreibung": product.description,
                        "preis": product.displayPrice,
                        "preis_wert": NSDecimalNumber(decimal: product.price).doubleValue,
                        "waehrung": product.priceFormatStyle.currencyCode,
                        "typ": product.type == .autoRenewable ? "abo" : "einmalig"
                    ]
                    if let subscription = product.subscription {
                        entry["zeitraum"] = StrivonNativePlugin.period(subscription.subscriptionPeriod)
                    }
                    return entry
                }
                call.resolve(["produkte": list])
            } catch {
                call.reject(error.localizedDescription, "iap_fehler", error)
            }
        }
    }

    @objc func iapKaufen(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), !id.isEmpty else {
            call.reject("Produkt fehlt.", "iap_unbekannt")
            return
        }
        let token = call.getString("appAccountToken").flatMap { UUID(uuidString: $0) }
        Task {
            do {
                guard let product = try await Product.products(for: [id]).first else {
                    call.reject("Produkt im App Store nicht gefunden.", "iap_unbekannt")
                    return
                }
                var options = Set<Product.PurchaseOption>()
                if let token = token { options.insert(.appAccountToken(token)) }
                let result = try await product.purchase(options: options)
                switch result {
                case .success(let verification):
                    if case .verified(let transaction) = verification {
                        await transaction.finish()
                    }
                    call.resolve(["status": "ok", "jws": verification.jwsRepresentation])
                case .userCancelled:
                    call.resolve(["status": "abgebrochen"])
                case .pending:
                    call.resolve(["status": "ausstehend"])
                @unknown default:
                    call.resolve(["status": "abgebrochen"])
                }
            } catch {
                call.reject(error.localizedDescription, "iap_fehler", error)
            }
        }
    }

    @objc func iapWiederherstellen(_ call: CAPPluginCall) {
        Task {
            // AppStore.sync fragt ggf. nach der Apple-ID; Abbruch ist kein Fehler – dann nur lokale Berechtigungen
            try? await AppStore.sync()
            var list: [String] = []
            for await result in Transaction.currentEntitlements {
                list.append(result.jwsRepresentation)
            }
            call.resolve(["jws": list])
        }
    }

    @objc func iapVerwalten(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let scene = self.currentScene() else {
                call.reject("Kein Fenster verfügbar.", "iap_fehler")
                return
            }
            Task { @MainActor in
                do {
                    try await AppStore.showManageSubscriptions(in: scene)
                    call.resolve()
                } catch {
                    call.reject(error.localizedDescription, "iap_fehler", error)
                }
            }
        }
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
}

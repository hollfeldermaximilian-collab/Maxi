import HealthKit
import JarvisKern

/// Liest Apple Health. Schreibt nichts.
struct Health {
    private let lager = HKHealthStore()
    static var vorhanden: Bool { HKHealthStore.isHealthDataAvailable() }

    private static let groessen: [HKQuantityTypeIdentifier] = [
        .stepCount, .distanceWalkingRunning, .activeEnergyBurned, .restingHeartRate, .heartRateVariabilitySDNN, .bodyMass
    ]

    func erlaubnis() async throws {
        var arten: Set<HKObjectType> = Set(Self.groessen.map { HKQuantityType($0) })
        arten.insert(HKCategoryType(.sleepAnalysis))
        arten.insert(HKObjectType.workoutType())
        try await lager.requestAuthorization(toShare: [], read: arten)
    }

    func lies(_ zeitraum: String) async -> Gesundheitswerte {
        let k = Calendar.current, jetzt = Date(), heute = k.startOfDay(for: jetzt)
        @Sendable func tag(_ n: Int) -> Date { k.date(byAdding: .day, value: n, to: heute) ?? heute }
        let von: Date, bis: Date, tage: Int
        switch zeitraum {
        case "gestern": (von, bis, tage) = (tag(-1), heute, 1)
        case "sieben_tage": (von, bis, tage) = (tag(-6), jetzt, 7)
        default: (von, bis, tage) = (heute, jetzt, 1)
        }
        let min = HKUnit.count().unitDivided(by: .minute())
        async let schritte = wert(.stepCount, .cumulativeSum, .count(), von, bis)
        async let strecke = wert(.distanceWalkingRunning, .cumulativeSum, .meterUnit(with: .kilo), von, bis)
        async let energie = wert(.activeEnergyBurned, .cumulativeSum, .kilocalorie(), von, bis)
        async let puls = wert(.restingHeartRate, .discreteAverage, min, von, bis)
        async let hrv = wert(.heartRateVariabilitySDNN, .discreteAverage, .secondUnit(with: .milli), von, bis)
        async let gewicht = wert(.bodyMass, .mostRecent, .gramUnit(with: .kilo), tag(-365), jetzt)
        async let uebungen = trainings(von, bis)
        // Die Nacht gehört zu dem Tag, an dem man aufwacht: 18 Uhr bis 18 Uhr.
        var naechte: [Double] = []
        for n in 0..<tage {
            let morgen = k.date(byAdding: .day, value: n, to: von) ?? von
            let m = await schlaf(morgen.addingTimeInterval(-6 * 3600), morgen.addingTimeInterval(18 * 3600))
            if m > 0 { naechte.append(m) }
        }
        var g = Gesundheitswerte()
        g.tage = tage
        g.schritte = await schritte
        g.streckeKm = await strecke
        g.energieKcal = await energie
        g.ruhepuls = await puls
        g.hrvMs = await hrv
        g.gewichtKg = await gewicht
        g.schlafMinuten = naechte.isEmpty ? nil : naechte.reduce(0, +) / Double(naechte.count)
        g.trainings = await uebungen
        return g
    }

    private func wert(_ art: HKQuantityTypeIdentifier, _ rechnung: HKStatisticsOptions, _ einheit: HKUnit, _ von: Date, _ bis: Date) async -> Double? {
        let p = HKSamplePredicate.quantitySample(type: HKQuantityType(art), predicate: HKQuery.predicateForSamples(withStart: von, end: bis))
        guard let s = try? await HKStatisticsQueryDescriptor(predicate: p, options: rechnung).result(for: lager) else { return nil }
        let q = rechnung == .cumulativeSum ? s.sumQuantity() : rechnung == .mostRecent ? s.mostRecentQuantity() : s.averageQuantity()
        return q?.doubleValue(for: einheit)
    }

    private func schlaf(_ von: Date, _ bis: Date) async -> Double {
        let p = HKSamplePredicate.categorySample(type: HKCategoryType(.sleepAnalysis), predicate: HKQuery.predicateForSamples(withStart: von, end: bis))
        let proben = (try? await HKSampleQueryDescriptor(predicates: [p], sortDescriptors: [SortDescriptor(\.startDate)]).result(for: lager)) ?? []
        let geschlafen = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        return Gesundheitswerte.schlafMinuten(proben.filter { geschlafen.contains($0.value) }.map { (von: $0.startDate, bis: $0.endDate) })
    }

    private func trainings(_ von: Date, _ bis: Date) async -> [Gesundheitswerte.Training] {
        let p = HKSamplePredicate.workout(HKQuery.predicateForSamples(withStart: von, end: bis))
        let w = (try? await HKSampleQueryDescriptor(predicates: [p], sortDescriptors: [SortDescriptor(\.startDate, order: .reverse)], limit: 20).result(for: lager)) ?? []
        return w.map {
            .init(name: Self.name($0.workoutActivityType), beginn: $0.startDate, minuten: Int(($0.duration / 60).rounded()),
                  kcal: $0.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie()))
        }
    }

    private static func name(_ a: HKWorkoutActivityType) -> String {
        switch a {
        case .running: return "Laufen"
        case .walking: return "Gehen"
        case .cycling: return "Radfahren"
        case .swimming: return "Schwimmen"
        case .hiking: return "Wandern"
        case .traditionalStrengthTraining, .functionalStrengthTraining: return "Krafttraining"
        case .highIntensityIntervalTraining: return "Intervalltraining"
        case .yoga: return "Yoga"
        case .soccer: return "Fußball"
        case .tennis: return "Tennis"
        case .rowing: return "Rudern"
        case .elliptical: return "Crosstrainer"
        default: return "Training"
        }
    }
}

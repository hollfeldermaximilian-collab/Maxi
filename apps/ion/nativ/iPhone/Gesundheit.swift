import HealthKit
import IonGeraet
import IonKern

/// Liest Apple Health: Schritte, Training, Schlaf, Ruhepuls. Schreibt nichts.
@MainActor
final class Gesundheit {
    private let lager = HKHealthStore()
    private static let arten: Set<HKObjectType> = [HKQuantityType(.stepCount), HKQuantityType(.restingHeartRate), HKCategoryType(.sleepAnalysis), HKObjectType.workoutType()]

    init(_ h: Huelle, _ f: Freigaben) {
        guard HKHealthStore.isHealthDataAvailable() else { return }
        h.biete("gesundheit.lesen") { [self] a in
            // Ob etwas verweigert wurde, verrät Health nicht. Es liefert dann einfach nichts.
            guard await gefragt() else { throw IonFehler.nichtErlaubt("Apple Health darf ich noch nicht lesen.") }
            return await lies(min(60, max(1, a["tage"].alsGanz ?? 7)))
        }
        f.nimm("gesundheit", stand: { [self] in await gefragt() ? "erlaubt" : "offen" }, frage: { [self] in
            do { try await lager.requestAuthorization(toShare: [], read: Self.arten) } catch { protokoll.error("Health: \(error.localizedDescription, privacy: .public)") }
            return await gefragt() ? "erlaubt" : "offen"
        })
    }
    private func gefragt() async -> Bool { (try? await lager.statusForAuthorizationRequest(toShare: [], read: Self.arten)) == .unnecessary }

    private func lies(_ tage: Int) async -> Wert {
        let k = Calendar.current, heute = k.startOfDay(for: Date()), von = k.date(byAdding: .day, value: 1 - tage, to: heute) ?? heute
        async let schritte = schritte(von), training = training(von), schlaf = schlaf(von), puls = puls(von)
        let (s, t, n, p) = await (schritte, training, schlaf, puls)
        return .aus(["schritte": .liste(s), "training": .liste(t), "schlaf": .liste(n), "ruhepuls": p.map { .zahl($0) }])
    }
    private func schritte(_ von: Date) async -> [Wert] {
        let art = HKSamplePredicate.quantitySample(type: HKQuantityType(.stepCount), predicate: HKQuery.predicateForSamples(withStart: von, end: nil))
        let d = HKStatisticsCollectionQueryDescriptor(predicate: art, options: .cumulativeSum, anchorDate: von, intervalComponents: DateComponents(day: 1))
        guard let r = try? await d.result(for: lager) else { return [] }
        return r.statistics().compactMap { s in s.sumQuantity().map { ["tag": .text(Zeit.tag(s.startDate)), "anzahl": .zahl($0.doubleValue(for: .count()).rounded())] } }
    }
    private func training(_ von: Date) async -> [Wert] {
        let p = HKSamplePredicate.workout(HKQuery.predicateForSamples(withStart: von, end: nil))
        let l = (try? await HKSampleQueryDescriptor(predicates: [p], sortDescriptors: [SortDescriptor(\.startDate, order: .reverse)], limit: 60).result(for: lager)) ?? []
        return l.map { ["art": .text(Self.name($0.workoutActivityType)), "beginn": .text(Zeit.text($0.startDate)), "minuten": .zahl(($0.duration / 60).rounded())] }
    }
    private func schlaf(_ von: Date) async -> [Wert] {
        let p = HKSamplePredicate.categorySample(type: HKCategoryType(.sleepAnalysis), predicate: HKQuery.predicateForSamples(withStart: von.addingTimeInterval(-6 * 3600), end: nil))
        let l = (try? await HKSampleQueryDescriptor(predicates: [p], sortDescriptors: [SortDescriptor(\.startDate)]).result(for: lager)) ?? []
        let schlaeft = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        let naechte = Dictionary(grouping: l.filter { schlaeft.contains($0.value) }) { Schlaf.nacht($0.startDate) }
        return naechte.keys.sorted().map { t in ["tag": .text(t), "stunden": .zahl(Schlaf.stunden((naechte[t] ?? []).map { ($0.startDate, $0.endDate) }))] }
    }
    private func puls(_ von: Date) async -> Double? {
        let p = HKSamplePredicate.quantitySample(type: HKQuantityType(.restingHeartRate), predicate: HKQuery.predicateForSamples(withStart: von, end: nil))
        guard let s = try? await HKStatisticsQueryDescriptor(predicate: p, options: .discreteAverage).result(for: lager) else { return nil }
        return s.averageQuantity()?.doubleValue(for: .count().unitDivided(by: .minute())).rounded()
    }

    private static func name(_ a: HKWorkoutActivityType) -> String {
        switch a {
        case .running: return "Laufen"
        case .walking: return "Gehen"
        case .cycling: return "Radfahren"
        case .swimming: return "Schwimmen"
        case .hiking: return "Wandern"
        case .traditionalStrengthTraining, .functionalStrengthTraining, .coreTraining: return "Krafttraining"
        case .highIntensityIntervalTraining: return "Intervalltraining"
        case .yoga: return "Yoga"
        case .soccer: return "Fußball"
        case .basketball: return "Basketball"
        case .volleyball: return "Volleyball"
        case .handball: return "Handball"
        case .tennis: return "Tennis"
        case .tableTennis: return "Tischtennis"
        case .badminton: return "Badminton"
        case .boxing, .kickboxing: return "Boxen"
        case .martialArts: return "Kampfsport"
        case .climbing: return "Klettern"
        case .rowing: return "Rudern"
        case .elliptical: return "Crosstrainer"
        case .cardioDance, .socialDance: return "Tanzen"
        default: return "Training"
        }
    }
}

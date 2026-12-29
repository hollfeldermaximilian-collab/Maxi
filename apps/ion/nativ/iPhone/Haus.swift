import HomeKit
import IonGeraet
import IonKern

/// Licht, Heizung, Türen über Apples Home, nur auf Befehl. Nach dem Schalten liest Ion den Stand zurück; nur der zählt.
@MainActor
final class Haus: NSObject, HMHomeManagerDelegate {
    private var amt: HMHomeManager?
    private var wartet: [CheckedContinuation<Void, Never>] = []
    private var geladen = false

    init(_ h: Huelle, _ f: Freigaben) {
        super.init()
        h.biete("haus.lesen") { [self] _ in .liste(await staende(try await haus())) }
        h.biete("haus.tu") { [self] a in try await tu(try await haus(), try a.pflicht("id", "das Gerät"), try a.pflicht("tun", "was geschehen soll"), a["wert"].alsZahl) }
        h.biete("haus.szene") { [self] a in
            let haus = try await haus(), name = try a.pflicht("name", "die Szene")
            guard let i = Namenssuche.beste(name, haus.actionSets.map { [$0.name] }) else { throw IonFehler.nichtDa("Eine Szene „\(name)“ gibt es in Home nicht.") }
            try await Self.deute { try await haus.executeActionSet(haus.actionSets[i]) }
            // Eine Szene hat keinen Stand, den man zurücklesen könnte.
            return ["stand": "uebergeben", "name": .text(haus.actionSets[i].name)]
        }
        // Schon das Anlegen des Verwalters fragt den Nutzer. Deshalb entsteht er erst, wenn gefragt werden darf.
        f.nimm("haus", stand: { [self] in Merker.ja("gefragt.haus") ? (await laden(), erlaubt).1 ? "erlaubt" : "abgelehnt" : "offen" }, frage: { [self] in
            Merker.setze("gefragt.haus", true)
            await laden()
            return erlaubt ? "erlaubt" : "abgelehnt"
        })
    }

    private var erlaubt: Bool { amt?.authorizationStatus.contains(.authorized) ?? false }

    private func laden() async {
        if amt == nil { let a = HMHomeManager(); a.delegate = self; amt = a }
        guard !geladen else { return }
        let wache = Task { @MainActor in try? await Task.sleep(for: .seconds(40)); if !Task.isCancelled { weckAlle() } }
        await withCheckedContinuation { wartet.append($0) }
        wache.cancel()
    }
    private func weckAlle() { let w = wartet; wartet = []; w.forEach { $0.resume() } }
    nonisolated func homeManagerDidUpdateHomes(_ m: HMHomeManager) { MainActor.assumeIsolated { geladen = true; weckAlle() } }
    nonisolated func homeManager(_ m: HMHomeManager, didUpdate s: HMHomeManagerAuthorizationStatus) { MainActor.assumeIsolated { if s.contains(.determined), !s.contains(.authorized) { weckAlle() } } }

    private func haus() async throws -> HMHome {
        guard Merker.ja("gefragt.haus") else { throw IonFehler.nichtErlaubt("Auf Home darf ich noch nicht zugreifen.") }
        await laden()
        guard erlaubt else { throw IonFehler.nichtErlaubt("Auf Home darf ich nicht zugreifen. Einschalten lässt es sich in den Einstellungen unter Apps, Ion.") }
        guard let h = amt?.homes.first(where: \.isPrimary) ?? amt?.homes.first else { throw IonFehler.nichtDa("In der App Home ist noch kein Zuhause eingerichtet.") }
        return h
    }

    // MARK: Lesen

    /// Was sich bedienen lässt: Art, schaltbare Größe, einstellbare Größe.
    private static let arten: [String: (art: String, an: String, wert: String?)] = [
        HMServiceTypeLightbulb: ("licht", HMCharacteristicTypePowerState, HMCharacteristicTypeBrightness),
        HMServiceTypeSwitch: ("schalter", HMCharacteristicTypePowerState, nil),
        HMServiceTypeOutlet: ("steckdose", HMCharacteristicTypePowerState, nil),
        HMServiceTypeFan: ("ventilator", HMCharacteristicTypePowerState, HMCharacteristicTypeRotationSpeed),
        HMServiceTypeThermostat: ("thermostat", HMCharacteristicTypeTargetHeatingCooling, HMCharacteristicTypeTargetTemperature),
        HMServiceTypeWindowCovering: ("rollo", HMCharacteristicTypeTargetPosition, HMCharacteristicTypeTargetPosition),
        HMServiceTypeLockMechanism: ("schloss", HMCharacteristicTypeTargetLockMechanismState, nil),
        HMServiceTypeGarageDoorOpener: ("tor", HMCharacteristicTypeTargetDoorState, nil)]
    /// Hier zählt, wie es ist, nicht, was gewünscht war.
    private static let wirklich = [HMCharacteristicTypeTargetPosition: HMCharacteristicTypeCurrentPosition, HMCharacteristicTypeTargetLockMechanismState: HMCharacteristicTypeCurrentLockMechanismState, HMCharacteristicTypeTargetDoorState: HMCharacteristicTypeCurrentDoorState]

    private static func dienste(_ h: HMHome) -> [HMService] { h.accessories.flatMap(\.services).filter { arten[$0.serviceType] != nil } }
    private static func groesse(_ s: HMService, _ t: String?) -> HMCharacteristic? { t.flatMap { t in s.characteristics.first { $0.characteristicType == t } } }

    private func staende(_ h: HMHome) async -> [Wert] {
        var l: [Wert] = []
        await withTaskGroup(of: Wert?.self) { g in
            for s in Self.dienste(h) { g.addTask { @MainActor in await Self.lies(s) } }
            for await w in g { if let w { l.append(w) } }
        }
        return l.sorted { ($0["raum"].alsText ?? "", $0["name"].alsText ?? "") < ($1["raum"].alsText ?? "", $1["name"].alsText ?? "") }
    }

    /// Fragt das Gerät selbst. Antwortet es nicht, fehlt der Stand, statt dass ein alter genannt wird.
    private static func lies(_ s: HMService) async -> Wert? {
        guard let a = arten[s.serviceType], let geraet = s.accessory else { return nil }
        let an = groesse(s, wirklich[a.an] ?? a.an), wert = groesse(s, a.wert.map { wirklich[$0] ?? $0 })
        var stand: String?, zahl: Double?
        if geraet.isReachable {
            if let an { stand = await frisch(an).flatMap { deute(a.art, $0) } }
            if let wert { zahl = wert === an ? (an?.value as? NSNumber)?.doubleValue : await frisch(wert) }
        }
        return .aus(["id": .text(s.uniqueIdentifier.uuidString), "name": .text(s.name), "raum": .text(geraet.room?.name ?? ""), "art": .text(a.art), "stand": .text(stand ?? "unbekannt"), "wert": zahl.map { .zahl(($0 * 10).rounded() / 10) }])
    }
    private static func frisch(_ c: HMCharacteristic) async -> Double? {
        do { try await c.readValue() } catch { return nil }
        return (c.value as? NSNumber)?.doubleValue
    }
    private static func deute(_ art: String, _ w: Double) -> String? {
        switch art {
        case "rollo": return w > 0 ? "offen" : "zu"
        case "schloss": return w == Double(HMCharacteristicValueLockMechanismState.secured.rawValue) ? "zu" : w == Double(HMCharacteristicValueLockMechanismState.unsecured.rawValue) ? "offen" : nil
        case "tor": return w == Double(HMCharacteristicValueDoorState.closed.rawValue) ? "zu" : w == Double(HMCharacteristicValueDoorState.open.rawValue) ? "offen" : nil
        default: return w == 0 ? "aus" : "an"
        }
    }

    // MARK: Schalten

    private func tu(_ h: HMHome, _ id: String, _ tun: String, _ wert: Double?) async throws -> Wert {
        guard let s = Self.dienste(h).first(where: { $0.uniqueIdentifier.uuidString == id }), let a = Self.arten[s.serviceType] else { throw IonFehler.nichtDa("Dieses Gerät gibt es in Home nicht mehr.") }
        guard s.accessory?.isReachable == true else { throw IonFehler.nichtDa("\(s.name) ist gerade nicht erreichbar.") }
        func schreib(_ typ: String?, _ v: Any) async throws {
            guard let c = Self.groesse(s, typ) else { throw IonFehler.nichtDa("Das kann \(s.name) nicht.") }
            try await Self.deute { try await c.writeValue(v) }
        }
        let auf = ["an", "auf"].contains(tun)
        switch (a.art, tun) {
        case (_, "stelle"):
            guard var w = wert, a.wert != nil else { throw IonFehler.nichtDa("Bei \(s.name) lässt sich nichts einstellen.") }
            if let m = Self.groesse(s, a.wert)?.metadata { w = min(m.maximumValue?.doubleValue ?? w, max(m.minimumValue?.doubleValue ?? w, w)) }
            if ["licht", "ventilator"].contains(a.art) { try await schreib(a.an, w > 0) }
            try await schreib(a.wert, a.art == "licht" || a.art == "rollo" ? Int(w.rounded()) as Any : w as Any)
        case ("thermostat", "an"), ("thermostat", "aus"): try await schreib(a.an, auf ? HMCharacteristicValueHeatingCooling.heat.rawValue : HMCharacteristicValueHeatingCooling.off.rawValue)
        case ("rollo", _): try await schreib(a.an, auf ? 100 : 0)
        case ("schloss", "auf"), ("schloss", "zu"): try await schreib(a.an, auf ? HMCharacteristicValueLockMechanismState.unsecured.rawValue : HMCharacteristicValueLockMechanismState.secured.rawValue)
        case ("tor", "auf"), ("tor", "zu"): try await schreib(a.an, auf ? HMCharacteristicValueDoorState.open.rawValue : HMCharacteristicValueDoorState.closed.rawValue)
        case (_, "an"), (_, "aus"): try await schreib(a.an, auf)
        default: throw IonFehler.nichtDa("Das kann \(s.name) nicht.")
        }
        // Motoren brauchen ihre Zeit. Gemeldet wird, was das Gerät danach von sich sagt.
        let soll = tun == "an" ? "an" : tun == "aus" ? "aus" : tun == "auf" ? "offen" : tun == "zu" ? "zu" : nil
        var r = await Self.lies(s) ?? .nichts
        for _ in 0..<(["rollo", "schloss", "tor"].contains(a.art) ? 10 : 2) where soll != nil && r["stand"].alsText != soll {
            try? await Task.sleep(for: .milliseconds(800))
            r = await Self.lies(s) ?? r
        }
        return .aus(["stand": r["stand"], "wert": r["wert"].istNichts ? nil : r["wert"]])
    }

    /// Macht aus Fehlern von HomeKit Sätze.
    private static func deute(_ f: () async throws -> Void) async throws {
        do { try await f() } catch let e as HMError {
            switch e.code {
            case .accessoryNotReachable, .communicationFailure, .operationTimedOut: throw IonFehler.nichtDa("Das Gerät antwortet nicht.")
            case .insufficientPrivileges, .homeAccessNotAuthorized: throw IonFehler.nichtErlaubt("Dazu fehlt mir in Home die Berechtigung.")
            default: throw IonFehler.fehler("Home hat das nicht angenommen.")
            }
        }
    }
}

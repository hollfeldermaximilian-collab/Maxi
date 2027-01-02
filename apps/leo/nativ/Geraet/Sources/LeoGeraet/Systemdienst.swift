import Foundation
import IOKit.ps
import LeoKern
import Network

/// Akku, Kopfhörer, Lautstärke und Netz, soweit der Mac sie hergibt.
@MainActor
public final class Systemdienst {
    private let huelle: Huelle
    private let wache = NWPathMonitor()
    private var netz = "unbekannt"
    private var kopfhoerer: (zeit: Date, liste: [Kopfhoerer.Eintrag])?
    private var zuletzt: Wert = .nichts
    private var takt: Task<Void, Never>?

    init(_ h: Huelle) {
        huelle = h
        wache.pathUpdateHandler = { [weak self] p in
            let n = p.status != .satisfied ? "aus" : p.usesInterfaceType(.wifi) ? "wlan" : p.usesInterfaceType(.wiredEthernet) ? "kabel" : "ja"
            Task { @MainActor in self?.netz = n }
        }
        wache.start(queue: .global(qos: .utility))
        h.biete("system.stand") { [self] _ in await stand() }
        h.biete("system.helligkeit") { try Helligkeit.stelle($0) }
        h.biete("system.lautstaerke") { a in
            guard let w = a["wert"].alsZahl else {
                guard let l = Tongeraete.lautstaerke else { throw LeoFehler.nichtDa("Dieser Ausgang nennt seine Lautstärke nicht.") }
                return ["wert": .zahl(Double(l))]
            }
            return ["wert": .zahl(Double(try Tongeraete.setzeLautstaerke(Int(w.rounded()))))]
        }
        takt = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(240))
                guard let self else { return }
                await self.pruefeAkku()
            }
        }
    }

    public func stand() async -> Wert {
        let a = Self.akku(), k = await hoerer()
        let l = Tongeraete.lautstaerke.map { Tongeraete.stummgeschaltet == true ? 0 : $0 }
        return .aus(["akku": a.map { .zahl(Double($0.prozent)) }, "laedt": a.map { .ja($0.laedt) }, "kopfhoerer": .liste(k.map(\.wert)), "lautstaerke": l.map { .zahl(Double($0)) }, "netz": .text(netz)])
    }

    /// Meldet nur, wenn sich etwas geändert hat. Ob das der Rede wert ist, entscheidet die Seite.
    private func pruefeAkku() async {
        let s = await stand()
        let neu = Wert.aus(["akku": s["akku"], "laedt": s["laedt"], "kopfhoerer": s["kopfhoerer"]])
        if neu != zuletzt { zuletzt = neu; huelle.melde("system.akku", neu) }
    }

    /// Ein voller Akku am Netz lädt nicht und ist doch am Netz.
    nonisolated public static func akku() -> (prozent: Int, laedt: Bool, amNetz: Bool)? {
        guard let b = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(), let l = IOPSCopyPowerSourcesList(b)?.takeRetainedValue() as? [CFTypeRef] else { return nil }
        for q in l {
            guard let d = IOPSGetPowerSourceDescription(b, q)?.takeUnretainedValue() as? [String: Any], d[kIOPSTypeKey] as? String == kIOPSInternalBatteryType,
                  let c = d[kIOPSCurrentCapacityKey] as? Int, let m = d[kIOPSMaxCapacityKey] as? Int, m > 0 else { continue }
            return (c * 100 / m, d[kIOPSIsChargingKey] as? Bool ?? false, d[kIOPSPowerSourceStateKey] as? String != kIOPSBatteryPowerValue)
        }
        return nil
    }
    private func hoerer() async -> [Kopfhoerer.Eintrag] {
        if let k = kopfhoerer, k.zeit.timeIntervalSinceNow > -90 { return k.liste }
        let aus = try? await Programm.lauf("/usr/sbin/system_profiler", ["SPBluetoothDataType", "-json"], frist: 8)
        let l = aus.flatMap { try? Wert(json: $0) }.map(Kopfhoerer.lies) ?? []
        kopfhoerer = (Date(), l)
        return l
    }
}

/// Startet ein Programm des Systems und liest seine Ausgabe. Argumente gehen einzeln hinüber, nie über eine Eingabezeile.
public enum Programm {
    /// Startet ein Hilfsprogramm und gibt zurück, was es schreibt. Antwortet in jedem Fall, spätestens kurz nach der Frist.
    public static func lauf(_ pfad: String, _ argumente: [String], eingabe: String? = nil, frist: Double = 20) async throws -> String {
        let p = Process(), aus = Pipe(), fehl = Pipe(), ausgang = Ausgang()
        p.executableURL = URL(filePath: pfad)
        p.arguments = argumente
        p.standardOutput = aus
        p.standardError = fehl
        // Nicht waitUntilExit: Das wartet auf der Laufschleife des Fadens, der gestartet hat, und kommt nach einem Fadenwechsel manchmal nie zurück.
        p.terminationHandler = { ausgang.ende($0.terminationStatus, gewaltsam: $0.terminationReason == .uncaughtSignal) }
        var hinein: Pipe?
        if eingabe != nil { hinein = Pipe(); p.standardInput = hinein } else { p.standardInput = FileHandle.nullDevice }
        try p.run()
        if let e = hinein, let eingabe {
            #if canImport(Darwin)
            // Hört das Programm nicht mehr zu, scheitert das Schreiben, statt die App zu beenden.
            _ = fcntl(e.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
            #endif
            DispatchQueue.global().async { try? e.fileHandleForWriting.write(contentsOf: Data(eingabe.utf8)); try? e.fileHandleForWriting.close() }
        }
        DispatchQueue.global(qos: .userInitiated).async { ausgang.lies(aus, 0) }
        DispatchQueue.global(qos: .userInitiated).async { ausgang.lies(fehl, 1) }
        let wache = Task {
            try await Task.sleep(for: .seconds(frist)); p.terminate()
            try await Task.sleep(for: .seconds(1)); if p.isRunning { kill(p.processIdentifier, SIGKILL) }
            try await Task.sleep(for: .seconds(0.5)); ausgang.schluss()
        }
        defer { wache.cancel() }
        let e = await ausgang.warte()
        guard let stand = e.stand, !e.gewaltsam else { throw LeoFehler.fehler("Das hat zu lange gedauert.") }
        guard stand == 0 else { throw LeoFehler.fehler(e.grund.trimmingCharacters(in: .whitespacesAndNewlines)) }
        return e.text
    }

    /// Sammelt die beiden Ausgaben und das Ende und antwortet genau einmal.
    private final class Ausgang: @unchecked Sendable {
        typealias Ergebnis = (text: String, grund: String, stand: Int32?, gewaltsam: Bool)
        private let sperre = NSLock()
        private var daten = [Data(), Data()], offen = 2, stand: Int32?, gewaltsam = false, zu = false
        private var warten: CheckedContinuation<Ergebnis, Never>?

        func lies(_ rohr: Pipe, _ nr: Int) {
            var puffer = [UInt8](repeating: 0, count: 65_536)
            while true {
                let n = read(rohr.fileHandleForReading.fileDescriptor, &puffer, puffer.count)
                if n > 0 { sperre.withLock { daten[nr].append(contentsOf: puffer[0..<n]) } } else if n < 0, errno == EINTR { continue } else { break }
            }
            melde { offen -= 1 }
        }
        func ende(_ s: Int32, gewaltsam g: Bool) {
            melde { stand = s; gewaltsam = g }
            // Hält ein Nachkomme die Ausgabe offen, zählt nach zwei Sekunden, was bis dahin kam.
            DispatchQueue.global().asyncAfter(deadline: .now() + 2) { self.schluss() }
        }
        func schluss() { melde { zu = true } }
        func warte() async -> Ergebnis { await withCheckedContinuation { w in melde { warten = w } } }

        private func melde(_ tu: () -> Void) {
            let dran: (CheckedContinuation<Ergebnis, Never>, Ergebnis)? = sperre.withLock {
                tu()
                guard zu || (offen == 0 && stand != nil), let w = warten else { return nil }
                warten = nil
                return (w, (String(decoding: daten[0], as: UTF8.self), String(decoding: daten[1], as: UTF8.self), stand, gewaltsam))
            }
            dran?.0.resume(returning: dran!.1)
        }
    }
}

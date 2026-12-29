import AVFoundation
import Foundation
import IonKern
import Network
#if os(macOS)
import CoreAudio
import IOKit.ps
#else
import UIKit
#endif

/// Akku, Kopfhörer, Lautstärke und Netz, soweit das Gerät sie hergibt.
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
            let n = p.status != .satisfied ? "aus" : p.usesInterfaceType(.wifi) ? "wlan" : p.usesInterfaceType(.wiredEthernet) ? "kabel" : p.usesInterfaceType(.cellular) ? "mobil" : "ja"
            Task { @MainActor in self?.netz = n }
        }
        wache.start(queue: .global(qos: .utility))
        h.biete("system.stand") { [self] _ in await stand() }
        #if os(macOS)
        h.biete("system.lautstaerke") { a in
            guard let w = a["wert"].alsZahl else {
                guard let l = Tongeraete.lautstaerke else { throw IonFehler.nichtDa("Dieser Ausgang nennt seine Lautstärke nicht.") }
                return ["wert": .zahl(Double(l))]
            }
            return ["wert": .zahl(Double(try Tongeraete.setzeLautstaerke(Int(w.rounded()))))]
        }
        #else
        UIDevice.current.isBatteryMonitoringEnabled = true
        #endif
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
        #if os(macOS)
        let l = Tongeraete.lautstaerke.map { Tongeraete.stummgeschaltet == true ? 0 : $0 }
        #else
        let l: Int? = Int((AVAudioSession.sharedInstance().outputVolume * 100).rounded())
        #endif
        return .aus(["akku": a.map { .zahl(Double($0.prozent)) }, "laedt": a.map { .ja($0.laedt) }, "kopfhoerer": .liste(k.map(\.wert)), "lautstaerke": l.map { .zahl(Double($0)) }, "netz": .text(netz)])
    }

    /// Meldet nur, wenn sich etwas geändert hat. Ob das der Rede wert ist, entscheidet die Seite.
    private func pruefeAkku() async {
        let s = await stand()
        let neu = Wert.aus(["akku": s["akku"], "laedt": s["laedt"], "kopfhoerer": s["kopfhoerer"]])
        if neu != zuletzt { zuletzt = neu; huelle.melde("system.akku", neu) }
    }

    #if os(macOS)
    static func akku() -> (prozent: Int, laedt: Bool)? {
        guard let b = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(), let l = IOPSCopyPowerSourcesList(b)?.takeRetainedValue() as? [CFTypeRef] else { return nil }
        for q in l {
            guard let d = IOPSGetPowerSourceDescription(b, q)?.takeUnretainedValue() as? [String: Any], d[kIOPSTypeKey] as? String == kIOPSInternalBatteryType,
                  let c = d[kIOPSCurrentCapacityKey] as? Int, let m = d[kIOPSMaxCapacityKey] as? Int, m > 0 else { continue }
            return (c * 100 / m, d[kIOPSIsChargingKey] as? Bool ?? false)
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
    #else
    static func akku() -> (prozent: Int, laedt: Bool)? {
        let d = UIDevice.current
        guard d.batteryLevel >= 0 else { return nil }
        return (Int((d.batteryLevel * 100).rounded()), d.batteryState == .charging || d.batteryState == .full)
    }
    /// iOS nennt Kopfhörer beim Namen, ihren Akku aber keiner App.
    private func hoerer() async -> [Kopfhoerer.Eintrag] {
        AVAudioSession.sharedInstance().currentRoute.outputs.filter { [.headphones, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE].contains($0.portType) }.map { .init(name: $0.portName, akku: nil) }
    }
    #endif
}

#if os(macOS)
/// Startet ein Programm des Systems und liest seine Ausgabe. Argumente gehen einzeln hinüber, nie über eine Eingabezeile.
public enum Programm {
    public static func lauf(_ pfad: String, _ argumente: [String], eingabe: String? = nil, frist: Double = 20) async throws -> String {
        let p = Process(), aus = Pipe(), fehl = Pipe()
        p.executableURL = URL(filePath: pfad)
        p.arguments = argumente
        p.standardOutput = aus
        p.standardError = fehl
        if let eingabe {
            let e = Pipe()
            p.standardInput = e
            DispatchQueue.global().async { try? e.fileHandleForWriting.write(contentsOf: Data(eingabe.utf8)); try? e.fileHandleForWriting.close() }
        } else { p.standardInput = FileHandle.nullDevice }
        try p.run()
        let wache = Task { try await Task.sleep(for: .seconds(frist)); p.terminate() }
        defer { wache.cancel() }
        async let a = Self.alles(aus), f = Self.alles(fehl)
        let (text, grund) = await (a, f)
        p.waitUntilExit()
        guard p.terminationStatus == 0 else { throw IonFehler.fehler(p.terminationReason == .uncaughtSignal ? "Das hat zu lange gedauert." : grund.trimmingCharacters(in: .whitespacesAndNewlines)) }
        return text
    }
    private static func alles(_ p: Pipe) async -> String {
        await withCheckedContinuation { f in DispatchQueue.global(qos: .userInitiated).async { f.resume(returning: String(decoding: p.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)) } }
    }
}
#endif

import AppKit
import Darwin
import IOKit
import IOKit.ps
import LeoGeraet
import LeoKern
import Metal
import Network

/// Was der Mac gerade tut: Prozessor, Speicher, Grafik, Netz, Laufwerke, Akku und die hungrigsten Programme. Gemessen wird nur, solange eine Anzeige auf dem Hintergrund zu sehen ist oder jemand fragt.
/// Alles ohne Sonderrechte. Was macOS so nicht hergibt (den Takt, Programme anderer Benutzer), fehlt einfach.
@MainActor
final class Rechnerdienst {
    /// Bekommt jeden neuen Stand, solange gemessen wird.
    var beiStand: (Wert) -> Void = { _ in }
    private var lauf: Task<Void, Never>?
    private var bisher = Blick(), letzter: (zeit: Date, stand: Wert)?
    private var wie: String?
    private let wache = NWPathMonitor()

    init(_ h: Huelle) {
        h.biete("rechner.stand") { [self] _ in try await jetzt() }
        wache.pathUpdateHandler = { [weak self] p in
            let w = p.status != .satisfied ? nil : p.usesInterfaceType(.wifi) ? "WLAN" : p.usesInterfaceType(.wiredEthernet) ? "Kabel" : p.usesInterfaceType(.cellular) ? "Mobilfunk" : nil
            Task { @MainActor in self?.wie = w }
        }
        wache.start(queue: .global(qos: .utility))
    }

    func stelle(_ an: Bool) {
        guard an != (lauf != nil) else { return }
        lauf?.cancel()
        lauf = nil
        guard an else { return }
        lauf = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                if let s = await self.miss(), !Task.isCancelled { self.beiStand(s) }
                // Auf Akku genügt ein Blick alle drei Sekunden.
                try? await Task.sleep(for: .milliseconds(Systemdienst.akku()?.amNetz == false ? 3000 : 1000))
            }
        }
    }
    private func jetzt() async throws -> Wert {
        if let l = letzter, l.zeit.timeIntervalSinceNow > -3, lauf != nil { return l.stand }
        // Für „gerade“ braucht es zwei Blicke.
        _ = await miss()
        try await Task.sleep(for: .milliseconds(800))
        guard let s = await miss() else { throw LeoFehler.fehler("Der Mac nennt gerade keine Werte.") }
        return s
    }
    private func miss() async -> Wert? {
        let alt = bisher, art = self.wie
        guard let (neu, s) = try? await Abseits.tu({ Self.sieh(alt, art) }) else { return nil }
        bisher = neu
        letzter = (Date(), s)
        return s
    }

    /// Ein Blick auf alle Zähler.
    private struct Blick: @unchecked Sendable {
        var zeit = Date.distantPast
        var kerne: [(leer: UInt32, alles: UInt32)]?
        var rein: UInt64?, raus: UInt64?, liest: UInt64?, schreibt: UInt64?
        var vorgaenge: [Int32: Prozesslast]?, vorgangszeit = Date.distantPast
        var programme: [Auslastung.Verbrauch] = [], grosse: [Auslastung.Verbrauch] = []
        var laufwerke: [Wert] = [], laufwerkszeit = Date.distantPast
    }

    nonisolated private static func sieh(_ alt: Blick, _ wie: String?) -> (Blick, Wert) {
        var neu = alt
        let jetzt = Date(), s = jetzt.timeIntervalSince(alt.zeit)
        neu.zeit = jetzt
        neu.kerne = kerne()
        let n = netz(), p = platte()
        (neu.rein, neu.raus, neu.liest, neu.schreibt) = (n?.rein, n?.raus, p?.liest, p?.schreibt)
        // Liegt der letzte Blick lange zurück, hieße der Unterschied nicht „gerade“.
        let frisch = s < 30
        let je = frisch ? Auslastung.kerne(alt.kerne, neu.kerne) : nil
        // Alle Prozesse durchzusehen kostet selbst Rechenzeit, darum seltener.
        if jetzt.timeIntervalSince(alt.vorgangszeit) > 2.5 || alt.vorgaenge == nil || alt.programme.isEmpty {
            let v = Leistungsdienst.vorgaenge().mapValues { Prozesslast(pfad: $0.pfad, speicher: $0.speicher, zeit: $0.zeit) }, d = jetzt.timeIntervalSince(alt.vorgangszeit)
            if let a = alt.vorgaenge, d < 30 { neu.programme = Auslastung.hungrige(a, v, d, kerne: ProcessInfo.processInfo.activeProcessorCount, zahl: 6) } else { neu.programme = [] }
            neu.grosse = Auslastung.grosse(v, zahl: 6)
            (neu.vorgaenge, neu.vorgangszeit) = (v, jetzt)
        }
        if jetzt.timeIntervalSince(alt.laufwerkszeit) > 60 { (neu.laufwerke, neu.laufwerkszeit) = (Leistungsdienst.laufwerke(), jetzt) }

        var w: [String: Wert] = ["art": "rechner", "um": .zahl((jetzt.timeIntervalSince1970 * 1000).rounded()), "name": .text(chip)]
        func zahl(_ v: Double) -> Wert { .zahl(Auslastung.rund(v)) }
        if let je { w["cpu"] = zahl(je.reduce(0, +) / Double(je.count)); w["kerne"] = .liste(je.map { .zahl($0.rounded()) }) }
        if let r = ram() { w["ram"] = ["voll": .zahl(r), "ganz": .zahl(Double(ProcessInfo.processInfo.physicalMemory))] }
        if let g = grafik() { w["gpu"] = .aus(["prozent": .zahl(g), "name": karte.map { .text($0) }]) }
        if frisch, let r = Auslastung.jeSekunde(alt.rein, neu.rein, s), let x = Auslastung.jeSekunde(alt.raus, neu.raus, s) {
            w["netz"] = .aus(["rein": .zahl(r.rounded()), "raus": .zahl(x.rounded()), "wie": wie.map { .text($0) }, "ganzRein": neu.rein.map { .zahl(Double($0)) }, "ganzRaus": neu.raus.map { .zahl(Double($0)) }])
        }
        if frisch, let l = Auslastung.jeSekunde(alt.liest, neu.liest, s), let x = Auslastung.jeSekunde(alt.schreibt, neu.schreibt, s) { w["platte"] = ["liest": .zahl(l.rounded()), "schreibt": .zahl(x.rounded())] }
        if !neu.laufwerke.isEmpty { w["laufwerke"] = .liste(neu.laufwerke) }
        if let a = Systemdienst.akku() {
            let rest = IOPSGetTimeRemainingEstimate()
            w["akku"] = .aus(["prozent": .zahl(Double(a.prozent)), "laedt": .ja(a.laedt), "steht": .ja(a.amNetz && !a.laedt), "rest": !a.amNetz && rest > 0 ? .zahl(rest.rounded()) : nil])
        }
        if let b = Leistungsdienst.kernwert("kern.boottime", timeval()) { w["laeuft"] = .zahl((jetzt.timeIntervalSince1970 - Double(b.tv_sec)).rounded()) }
        if let z = zaehlung() { w["prozesse"] = ["zahl": .zahl(Double(z.prozesse)), "faeden": .zahl(Double(z.faeden))] }
        func liste(_ l: [Auslastung.Verbrauch]) -> Wert { .liste(l.map { ["name": .text($0.name), "cpu": zahl($0.anteil), "ram": .zahl($0.speicher)] }) }
        if !neu.programme.isEmpty { w["programme"] = liste(neu.programme) }
        if !neu.grosse.isEmpty { w["grosse"] = liste(neu.grosse) }
        return (neu, .objekt(w))
    }

    // MARK: Zähler

    nonisolated private static let chip: String = {
        var n = 0
        guard sysctlbyname("machdep.cpu.brand_string", nil, &n, nil, 0) == 0, n > 1 else { return "" }
        var t = [CChar](repeating: 0, count: n)
        guard sysctlbyname("machdep.cpu.brand_string", &t, &n, nil, 0) == 0 else { return "" }
        return Auslastung.name(String(cString: t))
    }()
    /// Nur wenn es eine einzige Grafik gibt, ist klar, zu welcher der Wert gehört.
    nonisolated private static let karte: String? = {
        let l = MTLCopyAllDevices()
        return l.count == 1 ? Auslastung.name(l[0].name) : nil
    }()

    nonisolated private static func kerne() -> [(leer: UInt32, alles: UInt32)]? {
        var zahl: natural_t = 0, feld: processor_info_array_t?, lang: mach_msg_type_number_t = 0
        guard host_processor_info(mach_host_self(), PROCESSOR_CPU_LOAD_INFO, &zahl, &feld, &lang) == KERN_SUCCESS, let f = feld else { return nil }
        defer { vm_deallocate(mach_task_self_, vm_address_t(bitPattern: f), vm_size_t(Int(lang) * MemoryLayout<integer_t>.stride)) }
        let je = Int(CPU_STATE_MAX)
        return (0..<Int(zahl)).map { i in
            var alles: UInt32 = 0
            for k in 0..<je { alles = alles &+ UInt32(bitPattern: f[i * je + k]) }
            return (UInt32(bitPattern: f[i * je + Int(CPU_STATE_IDLE)]), alles)
        }
    }
    /// „Verwendeter Speicher“ wie in der Aktivitätsanzeige: Programme, fest Belegtes und Komprimiertes. Was macOS als Zwischenspeicher für Dateien nutzt, ist jederzeit wieder frei und zählt nicht.
    nonisolated private static func ram() -> Double? {
        var s = vm_statistics64(), n = mach_msg_type_number_t(MemoryLayout<vm_statistics64>.stride / MemoryLayout<integer_t>.stride)
        let r = withUnsafeMutablePointer(to: &s) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(n)) { host_statistics64(mach_host_self(), HOST_VM_INFO64, $0, &n) } }
        guard r == KERN_SUCCESS else { return nil }
        let seiten = max(0, Double(s.internal_page_count) - Double(s.purgeable_count)) + Double(s.wire_count) + Double(s.compressor_page_count)
        return min(seiten * Double(getpagesize()), Double(ProcessInfo.processInfo.physicalMemory))
    }
    nonisolated private static func zaehlung() -> (prozesse: Int, faeden: Int)? {
        var satz: processor_set_name_t = 0
        guard processor_set_default(mach_host_self(), &satz) == KERN_SUCCESS else { return nil }
        defer { mach_port_deallocate(mach_task_self_, satz) }
        var i = processor_set_load_info(), n = mach_msg_type_number_t(MemoryLayout<processor_set_load_info>.stride / MemoryLayout<integer_t>.stride)
        let r = withUnsafeMutablePointer(to: &i) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(n)) { processor_set_statistics(satz, PROCESSOR_SET_LOAD_INFO, $0, &n) } }
        return r == KERN_SUCCESS && i.task_count > 0 ? (Int(i.task_count), Int(i.thread_count)) : nil
    }

    /// Geht alle Geräte einer Art durch und liest eine Angabe davon.
    nonisolated private static func geraete(_ art: String, _ was: String) -> [[String: Any]] {
        var l: io_iterator_t = 0, r: [[String: Any]] = []
        guard IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching(art), &l) == KERN_SUCCESS else { return [] }
        defer { IOObjectRelease(l) }
        while true {
            let g = IOIteratorNext(l)
            guard g != 0 else { return r }
            if let w = IORegistryEntryCreateCFProperty(g, was as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue() as? [String: Any] { r.append(w) }
            IOObjectRelease(g)
        }
    }
    /// Wie stark der Grafikchip zu tun hat. Den Wert nennt sein Treiber selbst; gibt es mehrere, gilt der am stärksten belastete.
    nonisolated private static func grafik() -> Double? {
        geraete("IOAccelerator", "PerformanceStatistics").compactMap { ($0["Device Utilization %"] as? NSNumber)?.doubleValue }.max().map { min(100, max(0, $0)) }
    }
    nonisolated private static func platte() -> (liest: UInt64, schreibt: UInt64)? {
        let l = geraete("IOBlockStorageDriver", "Statistics")
        guard !l.isEmpty else { return nil }
        func summe(_ k: String) -> UInt64 { l.reduce(0) { $0 &+ (($1[k] as? NSNumber)?.uint64Value ?? 0) } }
        return (summe("Bytes (Read)"), summe("Bytes (Write)"))
    }
    /// Alles, was über WLAN und Kabel ging. Tunnel und interne Anschlüsse zählten sonst doppelt.
    nonisolated private static func netz() -> (rein: UInt64, raus: UInt64)? {
        var was: [Int32] = [CTL_NET, AF_ROUTE, 0, 0, NET_RT_IFLIST2, 0], n = 0
        guard sysctl(&was, 6, nil, &n, nil, 0) == 0, n > 0 else { return nil }
        // Zwischen den beiden Aufrufen kann ein Anschluss dazukommen.
        n += 4096
        var d = [UInt8](repeating: 0, count: n)
        guard sysctl(&was, 6, &d, &n, nil, 0) == 0 else { return nil }
        var rein: UInt64 = 0, raus: UInt64 = 0, ort = 0, da = false
        d.withUnsafeBytes { b in
            while ort + MemoryLayout<if_msghdr>.size <= n {
                let k = b.loadUnaligned(fromByteOffset: ort, as: if_msghdr.self), lang = Int(k.ifm_msglen)
                guard lang > 0 else { return }
                if Int32(k.ifm_type) == RTM_IFINFO2, ort + MemoryLayout<if_msghdr2>.size <= n {
                    let m = b.loadUnaligned(fromByteOffset: ort, as: if_msghdr2.self)
                    var name = [CChar](repeating: 0, count: Int(IF_NAMESIZE) + 1)
                    if if_indextoname(UInt32(m.ifm_index), &name) != nil, String(cString: name).hasPrefix("en") {
                        rein = rein &+ UInt64(m.ifm_data.ifi_ibytes)
                        raus = raus &+ UInt64(m.ifm_data.ifi_obytes)
                        da = true
                    }
                }
                ort += lang
            }
        }
        return da ? (rein, raus) : nil
    }
}

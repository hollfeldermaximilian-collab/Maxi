import AppKit
import LeoGeraet
import LeoKern

/// Findet und startet Spiele. Gestartet wird nur, was die eigene Suche gefunden hat, nie ein Pfad von der Seite. Ins Netz geht dafür nichts.
@MainActor
final class Spieldienst {
    private let huelle: Huelle
    private var stand: (zeit: Date, liste: [Spiel])?
    private var wachen: [NSObjectProtocol] = []
    private var seit: [String: Date] = [:]
    /// Das Spiel, das gerade läuft.
    var laeuft: Spiel? { let l = stand?.liste ?? [], offen = Self.offen(); return l.first { s in offen.contains { Self.passt(s, $0) } } }

    init(_ h: Huelle) {
        huelle = h
        h.biete("spiele.liste") { [self] a in
            let l = try await hol(neu: a["neu"].alsJa == true), offen = Self.offen()
            return ["spiele": .liste(l.map { s in Self.wert(s, laeuft: offen.contains { Self.passt(s, $0) }) }), "fehler": []]
        }
        h.biete("spiele.bild") { [self] a in
            let s = try await genannt(a)
            guard let b = Self.bild(s) else { throw LeoFehler.nichtDa("Dazu liegt hier kein Bild.") }
            return ["bild": .text(b)]
        }
        h.biete("spiele.start") { [self] a in try await starte(try await genannt(a)) }
        // Dazu kommt nur, was in einem Programmordner liegt. Die Seite nennt einen Namen, keinen Ort.
        h.biete("spiele.dazu") { [self] a in
            let name = try a.pflicht("name", "welches Programm"), p = Self.orte.flatMap { (try? FileManager.default.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil)) ?? [] }.filter { $0.pathExtension == "app" }
            guard let i = Namenssuche.beste(name, p.map { [$0.deletingPathExtension().lastPathComponent] }), let k = Bundle(url: p[i])?.bundleIdentifier else { throw LeoFehler.nichtDa("„\(name)“ finde ich in den Programmen nicht.") }
            Self.merke("spiele.versteckt", Self.gemerkt("spiele.versteckt").subtracting(["app:" + k]))
            if !(try await hol(neu: true)).contains(where: { $0.id == "app:" + k }) {
                Self.merke("spiele.eigene", Self.gemerkt("spiele.eigene").union([k]))
                _ = try await hol(neu: true)
            }
            return ["name": .text(p[i].deletingPathExtension().lastPathComponent)]
        }
        h.biete("spiele.weg") { [self] a in
            let s = try await genannt(a), k = String(s.id.dropFirst(4)), eigene = Self.gemerkt("spiele.eigene")
            if s.id.hasPrefix("app:"), eigene.contains(k) { Self.merke("spiele.eigene", eigene.subtracting([k])) } else { Self.merke("spiele.versteckt", Self.gemerkt("spiele.versteckt").union([s.id])) }
            _ = try await hol(neu: true)
            return ["name": .text(s.name)]
        }
        h.biete("spiele.zeigen") { [self] _ in
            let n = Self.gemerkt("spiele.versteckt").count
            Self.merke("spiele.versteckt", [])
            _ = try await hol(neu: true)
            return ["zahl": .zahl(Double(n))]
        }
        let z = NSWorkspace.shared.notificationCenter
        for (name, an) in [(NSWorkspace.didLaunchApplicationNotification, true), (NSWorkspace.didTerminateApplicationNotification, false)] {
            wachen.append(z.addObserver(forName: name, object: nil, queue: .main) { [weak self] n in
                guard let p = n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else { return }
                MainActor.assumeIsolated { self?.melde(p, an) }
            })
        }
    }

    private static func gemerkt(_ k: String) -> Set<String> { Set((Merker.text(k) ?? "").split(separator: "\n").map(String.init)) }
    private static func merke(_ k: String, _ l: Set<String>) { Merker.setze(k, l.sorted().joined(separator: "\n")) }
    private static func wert(_ s: Spiel, laeuft: Bool) -> Wert {
        let zuletzt: Wert? = s.zuletzt.map { .zahl(($0.timeIntervalSince1970 * 1000).rounded()) }, groesse: Wert? = s.groesse.map { .zahl($0) }
        return .aus(["id": .text(s.id), "name": .text(s.name), "quelle": .text(s.quelle), "zuletzt": zuletzt, "groesse": groesse, "laeuft": .ja(laeuft)])
    }

    nonisolated private static let orte = [URL(fileURLWithPath: "/Applications"), URL(fileURLWithPath: NSHomeDirectory() + "/Applications")]
    private func hol(neu: Bool) async throws -> [Spiel] {
        if !neu, let s = stand, s.zeit.timeIntervalSinceNow > -180 { return s.liste }
        let eigene = Self.gemerkt("spiele.eigene"), versteckt = Self.gemerkt("spiele.versteckt"), mein = Self.gespielt
        let l = try await Abseits.tu { () -> [Spiel] in
            let lager = URL(fileURLWithPath: NSHomeDirectory() + "/Library/Application Support")
            // Was früher steht, gilt bei gleichem Titel. Eine neue Quelle ist eine neue Zeile.
            let alle = Spielfund.steam(lager.appendingPathComponent("Steam"))
                + Spielfund.epic(lager.appendingPathComponent("Epic/EpicGamesLauncher/Data/Manifests"))
                + Spielfund.programme(Self.orte, eigene: eigene)
            return Spielfund.ordne(alle.filter { !versteckt.contains($0.id) }, gespielt: mein)
        }
        stand = (Date(), l)
        return l
    }
    func genannt(_ a: Wert) async throws -> Spiel {
        let id = try a.pflicht("id", "welches Spiel")
        if let s = try await hol(neu: false).first(where: { $0.id == id }) { return s }
        guard let s = try await hol(neu: true).first(where: { $0.id == id }) else { throw LeoFehler.nichtDa("Dieses Spiel finde ich hier nicht mehr.") }
        return s
    }
    private static func bild(_ s: Spiel) -> String? {
        if let b = s.bild, let d = try? Data(contentsOf: b), d.count < 4_000_000 { return "data:image/jpeg;base64," + d.base64EncodedString() }
        guard case .programm(let u) = s.start else { return nil }
        let z = NSWorkspace.shared.icon(forFile: u.path), k = 256
        guard let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: k, pixelsHigh: k, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: r)
        z.draw(in: NSRect(x: 0, y: 0, width: k, height: k))
        NSGraphicsContext.restoreGraphicsState()
        return r.representation(using: .png, properties: [:]).map { "data:image/png;base64," + $0.base64EncodedString() }
    }

    // MARK: Starten

    private static var gespielt: [String: Double] {
        let w = Merker.text("spiele.gespielt").flatMap { try? Wert(json: $0) } ?? [:]
        return w.felder.compactMapValues(\.alsZahl)
    }
    private func starte(_ s: Spiel) async throws -> Wert {
        switch s.start {
        case .adresse(let t):
            guard let u = URL(string: t), NSWorkspace.shared.urlForApplication(toOpen: u) != nil, NSWorkspace.shared.open(u) else { throw LeoFehler.nichtDa("\(s.quelle) ist auf diesem Mac nicht eingerichtet.") }
        case .programm(let u):
            let k = NSWorkspace.OpenConfiguration()
            k.activates = true
            _ = try await NSWorkspace.shared.openApplication(at: u, configuration: k)
        }
        var mein = Self.gespielt
        mein[s.id] = (Date().timeIntervalSince1970 * 1000).rounded()
        Merker.setze("spiele.gespielt", Wert.objekt(mein.mapValues { .zahl($0) }).json())
        if let st = stand { stand = (st.zeit, Spielfund.ordne(st.liste, gespielt: mein)) }
        var da = false
        for _ in 0..<12 where !da {
            try? await Task.sleep(for: .milliseconds(700))
            da = Self.offen().contains { Self.passt(s, $0) }
        }
        return ["name": .text(s.name), "quelle": .text(s.quelle), "laeuft": .ja(da)]
    }

    // MARK: Läuft es?

    static func laeuft(_ s: Spiel) -> Bool { offen().contains { passt(s, $0) } }
    private static func offen() -> [NSRunningApplication] { NSWorkspace.shared.runningApplications }
    private static func passt(_ s: Spiel, _ p: NSRunningApplication) -> Bool { (p.bundleURL ?? p.executableURL).map { Spielfund.drin(s.ordner, $0.path) } ?? false }
    private func melde(_ p: NSRunningApplication, _ an: Bool) {
        guard let s = stand?.liste.first(where: { Self.passt($0, p) }) else { return }
        // Spiele bestehen mitunter aus mehreren Programmen. Es zählt das erste und das letzte.
        if an { guard seit[s.id] == nil else { return }; seit[s.id] = Date() } else if Self.offen().contains(where: { $0 != p && !$0.isTerminated && Self.passt(s, $0) }) { return }
        var w: Wert = ["id": .text(s.id), "name": .text(s.name), "an": .ja(an)]
        if !an, let b = seit.removeValue(forKey: s.id) { w["minuten"] = .zahl((-b.timeIntervalSinceNow / 60).rounded()) }
        huelle.melde("spiele.laeuft", w)
    }
}

/// Arbeit neben der Oberfläche.
enum Abseits {
    static func tu<T: Sendable>(_ f: @escaping @Sendable () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { fort in
            DispatchQueue.global(qos: .userInitiated).async { fort.resume(with: Result { try f() }) }
        }
    }
}

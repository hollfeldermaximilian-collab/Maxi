import AppKit
import ApplicationServices
import LeoGeraet
import LeoKern

/// Die dunkle Menüleiste zum lebendigen Hintergrund. macOS färbt sie nach dem Bild des Schreibtischs, nicht nach dem Fenster darüber: Bei einem hellen Bild steht sie weiß über dem schwarzen Hintergrund.
/// Solange er läuft, liegt darum ein fast schwarzes Bild darunter. Was vorher dort war, ist gemerkt, bevor getauscht wird, und kommt beim Ausschalten und Beenden zurück, nach einem Absturz beim nächsten Start.
/// Wann getauscht werden darf, steht in `Bildtausch`. Der öffentliche Weg von macOS kennt nur den Space, der gerade zu sehen ist; auf den übrigen geschieht dasselbe, sobald sie an der Reihe sind.
@MainActor
final class Tischbild {
    private static let merker = "tischbild"
    static let dunkel = Dateien.eigene.appending(path: "Schreibtisch-dunkel.png", directoryHint: .notDirectory)
    private var tausch = Merker.text(Tischbild.merker).flatMap { try? JSONDecoder().decode(Bildtausch.self, from: Data($0.utf8)) } ?? Bildtausch()
    private var laeuft = false, zaeh = false, horcht: NSObjectProtocol?, blick: Task<Void, Never>?

    /// Der Hintergrund steht, jetzt darf es darunter dunkel werden.
    func verdunkle() {
        let neu = !laeuft
        laeuft = true
        horche()
        lege(neu: neu)
    }
    /// Legt zurück, was vorher da war, überall, wo noch das dunkle Bild liegt. Auch beim Start, falls Leo beim letzten Mal nicht mehr dazu kam.
    func stelleZurueck() {
        laeuft = false
        guard tausch.gebraucht else { return }
        horche()
        raeume()
    }

    private func lege(neu: Bool) {
        guard !zaeh, Self.male() else { return }
        for s in NSScreen.screens {
            let ab = Date(), lage = Self.lage(s)
            // Auf manchem Mac antwortet macOS darauf erst nach Sekunden, und so lange steht alles still. Dann bleibt die Menüleiste hell, und gefragt wird in diesem Lauf nicht mehr.
            guard -ab.timeIntervalSinceNow < 1 else { zaeh = true; return }
            guard let da = lage, tausch.tausche(Self.kennung(s), da: da, dunkel: Self.pfad(Self.dunkel), neu: neu, heim: NSHomeDirectory()) else { continue }
            guard merke() else { return }
            do { try NSWorkspace.shared.setDesktopImageURL(Self.dunkel, for: s, options: [.imageScaling: NSNumber(value: NSImageScaling.scaleProportionallyUpOrDown.rawValue), .allowClipping: NSNumber(value: true)]) } catch { continue }
        }
    }
    private func raeume() {
        for s in NSScreen.screens {
            guard Self.liegt(s), let v = tausch.zurueck(Self.kennung(s), da: Self.pfad(Self.dunkel), dunkel: Self.pfad(Self.dunkel)) else { continue }
            var o: [NSWorkspace.DesktopImageOptionKey: Any] = [:]
            if let m = v.mass { o[.imageScaling] = NSNumber(value: m) }
            if let b = v.beschnitten { o[.allowClipping] = NSNumber(value: b) }
            if let f = v.farbe, f.count == 4 { o[.fillColor] = NSColor(srgbRed: f[0], green: f[1], blue: f[2], alpha: f[3]) }
            try? NSWorkspace.shared.setDesktopImageURL(URL(filePath: v.bild, directoryHint: .notDirectory), for: s, options: o)
        }
    }
    /// Ein anderer Space kommt nach vorn. Erst wenn der Wechsel vorbei ist, gilt, was macOS dazu sagt.
    private func horche() {
        guard horcht == nil else { return }
        horcht = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.blick?.cancel()
                self.blick = Task { [weak self] in
                    try? await Task.sleep(for: .milliseconds(600))
                    guard let self, !Task.isCancelled else { return }
                    if self.laeuft { self.lege(neu: false) } else { self.raeume() }
                }
            }
        }
    }
    /// Gemerkt wird vor dem Tausch und sofort auf die Platte: Danach darf die App jederzeit abstürzen.
    private func merke() -> Bool {
        guard let d = try? JSONEncoder().encode(tausch) else { return false }
        Merker.setze(Self.merker, String(decoding: d, as: UTF8.self))
        return UserDefaults.standard.synchronize()
    }

    // MARK: Was macOS dazu sagt

    /// Liegt auf diesem Bildschirm gerade das dunkle Bild? Auch wenn macOS es unter anderem Namen zu sich kopiert hat: Niemals darf es als Bild des Nutzers gelten.
    static func liegt(_ s: NSScreen) -> Bool {
        NSWorkspace.shared.desktopImageURL(for: s).map { istDunkel(pfad($0)) } ?? false
    }
    private static func istDunkel(_ p: String) -> Bool {
        p == pfad(dunkel) || Bildtausch.geeignet(p, heim: NSHomeDirectory()) && FileManager.default.contentsEqual(atPath: p, andPath: pfad(dunkel))
    }
    /// Was der Nutzer auf diesem Bildschirm liegen hat, `nil`, wenn es sich nicht lesen oder später nicht genau so zurücklegen lässt.
    static func lage(_ s: NSScreen) -> Bildtausch.Lage? {
        guard let u = NSWorkspace.shared.desktopImageURL(for: s), u.isFileURL, !istDunkel(pfad(u)), Bildtausch.geeignet(pfad(u), heim: NSHomeDirectory()), FileManager.default.isReadableFile(atPath: pfad(u)) else { return nil }
        let o = NSWorkspace.shared.desktopImageOptions(for: s) ?? [:], f = (o[.fillColor] as? NSColor)?.usingColorSpace(.sRGB)
        return Bildtausch.Lage(bild: pfad(u), mass: (o[.imageScaling] as? NSNumber)?.intValue, beschnitten: (o[.allowClipping] as? NSNumber)?.boolValue, farbe: f.map { [Double($0.redComponent), Double($0.greenComponent), Double($0.blueComponent), Double($0.alphaComponent)] })
    }
    private static func pfad(_ u: URL) -> String { u.standardizedFileURL.path(percentEncoded: false) }
    /// Die Nummer eines Bildschirms wechselt beim Umstecken, diese Kennung nicht.
    private static func kennung(_ s: NSScreen) -> String {
        let nr = (s.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0
        guard let u = CGDisplayCreateUUIDFromDisplayID(nr)?.takeRetainedValue() else { return "\(nr)" }
        return CFUUIDCreateString(nil, u) as String
    }
    /// So dunkel wie der Hintergrund selbst. Die Datei bleibt liegen: Auf einem Space, den lange niemand besucht, zeigt macOS sie vielleicht noch.
    private static func male() -> Bool {
        if FileManager.default.fileExists(atPath: pfad(dunkel)) { return true }
        guard let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1600, pixelsHigh: 1000, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0), let g = NSGraphicsContext(bitmapImageRep: r) else { return false }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = g
        NSColor(srgbRed: 0.016, green: 0.016, blue: 0.02, alpha: 1).set()
        NSRect(x: 0, y: 0, width: 1600, height: 1000).fill()
        NSGraphicsContext.restoreGraphicsState()
        guard let d = r.representation(using: .png, properties: [:]) else { return false }
        return (try? d.write(to: dunkel, options: .atomic)) != nil
    }
}

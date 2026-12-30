import AVKit
import IonGeraet
import IonKern
import UIKit

/// Ions Hologramm in einem schwebenden Fenster über anderen Apps. Der einzige Weg, den iOS dafür lässt, ist Bild-in-Bild:
/// Es erscheint, wenn der Nutzer die App verlässt, und nur dann. Aus dem Hintergrund heraus aufgehen kann es nicht.
/// Gezeichnet wird ohne Grafikkern, den iOS einer App im Hintergrund sperrt. Vorgabe ist aus, einschalten muss es der Nutzer.
@MainActor
final class Schwebefenster: NSObject {
    /// Gehört hinter die Seite: Bild-in-Bild geht nur von einem Bild aus, das in der App schon da ist.
    let ansicht = Leinwand()
    private let ion: Ion, wache: Gespraechswache, maler: Bildmaler
    private var pip: AVPictureInPictureController?, takt: Task<Void, Never>?
    private var an: Bool { Merker.ja("schweben", sonst: false) }

    init(_ i: Ion, _ w: Gespraechswache) {
        (ion, wache) = (i, w)
        maler = Bildmaler(ansicht.schicht.sampleBufferRenderer)
        super.init()
        i.huelle.biete("fenster.schweben") { [weak self] a in
            guard let self else { return .nichts }
            if let neu = a["an"].alsJa {
                guard !neu || AVPictureInPictureController.isPictureInPictureSupported() else { throw IonFehler.nichtDa("Schwebende Fenster gibt es auf diesem Gerät nicht.") }
                Merker.setze("schweben", neu)
                self.richte()
            }
            return ["an": .ja(self.an), "moeglich": .ja(AVPictureInPictureController.isPictureInPictureSupported()), "laeuft": .ja(self.pip?.isPictureInPictureActive ?? false)]
        }
        w.beiAenderung.append { [weak self] _ in self?.pip?.invalidatePlaybackState() }
    }

    /// Wenn die App nach vorn kommt: Das Fenster geht zu, denn jetzt ist die App selbst da.
    func kommtNachVorn() {
        if pip?.isPictureInPictureActive == true { pip?.stopPictureInPicture() }
        richte()
    }

    private func richte() {
        guard an, AVPictureInPictureController.isPictureInPictureSupported() else {
            takt?.cancel()
            (takt, pip) = (nil, nil)
            return
        }
        guard pip == nil else { return }
        let p = AVPictureInPictureController(contentSource: .init(sampleBufferDisplayLayer: ansicht.schicht, playbackDelegate: self))
        p.delegate = self
        p.requiresLinearPlayback = true
        p.canStartPictureInPictureAutomaticallyFromInline = true
        pip = p
        takt = Task { [weak self] in
            var zuletzt = Date()
            while !Task.isCancelled {
                guard let self else { return }
                let s = self.wache.stand, zu = self.pip?.isPictureInPictureActive == true, jetzt = Date()
                self.maler.male(jetzt.timeIntervalSince(zuletzt), s, pegel: s.lage == .hoert || s.lage == .spricht ? self.wache.pegel : 0)
                zuletzt = jetzt
                // Solange die App vorn ist, genügt ein frisches Bild für den Übergang. In Ruhe wenige Bilder, das spart Strom.
                try? await Task.sleep(for: .milliseconds(!zu ? 500 : s.imGespraech ? 42 : s.lage == .bereit ? 100 : 400))
            }
        }
    }
}

extension Schwebefenster: AVPictureInPictureSampleBufferPlaybackDelegate, AVPictureInPictureControllerDelegate {
    /// Die Pausetaste des Fensters schaltet das Mikrofon aus und wieder an.
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, setPlaying an: Bool) {
        MainActor.assumeIsolated {
            if (ion.ohr.modus == .stumm) == an { ion.ohr.schalteStumm() }
            c.invalidatePlaybackState()
        }
    }
    nonisolated func pictureInPictureControllerIsPlaybackPaused(_ c: AVPictureInPictureController) -> Bool { MainActor.assumeIsolated { ion.ohr.modus == .stumm } }
    nonisolated func pictureInPictureControllerTimeRangeForPlayback(_ c: AVPictureInPictureController) -> CMTimeRange { CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity) }
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, didTransitionToRenderSize g: CMVideoDimensions) {}
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, skipByInterval i: CMTime, completion fertig: @escaping () -> Void) { fertig() }

    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, failedToStartPictureInPictureWithError e: any Error) { protokoll.info("Schwebefenster nicht möglich: \(e.localizedDescription, privacy: .public)") }
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler f: @escaping (Bool) -> Void) { f(true) }
}

final class Leinwand: UIView {
    override class var layerClass: AnyClass { AVSampleBufferDisplayLayer.self }
    var schicht: AVSampleBufferDisplayLayer { layer as! AVSampleBufferDisplayLayer }
}

/// Malt abseits der Oberfläche: Hologramm, darunter was er tut und der letzte Satz.
private final class Bildmaler: @unchecked Sendable {
    private static let breit = 360, hoch = 450
    private let ziel: AVSampleBufferVideoRenderer, arbeit = DispatchQueue(label: "ion.schweben", qos: .userInteractive)
    private let schloss = NSLock()
    private var malt = false
    // Nur auf `arbeit`:
    private var holo = Hologramm(punkte: 1100), vorrat: CVPixelBufferPool?

    init(_ z: AVSampleBufferVideoRenderer) { ziel = z }

    /// Kommt das vorige Bild nicht nach, fällt dieses aus.
    func male(_ dt: Double, _ s: Gespraechsstand, pegel: Double) {
        guard schloss.withLock({ if malt { return false }; malt = true; return true }) else { return }
        arbeit.async { [self] in
            holo.geh(dt, s.lage, pegel: pegel)
            autoreleasepool { if let b = bild(s) { zeige(b) } }
            schloss.withLock { malt = false }
        }
    }

    private func bild(_ s: Gespraechsstand) -> CVPixelBuffer? {
        if vorrat == nil {
            let a: [CFString: Any] = [kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey: Self.breit, kCVPixelBufferHeightKey: Self.hoch, kCVPixelBufferIOSurfacePropertiesKey: [CFString: Any]()]
            CVPixelBufferPoolCreate(nil, nil, a as CFDictionary, &vorrat)
        }
        var neu: CVPixelBuffer?
        guard let vorrat, CVPixelBufferPoolCreatePixelBuffer(nil, vorrat, &neu) == kCVReturnSuccess, let b = neu, CVPixelBufferLockBaseAddress(b, []) == kCVReturnSuccess else { return nil }
        defer { CVPixelBufferUnlockBaseAddress(b, []) }
        guard let ort = CVPixelBufferGetBaseAddress(b) else { return nil }
        let zeile = CVPixelBufferGetBytesPerRow(b)
        holo.male(UnsafeMutableRawBufferPointer(start: ort, count: zeile * Self.hoch), breit: Self.breit, hoch: Self.hoch, zeile: zeile)
        if let c = CGContext(data: ort, width: Self.breit, height: Self.hoch, bitsPerComponent: 8, bytesPerRow: zeile, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) { beschrifte(c, s) }
        return b
    }
    private func beschrifte(_ c: CGContext, _ s: Gespraechsstand) {
        // UIKit schreibt von oben nach unten.
        c.translateBy(x: 0, y: CGFloat(Self.hoch))
        c.scaleBy(x: 1, y: -1)
        UIGraphicsPushContext(c)
        defer { UIGraphicsPopContext() }
        let art = NSMutableParagraphStyle()
        art.alignment = .center
        art.lineBreakMode = .byTruncatingTail
        let titel: String
        switch s.lage {
        case .bereit: titel = "Bereit für „Hey Ion“"
        case .hoert: titel = "Hört zu"
        case .denkt: titel = "Denkt nach"
        case .spricht: titel = "Spricht"
        case .stumm: titel = "Stumm"
        case .zu: titel = "Hört nicht zu"
        }
        let satz = !s.satz.isEmpty, wie: NSStringDrawingOptions = [.usesLineFragmentOrigin, .truncatesLastVisibleLine]
        NSAttributedString(string: titel, attributes: [.font: UIFont.systemFont(ofSize: satz ? 21 : 25, weight: .semibold), .foregroundColor: UIColor(red: 0.62, green: 0.85, blue: 1, alpha: 1), .paragraphStyle: art])
            .draw(with: CGRect(x: 16, y: satz ? 334 : 362, width: Self.breit - 32, height: 32), options: wie, context: nil)
        if satz {
            art.lineBreakMode = .byWordWrapping
            NSAttributedString(string: s.satz, attributes: [.font: UIFont.systemFont(ofSize: 23), .foregroundColor: UIColor(white: 1, alpha: s.vonIhnen ? 0.66 : 1), .paragraphStyle: art])
                .draw(with: CGRect(x: 16, y: 364, width: Self.breit - 32, height: 58), options: wie, context: nil)
        }
    }

    private func zeige(_ b: CVPixelBuffer) {
        var art: CMVideoFormatDescription?, zeit = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid), probe: CMSampleBuffer?
        CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: b, formatDescriptionOut: &art)
        guard let art, CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: b, formatDescription: art, sampleTiming: &zeit, sampleBufferOut: &probe) == noErr, let probe else { return }
        if let l = CMSampleBufferGetSampleAttachmentsArray(probe, createIfNecessary: true) as? [NSMutableDictionary] { l.first?[kCMSampleAttachmentKey_DisplayImmediately] = true }
        // Nach einem Wechsel zwischen vorn und hinten nimmt die Schicht erst nach dem Leeren wieder Bilder an.
        if ziel.status == .failed || ziel.requiresFlushToResumeDecoding { ziel.flush() }
        ziel.enqueue(probe)
    }
}

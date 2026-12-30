import CoreImage
import ImageIO
import ReplayKit

/// Die Bildschirmübertragung. Der Nutzer startet sie selbst, iOS zeigt solange das rote Zeichen.
/// Aufgezeichnet und gesendet wird nichts: Sie merkt sich nur das jeweils letzte Bild und gibt eines heraus, wenn die App darum bittet, also wenn der Nutzer Ion ruft.
final class Uebertragung: RPBroadcastSampleHandler {
    private let schloss = NSLock(), arbeit = DispatchQueue(label: "ion.bildschirm")
    private var letztes: CMSampleBuffer?
    private var puls: DispatchSourceTimer?
    private lazy var maler = CIContext(options: [.cacheIntermediates: false, .useSoftwareRenderer: true])

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        guard Zuruf.ordner != nil else {
            finishBroadcastWithError(NSError(domain: "ion", code: 1, userInfo: [NSLocalizedDescriptionKey: "Ion ist auf diesem iPhone nicht vollständig eingerichtet. Bitte Ion neu laden."]))
            return
        }
        raeume()
        let t = DispatchSource.makeTimerSource(queue: arbeit)
        t.schedule(deadline: .now(), repeating: 2)
        t.setEventHandler { if let p = Zuruf.puls { try? Data().write(to: p) } }
        t.resume()
        puls = t
        Zuruf.hoere(.bitte) { [weak self] in self?.gibBild() }
        arbeit.async { Zuruf.rufe(.laeuft) }
    }
    override func broadcastPaused() { vergiss() }
    override func broadcastResumed() {}
    override func broadcastFinished() {
        puls?.cancel()
        puls = nil
        vergiss()
        arbeit.sync { raeume() }
        Zuruf.rufe(.zu)
    }

    override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
        // Ton geht Ion nichts an.
        guard sampleBufferType == .video else { return }
        schloss.withLock { letztes = sampleBuffer }
    }

    private func vergiss() { schloss.withLock { letztes = nil } }
    private func raeume() { for u in [Zuruf.bild, Zuruf.puls].compactMap({ $0 }) { try? FileManager.default.removeItem(at: u) } }

    /// Genau ein Bild, verkleinert. Danach bleibt davon hier nichts zurück.
    private func gibBild() {
        arbeit.async { [self] in
            autoreleasepool {
                guard let p = schloss.withLock({ letztes }), let b = CMSampleBufferGetImageBuffer(p), let ziel = Zuruf.bild else { return }
                var bild = CIImage(cvPixelBuffer: b)
                if let o = (CMGetAttachment(p, key: RPVideoSampleOrientationKey as CFString, attachmentModeOut: nil) as? NSNumber)?.uint32Value, let r = CGImagePropertyOrientation(rawValue: o) { bild = bild.oriented(r) }
                let m = min(1, 1568 / max(bild.extent.width, bild.extent.height, 1))
                bild = bild.transformed(by: CGAffineTransform(scaleX: m, y: m))
                let guete = CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String)
                guard let raum = CGColorSpace(name: CGColorSpace.sRGB), let d = maler.jpegRepresentation(of: bild, colorSpace: raum, options: [guete: 0.72]) else { return }
                try? d.write(to: ziel, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                maler.clearCaches()
            }
        }
    }
}

import CoreImage
import CoreMedia
import ImageIO
import ReplayKit

/// Läuft nur, solange der Nutzer die Bildschirmübertragung selbst gestartet hat (iOS zeigt dabei den roten Punkt).
/// Legt etwa jede Sekunde ein verkleinertes Bild ab. Es verlässt das iPhone erst, wenn der Nutzer Jarvis danach fragt.
/// iOS beendet Übertragungen ab rund 50 MB Speicher, daher nur ein Bild zur Zeit und keine Zwischenspeicher.
final class Uebertragung: RPBroadcastSampleHandler {
    private let maler = CIContext(options: [.cacheIntermediates: false])
    private let farben = CGColorSpace(name: CGColorSpace.sRGB)!
    private var letztes = Date.distantPast
    private var uhr: DispatchSourceTimer?

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        Bildablage.leeren()
        Bildablage.lebenszeichen()
        let t = DispatchSource.makeTimerSource(queue: .global(qos: .utility))
        t.schedule(deadline: .now() + 2, repeating: 2)
        t.setEventHandler { Bildablage.lebenszeichen() }
        t.resume()
        uhr = t
    }

    override func broadcastFinished() {
        uhr?.cancel()
        uhr = nil
        Bildablage.leeren()
    }

    override func processSampleBuffer(_ puffer: CMSampleBuffer, with art: RPSampleBufferType) {
        guard art == .video, Date().timeIntervalSince(letztes) >= 1, let pixel = CMSampleBufferGetImageBuffer(puffer) else { return }
        letztes = Date()
        autoreleasepool {
            var bild = CIImage(cvPixelBuffer: pixel)
            if let o = CMGetAttachment(puffer, key: RPVideoSampleOrientationKey as CFString, attachmentModeOut: nil) as? NSNumber,
               let lage = CGImagePropertyOrientation(rawValue: o.uint32Value) {
                bild = bild.oriented(lage)
            }
            let faktor = min(1, 1400 / max(bild.extent.width, bild.extent.height))
            bild = bild.transformed(by: CGAffineTransform(scaleX: faktor, y: faktor))
            let guete = CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String)
            if let jpeg = maler.jpegRepresentation(of: bild, colorSpace: farben, options: [guete: 0.6]) {
                Bildablage.ablegen(jpeg)
            }
        }
    }
}

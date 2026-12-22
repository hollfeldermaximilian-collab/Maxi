import AVFoundation
import UIKit

/// Nativer Strichcode-Scanner für den Barcode-Weg der Web-App (StrivonNative.barcodeScannen).
/// AVFoundation erkennt EAN-13/EAN-8/UPC-E/ITF-14 direkt im Kamerabild und prüft die Prüfziffer selbst; das ist auf
/// gewölbten Verpackungen (Milch, Süßigkeiten) deutlich zuverlässiger als das Lesen einzelner Bilder in der Web-Ansicht.
/// Damit kleine Codes scharf werden, zoomt der Scanner so weit, dass ein 20 mm breiter Code den Rahmen bei der
/// kürzesten Fokusentfernung der Kamera füllt (Apples Empfehlung für Geräte mit großem Mindestabstand).
/// Bilder werden weder gespeichert noch verschickt; zurück geht nur die gelesene Nummer.
final class BarcodeScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    enum Ergebnis {
        case code(String, String)
        case manuell
        case abgebrochen
        case fehler(String, String)
    }

    private let abschluss: (Ergebnis) -> Void
    private var fertig = false
    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "de.strivon.barcode.session")
    private var device: AVCaptureDevice?
    private var vorschau: AVCaptureVideoPreviewLayer?
    private let rahmen = UIView()
    private let abdunkeln = CAShapeLayer()
    private let hinweis = UILabel()
    private let lichtKnopf = UIButton(type: .system)
    private var licht = false
    private var letzter: String?
    private var letzterZeitpunkt = Date.distantPast
    private var gestartet = false

    private static let typen: [AVMetadataObject.ObjectType] = [.ean13, .ean8, .upce, .itf14, .interleaved2of5]

    init(abschluss: @escaping (Ergebnis) -> Void) {
        self.abschluss = abschluss
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
    }

    required init?(coder: NSCoder) { return nil }

    override var prefersStatusBarHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        aufbauen()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !gestartet else { return }
        gestartet = true // erst nach dem Einblenden starten: ein Fehler kann die Ansicht dann sauber schließen
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            kameraStarten()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] erlaubt in
                DispatchQueue.main.async {
                    guard let self = self else { return }
                    if erlaubt {
                        self.kameraStarten()
                    } else {
                        self.beenden(.fehler("Kamera nicht freigegeben.", "kamera_verweigert"))
                    }
                }
            }
        default:
            beenden(.fehler("Kamera nicht freigegeben. Erlaube sie in den iPhone-Einstellungen unter STRIVON.", "kamera_verweigert"))
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        vorschau?.frame = view.bounds
        let pfad = UIBezierPath(rect: view.bounds)
        pfad.append(UIBezierPath(roundedRect: rahmen.frame, cornerRadius: 18).reversing())
        abdunkeln.path = pfad.cgPath
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        lichtSetzen(false)
        let session = self.session
        sessionQueue.async {
            if session.isRunning { session.stopRunning() }
        }
    }

    // MARK: - Oberfläche

    private func aufbauen() {
        abdunkeln.fillColor = UIColor.black.withAlphaComponent(0.55).cgColor
        abdunkeln.fillRule = .evenOdd
        view.layer.addSublayer(abdunkeln)

        rahmen.translatesAutoresizingMaskIntoConstraints = false
        rahmen.layer.borderColor = UIColor.white.cgColor
        rahmen.layer.borderWidth = 3
        rahmen.layer.cornerRadius = 18
        rahmen.isUserInteractionEnabled = false
        rahmen.isAccessibilityElement = false
        view.addSubview(rahmen)

        hinweis.translatesAutoresizingMaskIntoConstraints = false
        hinweis.text = "Strichcode in den Rahmen halten"
        hinweis.textColor = .white
        hinweis.font = .systemFont(ofSize: 17, weight: .semibold)
        hinweis.textAlignment = .center
        hinweis.numberOfLines = 0
        view.addSubview(hinweis)

        let schliessen = UIButton(type: .system)
        schliessen.translatesAutoresizingMaskIntoConstraints = false
        schliessen.setImage(UIImage(systemName: "xmark"), for: .normal)
        schliessen.tintColor = .white
        schliessen.backgroundColor = UIColor.black.withAlphaComponent(0.45)
        schliessen.layer.cornerRadius = 22
        schliessen.accessibilityLabel = "Scanner schließen"
        schliessen.addTarget(self, action: #selector(abbrechen), for: .touchUpInside)
        view.addSubview(schliessen)

        lichtKnopf.translatesAutoresizingMaskIntoConstraints = false
        lichtKnopf.setImage(UIImage(systemName: "flashlight.off.fill"), for: .normal)
        lichtKnopf.tintColor = .white
        lichtKnopf.backgroundColor = UIColor.black.withAlphaComponent(0.45)
        lichtKnopf.layer.cornerRadius = 28
        lichtKnopf.accessibilityLabel = "Licht an"
        lichtKnopf.isHidden = true
        lichtKnopf.addTarget(self, action: #selector(lichtUmschalten), for: .touchUpInside)
        view.addSubview(lichtKnopf)

        var konfig = UIButton.Configuration.filled()
        konfig.title = "Nummer eintippen"
        konfig.image = UIImage(systemName: "keyboard")
        konfig.imagePadding = 8
        konfig.cornerStyle = .capsule
        konfig.baseBackgroundColor = UIColor.white.withAlphaComponent(0.18)
        konfig.baseForegroundColor = .white
        let manuell = UIButton(configuration: konfig)
        manuell.translatesAutoresizingMaskIntoConstraints = false
        manuell.addTarget(self, action: #selector(nummerEintippen), for: .touchUpInside)
        view.addSubview(manuell)

        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            rahmen.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            rahmen.centerYAnchor.constraint(equalTo: view.centerYAnchor, constant: -40),
            rahmen.widthAnchor.constraint(equalTo: view.widthAnchor, multiplier: 0.82),
            rahmen.heightAnchor.constraint(equalTo: rahmen.widthAnchor, multiplier: 0.55),

            hinweis.topAnchor.constraint(equalTo: rahmen.bottomAnchor, constant: 22),
            hinweis.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
            hinweis.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),

            schliessen.topAnchor.constraint(equalTo: g.topAnchor, constant: 12),
            schliessen.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 16),
            schliessen.widthAnchor.constraint(equalToConstant: 44),
            schliessen.heightAnchor.constraint(equalToConstant: 44),

            lichtKnopf.bottomAnchor.constraint(equalTo: g.bottomAnchor, constant: -28),
            lichtKnopf.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 28),
            lichtKnopf.widthAnchor.constraint(equalToConstant: 56),
            lichtKnopf.heightAnchor.constraint(equalToConstant: 56),

            manuell.centerYAnchor.constraint(equalTo: lichtKnopf.centerYAnchor),
            manuell.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -24),
            manuell.heightAnchor.constraint(equalToConstant: 48)
        ])
    }

    // MARK: - Kamera

    private func kameraStarten() {
        guard let kamera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
                ?? AVCaptureDevice.default(for: .video) else {
            beenden(.fehler("Keine Kamera gefunden.", "keine_kamera"))
            return
        }
        device = kamera
        let ebene = AVCaptureVideoPreviewLayer(session: session)
        ebene.videoGravity = .resizeAspectFill
        ebene.frame = view.bounds
        view.layer.insertSublayer(ebene, at: 0)
        vorschau = ebene
        lichtKnopf.isHidden = !kamera.hasTorch

        // Die Sitzung wird außerhalb des Hauptthreads eingerichtet und gestartet (startRunning blockiert).
        let session = self.session
        let typen = BarcodeScannerViewController.typen
        let ausgabe = AVCaptureMetadataOutput()
        ausgabe.setMetadataObjectsDelegate(self, queue: DispatchQueue.main)
        sessionQueue.async { [weak self] in
            let fehler = barcodeSitzungEinrichten(session, kamera: kamera, ausgabe: ausgabe, typen: typen)
            if let fehler = fehler {
                DispatchQueue.main.async { self?.beenden(.fehler(fehler, "kamera_fehler")) }
                return
            }
            barcodeFokusEinrichten(kamera)
            session.startRunning()
        }
    }

    /// GTIN-Prüfziffer (Modulo 10, Gewichte 3/1 von rechts, ohne die letzte Ziffer).
    private static func pruefzifferOk(_ code: String) -> Bool {
        let d = code.compactMap { $0.wholeNumberValue }
        guard d.count == code.count, let letzte = d.last else { return false }
        var summe = 0
        for (i, z) in d.dropLast().reversed().enumerated() { summe += z * (i % 2 == 0 ? 3 : 1) }
        return (10 - summe % 10) % 10 == letzte
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject],
                        from connection: AVCaptureConnection) {
        guard !fertig else { return }
        for objekt in metadataObjects {
            guard let lesbar = objekt as? AVMetadataMachineReadableCodeObject,
                  let wert = lesbar.stringValue else { continue }
            let ziffern = String(wert.filter { $0.isASCII && $0.isNumber })
            guard ziffern.count >= (lesbar.type == .upce ? 7 : 8), ziffern.count <= 14 else { continue }
            // ITF prüft keine Prüfziffer selbst: nur GTIN-Längen mit gültiger Prüfziffer, sonst weiter suchen
            if lesbar.type == .interleaved2of5 || lesbar.type == .itf14 {
                guard [8, 12, 13, 14].contains(ziffern.count), Self.pruefzifferOk(ziffern) else { continue }
            }
            // ITF/Interleaved liest gelegentlich Teilstücke: nur übernehmen, wenn derselbe Wert zweimal kommt
            if lesbar.type == .interleaved2of5 {
                let jetzt = Date()
                if letzter != ziffern || jetzt.timeIntervalSince(letzterZeitpunkt) > 1.5 {
                    letzter = ziffern
                    letzterZeitpunkt = jetzt
                    continue
                }
            }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            rahmen.layer.borderColor = UIColor.systemGreen.cgColor
            hinweis.text = "Erkannt: \(ziffern)"
            beenden(.code(ziffern, lesbar.type.rawValue))
            return
        }
    }

    // MARK: - Aktionen

    @objc private func lichtUmschalten() {
        lichtSetzen(!licht)
    }

    private func lichtSetzen(_ an: Bool) {
        guard let kamera = device, kamera.hasTorch, kamera.isTorchModeSupported(an ? .on : .off) else { return }
        do {
            try kamera.lockForConfiguration()
            kamera.torchMode = an ? .on : .off
            kamera.unlockForConfiguration()
            licht = an
            lichtKnopf.setImage(UIImage(systemName: an ? "flashlight.on.fill" : "flashlight.off.fill"), for: .normal)
            lichtKnopf.accessibilityLabel = an ? "Licht aus" : "Licht an"
        } catch {
            return
        }
    }

    @objc private func abbrechen() {
        beenden(.abgebrochen)
    }

    @objc private func nummerEintippen() {
        beenden(.manuell)
    }

    private func beenden(_ ergebnis: Ergebnis) {
        guard !fertig else { return }
        fertig = true
        let session = self.session
        sessionQueue.async {
            if session.isRunning { session.stopRunning() }
        }
        let melden = abschluss
        if presentingViewController != nil {
            dismiss(animated: true) { melden(ergebnis) }
        } else {
            melden(ergebnis)
        }
    }
}

/// Sitzung einrichten (läuft auf der Sitzungs-Queue). Gibt bei einem Fehler den Text für die Meldung zurück.
private func barcodeSitzungEinrichten(_ session: AVCaptureSession, kamera: AVCaptureDevice, ausgabe: AVCaptureMetadataOutput,
                                      typen: [AVMetadataObject.ObjectType]) -> String? {
    session.beginConfiguration()
    defer { session.commitConfiguration() }
    if session.canSetSessionPreset(.hd1920x1080) {
        session.sessionPreset = .hd1920x1080
    }
    guard let eingang = try? AVCaptureDeviceInput(device: kamera), session.canAddInput(eingang) else {
        return "Kamera konnte nicht gestartet werden."
    }
    session.addInput(eingang)
    guard session.canAddOutput(ausgabe) else {
        return "Barcode-Erkennung ist auf diesem Gerät nicht verfügbar."
    }
    session.addOutput(ausgabe)
    ausgabe.metadataObjectTypes = typen.filter { ausgabe.availableMetadataObjectTypes.contains($0) }
    return nil
}

/// Nahbereich bevorzugen und so weit zoomen, dass ein kleiner Code bei kürzester Fokusentfernung scharf ist.
private func barcodeFokusEinrichten(_ kamera: AVCaptureDevice) {
    do {
        try kamera.lockForConfiguration()
    } catch {
        return
    }
    defer { kamera.unlockForConfiguration() }
    if kamera.isFocusModeSupported(.continuousAutoFocus) {
        kamera.focusMode = .continuousAutoFocus
    }
    if kamera.isAutoFocusRangeRestrictionSupported {
        kamera.autoFocusRangeRestriction = .near
    }
    if kamera.isExposureModeSupported(.continuousAutoExposure) {
        kamera.exposureMode = .continuousAutoExposure
    }
    let mindestFokus = Float(kamera.minimumFocusDistance) // mm, -1 = unbekannt
    guard mindestFokus > 0 else { return }
    let sichtfeld = kamera.activeFormat.videoFieldOfView // Grad, horizontal
    let codeBreite: Float = 20 // mm, kleine Codes auf Süßigkeiten
    let fuellung: Float = 0.82 // Anteil des Rahmens an der Bildbreite
    let halberWinkel = sichtfeld * Float.pi / 360
    let abstand = (codeBreite / fuellung) / tan(halberWinkel)
    guard abstand > 0, abstand < mindestFokus else { return }
    let zoom = CGFloat(mindestFokus / abstand)
    let grenze = min(kamera.activeFormat.videoMaxZoomFactor, 4)
    kamera.videoZoomFactor = max(1, min(zoom, grenze))
}

import UIKit

/// Behälter, dessen Inhalt iOS in Bildschirmfotos und Bildschirmaufnahmen leer lässt: Er nutzt die Zeichenfläche
/// eines sicheren Textfelds (`isSecureTextEntry`). Das ist keine zugesicherte Apple-Schnittstelle, sondern das
/// Verhalten sicherer Eingabefelder. Fehlt die Fläche auf einer iOS-Version, ist `geschuetzt` false und der Inhalt
/// liegt in einer gewöhnlichen Ansicht – die Web-App sagt das dann ehrlich an.
final class SichererBehaelter: UIView {
    let inhalt: UIView
    let geschuetzt: Bool
    private let feld: UITextField // hält das sichere Textfeld am Leben, solange seine Zeichenfläche genutzt wird

    override init(frame: CGRect) {
        let feld = UITextField()
        feld.isSecureTextEntry = true
        feld.isUserInteractionEnabled = false
        if let flaeche = feld.subviews.first(where: { String(describing: type(of: $0)).contains("CanvasView") }) {
            flaeche.subviews.forEach { $0.removeFromSuperview() }
            inhalt = flaeche
            geschuetzt = true
        } else {
            inhalt = UIView()
            geschuetzt = false
        }
        self.feld = feld
        super.init(frame: frame)
        inhalt.isUserInteractionEnabled = false
        inhalt.translatesAutoresizingMaskIntoConstraints = false
        addSubview(inhalt)
        NSLayoutConstraint.activate([
            inhalt.leadingAnchor.constraint(equalTo: leadingAnchor),
            inhalt.trailingAnchor.constraint(equalTo: trailingAnchor),
            inhalt.topAnchor.constraint(equalTo: topAnchor),
            inhalt.bottomAnchor.constraint(equalTo: bottomAnchor)
        ])
    }

    required init?(coder: NSCoder) { nil }
}

/// Vollbild für ein Einmal-Foto aus einem Freunde-Chat: Bild im sicheren Behälter, Countdown, „Melden“.
/// Ein Bildschirmfoto wird erkannt (Ereignis `screenshot`), eine laufende Bildschirmaufnahme blendet das Bild aus
/// (Ereignis `aufnahme`). Verlässt die App den Vordergrund, schließt sich die Ansicht sofort.
/// Nach dem Schließen hält die Ansicht keine Bilddaten mehr.
final class EinmalFotoViewController: UIViewController {
    typealias Abschluss = (_ gemeldet: Bool, _ screenshot: Bool, _ geschuetzt: Bool) -> Void

    private var bild: UIImage?
    private let dauer: Int
    private let absender: String
    private let ereignis: (String, [String: Any]) -> Void
    private var abschluss: Abschluss?

    private let behaelter = SichererBehaelter()
    private let bildView = UIImageView()
    private let aufnahmeHinweis = UILabel()
    private let ringView = UIView()
    private let ringSpur = CAShapeLayer()
    private let ring = CAShapeLayer()
    private let restLabel = UILabel()

    private var timer: Timer?
    private var ende: Date?
    private var rest: TimeInterval
    private var screenshot = false
    private var aufnahmeAktiv = false
    private var beobachter: [NSObjectProtocol] = []

    init(bild: UIImage, dauer: Int, absender: String,
         ereignis: @escaping (String, [String: Any]) -> Void, abschluss: @escaping Abschluss) {
        self.bild = bild
        self.dauer = dauer
        self.absender = absender
        self.ereignis = ereignis
        self.abschluss = abschluss
        self.rest = TimeInterval(dauer)
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
        modalTransitionStyle = .crossDissolve
    }

    required init?(coder: NSCoder) { nil }

    /// false, sobald das Ergebnis gemeldet ist (auch wenn die Ansicht noch ausgeblendet wird).
    var offen: Bool { abschluss != nil }

    override var prefersStatusBarHidden: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        behaelter.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(behaelter)
        bildView.image = bild
        bildView.contentMode = .scaleAspectFit
        bildView.translatesAutoresizingMaskIntoConstraints = false
        bildView.isAccessibilityElement = true
        bildView.accessibilityLabel = absender.isEmpty ? "Einmal-Foto" : "Einmal-Foto von \(absender)"
        bildView.accessibilityHint = "Zum Schließen zweimal tippen."
        bildView.accessibilityTraits = .image
        behaelter.inhalt.addSubview(bildView)

        aufnahmeHinweis.text = "Bildschirmaufnahme läuft – das Foto ist ausgeblendet."
        aufnahmeHinweis.textColor = .white
        aufnahmeHinweis.font = .preferredFont(forTextStyle: .body)
        aufnahmeHinweis.adjustsFontForContentSizeCategory = true
        aufnahmeHinweis.numberOfLines = 0
        aufnahmeHinweis.textAlignment = .center
        aufnahmeHinweis.isHidden = true
        aufnahmeHinweis.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(aufnahmeHinweis)

        let schliessen = UIButton(type: .system)
        schliessen.setImage(UIImage(systemName: "xmark"), for: .normal)
        schliessen.tintColor = .white
        schliessen.accessibilityLabel = "Schließen"
        schliessen.addTarget(self, action: #selector(schliessenGetippt), for: .touchUpInside)
        schliessen.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(schliessen)

        let name = UILabel()
        name.text = absender
        name.textColor = .white
        name.font = .preferredFont(forTextStyle: .headline)
        name.adjustsFontForContentSizeCategory = true
        name.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(name)

        ringView.translatesAutoresizingMaskIntoConstraints = false
        ringView.isHidden = dauer <= 0
        ringView.isAccessibilityElement = true
        ringView.accessibilityTraits = .updatesFrequently
        for (schicht, farbe) in [(ringSpur, UIColor.white.withAlphaComponent(0.25)), (ring, UIColor.white)] {
            schicht.fillColor = UIColor.clear.cgColor
            schicht.strokeColor = farbe.cgColor
            schicht.lineWidth = 3
            schicht.lineCap = .round
            ringView.layer.addSublayer(schicht)
        }
        restLabel.textColor = .white
        restLabel.font = .monospacedDigitSystemFont(ofSize: 13, weight: .semibold)
        restLabel.textAlignment = .center
        restLabel.translatesAutoresizingMaskIntoConstraints = false
        ringView.addSubview(restLabel)
        view.addSubview(ringView)

        let melden = UIButton(type: .system)
        melden.setImage(UIImage(systemName: "flag"), for: .normal)
        melden.setTitle(" Melden", for: .normal)
        melden.tintColor = .white
        melden.titleLabel?.font = .preferredFont(forTextStyle: .subheadline)
        melden.titleLabel?.adjustsFontForContentSizeCategory = true
        melden.accessibilityLabel = "Foto melden"
        melden.addTarget(self, action: #selector(meldenGetippt), for: .touchUpInside)
        melden.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(melden)

        let hinweis = UILabel()
        hinweis.text = "Tippen zum Schließen"
        hinweis.textColor = UIColor.white.withAlphaComponent(0.7)
        hinweis.font = .preferredFont(forTextStyle: .footnote)
        hinweis.adjustsFontForContentSizeCategory = true
        hinweis.isAccessibilityElement = false
        hinweis.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(hinweis)

        let sicher = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            behaelter.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            behaelter.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            behaelter.topAnchor.constraint(equalTo: view.topAnchor),
            behaelter.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            bildView.leadingAnchor.constraint(equalTo: behaelter.inhalt.leadingAnchor),
            bildView.trailingAnchor.constraint(equalTo: behaelter.inhalt.trailingAnchor),
            bildView.topAnchor.constraint(equalTo: behaelter.inhalt.topAnchor),
            bildView.bottomAnchor.constraint(equalTo: behaelter.inhalt.bottomAnchor),

            aufnahmeHinweis.leadingAnchor.constraint(equalTo: sicher.leadingAnchor, constant: 32),
            aufnahmeHinweis.trailingAnchor.constraint(equalTo: sicher.trailingAnchor, constant: -32),
            aufnahmeHinweis.centerYAnchor.constraint(equalTo: view.centerYAnchor),

            schliessen.leadingAnchor.constraint(equalTo: sicher.leadingAnchor, constant: 8),
            schliessen.topAnchor.constraint(equalTo: sicher.topAnchor, constant: 8),
            schliessen.widthAnchor.constraint(equalToConstant: 44),
            schliessen.heightAnchor.constraint(equalToConstant: 44),
            name.leadingAnchor.constraint(equalTo: schliessen.trailingAnchor, constant: 4),
            name.centerYAnchor.constraint(equalTo: schliessen.centerYAnchor),
            name.trailingAnchor.constraint(lessThanOrEqualTo: ringView.leadingAnchor, constant: -8),
            ringView.trailingAnchor.constraint(equalTo: sicher.trailingAnchor, constant: -16),
            ringView.centerYAnchor.constraint(equalTo: schliessen.centerYAnchor),
            ringView.widthAnchor.constraint(equalToConstant: 34),
            ringView.heightAnchor.constraint(equalToConstant: 34),
            restLabel.centerXAnchor.constraint(equalTo: ringView.centerXAnchor),
            restLabel.centerYAnchor.constraint(equalTo: ringView.centerYAnchor),

            melden.leadingAnchor.constraint(equalTo: sicher.leadingAnchor, constant: 16),
            melden.bottomAnchor.constraint(equalTo: sicher.bottomAnchor, constant: -12),
            melden.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
            hinweis.trailingAnchor.constraint(equalTo: sicher.trailingAnchor, constant: -16),
            hinweis.centerYAnchor.constraint(equalTo: melden.centerYAnchor)
        ])

        view.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(schliessenGetippt)))
        zeichneRest()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let pfad = UIBezierPath(arcCenter: CGPoint(x: ringView.bounds.midX, y: ringView.bounds.midY),
                                radius: max(ringView.bounds.width / 2 - 2, 1), startAngle: -.pi / 2,
                                endAngle: 1.5 * .pi, clockwise: true).cgPath
        ringSpur.path = pfad
        ring.path = pfad
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard abschluss != nil, beobachter.isEmpty else { return }
        let zentrale = NotificationCenter.default
        beobachter.append(zentrale.addObserver(forName: UIApplication.userDidTakeScreenshotNotification,
                                               object: nil, queue: .main) { [weak self] _ in
            self?.screenshot = true
            self?.ereignis("screenshot", [:])
        })
        beobachter.append(zentrale.addObserver(forName: UIScreen.capturedDidChangeNotification,
                                               object: nil, queue: .main) { [weak self] _ in
            self?.pruefeAufnahme()
        })
        beobachter.append(zentrale.addObserver(forName: UIApplication.willResignActiveNotification,
                                               object: nil, queue: .main) { [weak self] _ in
            self?.bildView.isHidden = true
            self?.schliessen(gemeldet: false)
        })
        pruefeAufnahme()
        starteCountdown()
    }

    override func accessibilityPerformEscape() -> Bool {
        schliessen(gemeldet: false)
        return true
    }

    // MARK: - Countdown

    private func starteCountdown() {
        guard dauer > 0, timer == nil, abschluss != nil else { return }
        ende = Date().addingTimeInterval(rest)
        let t = Timer(timeInterval: 0.05, repeats: true) { [weak self] _ in self?.tick() }
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    private func pausiereCountdown() {
        guard let ende = ende else { return }
        rest = max(ende.timeIntervalSinceNow, 0)
        timer?.invalidate()
        timer = nil
        self.ende = nil
    }

    private func tick() {
        guard let ende = ende else { return }
        rest = max(ende.timeIntervalSinceNow, 0)
        zeichneRest()
        if rest <= 0 { schliessen(gemeldet: false) }
    }

    private func zeichneRest() {
        guard dauer > 0 else { return }
        let sekunden = Int(ceil(rest))
        restLabel.text = "\(sekunden)"
        ringView.accessibilityLabel = "Noch \(sekunden) Sekunden"
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        ring.strokeEnd = CGFloat(rest / TimeInterval(dauer))
        CATransaction.commit()
    }

    // MARK: - Aufnahme, Melden, Schließen

    private func pruefeAufnahme() {
        let aktiv = view.window?.windowScene?.screen.isCaptured ?? false
        bildView.isHidden = aktiv
        aufnahmeHinweis.isHidden = !aktiv
        if aktiv != aufnahmeAktiv {
            aufnahmeAktiv = aktiv
            ereignis("aufnahme", ["aktiv": aktiv])
        }
    }

    @objc private func schliessenGetippt() {
        schliessen(gemeldet: false)
    }

    @objc private func meldenGetippt() {
        pausiereCountdown()
        let frage = UIAlertController(title: "Foto melden?",
                                      message: "Das Foto geht zur Prüfung an das STRIVON-Team. Danach kannst du die Person auch blockieren.",
                                      preferredStyle: .alert)
        frage.addAction(UIAlertAction(title: "Abbrechen", style: .cancel) { [weak self] _ in self?.starteCountdown() })
        frage.addAction(UIAlertAction(title: "Melden", style: .destructive) { [weak self] _ in
            self?.schliessen(gemeldet: true)
        })
        present(frage, animated: true)
    }

    /// Meldet das Ergebnis sofort (die Web-App wartet nicht auf die Animation) und schließt dann die Ansicht samt
    /// einer evtl. offenen Rückfrage.
    private func schliessen(gemeldet: Bool) {
        guard let fertig = abschluss else { return }
        abschluss = nil
        timer?.invalidate()
        timer = nil
        beobachter.forEach { NotificationCenter.default.removeObserver($0) }
        beobachter.removeAll()
        bildView.image = nil
        bild = nil
        fertig(gemeldet, screenshot, behaelter.geschuetzt)
        let weg = { [weak self] in self?.presentingViewController?.dismiss(animated: true) }
        if let koordinator = presentedViewController?.transitionCoordinator {
            _ = koordinator.animate(alongsideTransition: nil) { _ in weg() }
        } else {
            weg()
        }
    }
}

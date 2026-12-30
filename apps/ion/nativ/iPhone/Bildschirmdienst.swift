import AppIntents
import ImageIO
import IonGeraet
import IonKern
import ReplayKit
import UIKit
import UniformTypeIdentifiers

/// Sieht auf Ruf auf den Bildschirm des iPhones. iOS erlaubt das keiner App von selbst; zwei Wege gibt es, und beide beginnt der Nutzer:
/// die Bildschirmübertragung (einmal antippen, dann gilt sie, bis sie beendet wird) und ein Bildschirmfoto, das ein Kurzbefehl übergibt.
@MainActor
final class Bildschirmdienst {
    var beiWechsel: () -> Void = {}

    init(_ h: Huelle) {
        // Ohne den gemeinsamen Ordner käme nie ein Bild an. Dann bietet Ion es gar nicht erst an; der Weg über den Kurzbefehl bleibt.
        guard Zuruf.ordner != nil else { return }
        h.biete("bildschirm.stand") { _ in ["laeuft": .ja(Zuruf.laeuft)] }
        h.biete("bildschirm.sehen") { _ in
            guard Zuruf.laeuft, let ort = Zuruf.bild else {
                throw IonFehler.nichtErlaubt("Ihren Bildschirm sehe ich erst, wenn Sie ihn mit mir teilen. Öffnen Sie mich, sagen Sie „Teile den Bildschirm“ und tippen Sie auf „Übertragung starten“. Danach sehe ich nur hin, wenn Sie mich darum bitten.")
            }
            try? FileManager.default.removeItem(at: ort)
            Zuruf.rufe(.bitte)
            for _ in 0..<50 {
                try await Task.sleep(for: .milliseconds(100))
                guard let d = try? Data(contentsOf: ort) else { continue }
                try? FileManager.default.removeItem(at: ort)
                return ["programm": "", "titel": "", "bild": .text("data:image/jpeg;base64," + d.base64EncodedString())]
            }
            throw IonFehler.nichtDa("Von der Übertragung kam kein Bild. Bitte beenden Sie sie und starten Sie sie neu.")
        }
        h.biete("bildschirm.teilen") { _ in
            if Zuruf.laeuft { return ["laeuft": true] }
            guard UIApplication.shared.applicationState == .active, let w = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow?.rootViewController }).first else { throw IonFehler.nichtErlaubt("Zum Teilen müssen Sie mich einmal öffnen.") }
            await Teilblatt.zeige(auf: w)
            return ["laeuft": .ja(Zuruf.laeuft)]
        }
        for r in [Zuruf.Ruf.laeuft, .zu] {
            Zuruf.hoere(r) { [weak self] in
                Task { @MainActor [weak self] in
                    h.melde("bildschirm.stand", ["laeuft": .ja(r == .laeuft)])
                    self?.beiWechsel()
                }
            }
        }
    }

    /// Ein Bildschirmfoto aus einem Kurzbefehl, klein genug für die Reise zum Verstand.
    static func klein(_ d: Data) -> Data? {
        let wie: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1568]
        guard let q = CGImageSourceCreateWithData(d as CFData, nil), let b = CGImageSourceCreateThumbnailAtIndex(q, 0, wie as CFDictionary) else { return nil }
        return UIImage(cgImage: b).jpegData(compressionQuality: 0.74)
    }
}

/// Erklärt in zwei Sätzen, was geschieht. Den Knopf darin stellt iOS, drücken muss ihn der Nutzer.
@MainActor
private final class Teilblatt: UIViewController {
    private var fertig: CheckedContinuation<Void, Never>?

    static func zeige(auf w: UIViewController) async {
        await withCheckedContinuation { c in
            let b = Teilblatt()
            b.fertig = c
            b.modalPresentationStyle = .pageSheet
            b.sheetPresentationController?.detents = [.medium()]
            b.sheetPresentationController?.prefersGrabberVisible = true
            w.present(b, animated: true)
        }
    }
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Grund")
        overrideUserInterfaceStyle = .dark
        let titel = UILabel(), text = UILabel(), wahl = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 84, height: 84)), zu = UIButton(configuration: .plain())
        titel.text = "Bildschirm mit Ion teilen"
        titel.font = .systemFont(ofSize: 24, weight: .semibold)
        text.text = "Tippen Sie auf das Zeichen und dann auf „Übertragung starten“. Ion sieht nur hin, wenn Sie ihn darum bitten, und bekommt dann ein einziges Bild. Aufgezeichnet wird nichts. Beenden: oben auf das rote Zeichen tippen."
        text.font = .preferredFont(forTextStyle: .body)
        text.textColor = .secondaryLabel
        for l in [titel, text] { l.numberOfLines = 0; l.textAlignment = .center }
        wahl.preferredExtension = (Bundle.main.bundleIdentifier ?? "") + ".bildschirm"
        wahl.showsMicrophoneButton = false
        wahl.backgroundColor = UIColor(red: 0.16, green: 0.42, blue: 0.93, alpha: 1)
        wahl.layer.cornerRadius = 42
        wahl.clipsToBounds = true
        zu.setTitle("Fertig", for: .normal)
        zu.addAction(UIAction { [weak self] _ in self?.dismiss(animated: true) }, for: .touchUpInside)
        let s = UIStackView(arrangedSubviews: [titel, text, wahl, zu])
        s.axis = .vertical
        s.alignment = .center
        s.spacing = 20
        s.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(s)
        NSLayoutConstraint.activate([
            s.centerYAnchor.constraint(equalTo: view.centerYAnchor), s.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 28), s.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -28),
            wahl.widthAnchor.constraint(equalToConstant: 84), wahl.heightAnchor.constraint(equalToConstant: 84)])
    }
    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        fertig?.resume()
        fertig = nil
    }
}

/// Für einen Kurzbefehl mit zwei Schritten: „Bildschirmfoto aufnehmen“, dann diese Aktion. Ausgelöst zum Beispiel mit der Aktionstaste oder durch Tippen auf die Rückseite.
/// Ion antwortet mit der Stimme, die offene App bleibt vorn.
struct BildschirmAnIon: AudioPlaybackIntent {
    static let title: LocalizedStringResource = "Bildschirmfoto an Ion"
    static let description = IntentDescription("Zeigt Ion ein Bild, etwa ein Bildschirmfoto, und lässt ihn dazu antworten. Das Bild wird nicht gespeichert, geht mit der Frage aber an das Sprachmodell.")
    static let supportedModes: IntentModes = .background

    @Parameter(title: "Bild", supportedContentTypes: [.image], requestValueDialog: "Welches Bild soll Ion ansehen?", inputConnectionBehavior: .connectToPreviousIntentResult) var bild: IntentFile
    @Parameter(title: "Frage") var frage: String?

    static var parameterSummary: some ParameterSummary { Summary("Zeige Ion \(\.$bild)") { \.$frage } }

    @MainActor func perform() async throws -> some IntentResult {
        guard let d = Bildschirmdienst.klein(bild.data) else { throw Unlesbar.bild }
        await Leitung.eine.zeige(d, frage ?? "")
        return .result()
    }
}

private enum Unlesbar: Error, CustomLocalizedStringResourceConvertible {
    case bild
    var localizedStringResource: LocalizedStringResource { "Dieses Bild ließ sich nicht lesen." }
}

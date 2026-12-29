import AVFAudio
import BackgroundTasks
import IonGeraet
import IonKern
import UIKit

/// Setzt die iPhone-App zusammen. Es gibt sie genau einmal, auch wenn Siri die App im Hintergrund ohne Fenster startet.
@MainActor
final class Leitung {
    static let eine = Leitung()

    let ion: Ion, seite: Seite
    let kurzbefehl: Kurzbefehldienst
    private let dienste: [AnyObject]
    private(set) var vorn = false

    private init() {
        let ion = Ion(art: "iphone"), h = ion.huelle
        self.ion = ion
        kurzbefehl = Kurzbefehldienst(h)
        dienste = [Oeffner(h), Rufdienst(h, kurzbefehl), Postdienst(h), Gesundheit(h, ion.freigaben), Haus(h, ion.freigaben)]
        #if DEBUG
        // Für Bilder aus dem Simulator: die Einrichtung überspringen.
        seite = ion.oeffneSeite(zusatz: CommandLine.arguments.contains("--eingerichtet") ? "localStorage.setItem('ion.eingerichtet','1');" : "")
        #else
        seite = ion.oeffneSeite()
        #endif
        seite.oeffne = { UIApplication.shared.open($0) }
        ion.mitteiler.sichtbar = { [weak self] in self?.vorn ?? false }
        ion.tag.beiErledigt = { _ in Task { @MainActor in await Tagesbericht.planeMorgen(ion) } }
    }

    func kommtNachVorn() {
        guard !vorn else { return }
        vorn = true
        ion.ohr.imHintergrund = false
        ion.starte()
        ion.tag.angegangen()
        kurzbefehl.wiederDa()
    }
    /// Im Hintergrund läuft nur ein Gespräch weiter, das schon begonnen hat. Danach lässt iOS die App schlafen.
    func gehtInDenHintergrund() {
        vorn = false
        ion.ablage.ablage.sichere()
        ion.ohr.imHintergrund = true
        ion.verbund.ruhe()
        Auffrischen.plane()
        let halt = UIApplication.shared.beginBackgroundTask()
        Task { await Tagesbericht.planeMorgen(ion); UIApplication.shared.endBackgroundTask(halt) }
    }

    /// Als hätte der Nutzer „Hey Ion, …“ gesagt.
    func sage(_ satz: String) { ion.huelle.melde("ohr.ruf", satz.isEmpty ? [:] : ["rest": .text(satz)]) }
}

@main
final class IonApp: UIResponder, UIApplicationDelegate {
    func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        Auffrischen.melde()
        _ = Leitung.eine
        return true
    }
    func application(_ a: UIApplication, configurationForConnecting s: UISceneSession, options o: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let k = UISceneConfiguration(name: nil, sessionRole: s.role)
        k.delegateClass = Szene.self
        return k
    }
    func applicationWillTerminate(_ a: UIApplication) { Leitung.eine.ion.beende() }
}

final class Szene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ s: UIScene, willConnectTo t: UISceneSession, options o: UIScene.ConnectionOptions) {
        guard let s = s as? UIWindowScene else { return }
        let f = UIWindow(windowScene: s)
        f.backgroundColor = UIColor(named: "Grund")
        f.rootViewController = Buehne(Leitung.eine.seite)
        f.makeKeyAndVisible()
        window = f
        nimm(o.urlContexts)
    }
    func sceneDidBecomeActive(_ s: UIScene) { Leitung.eine.kommtNachVorn() }
    func sceneDidEnterBackground(_ s: UIScene) { Leitung.eine.gehtInDenHintergrund() }
    func scene(_ s: UIScene, openURLContexts u: Set<UIOpenURLContext>) { nimm(u) }

    /// Von außen kommt nur die Rückkehr aus einem Kurzbefehl an. Aufträge nimmt Ion über Adressen nicht entgegen, sonst könnte jede Webseite welche erteilen.
    private func nimm(_ u: Set<UIOpenURLContext>) {
        for e in u { if let r = Adressen.rueckkehr(e.url) { Leitung.eine.kurzbefehl.kamZurueck(r) } }
    }
}

/// Die Seite füllt den ganzen Schirm; Ränder und Tastatur berücksichtigt sie selbst.
final class Buehne: UIViewController {
    private let seite: Seite
    private var farbe: NSKeyValueObservation?
    private var hell = false

    init(_ s: Seite) { seite = s; super.init(nibName: nil, bundle: nil) }
    required init?(coder: NSCoder) { nil }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Grund")
        seite.ansicht.frame = view.bounds
        seite.ansicht.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(seite.ansicht)
        farbe = seite.ansicht.observe(\.themeColor, options: [.initial, .new]) { [weak self] a, _ in MainActor.assumeIsolated { self?.passeAn(a.themeColor) } }
    }
    private func passeAn(_ f: UIColor?) {
        var (r, g, b) = (CGFloat(0), CGFloat(0), CGFloat(0))
        guard let f, f.getRed(&r, green: &g, blue: &b, alpha: nil) else { return }
        hell = 0.3 * r + 0.59 * g + 0.11 * b > 0.5
        setNeedsStatusBarAppearanceUpdate()
    }
    override var preferredStatusBarStyle: UIStatusBarStyle { hell ? .darkContent : .lightContent }
}

/// Lässt sich von iOS ab und zu wecken, um Mitteilungen auf den neuesten Stand zu bringen. Wann das geschieht, entscheidet allein iOS.
/// Fristen und Wecker hängen davon nicht ab: Die sind schon vorausgeplant.
@MainActor
enum Auffrischen {
    private static var kennung: String { (Bundle.main.bundleIdentifier ?? "app.ion.iphone") + ".auffrischen" }

    static func melde() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: kennung, using: .main) { t in
            MainActor.assumeIsolated {
                let a = Task { @MainActor in
                    let ion = Leitung.eine.ion
                    await ion.mitteiler.planeAus(ion.ablage.ablage)
                    await Tagesbericht.planeMorgen(ion)
                    t.setTaskCompleted(success: !Task.isCancelled)
                }
                t.expirationHandler = { a.cancel() }
                plane()
            }
        }
    }
    static func plane() {
        let r = BGAppRefreshTaskRequest(identifier: kennung)
        r.earliestBeginDate = Date().addingTimeInterval(3 * 3600)
        do { try BGTaskScheduler.shared.submit(r) } catch { protokoll.info("Auffrischen nicht geplant") }
    }
}

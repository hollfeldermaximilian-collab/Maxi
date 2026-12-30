import AVFAudio
import BackgroundTasks
import IonGeraet
import IonKern
import UIKit
import UserNotifications

/// Anrufen, Nachrichten und Kurzbefehle erlaubt iOS nur einer App, die zu sehen ist. Kam der Befehl aus dem Hintergrund,
/// bittet Ion mit einer Mitteilung ums Antippen und macht danach weiter. Ohne Antippen geschieht nichts.
@MainActor
enum Vorn {
    static func hole(_ satz: String) async throws {
        let app = UIApplication.shared, m = Leitung.eine.ion.mitteiler, k = "vorn-noetig"
        guard app.applicationState != .active else { return }
        try? await m.plane(k, "Ion", satz, nil)
        defer { m.loesche([k]) }
        for _ in 0..<180 {
            try? await Task.sleep(for: .milliseconds(250))
            if app.applicationState == .active { return }
        }
        throw IonFehler.nichtErlaubt("Dafür muss Ion geöffnet sein. Tippen Sie auf die Mitteilung, dann mache ich weiter.")
    }
}

/// Setzt die iPhone-App zusammen. Es gibt sie genau einmal, auch wenn Siri die App im Hintergrund ohne Fenster startet.
@MainActor
final class Leitung {
    static let eine = Leitung()

    let ion: Ion, seite: Seite
    let kurzbefehl: Kurzbefehldienst
    let schweben: Schwebefenster
    private let aktivitaet: Aktivitaetsdienst
    private let dienste: [AnyObject]
    private(set) var vorn = false
    private var ruhig: Task<Void, Never>?
    private static let zu = "ohr-zu"

    private init() {
        let ion = Ion(art: "iphone"), h = ion.huelle
        self.ion = ion
        kurzbefehl = Kurzbefehldienst(h)
        let wache = Gespraechswache(h), aktivitaet = Aktivitaetsdienst(ion, wache), schirm = Bildschirmdienst(h)
        schweben = Schwebefenster(ion, wache)
        self.aktivitaet = aktivitaet
        schirm.beiWechsel = { [weak aktivitaet] in aktivitaet?.zeige(ruf: false) }
        dienste = [Oeffner(h), Rufdienst(h, kurzbefehl), Postdienst(h), Gesundheit(h, ion.freigaben), Haus(h, ion.freigaben), wache, schirm]
        #if DEBUG
        // Für Bilder aus dem Simulator: die Einrichtung überspringen.
        seite = ion.oeffneSeite(zusatz: CommandLine.arguments.contains("--eingerichtet") ? "localStorage.setItem('ion.eingerichtet','1');" : "")
        #else
        seite = ion.oeffneSeite()
        #endif
        seite.oeffne = { UIApplication.shared.open($0) }
        ion.mitteiler.sichtbar = { [weak self] in self?.vorn ?? false }
        ion.ohr.beiTaub = { [weak self] g in self?.taub(g) }
        h.hoere { [weak self] name, _ in if name == "ohr.ruf" { self?.gerufen() } }
        ion.tag.beiErledigt = { _ in Task { @MainActor in await Tagesbericht.planeMorgen(ion) } }
    }

    func kommtNachVorn() {
        guard !vorn else { return }
        vorn = true
        ruhig?.cancel()
        seite.imHintergrund = false
        ion.ohr.imHintergrund = false
        // Auch die Mitteilung vom Beenden, von der ein neuer Start nichts weiß.
        ion.mitteiler.loesche([Self.zu])
        ion.starte()
        ion.tag.angegangen()
        kurzbefehl.wiederDa()
        schweben.kommtNachVorn()
        aktivitaet.beginne()
    }
    /// Solange das Mikrofon offen ist, lässt iOS die App im Hintergrund laufen, und „Hey Ion“ wirkt auch bei gesperrtem iPhone.
    /// Ist das abgeschaltet oder Ion stumm, läuft nur ein begonnenes Gespräch zu Ende; danach schläft die App.
    func gehtInDenHintergrund() {
        vorn = false
        ion.ablage.ablage.sichere()
        seite.imHintergrund = true
        ion.ohr.imHintergrund = true
        ion.verbund.ruhe()
        Auffrischen.plane()
        let halt = UIApplication.shared.beginBackgroundTask()
        Task { await Tagesbericht.planeMorgen(ion); UIApplication.shared.endBackgroundTask(halt) }
    }

    /// Im Hintergrund gerufen: Für die Dauer des Gesprächs darf der Mac wieder mitdenken.
    private func gerufen() {
        guard !vorn else { return }
        ion.verbund.starte()
        ruhig?.cancel()
        ruhig = Task { [weak self] in
            try? await Task.sleep(for: .seconds(180))
            if let self, !Task.isCancelled, !self.vorn { self.ion.verbund.ruhe() }
        }
    }

    /// Ein Telefonat oder eine andere App hat das Mikrofon genommen. Danach geht es meist von selbst weiter; wenn nicht, sagt Ion leise Bescheid.
    private func taub(_ grund: String?) {
        ion.mitteiler.loesche([Self.zu])
        guard let grund else { return }
        Task {
            try? await ion.mitteiler.plane(Self.zu, "Ich höre gerade nicht zu", "Einmal öffnen, dann wirkt „Hey Ion“ wieder.", grund == "unterbrochen" ? Date().addingTimeInterval(300) : nil, leise: true)
            if ion.ohr.taub == nil { ion.mitteiler.loesche([Self.zu]) }
        }
    }

    /// Die App wird weggewischt. Von selbst darf sie nicht wiederkommen, also wenigstens nicht wortlos verschwinden.
    func beende() {
        if !vorn, ion.ohr.immer, ion.ohr.erlaubt, ion.ohr.modus != .stumm {
            let i = UNMutableNotificationContent(), s = DispatchSemaphore(value: 0)
            i.title = "Ion ist zu"
            i.body = "Einmal öffnen, dann wirkt „Hey Ion“ wieder."
            i.interruptionLevel = .passive
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: Self.zu, content: i, trigger: nil)) { _ in s.signal() }
            _ = s.wait(timeout: .now() + 1)
        }
        Aktivitaetsdienst.raeumeWeg()
        ion.beende()
    }

    /// Ein Bild aus einem Kurzbefehl, meist ein Bildschirmfoto. Die offene App bleibt vorn, Ion antwortet mit der Stimme.
    /// Wartet, bis die Antwort gesprochen ist, denn so lange lässt iOS die Aktion laufen.
    func zeige(_ bild: Data, _ frage: String) async {
        if !vorn { seite.imHintergrund = true; gerufen() }
        var beginnt = false, fertig = false
        let nummer = ion.huelle.hoere { n, _ in if n == "stimme.beginnt" { beginnt = true } else if n == "stimme.ende", beginnt { fertig = true } }
        defer { ion.huelle.hoereNicht(nummer) }
        ion.huelle.melde("bildschirm.foto", ["bild": .text("data:image/jpeg;base64," + bild.base64EncodedString()), "frage": .text(frage)])
        for i in 0..<1200 where !fertig {
            if i == 450, !beginnt { try? await ion.mitteiler.plane("bild", "Ion", "Auf das Bild kam ich im Hintergrund nicht zu einer Antwort. Öffnen Sie mich bitte und zeigen Sie es mir noch einmal.", nil); return }
            try? await Task.sleep(for: .milliseconds(100))
        }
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
    func applicationWillTerminate(_ a: UIApplication) { Leitung.eine.beende() }
}

final class Szene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ s: UIScene, willConnectTo t: UISceneSession, options o: UIScene.ConnectionOptions) {
        guard let s = s as? UIWindowScene else { return }
        let f = UIWindow(windowScene: s)
        f.backgroundColor = UIColor(named: "Grund")
        f.rootViewController = Buehne(Leitung.eine.seite, dahinter: Leitung.eine.schweben.ansicht)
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
    private let seite: Seite, dahinter: UIView
    private var farbe: NSKeyValueObservation?
    private var hell = false

    init(_ s: Seite, dahinter d: UIView) { (seite, dahinter) = (s, d); super.init(nibName: nil, bundle: nil) }
    required init?(coder: NSCoder) { nil }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Grund")
        dahinter.frame = CGRect(x: 0, y: 0, width: 180, height: 225)
        dahinter.center = CGPoint(x: view.bounds.midX, y: view.bounds.midY)
        dahinter.autoresizingMask = [.flexibleTopMargin, .flexibleBottomMargin, .flexibleLeftMargin, .flexibleRightMargin]
        dahinter.isUserInteractionEnabled = false
        view.addSubview(dahinter)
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

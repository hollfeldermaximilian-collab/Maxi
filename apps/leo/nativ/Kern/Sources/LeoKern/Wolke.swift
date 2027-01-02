import Foundation

/// Das gemeinsame Gedächtnis: Jedes Gerät legt seine Listen verschlüsselt in EINE eigene Datei in einem Ordner, den beide haben (iCloud Drive, OneDrive …), und liest die der anderen.
/// Weil jedes Gerät nur seine eigene Datei schreibt, kommen sich zwei nie ins Gehege. Was zählt, entscheidet `Ablage.mische` je Eintrag.
/// Aufbau der Datei: {v:1, n, c}, alles Weitere liegt im Verschlüsselten. Dasselbe auf dem PC in `Wolke.cs`.
public final class Wolke: @unchecked Sendable {
    public struct Andere: Equatable, Sendable {
        public let name: String, stand: Double
    }
    public struct Lauf: Equatable, Sendable {
        /// Neue Einträge von drüben; auf beiden Seiten geänderte; noch nicht geladene Dateien; Dateien, die dieses Kennwort nicht öffnet.
        public var neu = 0, doppelt = 0, wartet = 0, fremd = 0, geschrieben = false, andere: [Andere] = []
    }
    /// Was zwischen zwei Starts behalten wird: Abdruck und Zeit der zuletzt geschriebenen Datei.
    public struct Merkzettel: Equatable, Sendable {
        public var abdruck: String, zeit: Double
        public init(abdruck: String = "", zeit: Double = 0) { self.abdruck = abdruck; self.zeit = zeit }
    }
    public typealias Schloss = @Sendable (_ daten: Data, _ dateiname: String) -> Data?

    public static let ordnername = "L.E.O. Gedächtnis"
    public static let hoechstens = 64 << 20
    public let ordner: URL, eigene: String
    private let geraet: String, ablage: Ablage, zu: Schloss, auf: Schloss, geladen: @Sendable (URL) -> Bool, jetzt: @Sendable () -> Double
    private let sperre = NSLock()
    private var gesehen: [String: (stempel: String, andere: Andere?)] = [:]
    public private(set) var zettel: Merkzettel

    /// - Parameters:
    ///   - zu: verschlüsselt, gebunden an den Dateinamen
    ///   - auf: öffnet, oder nichts bei falschem Kennwort und veränderter Datei
    ///   - geladen: Cloud-Dienste zeigen Dateien, die noch nicht auf dem Gerät liegen. Hier wird das Laden angestoßen.
    public init(ordner: URL, kennung: String, geraet: String, ablage: Ablage, zettel: Merkzettel = .init(), zu: @escaping Schloss, auf: @escaping Schloss, geladen: @escaping @Sendable (URL) -> Bool = { _ in true }, jetzt: @escaping @Sendable () -> Double = { Zeit.ms() }) {
        (self.ordner, self.geraet, self.ablage, self.zettel, self.zu, self.auf, self.geladen, self.jetzt) = (ordner, geraet, ablage, zettel, zu, auf, geladen, jetzt)
        eigene = "gedaechtnis-\(kennung).leo"
    }

    public static func istDatei(_ name: String) -> Bool { name.range(of: #"\Agedaechtnis-[a-z0-9]{6,16}\.leo\z"#, options: .regularExpression) != nil }
    /// Der gewählte Ordner selbst, wenn er schon der richtige ist, sonst einer darin.
    public static func platz(_ gewaehlt: URL) -> URL { gewaehlt.lastPathComponent.precomposedStringWithCanonicalMapping == ordnername ? gewaehlt : gewaehlt.appendingPathComponent(ordnername, isDirectory: true) }
    /// Die Dateien der anderen Geräte.
    public static func andere(in ordner: URL, ausser eigene: String) -> [URL] {
        ((try? FileManager.default.contentsOfDirectory(at: ordner, includingPropertiesForKeys: nil)) ?? []).filter { istDatei($0.lastPathComponent) && $0.lastPathComponent != eigene }.sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    /// Einmal hin und her. Läuft abseits vom Hauptfaden.
    public func gleiche() throws -> Lauf {
        sperre.lock()
        defer { sperre.unlock() }
        var da: ObjCBool = false
        guard FileManager.default.fileExists(atPath: ordner.path, isDirectory: &da), da.boolValue else { throw LeoFehler.nichtDa("Der Cloud-Ordner ist gerade nicht erreichbar.") }
        var l = Lauf()
        for u in Wolke.andere(in: ordner, ausser: eigene) {
            let name = u.lastPathComponent
            guard geladen(u) else { l.wartet += 1; continue }
            guard let a = try? FileManager.default.attributesOfItem(atPath: u.path), a[.type] as? FileAttributeType == .typeRegular, let groesse = (a[.size] as? NSNumber)?.intValue, groesse <= Wolke.hoechstens else { continue }
            let stempel = "\(groesse)|\((a[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0)"
            if gesehen[name]?.stempel != stempel {
                guard let d = try? Data(contentsOf: u) else { l.wartet += 1; continue }
                var wer: Andere?
                if let klar = auf(d, name), let w = try? Wert(json: klar), w["v"].alsZahl == 1 {
                    let r = ablage.mische(w["listen"], seit: zettel.zeit)
                    l.neu += r.neu
                    l.doppelt += r.doppelt
                    wer = Andere(name: w["geraet"].alsText ?? "Gerät", stand: min(w["stand"].alsZahl ?? 0, jetzt()))
                }
                gesehen[name] = (stempel, wer)
            }
            if let wer = gesehen[name]?.andere { l.andere.append(wer) } else { l.fremd += 1 }
        }
        let zeit = jetzt(), listen = ablage.gesamt(), ab = Wolke.abdruck(listen.daten(geordnet: true)), ziel = ordner.appendingPathComponent(eigene)
        if ab != zettel.abdruck || !FileManager.default.fileExists(atPath: ziel.path) {
            let klar = Wert.objekt(["v": 1, "geraet": .text(geraet), "stand": .zahl(zeit), "listen": listen]).daten(geordnet: true)
            guard let d = zu(klar, eigene) else { throw LeoFehler.fehler("Das Gedächtnis ließ sich nicht verschlüsseln. Deshalb habe ich nichts abgelegt.") }
            do { try d.write(to: ziel, options: .atomic) } catch { throw LeoFehler.nichtErlaubt("In den Cloud-Ordner darf ich gerade nicht schreiben.") }
            zettel = Merkzettel(abdruck: ab, zeit: zeit)
            l.geschrieben = true
        }
        return l
    }
    /// Alles noch einmal ansehen, etwa nach einem neuen Kennwort.
    public func vergiss() { sperre.lock(); gesehen = [:]; sperre.unlock() }

    /// Nur zum Vergleichen, ob sich etwas geändert hat, nicht zum Schutz (FNV-1a).
    static func abdruck(_ d: Data) -> String {
        var h: UInt64 = 0xcbf2_9ce4_8422_2325
        for b in d { h = (h ^ UInt64(b)) &* 0x100_0000_01b3 }
        return "\(d.count)-\(String(h, radix: 16))"
    }

    // MARK: Kennwort

    /// Ohne Zeichen, die man verwechselt. Vier Gruppen zu vier: rund 79 Bit.
    public static let zeichen = Array("23456789abcdefghjkmnpqrstuvwxyz")
    public static func kennwort() -> String {
        var g = SystemRandomNumberGenerator()
        return (0..<4).map { _ in String((0..<4).map { _ in zeichen.randomElement(using: &g)! }) }.joined(separator: "-")
    }
    /// Groß und klein, Striche und Leerzeichen sind beim Tippen egal.
    public static func sauber(_ wort: String) -> [UInt8] { wort.lowercased().utf8.filter { (48...57).contains($0) || (97...122).contains($0) } }
}

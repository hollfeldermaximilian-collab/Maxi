import Foundation
#if canImport(Compression)
import Compression
#endif

/// Dateien kopieren und als Zip packen, dazu Doppelte und Große finden. Überschrieben wird nie, gelöscht auch nicht: Was nicht ganz fertig wird, räumt er selbst wieder weg.
public enum Dateiwerk {
    public struct Stueck: Equatable, Sendable {
        public let pfad: String, bytes: Int, geaendert: Date
        public init(_ pfad: String, _ bytes: Int, _ geaendert: Date) { (self.pfad, self.bytes, self.geaendert) = (pfad, bytes, geaendert) }
    }
    public struct Ergebnis: Sendable {
        /// Was neu auf der Platte liegt.
        public let neu: [String], dateien: Int, bytes: Int
        /// Verknüpfte Ordner und Dateien, die nicht mitkamen.
        public let verweise: Int
    }
    private struct Teil { let von: String, rel: String, bytes: Int, ordner: Bool }

    public static let zipGrenze = 4_000_000_000
    /// Darunter lohnt das Vergleichen nicht: Vorschaubilder, Symbole, Einstellungen.
    public static let klein = 100_000
    private static let viele = 20_000, stufe = 1 << 16

    // MARK: Kopieren

    /// Darf er das kopieren oder packen? Nur Dateien und Ordner aus den eigenen Ordnern. Pakete wie ein Pages-Dokument gehen als ein Stück mit, Programme nicht.
    public static func erlaubt(_ pfad: String, zuhause: String) -> Bool {
        let n = (pfad as NSString).lastPathComponent, o = (pfad as NSString).deletingLastPathComponent
        if n.hasPrefix(".") || Ordnen.endung(n) == "app" { return false }
        return Ordnerwahl.erlaubt(pfad, zuhause: zuhause) || Ordnerwahl.erlaubt(o, zuhause: zuhause)
    }

    private static func da(_ p: String) -> Bool { (try? FileManager.default.attributesOfItem(atPath: p)) != nil }
    private static func name(_ p: String) -> String { (p as NSString).lastPathComponent }
    private static func sammle(_ p: String, _ rel: String, _ l: inout [Teil], _ verweise: inout Int) throws {
        guard l.count < viele else { throw LeoFehler.nichtErlaubt("Das sind über 20.000 Dateien. So viel auf einmal fasse ich nicht an.") }
        let a = try FileManager.default.attributesOfItem(atPath: p)
        switch a[.type] as? FileAttributeType {
        case .typeDirectory?:
            l.append(Teil(von: p, rel: rel, bytes: 0, ordner: true))
            for k in try FileManager.default.contentsOfDirectory(atPath: p).sorted() { try sammle(p + "/" + k, rel + "/" + k, &l, &verweise) }
        case .typeRegular?: l.append(Teil(von: p, rel: rel, bytes: (a[.size] as? NSNumber)?.intValue ?? 0, ordner: false))
        default: verweise += 1
        }
    }
    private static func teile(_ pfade: [String]) throws -> (l: [[Teil]], verweise: Int) {
        var l: [[Teil]] = [], verweise = 0, war: Set<String> = []
        for p in pfade.map({ URL(fileURLWithPath: $0).standardizedFileURL.path }) where war.insert(p).inserted {
            guard da(p) else { throw LeoFehler.nichtDa("„\(name(p))“ gibt es nicht mehr.") }
            var t: [Teil] = []
            try sammle(p, name(p), &t, &verweise)
            if !t.isEmpty { l.append(t) }
        }
        guard !l.isEmpty else { throw LeoFehler.nichtDa("Da ist nichts, was ich nehmen könnte.") }
        return (l, verweise)
    }
    /// Bei Ordnern gehört ein Punkt zum Namen, nicht zur Endung.
    private static func frei(_ t: Teil, _ belegt: (String) -> Bool) -> String {
        guard t.ordner, belegt(t.rel) else { return Ordnen.frei(t.rel, belegt) }
        var i = 2
        while belegt("\(t.rel) \(i)") { i += 1 }
        return "\(t.rel) \(i)"
    }

    /// Kopiert Dateien und Ordner. Gibt es den Namen dort schon, bekommt die Kopie eine Nummer. Klappt eine nicht, bleibt keine liegen.
    /// - Parameter platz: Wie viel Platz am Ziel ist, in Bytes.
    public static func kopiere(_ pfade: [String], nach ziel: String, platz: (String) -> Int) throws -> Ergebnis {
        let ziel = URL(fileURLWithPath: ziel).standardizedFileURL.path, (l, _) = try teile(pfade), fm = FileManager.default
        for t in l where t[0].ordner && (ziel + "/").lowercased().hasPrefix(t[0].von.lowercased() + "/") { throw LeoFehler.nichtErlaubt("Ein Ordner passt nicht in sich selbst.") }
        let bytes = l.joined().reduce(0) { $0 + $1.bytes }
        guard platz(ziel) >= bytes + 200_000_000 else { throw LeoFehler.nichtErlaubt("Dafür ist auf dem Laufwerk zu wenig Platz.") }
        var neu: [String] = []
        do {
            for t in l {
                let z = ziel + "/" + frei(t[0]) { da(ziel + "/" + $0) }
                neu.append(z)
                try fm.copyItem(atPath: t[0].von, toPath: z)
                for x in t where !x.ordner {
                    let wo = z + x.rel.dropFirst(t[0].rel.count)
                    guard ((try? fm.attributesOfItem(atPath: wo))?[.size] as? NSNumber)?.intValue == x.bytes else { throw LeoFehler.fehler("„\(name(x.von))“ hat sich beim Kopieren geändert. Es ist nichts Halbes liegen geblieben.") }
                }
            }
        } catch {
            for z in neu { try? fm.removeItem(atPath: z) }
            throw error
        }
        return Ergebnis(neu: neu, dateien: l.joined().filter { !$0.ordner }.count, bytes: bytes, verweise: 0)
    }

    // MARK: Packen

    /// Schon dicht: Noch einmal packen kostet nur Zeit.
    private static let dicht: Set<String> = ["jpg", "jpeg", "png", "heic", "webp", "gif", "mp4", "mov", "m4v", "mkv", "webm", "mp3", "m4a", "aac", "zip", "7z", "rar", "gz", "docx", "xlsx", "pptx"]

    /// Packt alles in ein neues Zip. Seinen Namen bekommt es erst nach der Probe. Namen stehen darin so, dass auch Windows Umlaute richtig zeigt; das Zip des Finders tut das nicht.
    /// - Parameter probe: Liest das fertige Zip noch einmal und wirft, wenn etwas nicht stimmt.
    public static func packe(_ pfade: [String], nach ziel: String, name wunsch: String?, platz: (String) -> Int, probe: (String) throws -> Void = { _ in }) throws -> Ergebnis {
        let (l, verweise) = try teile(pfade), fm = FileManager.default, bytes = l.joined().reduce(0) { $0 + $1.bytes }
        guard bytes <= zipGrenze else { throw LeoFehler.nichtErlaubt("Das sind über 4 GB. So große Zips packe ich nicht.") }
        guard platz(ziel) >= bytes + 200_000_000 else { throw LeoFehler.nichtErlaubt("Dafür ist auf dem Laufwerk zu wenig Platz.") }
        let erstes = l[0][0], stamm = wunsch ?? (l.count > 1 ? "Dateien" : erstes.ordner ? erstes.rel : (erstes.rel as NSString).deletingPathExtension)
        guard let n = Ordnen.neuerName("x.zip", stamm) else { throw LeoFehler.fehler("Dieser Name geht nicht.") }
        let z = ziel + "/" + Ordnen.frei(n) { da(ziel + "/" + $0) }, halb = z + ".teil"
        guard !da(halb) else { throw LeoFehler.fehler("„\(name(halb))“ liegt schon da. Vielleicht packe ich gerade noch.") }
        do {
            guard fm.createFile(atPath: halb, contents: nil) else { throw LeoFehler.fehler("In diesen Ordner lässt sich nichts schreiben.") }
            var vergeben: Set<String> = []
            let zip = try Zip(halb)
            for t in l {
                let oben = frei(t[0]) { vergeben.contains($0.lowercased()) }
                vergeben.insert(oben.lowercased())
                for x in t {
                    let rel = (oben + x.rel.dropFirst(t[0].rel.count)).precomposedStringWithCanonicalMapping + (x.ordner ? "/" : "")
                    let zeit = (try? fm.attributesOfItem(atPath: x.von))?[.modificationDate] as? Date ?? Date()
                    if x.ordner { try zip.ordner(rel, zeit) } else {
                        let n = try zip.datei(rel, x.von, zeit, packen: !dicht.contains(Ordnen.endung(rel)))
                        guard n == x.bytes else { throw LeoFehler.fehler("„\(name(x.von))“ hat sich beim Packen geändert. Ich habe das Zip wieder weggenommen.") }
                    }
                }
            }
            try zip.fertig()
            try probe(halb)
            try fm.moveItem(atPath: halb, toPath: z)
        } catch {
            try? fm.removeItem(atPath: halb)
            throw error
        }
        return Ergebnis(neu: [z], dateien: l.joined().filter { !$0.ordner }.count, bytes: ((try? fm.attributesOfItem(atPath: z))?[.size] as? NSNumber)?.intValue ?? 0, verweise: verweise)
    }

    /// Woran sich erkennen lässt, ob seitdem jemand daran war. Leer, wenn es weg ist.
    public static func abdruck(_ p: String) -> String {
        guard let a = try? FileManager.default.attributesOfItem(atPath: p) else { return "" }
        var zahl = 0, summe = 0, zuletzt = 0.0
        func nimm(_ a: [FileAttributeKey: Any]) {
            guard a[.type] as? FileAttributeType == .typeRegular else { return }
            zahl += 1
            summe += (a[.size] as? NSNumber)?.intValue ?? 0
            zuletzt = max(zuletzt, (a[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0)
        }
        if a[.type] as? FileAttributeType == .typeDirectory {
            for k in (try? FileManager.default.subpathsOfDirectory(atPath: p)) ?? [] where name(k) != ".DS_Store" { if let b = try? FileManager.default.attributesOfItem(atPath: p + "/" + k) { nimm(b) } }
        } else { nimm(a) }
        return "\(zahl) \(summe) \(zuletzt)"
    }

    // MARK: Durchsehen

    /// Alle Dateien in diesen Ordnern, ohne Verborgenes, Verknüpftes, Pakete und was nur in der Cloud liegt. Ändert nichts.
    /// - Parameters:
    ///   - projekte: Auch in Ordner mit Quelltext sehen. Dort gehört Doppeltes oft dazu.
    ///   - nurCloud: Liegt der Inhalt gar nicht auf der Platte? Lesen lüde ihn erst herunter.
    /// - Returns: `zu` nennt Ordner, in die er nicht sehen darf. Ohne diesen Hinweis klänge „nichts gefunden“ falsch.
    public static func durchsuche(_ ordner: [String], zuhause: String, bis: Date, projekte: Bool, nurCloud: (URL) -> Bool = { _ in false }) -> (liste: [Stueck], alles: Bool, zu: [String]) {
        var l: [Stueck] = [], war: Set<String> = [], zu: [String] = []
        var offen = Array(ordner.map { URL(fileURLWithPath: $0).standardizedFileURL.path }.reversed())
        let was: Set<URLResourceKey> = [.isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey, .contentModificationDateKey]
        while let o = offen.popLast() {
            guard war.insert(o).inserted, Ordnerwahl.erlaubt(o, zuhause: zuhause) else { continue }
            if !projekte, da(o + "/.git") || da(o + "/package.json") { continue }
            guard let inhalt = try? FileManager.default.contentsOfDirectory(at: URL(fileURLWithPath: o), includingPropertiesForKeys: Array(was)) else {
                if da(o) { zu.append(name(o)) }
                continue
            }
            for u in inhalt {
                if Date() > bis { return (l, false, zu) }
                let n = u.lastPathComponent
                guard !n.hasPrefix("."), !n.hasPrefix("~$"), let w = try? u.resourceValues(forKeys: was), w.isSymbolicLink != true else { continue }
                if w.isDirectory == true { if n != "node_modules" { offen.append(o + "/" + n) } } else if w.isRegularFile == true, !nurCloud(u) { l.append(Stueck(o + "/" + n, w.fileSize ?? 0, w.contentModificationDate ?? .distantPast)) }
            }
        }
        return (l, true, zu)
    }

    /// Dateien mit gleichem Inhalt, Byte für Byte verglichen, die größten zuerst. Namen spielen keine Rolle.
    public static func doppelte(_ alle: [Stueck], bis: Date) -> (gruppen: [[Stueck]], alles: Bool) {
        var r: [[Stueck]] = [], ganz = true
        for (_, gross) in Dictionary(grouping: alle.filter { $0.bytes >= klein }, by: \.bytes).filter({ $0.value.count > 1 }).sorted(by: { $0.key > $1.key }) {
            if Date() > bis { return (r, false) }
            for (k, gleich) in Dictionary(grouping: gross, by: { kopf($0.pfad) }).sorted(by: { ($0.key ?? 0) < ($1.key ?? 0) }) where k != nil && gleich.count > 1 {
                var klassen: [[Stueck]] = []
                for s in gleich {
                    var zu: Int?, unklar = false
                    for (i, k) in klassen.enumerated() {
                        let g = Self.gleich(k[0].pfad, s.pfad, bis)
                        if g == true { zu = i; break }
                        if g == nil { unklar = true }
                    }
                    if let zu { klassen[zu].append(s) } else if unklar { ganz = false } else { klassen.append([s]) }
                }
                r += klassen.filter { $0.count > 1 }
            }
        }
        return (r, ganz)
    }
    /// Kennzahl der ersten 64 KB. Was sich darin unterscheidet, muss er nicht ganz lesen.
    private static func kopf(_ p: String) -> UInt64? {
        guard let f = FileHandle(forReadingAtPath: p) else { return nil }
        defer { try? f.close() }
        guard let d = try? f.read(upToCount: stufe) else { return nil }
        return d.reduce(0xcbf2_9ce4_8422_2325) { ($0 ^ UInt64($1)) &* 0x100_0000_01b3 }
    }
    /// `nil`, wenn die Zeit nicht reichte oder eine nicht zu lesen war.
    private static func gleich(_ a: String, _ b: String, _ bis: Date) -> Bool? {
        guard let x = FileHandle(forReadingAtPath: a), let y = FileHandle(forReadingAtPath: b) else { return nil }
        defer { try? x.close(); try? y.close() }
        while true {
            if Date() > bis { return nil }
            let r: Bool?? = becken {
                guard let p = try? x.read(upToCount: stufe * 8) ?? Data(), let q = try? y.read(upToCount: stufe * 8) ?? Data() else { return .some(nil) }
                return p != q ? .some(false) : p.isEmpty ? .some(true) : nil
            }
            if let r { return r }
        }
    }
    /// Die größten zuerst. `vor`: nur, was seit damals niemand geändert hat.
    public static func grosse(_ alle: [Stueck], vor: Date?, zahl: Int = 60) -> [Stueck] {
        Array(alle.filter { s in s.bytes >= 1_000_000 && (vor.map { s.geaendert < $0 } ?? true) }.sorted { ($1.bytes, $0.pfad) < ($0.bytes, $1.pfad) }.prefix(zahl))
    }

    /// Gibt nach jedem Stück den Speicher frei, sonst sammelt er sich bei großen Dateien an.
    static func becken<T>(_ f: () throws -> T) rethrows -> T {
        #if canImport(ObjectiveC)
        return try autoreleasepool(invoking: f)
        #else
        return try f()
        #endif
    }
}

/// Schreibt ein Zip Stück für Stück, ohne die Dateien ganz in den Speicher zu holen. Bis 4 GB.
private final class Zip {
    private let f: FileHandle
    private var wo = 0, liste = Data(), zahl = 0
    init(_ p: String) throws {
        guard let f = FileHandle(forWritingAtPath: p) else { throw LeoFehler.fehler("In diesen Ordner lässt sich nichts schreiben.") }
        self.f = f
    }
    deinit { try? f.close() }

    private static let tafel: [UInt32] = (0..<256).map { i in (0..<8).reduce(UInt32(i)) { c, _ in c & 1 == 1 ? 0xedb8_8320 ^ (c >> 1) : c >> 1 } }
    private static func crc(_ d: Data, _ alt: UInt32) -> UInt32 {
        d.withUnsafeBytes { b in tafel.withUnsafeBufferPointer { t in b.reduce(alt) { t[Int(($0 ^ UInt32($1)) & 255)] ^ ($0 >> 8) } } }
    }
    private static func zahl16(_ l: [Int]) -> Data { Data(l.flatMap { [UInt8($0 & 255), UInt8($0 >> 8 & 255)] }) }
    private static func zahl32(_ l: [Int]) -> Data { Data(l.flatMap { x in (0..<4).map { UInt8(x >> ($0 * 8) & 255) } }) }
    private static func zeit(_ d: Date) -> [Int] {
        let t = Calendar(identifier: .gregorian).dateComponents(in: .current, from: d), j = t.year ?? 1980
        guard (1980..<2107).contains(j) else { return [0, 33] }
        return [(t.hour ?? 0) << 11 | (t.minute ?? 0) << 5 | (t.second ?? 0) / 2, (j - 1980) << 9 | (t.month ?? 1) << 5 | (t.day ?? 1)]
    }

    func ordner(_ n: String, _ z: Date) throws {
        let w = wo
        try schreibe(Self.kopf(n, z, 0, 0, 0, 0))
        merke(n, z, 0, 0, 0, 0, w, 0o040755 << 16 | 0x10)
    }
    /// Liefert, wie viele Bytes die Datei hatte.
    func datei(_ n: String, _ p: String, _ z: Date, packen: Bool) throws -> Int {
        guard let von = FileHandle(forReadingAtPath: p) else { throw LeoFehler.nichtErlaubt("„\((p as NSString).lastPathComponent)“ lässt sich nicht lesen.") }
        defer { try? von.close() }
        let w = wo
        try schreibe(Self.kopf(n, z, 0, 0, 0, 0))
        let ab = wo
        var c: UInt32 = 0xffff_ffff, roh = 0, art = 0
        func lies(_ nimm: (Data) throws -> Void) throws {
            while try Dateiwerk.becken({
                guard let d = try von.read(upToCount: 1 << 20), !d.isEmpty else { return false }
                (c, roh) = (Self.crc(d, c), roh + d.count)
                try nimm(d)
                return true
            }) {}
        }
        #if canImport(Compression)
        if packen {
            art = 8
            let dichter = try OutputFilter(.compress, using: .zlib) { d in if let d { try self.schreibe(d) } }
            try lies { try dichter.write($0) }
            try dichter.finalize()
        } else { try lies { try schreibe($0) } }
        #else
        try lies { try schreibe($0) }
        #endif
        let dicht = wo - ab, summe = Int(c ^ 0xffff_ffff)
        guard roh <= Dateiwerk.zipGrenze, wo <= Dateiwerk.zipGrenze + 200_000_000 else { throw LeoFehler.nichtErlaubt("Das sind über 4 GB. So große Zips packe ich nicht.") }
        // Prüfsumme und Größen stehen vorn, bekannt sind sie erst jetzt.
        try f.seek(toOffset: UInt64(w))
        try f.write(contentsOf: Self.kopf(n, z, art, summe, dicht, roh))
        try f.seek(toOffset: UInt64(wo))
        merke(n, z, art, summe, dicht, roh, w, 0o100644 << 16)
        return roh
    }
    func fertig() throws {
        let ab = wo, l = liste.count
        try schreibe(liste + Self.zahl32([0x0605_4b50]) + Self.zahl16([0, 0, zahl, zahl]) + Self.zahl32([l, ab]) + Self.zahl16([0]))
        try f.close()
    }
    private func schreibe(_ d: Data) throws { try f.write(contentsOf: d); wo += d.count }
    /// 0x0800: Der Name steht in UTF-8.
    private static func kopf(_ n: String, _ z: Date, _ art: Int, _ summe: Int, _ dicht: Int, _ roh: Int) -> Data {
        zahl32([0x0403_4b50]) + zahl16([20, 0x0800, art] + zeit(z)) + zahl32([summe, dicht, roh]) + zahl16([n.utf8.count, 0]) + Data(n.utf8)
    }
    private func merke(_ n: String, _ z: Date, _ art: Int, _ summe: Int, _ dicht: Int, _ roh: Int, _ w: Int, _ recht: Int) {
        zahl += 1
        liste += Self.zahl32([0x0201_4b50]) + Self.zahl16([3 << 8 | 20, 20, 0x0800, art] + Self.zeit(z)) + Self.zahl32([summe, dicht, roh]) + Self.zahl16([n.utf8.count, 0, 0, 0, 0]) + Self.zahl32([recht, w]) + Data(n.utf8)
    }
}

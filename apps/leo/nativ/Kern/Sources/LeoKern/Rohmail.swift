import Foundation

/// Eine Datei, die an einer Mail hängt. Den Namen hat ein Fremder gewählt, und der Inhalt kommt von ihm.
public struct Anhang: Sendable {
    /// Größer liest und holt L.E.O. sie nicht.
    public static let hoechstens = 25_000_000
    public let nr: Int, name: String, groesse: Int
    /// Ein kleines Bild, das nur zur Gestaltung im Text steht, etwa das Logo unter der Mail.
    public let zier: Bool
    let roh: ArraySlice<UInt8>, weise: String

    public var wert: Wert { ["nr": .zahl(Double(nr)), "name": .text(name), "groesse": .zahl(Double(groesse)), "zier": .ja(zier)] }
    public var daten: Data? {
        switch weise {
        case "base64": return Data(base64Encoded: Data(roh), options: .ignoreUnknownCharacters)
        case "quoted-printable": return Data(Rohmail.lesbar(roh))
        default: return Data(roh)
        }
    }

    /// Nur was ein gewöhnliches Programm anzeigt. Alles andere lässt sich sichern, aber nicht von hier aus öffnen.
    public static func oeffenbar(_ name: String) -> Bool {
        ["pdf", "jpg", "jpeg", "png", "gif", "webp", "heic", "bmp", "tif", "tiff", "txt", "csv", "docx", "xlsx", "pptx", "odt", "ods", "odp", "rtf", "ics", "vcf", "mp3", "m4a", "wav", "mp4", "mov", "pages", "numbers", "key"].contains((name as NSString).pathExtension.lowercased())
    }
    /// Ein Dateiname ohne Pfad und ohne Zeichen, die etwas anderes vortäuschen, als dasteht.
    public static func name(_ roh: String?, _ nr: Int) -> String {
        let letzter = (roh ?? "").split(whereSeparator: { $0 == "/" || $0 == "\\" }).last.map(String.init) ?? ""
        var s = String(String.UnicodeScalarView(letzter.unicodeScalars.compactMap { z in
            switch z.properties.generalCategory {
            case .control, .format, .lineSeparator, .paragraphSeparator: nil
            default: z == ":" ? "-" : z
            }
        })).trimmingCharacters(in: .whitespaces)
        if s.count > 120 {
            let e = (s as NSString).pathExtension
            s = e.isEmpty || e.count > 10 ? String(s.prefix(120)) : String(s.prefix(119 - e.count)) + "." + e
        }
        while s.hasPrefix(".") { s.removeFirst() }
        return s.isEmpty ? "Anhang \(nr)" : s
    }
}

/// Zerlegt den Rohtext einer Mail so weit, dass ihre Anhänge herauskommen. Mail selbst darf sie wegen seiner eigenen Abschottung nicht überall ablegen.
public enum Rohmail {
    public static func anhaenge(_ quelle: String) -> [Anhang] {
        let b = Array(quelle.utf8)
        var funde: [Anhang] = []
        teil(b, zeilen(b)[...], 0, &funde)
        return funde
    }

    /// Zeilen als Stellen im Text. Ihr Ende darf CR, LF oder beides sein.
    private static func zeilen(_ b: [UInt8]) -> [Range<Int>] {
        var l: [Range<Int>] = [], a = 0, i = 0
        while i < b.count {
            if b[i] == 10 || b[i] == 13 {
                l.append(a..<i)
                if b[i] == 13, i + 1 < b.count, b[i + 1] == 10 { i += 1 }
                a = i + 1
            }
            i += 1
        }
        if a < b.count { l.append(a..<b.count) }
        return l
    }

    private static func teil(_ b: [UInt8], _ z: ArraySlice<Range<Int>>, _ tiefe: Int, _ funde: inout [Anhang]) {
        guard tiefe < 12, funde.count < 100 else { return }
        var kopf: [String: String] = [:], letzter = "", i = z.startIndex
        while i < z.endIndex, !z[i].isEmpty {
            let s = String(decoding: b[z[i]], as: UTF8.self)
            if s.hasPrefix(" ") || s.hasPrefix("\t") { kopf[letzter]? += " " + s.trimmingCharacters(in: .whitespaces) }
            else if let p = s.firstIndex(of: ":") {
                letzter = s[..<p].lowercased()
                if kopf[letzter] == nil { kopf[letzter] = s[s.index(after: p)...].trimmingCharacters(in: .whitespaces) } else { letzter = "" }
            }
            i += 1
        }
        let inhalt = z[min(i + 1, z.endIndex)...]
        let (art, felder) = zerlege(kopf["content-type"] ?? "text/plain"), (lage, ablage) = zerlege(kopf["content-disposition"] ?? "")
        if art.hasPrefix("multipart/"), let g = felder["boundary"], !g.isEmpty {
            let marke = Array("--\(g)".utf8)
            var anfang: Int?
            for j in inhalt.indices where inhalt[j].count >= marke.count && b[inhalt[j].lowerBound...].starts(with: marke) {
                let rest = b[(inhalt[j].lowerBound + marke.count)..<inhalt[j].upperBound].filter { $0 != 32 && $0 != 9 }
                guard rest.isEmpty || rest == [45, 45] else { continue }
                if let a = anfang { teil(b, inhalt[a..<j], tiefe + 1, &funde) }
                anfang = j + 1
                if !rest.isEmpty { return }
            }
            if let a = anfang, a < inhalt.endIndex { teil(b, inhalt[a...], tiefe + 1, &funde) }
            return
        }
        let name = ablage["filename"] ?? felder["name"]
        guard tiefe > 0 || name != nil, lage == "attachment" || name?.isEmpty == false else { return }
        let weise = (kopf["content-transfer-encoding"] ?? "").lowercased().trimmingCharacters(in: .whitespaces)
        let roh = inhalt.isEmpty ? [][...] : b[inhalt.first!.lowerBound..<inhalt.last!.upperBound]
        // Base64 macht aus drei Zeichen vier und bricht die Zeilen um.
        let groesse = weise == "base64" ? Int(Double(roh.count) / 1.35) : roh.count, nr = funde.count + 1
        funde.append(Anhang(nr: nr, name: Anhang.name(name, nr), groesse: groesse, zier: lage != "attachment" && kopf["content-id"] != nil && art.hasPrefix("image/") && groesse < 50_000, roh: roh, weise: weise))
    }

    /// „attachment; filename="a.pdf"“: der Wert und seine Angaben, auch zerstückelte (RFC 2231) und verschlüsselte (RFC 2047).
    static func zerlege(_ s: String) -> (String, [String: String]) {
        var teile: [String] = [], t = "", drin = false, flucht = false
        for c in s {
            if flucht { t.append(c); flucht = false; continue }
            if drin, c == "\\" { flucht = true; continue }
            if c == "\"" { drin.toggle(); continue }
            if c == ";", !drin { teile.append(t); t = "" } else { t.append(c) }
        }
        teile.append(t)
        var o: [String: String] = [:], stuecke: [String: [(Int, Bool, String)]] = [:]
        for p in teile.dropFirst() {
            guard let g = p.firstIndex(of: "=") else { continue }
            let k = p[..<g].trimmingCharacters(in: .whitespaces).lowercased(), v = p[p.index(after: g)...].trimmingCharacters(in: .whitespaces)
            let w = k.split(separator: "*", omittingEmptySubsequences: false)
            if w.count == 1 { if o[k] == nil { o[k] = entschluessle(v) } }
            else if w.count == 2, w[1].isEmpty { stuecke[String(w[0]), default: []].append((0, true, v)) }
            else if let n = Int(w[1]) { stuecke[String(w[0]), default: []].append((n, w.count == 3, v)) }
        }
        for (k, l) in stuecke {
            var zeichensatz = "utf-8", b: [UInt8] = []
            for (i, (_, kodiert, v)) in l.sorted(by: { $0.0 < $1.0 }).enumerated() {
                guard kodiert else { b += Array(v.utf8); continue }
                var r = v[...]
                if i == 0 { let q = v.split(separator: "'", maxSplits: 2, omittingEmptySubsequences: false); if q.count == 3 { zeichensatz = q[0].lowercased(); r = q[2] } }
                b += prozent(Array(r.utf8), 37)
            }
            o[k] = text(b, zeichensatz)
        }
        return ((teile.first ?? "").trimmingCharacters(in: .whitespaces).lowercased(), o)
    }

    /// „=?utf-8?B?…?=“. Zwischen zwei solchen Wörtern zählt der Leerraum nicht.
    static func entschluessle(_ s: String) -> String {
        guard s.contains("=?") else { return s }
        var aus = "", rest = s[...], zuletzt = false
        while let a = rest.range(of: "=?") {
            let q = rest[a.upperBound...].split(separator: "?", maxSplits: 3, omittingEmptySubsequences: false)
            guard q.count == 4, q[3].hasPrefix("="), q[1].count == 1 else { aus += rest[..<a.upperBound]; rest = rest[a.upperBound...]; zuletzt = false; continue }
            let davor = rest[..<a.lowerBound]
            if !(zuletzt && davor.allSatisfy(\.isWhitespace)) { aus += davor }
            let b = q[1].lowercased() == "b" ? [UInt8](Data(base64Encoded: String(q[2])) ?? Data()) : prozent(q[2].utf8.map { $0 == 95 ? 32 : $0 }, 61)
            aus += text(b, String(q[0].split(separator: "*").first ?? "utf-8").lowercased())
            rest = q[3].dropFirst()
            zuletzt = true
        }
        return aus + rest
    }

    private static func text(_ b: [UInt8], _ satz: String) -> String {
        if satz.hasPrefix("iso-8859-1") || satz == "windows-1252" || satz == "cp1252", let t = String(bytes: b, encoding: .windowsCP1252) { return t }
        return String(decoding: b, as: UTF8.self)
    }
    private static func hex(_ c: UInt8) -> UInt8? {
        switch c { case 48...57: c - 48; case 65...70: c - 55; case 97...102: c - 87; default: nil }
    }
    private static func prozent(_ b: [UInt8], _ zeichen: UInt8) -> [UInt8] {
        var aus: [UInt8] = [], i = 0
        while i < b.count {
            if b[i] == zeichen, i + 2 < b.count, let h = hex(b[i + 1]), let n = hex(b[i + 2]) { aus.append(h << 4 | n); i += 3 } else { aus.append(b[i]); i += 1 }
        }
        return aus
    }
    /// Quoted-printable: „=C3=BC“, und ein „=“ am Zeilenende fügt die nächste Zeile an.
    static func lesbar(_ r: ArraySlice<UInt8>) -> [UInt8] {
        var ohne: [UInt8] = [], i = r.startIndex
        while i < r.endIndex {
            if r[i] == 61, i + 1 < r.endIndex, r[i + 1] == 13 || r[i + 1] == 10 { i += r[i + 1] == 13 && i + 2 < r.endIndex && r[i + 2] == 10 ? 3 : 2 } else { ohne.append(r[i]); i += 1 }
        }
        return prozent(ohne, 61)
    }
}

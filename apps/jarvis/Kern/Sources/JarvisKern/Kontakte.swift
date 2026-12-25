import Foundation

public struct Kontakt: Equatable, Sendable, Identifiable {
    public struct Nummer: Equatable, Sendable {
        public var art: String
        public var nummer: String
        public init(_ art: String, _ nummer: String) { self.art = art; self.nummer = nummer }
    }
    public var id: String
    public var vorname: String
    public var nachname: String
    public var spitzname: String
    public var firma: String
    public var nummern: [Nummer]

    public init(id: String, vorname: String = "", nachname: String = "", spitzname: String = "", firma: String = "", nummern: [Nummer] = []) {
        self.id = id
        self.vorname = vorname
        self.nachname = nachname
        self.spitzname = spitzname
        self.firma = firma
        self.nummern = nummern
    }

    public var name: String {
        let n = [vorname, nachname].filter { !$0.isEmpty }.joined(separator: " ")
        return n.isEmpty ? (spitzname.isEmpty ? firma : spitzname) : n
    }

    /// Handy zuerst; ist nur ein Festnetzanschluss da, dann der.
    public func besteNummer(mobil: Bool) -> Nummer? {
        let handy = nummern.first { n in
            ["mobil", "iphone", "handy"].contains { n.art.lowercased().contains($0) }
        }
        return handy ?? nummern.first { n in !mobil && !n.art.lowercased().contains("fax") } ?? nummern.first
    }
}

public enum Kontaktsuche {
    public enum Ergebnis: Equatable, Sendable {
        case keiner
        case einer(Kontakt)
        case mehrere([Kontakt])
    }

    private static let gleich: [Set<String>] = [
        ["papa", "papi", "paps", "vater", "vati", "dad", "daddy"],
        ["mama", "mami", "mutter", "mutti", "mum", "mom"],
        ["oma", "omi", "grossmutter"],
        ["opa", "opi", "grossvater"]
    ]

    /// Kleinbuchstaben, ohne Akzente, Emojis und Satzzeichen: „Papa ❤️“ wird „papa“, „Großmutter“ wird „grossmutter“.
    static func einfach(_ s: String) -> String {
        let t = s.lowercased().replacingOccurrences(of: "ß", with: "ss")
            .replacingOccurrences(of: "ä", with: "ae").replacingOccurrences(of: "ö", with: "oe").replacingOccurrences(of: "ü", with: "ue")
            .folding(options: [.diacriticInsensitive, .widthInsensitive], locale: Locale(identifier: "de_DE"))
        return String(t.map { $0.isLetter || $0.isNumber ? $0 : " " }).split(separator: " ").joined(separator: " ")
    }

    static func anfrage(_ s: String) -> String {
        var w = einfach(s).split(separator: " ").map(String.init)
        while w.count > 1, ["bitte", "mal", "mein", "meine", "meinen", "meinem", "meiner", "den", "die", "der", "dem", "bei", "herr", "herrn", "frau"].contains(w[0]) { w.removeFirst() }
        return w.joined(separator: " ")
    }

    /// Unter diesem Schlüssel wird eine Anrede gemerkt.
    public static func schluessel(_ spitzname: String) -> String { anfrage(spitzname) }

    /// - Parameter spitznamen: gemerkte Anreden (`papa` → Kontakt-Kennung)
    public static func suche(_ name: String, in kontakte: [Kontakt], spitznamen: [String: String] = [:]) -> Ergebnis {
        let a = anfrage(name)
        guard !a.isEmpty else { return .keiner }
        let gruppe = gleich.first { $0.contains(a) } ?? [a]
        for wort in [a] + gruppe.sorted() {
            if let id = spitznamen[wort], let k = kontakte.first(where: { $0.id == id }) { return .einer(k) }
        }
        var bewertet: [(Int, Kontakt)] = []
        for k in kontakte {
            let p = punkte(a, gruppe, k)
            if p > 0 { bewertet.append((p, k)) }
        }
        guard let beste = bewertet.map(\.0).max() else { return .keiner }
        var treffer = bewertet.filter { $0.0 == beste }.map(\.1)
        let mitNummer = treffer.filter { !$0.nummern.isEmpty }
        if !mitNummer.isEmpty { treffer = mitNummer }
        // Dieselbe Person steht oft doppelt im Adressbuch (iCloud und Google).
        var gesehen = Set<String>()
        treffer = treffer.filter { k in
            gesehen.insert(einfach(k.name) + "|" + k.nummern.map { String($0.nummer.filter(\.isNumber).suffix(8)) }.sorted().joined(separator: ",")).inserted
        }
        return treffer.count == 1 ? .einer(treffer[0]) : .mehrere(Array(treffer.prefix(6)))
    }

    private static func punkte(_ a: String, _ gruppe: Set<String>, _ k: Kontakt) -> Int {
        let vor = einfach(k.vorname), nach = einfach(k.nachname), spitz = einfach(k.spitzname), firma = einfach(k.firma)
        let voll = [vor, nach].filter { !$0.isEmpty }.joined(separator: " ")
        if a == spitz || a == voll { return 100 }
        if !vor.isEmpty, !nach.isEmpty, a == nach + " " + vor { return 98 }
        if gruppe.count > 1, gruppe.contains(spitz) || gruppe.contains(voll) { return 95 }
        if a == vor || a == nach || a == firma { return 90 }
        let worte = Set((voll + " " + spitz + " " + firma).split(separator: " ").map(String.init))
        let gesucht = a.split(separator: " ").map(String.init)
        if gesucht.allSatisfy(worte.contains) { return 85 }
        if gruppe.count > 1 { return worte.isDisjoint(with: gruppe) ? 0 : 80 }
        if gesucht.allSatisfy({ g in g.count >= 3 && worte.contains { $0.hasPrefix(g) } }) { return 70 }
        // Verhört: „Meyer“ statt „Maier“
        if gesucht.allSatisfy({ g in g.count >= 4 && worte.contains { abstand(g, $0) <= (g.count >= 7 ? 2 : 1) } }) { return 60 }
        return 0
    }

    static func abstand(_ a: String, _ b: String) -> Int {
        let x = Array(a), y = Array(b)
        if abs(x.count - y.count) > 2 { return 9 }
        var zeile = Array(0...y.count)
        for i in 0..<x.count {
            var neu = [i + 1]
            for j in 0..<y.count {
                neu.append(min(neu[j] + 1, zeile[j + 1] + 1, zeile[j] + (x[i] == y[j] ? 0 : 1)))
            }
            zeile = neu
        }
        return zeile[y.count]
    }
}

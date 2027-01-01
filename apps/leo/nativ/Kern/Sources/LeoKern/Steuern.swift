import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

/// Bildschirm bedienen, ohne System: welche Handlung gemeint ist, wo sie hingeht, und ob sie sein darf.
/// Die Seite prüft vorher schon einmal. Was hier steht, gilt auch dann, wenn dort etwas schiefgeht.
public enum Steuern {
    public static let textHoechstens = 2000, teileHoechstens = 140

    // MARK: Handlungen

    public enum Ziel: Equatable, Sendable {
        case nr(Int)
        /// Bildpunkt im letzten Foto, gezählt von oben links.
        case punkt(Double, Double)
    }
    public enum Klick: String, Sendable { case einfach = "klick", doppelt = "doppelklick", rechts = "rechtsklick" }
    public enum Richtung: String, Sendable { case hoch, runter, links, rechts }
    public enum Handlung: Equatable, Sendable {
        case klick(Klick, Ziel)
        case ziehen(Ziel, nach: Ziel)
        case scrollen(Richtung, menge: Int, Ziel?)
        /// `zurueck`: Dieser Text muss unmittelbar vor der Schreibmarke stehen. Er wird vorher zurückgenommen, etwa der letzte Satz eines Diktats.
        case tippen(String, in: Ziel?, ersetzen: Bool, zurueck: String = "")
        case taste(Tastendruck)
        case programm(String)
        case warten(Double)
    }

    /// Liest genau eine Handlung. Fehlt etwas oder ist es unsinnig, ist es ein Fehler und keine Vermutung.
    public static func handlung(_ a: Wert) throws -> Handlung {
        func ziel(_ nr: String, _ x: String, _ y: String) throws -> Ziel? {
            if let n = a[nr].alsGanz { guard n > 0, n < 10_000 else { throw LeoFehler.fehler("Dieses Element gibt es nicht.") }; return .nr(n) }
            guard let px = a[x].alsZahl, let py = a[y].alsZahl else { return nil }
            guard px.isFinite, py.isFinite, px >= 0, py >= 0 else { throw LeoFehler.fehler("Diese Stelle liegt nicht auf dem Bildschirm.") }
            return .punkt(px, py)
        }
        func noetig(_ z: Ziel?) throws -> Ziel { guard let z else { throw LeoFehler.fehler("Es fehlt: worauf ich klicken soll.") }; return z }
        let hier = try ziel("nr", "x", "y"), was = a["tun"].wort ?? ""
        switch was {
        case "klick", "doppelklick", "rechtsklick": return .klick(Klick(rawValue: was) ?? .einfach, try noetig(hier))
        case "ziehen":
            guard let nach = try ziel("nachNr", "nachX", "nachY") else { throw LeoFehler.fehler("Es fehlt: wohin ich ziehen soll.") }
            return .ziehen(try noetig(hier), nach: nach)
        case "scrollen":
            guard let r = Richtung(rawValue: a["richtung"].wort ?? "runter") else { throw LeoFehler.fehler("Diese Richtung kenne ich nicht.") }
            return .scrollen(r, menge: min(60, max(1, a["menge"].alsGanz ?? 8)), hier)
        case "tippen":
            let t = a["text"].alsText ?? "", weg = a["zurueck"].alsText ?? "", ersetzen = a["ersetzen"].alsJa ?? false
            guard !t.isEmpty || !weg.isEmpty else { throw LeoFehler.fehler("Es fehlt: der Text.") }
            guard t.count <= textHoechstens, weg.count <= textHoechstens else { throw LeoFehler.fehler("Der Text ist zu lang, um ihn zu tippen.") }
            // Zurück geht es nur dort, wo die Schreibmarke gerade steht.
            guard weg.isEmpty || hier == nil && !ersetzen else { throw LeoFehler.fehler("Zurücknehmen geht nur an der Schreibmarke.") }
            return .tippen(t, in: hier, ersetzen: ersetzen, zurueck: weg)
        case "taste":
            guard let t = Tastendruck(gesagt: a["taste"].wort ?? "") else { throw LeoFehler.fehler("Diese Taste kenne ich nicht.") }
            return .taste(t)
        case "programm":
            guard let n = a["name"].wort, n.count < 80 else { throw LeoFehler.fehler("Es fehlt: welches Programm.") }
            return .programm(n)
        case "warten": return .warten(min(5, max(0.2, a["sekunden"].alsZahl ?? 1)))
        default: throw LeoFehler.fehler("Diese Handlung kenne ich nicht.")
        }
    }

    // MARK: Teile der Oberfläche

    public enum Rolle: String, Sendable {
        case knopf = "Knopf", link = "Link", feld = "Feld", textfeld = "Textfeld", suchfeld = "Suchfeld", kennwort = "Kennwortfeld", kaestchen = "Kästchen", schalter = "Schalter", wahl = "Wahlpunkt",
             auswahl = "Auswahl", menue = "Menü", menuepunkt = "Menüpunkt", reiter = "Reiter", zeile = "Zeile", regler = "Regler", bild = "Bild", text = "Text"
        var feldartig: Bool { [.feld, .textfeld, .suchfeld, .kennwort].contains(self) }
        /// Stellt etwas ein, sobald man es anfasst.
        var stelltEin: Bool { [.kaestchen, .schalter, .wahl, .auswahl, .regler].contains(self) }
    }
    /// Übersetzt die Rollen der Bedienungshilfe. `nil`: nichts, womit man etwas tun könnte.
    public static func rolle(_ r: String, _ unter: String = "") -> Rolle? {
        switch unter {
        case "AXSecureTextField": return .kennwort
        case "AXSearchField": return .suchfeld
        case "AXSwitch", "AXToggle": return .schalter
        case "AXTabButton": return .reiter
        case "AXOutlineRow", "AXTableRow": return .zeile
        default: break
        }
        switch r {
        case "AXButton", "AXDisclosureTriangle", "AXIncrementor", "AXDockItem": return .knopf
        case "AXLink": return .link
        case "AXTextField", "AXComboBox": return .feld
        case "AXTextArea": return .textfeld
        case "AXCheckBox": return .kaestchen
        case "AXRadioButton": return .wahl
        case "AXPopUpButton": return .auswahl
        case "AXMenuButton", "AXMenuBarItem": return .menue
        case "AXMenuItem": return .menuepunkt
        case "AXRow": return .zeile
        case "AXSlider": return .regler
        case "AXImage": return .bild
        case "AXStaticText", "AXHeading": return .text
        default: return nil
        }
    }

    public struct Teil: Equatable, Sendable {
        public var nr: Int, rolle: Rolle, name: String, wert: String, rahmen: CGRect, geheim: Bool, aus: Bool, fokus: Bool
        /// Im Namen oder Inhalt stand ein Schlüssel, eine Karten- oder Kontonummer. Der Text geht nicht hinaus, seine Fläche ist auf dem Bild schwarz.
        public var verdeckt = false
        /// Gehört zu dem Dialog, der gerade davor steht.
        public var dialog = false
        public init(nr: Int = 0, _ rolle: Rolle, _ name: String, wert: String = "", rahmen: CGRect = .zero, geheim: Bool = false, aus: Bool = false, fokus: Bool = false) {
            let g = geheim || rolle == .kennwort || (rolle.feldartig && Steuern.geheimesFeld(name))
            // Geprüft wird vor dem Kürzen, sonst bliebe ein halber Schlüssel stehen.
            let n = Geheimtext.drin(name), w = !g && Geheimtext.drin(wert)
            (self.nr, self.rolle, self.name, self.wert, self.rahmen, self.geheim, self.aus, self.fokus) = (nr, rolle, n ? Geheimtext.ersatz : Steuern.kurz(name), g || w ? "" : Steuern.kurz(wert), rahmen, g, aus, fokus)
            verdeckt = n || w
        }
        /// So geht es an die Seite, die Lage in Bildpunkten des Fotos.
        public func alsWert(_ s: Schirmbild) -> Wert {
            let r = s.imBild(rahmen)
            return .aus(["nr": .zahl(Double(nr)), "rolle": .text(rolle.rawValue), "name": .text(name), "wert": wert.isEmpty ? nil : .text(wert), "x": .zahl(r.midX.rounded()), "y": .zahl(r.midY.rounded()),
                         "b": .zahl(r.width.rounded()), "h": .zahl(r.height.rounded()), "geheim": geheim ? true : nil, "verdeckt": verdeckt ? true : nil, "aus": aus ? true : nil, "fokus": fokus ? true : nil,
                         "dialog": dialog ? true : nil, "draussen": s.zeigt(rahmen) ? nil : true])
        }
    }

    /// Eine Zeile, ohne Steuerzeichen, höchstens `n` Zeichen.
    public static func kurz(_ t: String, _ n: Int = 90) -> String {
        let z = t.unicodeScalars.map { CharacterSet.controlCharacters.contains($0) || CharacterSet.whitespacesAndNewlines.contains($0) ? " " : Character($0) }
        let s = String(z).split(separator: " ").joined(separator: " ")
        return s.count > n ? s.prefix(n - 1) + "…" : s
    }

    /// Sichtbares in Leserichtung und nummeriert. Doppeltes fällt weg: die Zeile, die dasselbe sagt wie ihr Text, zählt einmal.
    public static func ordne(_ roh: [Teil], hoechstens n: Int = teileHoechstens) -> [Teil] {
        var fest: [Teil] = []
        for t in roh where t.rolle != .text && t.rahmen.width >= 4 && t.rahmen.height >= 4 {
            if !fest.contains(where: { $0.name == t.name && $0.rahmen.insetBy(dx: -3, dy: -3).contains(CGPoint(x: t.rahmen.midX, y: t.rahmen.midY)) && ($0.rolle == t.rolle || t.rolle == .bild || t.rolle == .zeile || $0.rolle == .zeile) }) { fest.append(t) }
        }
        fest.removeAll { $0.name.isEmpty && ($0.rolle == .bild || $0.rolle == .zeile) }
        // Reicht der Platz nicht, bleibt, was zuerst kam: das Fenster vor der Menüleiste.
        var alle = Array(fest.prefix(n))
        for t in roh where t.rolle == .text && !t.name.isEmpty && alle.count < n {
            let mitte = CGPoint(x: t.rahmen.midX, y: t.rahmen.midY)
            if !alle.contains(where: { $0.rahmen.contains(mitte) && ($0.rolle == .text ? $0.name == t.name : $0.name.contains(t.name)) }) { alle.append(t) }
        }
        alle.sort { abs($0.rahmen.midY - $1.rahmen.midY) > 8 ? $0.rahmen.midY < $1.rahmen.midY : $0.rahmen.minX < $1.rahmen.minX }
        for i in alle.indices { alle[i].nr = i + 1 }
        return alle
    }

    // MARK: Darf er das?

    public enum Urteil: Equatable, Sendable {
        case frei
        /// Erst fragen. Das Ja gilt nur für genau diesen Namen.
        case frage(String)
        case nie(String)
    }
    /// Was unmittelbar vor der Handlung gilt, frisch abgelesen und nicht aus dem letzten Foto.
    public struct Umstand: Sendable {
        public var kennung: String, programm: String, titel: String, adresse: String, eigenes: Bool, ziel: Teil?, fokus: Teil?, standard: String, ja: String?
        public init(kennung: String = "", programm: String = "", titel: String = "", adresse: String = "", eigenes: Bool = false, ziel: Teil? = nil, fokus: Teil? = nil, standard: String = "", ja: String? = nil) {
            (self.kennung, self.programm, self.titel, self.adresse, self.eigenes, self.ziel, self.fokus, self.standard, self.ja) = (kennung, programm, titel, adresse, eigenes, ziel, fokus, standard, ja)
        }
    }

    static let geldSatz = "Kaufen und bezahlen bleibt bei Ihnen. Das drücke ich nicht.", geheimSatz = "Passwörter, PINs und Zahlungsdaten tippen Sie bitte selbst.",
               eigenSatz = "Mein eigenes Fenster und meine Freigaben bediene ich nicht.", endgueltigSatz = "Endgültig löschen überlasse ich Ihnen."

    public static func pruefe(_ h: Handlung, _ u: Umstand) -> Urteil {
        if case .programm(let n) = h { return gesperrt(kennung: "", programm: n).map(Urteil.nie) ?? .frei }
        if u.eigenes || u.kennung.hasPrefix("app.ion") { return .nie(eigenSatz) }
        if let s = gesperrt(kennung: u.kennung, programm: u.programm) ?? gesperrteSeite(titel: u.titel, adresse: u.adresse) { return .nie(s) }
        let r: Urteil
        switch h {
        case .warten, .scrollen, .programm: r = .frei
        case .klick(.rechts, _): r = .frei
        case .klick: r = klickt(u.ziel, u)
        case .ziehen: r = einstellungen(u) && geschuetzt(u.titel) ? .nie(eigenSatz) : u.ziel?.rolle == .regler ? klickt(u.ziel, u) : .frei
        case .tippen(let t, let wo, _, _):
            let feld = wo == nil ? u.fokus : u.ziel ?? u.fokus
            if feld?.geheim == true || u.fokus?.geheim == true || geheimerText(t) { return .nie(geheimSatz) }
            r = einstellungen(u) && geschuetzt(u.titel) && feld?.rolle != .suchfeld ? .nie(eigenSatz) : .frei
        case .taste(let k): r = taste(k, u)
        }
        if case .frage(let was) = r, let ja = u.ja, schlicht(ja) == schlicht(was) { return .frei }
        return r
    }

    private static func klickt(_ t: Teil?, _ u: Umstand) -> Urteil {
        guard let t else { return .frei }
        if einstellungen(u) {
            if geschuetzt(u.titel), t.rolle.stelltEin || t.rolle == .feld || t.rolle == .textfeld || (t.rolle == .knopf && !geschuetzt(t.name) && !["zuruck", "vorwarts", "back", "forward"].contains(schlicht(t.name))) { return .nie(eigenSatz) }
            if woerter(t.name).first == "leo" { return .nie(eigenSatz) }
            if t.rolle.stelltEin { return .frage(t.name.isEmpty ? "eine Einstellung ohne Beschriftung" : t.name) }
        }
        if t.rolle.feldartig || t.rolle == .text && t.name.count > 60 { return .frei }
        // Ein langer Link ist eine Überschrift und kein Knopf.
        if t.rolle == .link || t.rolle == .zeile || t.rolle == .text, woerter(t.name).count > 5 { return .frei }
        if t.name.isEmpty { return t.rolle == .knopf && (bote(u) || imNetz(u)) ? .frage("einen Knopf ohne Beschriftung") : .frei }
        return einstufung(t.name, u)
    }

    private static func taste(_ k: Tastendruck, _ u: Umstand) -> Urteil {
        let c = k.zusatz, z = k.zeichen, imText = u.fokus?.rolle.feldartig ?? false
        if c.contains(.befehl) {
            if z == "q", c.contains(.umschalt) || c.contains(.ctrl) || c.contains(.wahl) { return .nie("Abmelden und sperren überlasse ich Ihnen.") }
            if k.nummer == Tastendruck.esc { return .nie("Sofort beenden überlasse ich Ihnen.") }
            if k.nummer == Tastendruck.rueck || k.nummer == Tastendruck.entf {
                if c.contains(.wahl) || c.contains(.umschalt) { return .nie(endgueltigSatz) }
                return imText ? .frei : .frage("Löschen")
            }
            if k.nummer == Tastendruck.eingabe { return .frage("Absenden") }
            if z == "d", c.contains(.umschalt), bote(u) { return .frage("Senden") }
            if z == "v", u.fokus?.geheim == true { return .nie(geheimSatz) }
            return .frei
        }
        if k.nummer == Tastendruck.rueck || k.nummer == Tastendruck.entf { return imText || !(bote(u) || ["com.apple.finder", "com.apple.Photos", "com.apple.iCal", "com.apple.Notes", "com.apple.reminders"].contains(u.kennung)) ? .frei : .frage("Löschen") }
        if k.nummer == Tastendruck.leer, let f = u.fokus, !f.rolle.feldartig { return klickt(f, u) }
        guard k.nummer == Tastendruck.eingabe else { return .frei }
        if u.fokus?.geheim == true { return .frage("Anmelden") }
        if let f = u.fokus, f.rolle.feldartig {
            if f.rolle == .suchfeld || suchfeld(f.name) || c.contains(.umschalt) && f.rolle == .textfeld { return .frei }
            if !u.standard.isEmpty, case .nie(let s) = einstufung(u.standard, u) { return .nie(s) }
            // Im eigenen Text ist es nur eine neue Zeile. Im Netz und in Nachrichten schickt die Taste ab.
            if f.rolle == .textfeld, !bote(u), !imNetz(u) { return .frei }
            return .frage(u.standard.isEmpty ? "Absenden" : u.standard)
        }
        if let f = u.fokus, !f.name.isEmpty, [.knopf, .link, .menuepunkt].contains(f.rolle) { return klickt(f, u) }
        return u.standard.isEmpty ? .frei : einstufung(u.standard, u)
    }

    // MARK: Worte auf Knöpfen

    static func schlicht(_ t: String) -> String { Namenssuche.schlicht(t).split(separator: " ").joined(separator: " ") }
    static func woerter(_ t: String) -> [String] { Namenssuche.woerter(t) }

    private static let geld: Set<String> = ["kaufen", "kaufe", "bezahlen", "bezahle", "zahlungspflichtig", "kostenpflichtig", "bestellen", "uberweisen", "uberweisung", "spenden", "buy", "purchase", "pay", "checkout", "donate", "paypal"],
        geldFolgen = ["jetzt zahlen", "zahlen mit", "mit karte zahlen", "zur kasse", "place order", "order now", "apple pay", "google pay", "abo abschliessen", "mitgliedschaft abschliessen", "upgrade kaufen"],
        folgen: Set<String> = ["senden", "sende", "absenden", "abschicken", "verschicken", "schicken", "send", "submit", "posten", "post", "tweeten", "twittern", "veroffentlichen", "publish", "teilen", "share", "kommentieren", "hochladen", "upload",
            "loschen", "entfernen", "delete", "remove", "verwerfen", "discard", "leeren", "zurucksetzen", "reset", "uberschreiben", "ersetzen", "replace", "formatieren", "installieren", "install", "deinstallieren", "herunterladen", "download", "updaten",
            "abmelden", "ausloggen", "logout", "kundigen", "stornieren", "absagen", "zusagen", "annehmen", "akzeptieren", "accept", "zustimmen", "einwilligen", "bestatigen", "confirm", "unterschreiben", "registrieren", "abonnieren", "subscribe",
            "anrufen", "call", "drucken", "print", "freigeben", "erlauben", "allow", "zulassen", "aktivieren", "deaktivieren", "einschalten", "ausschalten", "neustart", "neustarten", "herunterfahren", "sperren", "beitreten", "folgen", "reservieren", "buchen", "zahlen"],
        folgenZwei = ["nicht sichern", "nicht speichern", "don t save", "sign out", "log out", "sign up", "konto erstellen", "neu starten", "sofort beenden", "gefallt mir", "in den papierkorb", "in den warenkorb", "jetzt aktualisieren", "delete account"]

    /// Was ein Knopf mit dieser Aufschrift anrichten kann.
    static func einstufung(_ name: String, _ u: Umstand = Umstand()) -> Urteil {
        let w = woerter(name), s = w.joined(separator: " "), m = Set(w)
        guard !w.isEmpty else { return .frei }
        if !m.isDisjoint(with: geld) || geldFolgen.contains(where: s.contains) || nurPreis(name) { return .nie(geldSatz) }
        if m.contains("endgultig") || s.contains("papierkorb leeren") || s.contains("papierkorb entleeren") || s.contains("sofort loschen") || s.contains("delete immediately") || s.contains("empty trash") { return .nie(endgueltigSatz) }
        // „Laden“ allein holt eine App aus dem Store, „Neu laden“ nur die Seite.
        if !m.isDisjoint(with: folgen) || s == "laden" || folgenZwei.contains(where: s.contains) { return .frage(kurz(name)) }
        if m.contains("antworten"), imNetz(u) || bote(u) && u.kennung != "com.apple.mail" { return .frage(kurz(name)) }
        if m.contains("ablehnen"), bote(u) || u.kennung == "com.apple.iCal" { return .frage(kurz(name)) }
        return .frei
    }
    /// Ein Knopf, auf dem nur ein Preis steht, ist ein Kaufknopf.
    private static func nurPreis(_ t: String) -> Bool {
        let s = t.lowercased().replacingOccurrences(of: "eur", with: "€").filter { !$0.isWhitespace }
        return (s.hasPrefix("€") || s.hasSuffix("€") || s.hasPrefix("$")) && s.contains(where: \.isNumber) && s.allSatisfy { $0.isNumber || "€$.,o".contains($0) }
    }

    private static func suchfeld(_ name: String) -> Bool { woerter(name).contains { $0.hasPrefix("such") || ["adressleiste", "search", "url", "spotlight", "finden", "filter"].contains($0) } }
    static func geheimesFeld(_ name: String) -> Bool {
        let w = woerter(name), s = w.joined(separator: " ")
        if w.contains(where: { q in ["passwort", "kennwort", "password", "passphrase", "passcode", "geheimzahl", "kartennummer", "kartenprufnummer", "prufziffer", "sicherheitscode", "kontonummer", "bestatigungscode", "einmalcode"].contains { q.hasPrefix($0) || q.hasSuffix($0) } }) { return true }
        if !Set(w).isDisjoint(with: ["pin", "tan", "cvc", "cvv", "cvc2", "cvv2", "iban", "bic", "puk", "otp", "kreditkarte", "ablaufdatum"]) { return true }
        return ["card number", "security code", "credit card", "expiry date", "recovery key", "seed phrase", "one time code", "karten nummer", "gultig bis"].contains(where: s.contains)
    }
    /// Kartennummer oder IBAN im Text selbst, egal wie das Feld heißt.
    static func geheimerText(_ t: String) -> Bool {
        var lauf = ""
        func karte(_ z: String) -> Bool {
            guard (13...19).contains(z.count), z.first != "0" else { return false }
            let s = z.reversed().enumerated().reduce(0) { s, p in
                let n = p.element.wholeNumberValue ?? 0, d = p.offset % 2 == 1 ? n * 2 : n
                return s + (d > 9 ? d - 9 : d)
            }
            return s % 10 == 0
        }
        for c in t + "." {
            if c.isASCII, c.isNumber { lauf.append(c) } else if c == " " || c == "-" { continue } else { if karte(lauf) { return true }; lauf = "" }
        }
        let k = Array(t.uppercased().filter { !$0.isWhitespace && $0 != "-" })
        guard k.count >= 15 else { return false }
        for i in 0...(k.count - 15) where k[i].isASCII && k[i].isLetter && k[i + 1].isASCII && k[i + 1].isLetter && k[i + 2].isNumber && k[i + 3].isNumber {
            for l in stride(from: min(34, k.count - i), through: 15, by: -1) where iban(Array(k[i..<(i + l)])) { return true }
        }
        return false
    }
    static func istIban(_ t: String) -> Bool { let k = Array(t.uppercased().filter { !$0.isWhitespace && $0 != "-" }); return k.count >= 15 && k.count <= 34 && iban(k) }
    private static func iban(_ k: [Character]) -> Bool {
        var r = 0
        for c in Array(k[4...]) + Array(k[..<4]) {
            guard c.isASCII, let a = c.asciiValue else { return false }
            if c.isNumber { r = (r * 10 + Int(a) - 48) % 97 } else if c.isLetter { r = (r * 100 + Int(a) - 55) % 97 } else { return false }
        }
        return r == 1
    }

    // MARK: Gesperrtes

    private static let netzprogramme = ["com.apple.Safari", "com.google.Chrome", "org.mozilla.", "com.microsoft.edgemac", "com.brave.", "company.thebrowser.", "com.operasoftware.", "com.vivaldi.", "com.duckduckgo."],
        boten = ["com.apple.mail", "com.apple.MobileSMS", "com.apple.FaceTime", "net.whatsapp.", "com.microsoft.Outlook", "com.microsoft.teams", "com.tinyspeck.", "ru.keepcoder.Telegram", "org.telegram.", "org.whispersystems.", "com.hnc.Discord", "us.zoom.", "com.readdle.", "org.mozilla.thunderbird", "com.facebook."]
    static func imNetz(_ u: Umstand) -> Bool { !u.adresse.isEmpty || netzprogramme.contains(where: u.kennung.hasPrefix) }
    static func bote(_ u: Umstand) -> Bool { boten.contains(where: u.kennung.hasPrefix) }
    /// Browser auf der Grundlage von Chromium zeigen ihren Inhalt erst, wenn jemand danach fragt.
    public static func istChromium(_ kennung: String) -> Bool { ["com.google.Chrome", "com.microsoft.edgemac", "com.brave.", "company.thebrowser.", "com.operasoftware.", "com.vivaldi."].contains(where: kennung.hasPrefix) }

    private static let kennwortSatz = "Programme für Passwörter fasse ich nicht an.", geldprogrammSatz = "Banking und Geldbörsen fasse ich nicht an.", befehlsSatz = "In ein Terminal gebe ich keine Befehle ein. Das bleibt bei Ihnen.", systemSatz = "Diese Abfrage kommt vom System. Die beantworten Sie bitte selbst."
    private static let sperre: [(String, [String], [String])] = [
        (kennwortSatz, ["com.apple.keychainaccess", "com.apple.Passwords", "com.agilebits.", "com.1password.", "com.bitwarden.", "org.keepassx", "com.keepassium", "com.lastpass.", "com.dashlane.", "me.proton.pass", "com.nordsec.nordpass", "in.sinew.", "com.markmcguill.strongbox"],
         ["schlusselbund", "schlusselbundverwaltung", "keychain", "passworter", "passwords", "1password", "bitwarden", "keepass", "keepassxc", "lastpass", "dashlane", "nordpass", "enpass", "strongbox"]),
        (geldprogrammSatz, ["com.starfinanz.", "com.moneymoney", "com.outbank", "de.outbank", "com.subsembly.", "de.buhl.finanz", "com.apple.wallet", "com.apple.PassKit", "com.ledger", "exodus-movement", "io.metamask", "com.electrum", "io.trezor"],
         ["banking", "onlinebanking", "starmoney", "moneymoney", "outbank", "finanzblick", "sparkasse", "volksbank", "wallet", "paypal", "metamask", "exodus", "electrum"]),
        (befehlsSatz, ["com.apple.Terminal", "com.googlecode.iterm2", "dev.warp.", "com.mitchellh.ghostty", "net.kovidgoyal.kitty", "org.alacritty", "io.alacritty", "co.zeit.hyper", "com.github.wez.", "com.apple.ScriptEditor2", "com.apple.Automator"],
         ["terminal", "iterm", "iterm2", "warp", "ghostty", "kitty", "alacritty", "skripteditor", "automator"]),
        (systemSatz, ["com.apple.SecurityAgent", "com.apple.LocalAuthentication", "com.apple.coreauth", "com.apple.UserNotificationCenter", "com.apple.universalAccessAuthWarn", "com.apple.CoreServicesUIAgent", "com.apple.authorizationhost", "com.apple.loginwindow"], ["securityagent", "loginwindow"])
    ]
    /// Programme, die Leo weder ansieht noch bedient.
    public static func gesperrt(kennung: String, programm: String) -> String? {
        let w = woerter(programm), k = kennung.lowercased()
        if k.hasPrefix("app.ion") || (kennung.isEmpty && w == ["leo"]) { return eigenSatz }
        if let s = Blickschutz.eigener(kennung: kennung, programm: programm) { return s }
        return sperre.first { s in (!k.isEmpty && s.1.contains { k.hasPrefix($0.lowercased()) }) || (!w.isEmpty && w.count < 4 && !Set(w).isDisjoint(with: s.2)) }?.0
    }

    /// Fragt hier das System selbst: Kennwort, Freigabe, Anmeldung? Davor tritt alles zurück, was Leo über den Bildschirm legt.
    public static func systemfrage(kennung: String, programm: String) -> Bool { gesperrt(kennung: kennung, programm: programm) == systemSatz }

    /// Solche Fenster kommen auch nicht mit aufs Foto, wenn sie nur im Hintergrund liegen.
    public static func unsichtbar(kennung: String, programm: String) -> Bool { Blickschutz.eigener(kennung: kennung, programm: programm) != nil || [kennwortSatz, geldprogrammSatz].contains(gesperrt(kennung: kennung, programm: programm)) }

    private static let geldseiten = ["dkb.de", "ing.de", "n26.com", "comdirect.de", "traderepublic.com", "scalable.capital", "paypal.com", "klarna.com", "klarna.de", "revolut.com", "wise.com", "stripe.com", "binance.com", "coinbase.com", "kraken.com", "bitpanda.com", "pay.google.com", "pay.amazon.de", "pay.amazon.com", "americanexpress.com", "flatex.de"],
        kennwortseiten = ["1password.com", "1password.eu", "bitwarden.com", "bitwarden.eu", "lastpass.com", "dashlane.com", "passwords.google.com", "pass.proton.me", "nordpass.com"]
    /// Seiten im Netz, auf denen Leo nichts zu suchen hat: Bank, Bezahlen, Passwörter.
    public static func gesperrteSeite(titel: String, adresse: String) -> String? {
        if let c = URLComponents(string: adresse), let host = c.host?.lowercased(), !host.isEmpty {
            func auf(_ l: [String]) -> Bool { l.contains { host == $0 || host.hasSuffix("." + $0) } }
            if auf(kennwortseiten) { return kennwortSatz }
            let teile = host.split(separator: ".").dropLast().flatMap { $0.split(separator: "-") }.map(String.init)
            if auf(geldseiten) || teile.contains(where: { t in t == "banking" || t == "onlinebanking" || t.hasPrefix("sparkasse") || t.hasPrefix("bankof") || (t.hasSuffix("bank") || t.hasSuffix("banken")) && !["datenbank", "bilddatenbank", "powerbank", "blutbank", "samenbank", "parkbank", "werkbank", "gartenbank"].contains(t) }) { return geldprogrammSatz }
            if !auf(["github.com", "gitlab.com"]) {
                let pfad = c.path.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber }).map(String.init)
                if !Set(pfad).isDisjoint(with: ["checkout", "kasse", "payment", "payments", "zahlung", "bezahlen", "bezahlung"]) { return "Auf einer Bezahlseite klicke ich nichts an. Das bleibt bei Ihnen." }
            }
            return nil
        }
        let s = schlicht(titel)
        return ["online banking", "onlinebanking", "zur kasse", "paypal"].contains(where: s.contains) ? geldprogrammSatz : nil
    }

    static func einstellungen(_ u: Umstand) -> Bool { u.kennung == "com.apple.systempreferences" || u.kennung == "com.apple.controlcenter" }
    /// Seiten der Systemeinstellungen, auf denen es um Freigaben, Konten und Kennwörter geht. Ansehen und weiterblättern ja, verstellen nie.
    static func geschuetzt(_ titel: String) -> Bool {
        let s = schlicht(titel)
        return ["datenschutz", "bedienungshilfen", "bildschirmaufnahme", "systemaudioaufnahme", "eingabemonitoring", "eingabeuberwachung", "automation", "festplattenvollzugriff", "dateien und ordner", "passwort", "benutzer gruppen", "benutzer innen", "apple account", "apple id", "wallet", "anmeldeobjekte", "gerateverwaltung", "mikrofon", "kamera", "entwicklertools",
                "privacy", "accessibility", "screen recording", "input monitoring", "full disk access", "password", "users groups", "login items", "device management", "microphone", "camera", "developer tools"].contains(where: s.contains)
    }

    /// Zeilenumbrüche schickt mancher Empfänger gleich ab. Sie bleiben nur, wo sie sicher eine neue Zeile sind.
    /// Steht `soll` unmittelbar vor der Schreibmarke? Manches Programm macht aus geraden Anführungszeichen runde; das ist noch derselbe Text.
    public static func stehtDavor(_ vor: String, _ soll: String) -> Bool {
        func gleich(_ t: String) -> String {
            var s = t.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n").replacingOccurrences(of: "\u{a0}", with: " ")
            for z in ["„", "“", "”", "«", "»"] { s = s.replacingOccurrences(of: z, with: "\"") }
            for z in ["‚", "‘", "’"] { s = s.replacingOccurrences(of: z, with: "'") }
            return s
        }
        return !soll.isEmpty && gleich(vor).hasSuffix(gleich(soll))
    }
    /// So oft muss die Rücktaste gedrückt werden, damit `t` weg ist.
    public static func rueckschritte(_ t: String) -> Int { t.replacingOccurrences(of: "\r\n", with: "\n").count }

    public static func tippbar(_ t: String, _ u: Umstand) -> String {
        let mehrzeilig = (u.ziel ?? u.fokus)?.rolle == .textfeld && !bote(u) && !imNetz(u)
        let s = t.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        return String(String.UnicodeScalarView(s.unicodeScalars.compactMap { z -> Unicode.Scalar? in
            if z == "\n" || z == "\t" { return mehrzeilig ? z : " " }
            return CharacterSet.controlCharacters.contains(z) ? nil : z
        }))
    }
}

// MARK: Tasten

/// Eine Taste mit Zusatztasten. Buchstaben bleiben Zeichen, denn wo „z“ liegt, weiß nur die eingestellte Tastatur.
public struct Tastendruck: Equatable, Sendable {
    public enum Zusatz: String, CaseIterable, Sendable { case befehl, umschalt, wahl, ctrl }
    public var nummer: UInt16?, zeichen: Character?, zusatz: Set<Zusatz>
    public static let eingabe: UInt16 = 36, tab: UInt16 = 48, leer: UInt16 = 49, rueck: UInt16 = 51, esc: UInt16 = 53, entf: UInt16 = 117
    public init(nummer: UInt16? = nil, zeichen: Character? = nil, _ zusatz: Set<Zusatz> = []) { (self.nummer, self.zeichen, self.zusatz) = (nummer, zeichen, zusatz) }

    private static let zusaetze: [String: Zusatz] = ["befehl": .befehl, "befehlstaste": .befehl, "cmd": .befehl, "command": .befehl, "⌘": .befehl, "umschalt": .umschalt, "umschalttaste": .umschalt, "shift": .umschalt, "⇧": .umschalt,
        "wahl": .wahl, "wahltaste": .wahl, "option": .wahl, "alt": .wahl, "opt": .wahl, "⌥": .wahl, "ctrl": .ctrl, "control": .ctrl, "steuerung": .ctrl, "strg": .ctrl, "⌃": .ctrl]
    private static let tasten: [String: UInt16] = ["eingabe": 36, "eingabetaste": 36, "enter": 36, "return": 36, "zeilenschalter": 36, "tab": 48, "tabulator": 48, "tabulatortaste": 48, "leer": 49, "leertaste": 49, "space": 49, "rück": 51, "rücktaste": 51, "rückschritt": 51, "backspace": 51, "löschen": 51, "löschtaste": 51,
        "entf": 117, "entfernen": 117, "delete": 117, "esc": 53, "escape": 53, "links": 123, "pfeillinks": 123, "left": 123, "rechts": 124, "pfeilrechts": 124, "right": 124, "runter": 125, "unten": 125, "pfeilrunter": 125, "pfeilunten": 125, "down": 125, "hoch": 126, "oben": 126, "pfeilhoch": 126, "pfeiloben": 126, "up": 126,
        "bildauf": 116, "seitehoch": 116, "pageup": 116, "bildab": 121, "seiterunter": 121, "pagedown": 121, "pos1": 115, "home": 115, "anfang": 115, "ende": 119, "end": 119,
        "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111]

    /// „Befehl Umschalt S“, „cmd+s“, „⌘Z“, „Pfeil nach unten“, „Eingabe“.
    public init?(gesagt t: String) {
        var s = t.lowercased()
        for z in ["⌘", "⇧", "⌥", "⌃"] { s = s.replacingOccurrences(of: z, with: " \(z) ") }
        // „cmd++“ meint das Pluszeichen, sonst trennt es nur. Ebenso der Strich.
        let zeichen = s.hasSuffix("++") || s == "+" || s.hasSuffix(" plus") ? "+" : s.hasSuffix("+-") || s.hasSuffix(" -") || s.hasSuffix("minus") ? "-" : nil
        var rest: [String] = [], zu: Set<Zusatz> = []
        for w in s.split(whereSeparator: { $0 == "+" || $0 == " " || $0 == "," || $0 == "-" && s.count > 1 }).map(String.init) {
            if let z = Self.zusaetze[w] { zu.insert(z) } else if !["die", "taste", "und", "nach", "plus", "minus", "auf"].contains(w) || rest.first == "bild" { rest.append(w) }
        }
        if let zeichen { rest.append(zeichen) }
        let k = rest.joined()
        if let n = Self.tasten[k] ?? (k.hasSuffix("taste") ? Self.tasten[String(k.dropLast(5))] : nil) { self.init(nummer: n, zu) } else if k.count == 1, let c = k.first { self.init(zeichen: c, zu) } else { return nil }
    }

    /// Nummern der Buchstabentasten auf einer amerikanischen Tastatur, falls das System die eingestellte nicht verrät.
    public static let amerikanisch: [Character: UInt16] = ["a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38, "k": 40, ",": 43, "/": 44, "n": 45, "m": 46, ".": 47]
}

// MARK: Bild und Bildschirm

/// Rechnet zwischen den Bildpunkten des Fotos und den Punkten des Schreibtischs um. Beide zählen von oben links; der zweite Bildschirm darf links daneben liegen.
public struct Schirmbild: Equatable, Sendable {
    public var schirm: CGRect, breite: Double, hoehe: Double
    public init(schirm: CGRect, breite: Double, hoehe: Double) { (self.schirm, self.breite, self.hoehe) = (schirm, max(1, breite), max(1, hoehe)) }
    /// `nil`, wenn die Stelle neben dem Bild liegt. Der äußerste Rand zählt noch dazu.
    public func punkt(_ x: Double, _ y: Double) -> CGPoint? {
        guard x.isFinite, y.isFinite, x >= 0, y >= 0, x <= breite, y <= hoehe else { return nil }
        return CGPoint(x: min(schirm.maxX - 1, schirm.minX + x / breite * schirm.width), y: min(schirm.maxY - 1, schirm.minY + y / hoehe * schirm.height))
    }
    /// Liegt die Mitte auf dem Bild? Auf einem Ausschnitt fehlt zum Beispiel die Menüleiste.
    public func zeigt(_ r: CGRect) -> Bool { r.midX >= schirm.minX && r.midX <= schirm.maxX && r.midY >= schirm.minY && r.midY <= schirm.maxY }
    public func imBild(_ r: CGRect) -> CGRect {
        let fx = breite / max(1, schirm.width), fy = hoehe / max(1, schirm.height)
        return CGRect(x: (r.minX - schirm.minX) * fx, y: (r.minY - schirm.minY) * fy, width: r.width * fx, height: r.height * fy)
    }
}

// MARK: Übernahme

/// Eine Übernahme gilt für einen Auftrag. Sie endet mit ihm, beim Anhalten, nach langer Stille und spätestens nach einer Viertelstunde.
public struct Uebernahme: Equatable, Sendable {
    public static let schritte = 60, stille = 120.0, dauer = 900.0
    public let id: String, beginn: Date
    public private(set) var zuletzt: Date, getan = 0, ende: String?
    public init(_ id: String, _ jetzt: Date) { (self.id, beginn, zuletzt) = (id, jetzt, jetzt) }
    public func laeuft(_ jetzt: Date) -> Bool { ende == nil && jetzt.timeIntervalSince(zuletzt) < Self.stille && jetzt.timeIntervalSince(beginn) < Self.dauer }
    /// Vor jedem Blick und jeder Handlung. Eine fremde oder beendete Übernahme tut nichts mehr.
    public mutating func weiter(_ mit: String?, _ jetzt: Date, tut: Bool) throws {
        guard mit == id, laeuft(jetzt) else { throw LeoFehler("abgebrochen", ende == "nutzer" ? "Sie haben übernommen, ich halte an." : "Die Übernahme ist beendet.") }
        zuletzt = jetzt
        guard tut else { return }
        guard getan < Self.schritte else { throw LeoFehler("abgebrochen", "Das waren zu viele Schritte auf einmal. Ich höre hier auf.") }
        getan += 1
    }
    public mutating func halt(_ grund: String) { if ende == nil { ende = grund } }
    /// Solange der Nutzer selbst dran ist, läuft die Stille nicht ab.
    public mutating func ruhe(_ jetzt: Date) { if ende == nil { zuletzt = jetzt } }
}

extension Steuern {
    /// Beruht die Handlung noch auf dem, was gerade zu sehen ist? `nil` heißt ja.
    public static func ueberholt(_ blick: Double?, letzter: Int, selbesFenster: Bool, vorn: String) -> String? {
        if let b = blick, b != Double(letzter) { return "Das Bild ist nicht mehr aktuell." }
        return selbesFenster ? nil : "Inzwischen liegt \(vorn.isEmpty ? "etwas anderes" : vorn) vorn."
    }
}

/// Merkt, ob der Nutzer selbst eingreift. Ein Stoß gegen den Tisch bewegt die Maus auch, deshalb zählt erst ein echtes Stück Weg.
public struct Eingriff: Sendable {
    public static let weg = 14.0, fenster = 0.6, schonzeit = 0.7
    private var summe = 0.0, letzte = -Double.infinity
    private let beginn: Double
    public init(_ jetzt: Double) { beginn = jetzt }
    public mutating func maus(_ dx: Double, _ dy: Double, _ jetzt: Double) -> Bool {
        guard jetzt - beginn > Self.schonzeit else { return false }
        if jetzt - letzte > Self.fenster { summe = 0 }
        letzte = jetzt
        summe += abs(dx) + abs(dy)
        return summe > Self.weg
    }
    /// Klick, Rad oder Taste. Escape gilt sofort, alles andere erst nach der Schonzeit, damit das Ende des Befehls selbst nicht zählt.
    public func taste(esc: Bool, _ jetzt: Double) -> Bool { esc || jetzt - beginn > Self.schonzeit }
}

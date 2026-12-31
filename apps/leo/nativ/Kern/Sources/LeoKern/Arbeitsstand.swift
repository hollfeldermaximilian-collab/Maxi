import Foundation

/// „Wo war ich?“: was von einem offenen Fenster gemerkt werden darf. Dieselben Regeln wie auf dem PC (`Windows/Kern/Arbeitsstand.cs`).
/// Im Zweifel lieber nur der Name des Programms: Bank, Kennwörter, private Fenster, Nachrichten und Titel mit Zugangs- oder Kontodaten bleiben ganz draußen.
public enum Arbeitsstand {
    public struct Eintrag: Equatable, Sendable {
        public let programm: String, titel: String, datei: String, adresse: String
        public init(programm: String, titel: String = "", datei: String = "", adresse: String = "") { (self.programm, self.titel, self.datei, self.adresse) = (programm, titel, datei, adresse) }
    }
    /// Titel und Seiten höchstens so lang.
    static let hoechstens = 160

    /// Browser, deren Tabs das System über AppleScript nennt und die dabei sagen, ob ein Fenster privat ist.
    public static let mitTabs = ["com.google.Chrome", "com.microsoft.edgemac", "com.brave.Browser", "com.vivaldi.Vivaldi", "org.chromium.Chromium"]
    private static let browser = mitTabs + ["com.apple.Safari", "com.apple.SafariTechnologyPreview", "org.mozilla.firefox", "company.thebrowser.Browser", "com.operasoftware.Opera", "com.duckduckgo.macos.browser", "com.kagi.kagimacOS", "app.zen-browser.zen", "io.gitlab.librewolf-community"]
    private static let niemals = ["org.torproject.", "com.apple.dock", "com.apple.controlcenter", "com.apple.notificationcenterui", "com.apple.screencaptureui"]
    private static let gespraeche = ["net.whatsapp.", "org.whispersystems.signal", "ru.keepcoder.Telegram", "org.telegram.", "com.hnc.Discord", "com.tinyspeck.slack", "com.microsoft.teams", "ch.threema.", "com.skype.", "com.facebook.archon", "com.apple.MobileSMS", "com.apple.FaceTime", "com.apple.mail", "com.microsoft.Outlook", "org.mozilla.thunderbird", "com.readdle.", "us.zoom.", "com.webex.", "com.cisco.webex"]
    private static let gespraechsnamen: Set<String> = ["whatsapp", "signal", "telegram", "discord", "slack", "teams", "threema", "skype", "messenger", "viber", "wire", "nachrichten", "messages", "outlook", "thunderbird", "mail", "facetime", "zoom", "webex"]
    private static let privat = ["inprivate", "inkognito", "incognito", "privates fenster", "privater modus", "privates surfen", "private browsing", "private window", "private navigation"]
    private static let geheim: Set<String> = ["passwort", "passworter", "password", "passwords", "kennwort", "kennworter", "zugangsdaten", "geheimzahl", "tan", "pin", "puk", "iban", "kreditkarte", "kontoauszug", "kontoauszuge", "kontonummer", "depotauszug", "recovery", "seed", "login", "anmelden", "anmeldung", "einloggen", "diagnose", "befund", "arztbrief"]
    private static let schluessel: Set<String> = ["token", "session", "sessionid", "auth", "oauth", "signature", "sig", "key", "apikey", "code", "secret", "reset", "verify", "logout"]

    private static func einer(_ l: [String], _ kennung: String) -> Bool { let k = kennung.lowercased(); return !k.isEmpty && l.contains { k.hasPrefix($0.lowercased()) } }
    public static func istBrowser(_ kennung: String) -> Bool { einer(browser, kennung) }
    /// Nennt der Titel das Fenster privat?
    static func istPrivat(_ titel: String) -> Bool { let s = " " + Steuern.woerter(titel).joined(separator: " ") + " "; return privat.contains { s.contains(" \($0) ") } }
    /// Steht etwas darin, das nirgends liegen bleiben soll?
    public static func heikel(_ text: String) -> Bool {
        let w = Steuern.woerter(text)
        return istPrivat(text) || !geheim.isDisjoint(with: w) || Steuern.gesperrteSeite(titel: text, adresse: "") != nil
    }

    /// nil heißt: nichts merken. `offen` sagt, ob sicher ist, dass das Fenster kein privates ist.
    public static func aus(kennung: String, programm: String, titel: String, datei: String = "", adresse: String = "", offen: Bool = true) -> Eintrag? {
        let name = kurz(programm)
        if name.isEmpty || einer(niemals, kennung) || Steuern.unsichtbar(kennung: kennung, programm: name) || Steuern.gesperrt(kennung: kennung, programm: name)?.hasPrefix("Diese Abfrage") == true { return nil }
        let nur = Eintrag(programm: name)
        // Bei Browsern verrät nicht jeder Titel, ob das Fenster ein privates ist. Ohne diese Gewissheit bleibt es beim Namen des Programms.
        if istBrowser(kennung) || !adresse.isEmpty {
            if !offen || adresse.isEmpty { return nur }
            guard let u = seite(adresse), !heikel(titel), Steuern.gesperrteSeite(titel: titel, adresse: u) == nil else { return nil }
            return Eintrag(programm: name, titel: kurz(titel), adresse: u)
        }
        let w = Steuern.woerter(name)
        if einer(gespraeche, kennung) || (!w.isEmpty && w.count < 4 && !gespraechsnamen.isDisjoint(with: w)) { return nur }
        if heikel(titel) || heikel((datei as NSString).lastPathComponent) { return nil }
        return Eintrag(programm: name, titel: kurz(titel), datei: datei.hasPrefix("/") && !datei.hasPrefix("//") && datei.count < 500 ? datei : "")
    }

    /// Nur gewöhnliche Seiten, und keine Adresse, die selbst ein Schlüssel ist.
    public static func seite(_ adresse: String) -> String? {
        guard adresse.count <= 900, var c = URLComponents(string: adresse), ["https", "http"].contains(c.scheme?.lowercased() ?? ""), let host = c.host, !host.isEmpty, c.user == nil, !["localhost", "127.0.0.1", "[::1]", "::1"].contains(host) else { return nil }
        let w = Set(Steuern.woerter(c.path + " " + (c.query ?? "")))
        guard w.isDisjoint(with: schluessel), w.isDisjoint(with: geheim) else { return nil }
        c.fragment = nil
        return c.string
    }
    private static func kurz(_ t: String) -> String { String(t.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(hoechstens)) }
}

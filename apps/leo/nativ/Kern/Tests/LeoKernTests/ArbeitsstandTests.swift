import Foundation
import Testing
@testable import LeoKern

/// Was „Wo war ich?“ merken darf. Dieselben Fälle wie `ArbeitsstandProben.cs`; alles erfunden.
struct ArbeitsstandTests {
    @Test func merktGewoehnliches() {
        #expect(Arbeitsstand.aus(kennung: "com.microsoft.Word", programm: "Microsoft Word", titel: "Angebot.docx", datei: "/Users/x/Angebot.docx") == .init(programm: "Microsoft Word", titel: "Angebot.docx", datei: "/Users/x/Angebot.docx"))
        #expect(Arbeitsstand.aus(kennung: "com.microsoft.Excel", programm: "Microsoft Excel", titel: "Datenbank Pflanzen.xlsx")?.titel == "Datenbank Pflanzen.xlsx")
        #expect(Arbeitsstand.aus(kennung: "com.microsoft.Word", programm: "Word", titel: "A", datei: "//fremd/x")?.datei == "")
    }
    @Test func merktHeiklesNie() {
        for (k, n, t) in [("org.keepassxc.keepassxc", "KeePassXC", "Datenbank"), ("com.starfinanz.x", "StarMoney", "Umsätze"), ("com.microsoft.Word", "Word", "Meine Passwörter.docx"), ("com.apple.Preview", "Vorschau", "Kontoauszug März.pdf"), ("com.apple.TextEdit", "TextEdit", "PIN und TAN.txt"), ("x.y", "Lesezeichen", "Online-Banking - Waldbank"), ("org.torproject.torbrowser", "Tor Browser", "Irgendwas"), ("com.apple.SecurityAgent", "SecurityAgent", "Abfrage"), ("", "", "Ohne Namen")] {
            #expect(Arbeitsstand.aus(kennung: k, programm: n, titel: t) == nil, "\(n)")
        }
        #expect(Arbeitsstand.aus(kennung: "com.apple.Preview", programm: "Vorschau", titel: "Seite 1", datei: "/Users/x/Befund.pdf") == nil)
    }
    @Test func nenntHierNurDasProgramm() {
        for (k, n, t) in [("net.whatsapp.WhatsApp", "WhatsApp", "Lena"), ("com.apple.mail", "Mail", "Treffen"), ("com.apple.Safari", "Safari", "Pilze bestimmen"), ("com.google.Chrome", "Google Chrome", "Pilze bestimmen"), ("org.mozilla.firefox", "Firefox", "Privates Fenster")] {
            #expect(Arbeitsstand.aus(kennung: k, programm: n, titel: t) == .init(programm: n), "\(n)")
        }
    }
    @Test func tabs() {
        func u(_ u: String, _ t: String = "Seite", _ offen: Bool = true) -> String? { Arbeitsstand.aus(kennung: "com.google.Chrome", programm: "Chrome", titel: t, adresse: u, offen: offen)?.adresse }
        #expect(u("https://beispiel.test/pilze?art=2#oben") == "https://beispiel.test/pilze?art=2")
        #expect(u("https://beispiel.test/", "Seite", false) == "")
        for x in ["https://www.waldbank.de/konto", "https://meine.dkb.de/", "https://beispiel.test/kasse", "https://beispiel.test/a?token=abc", "https://beispiel.test/passwort/neu", "https://ich:du@beispiel.test/", "file:///x.txt", "javascript:alert(1)", "http://localhost:3000/", "https://vault.bitwarden.com/"] { #expect(u(x) == nil, "\(x)") }
        #expect(u("https://beispiel.test/", "Neuer Inkognito-Tab") == nil)
    }
}

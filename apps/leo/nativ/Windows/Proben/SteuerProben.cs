using System.Buffers.Binary;
using System.Text;
using Xunit;
using static Leo.Steuern;

namespace Leo.Proben;

/// <summary>Dieselben Fälle wie <c>SteuernTests.swift</c>, dazu, was nur Windows kennt.</summary>
public class SteuerProben
{
    private static void Frei(Handlung h, Umstand u, string was = "") => Assert.True(Pruefe(h, u) == Urteil.Frei, was + ": " + Pruefe(h, u));
    private static void Frage(Handlung h, Umstand u, string name) => Assert.Equal(Urteil.Frage(name), Pruefe(h, u));
    private static void Nie(Handlung h, Umstand u, string was = "") { var r = Pruefe(h, u); Assert.True(r.Art == Urteil.Sorte.Nie && r.Satz.Length > 0, "nicht gesperrt: " + was + " " + r); }
    private static readonly Handlung klick = new Handlung.Klicken(Klick.Einfach, new(1));
    private static Umstand Auf(string name, Rolle r = Rolle.Knopf, string kennung = "notepad", string titel = "", string adresse = "", string? ja = null) => new(kennung, "Probe", titel, adresse, Ziel: new(r, name), Ja: ja);
    private static Handlung.Taste K(string s) => new(Tastendruck.Gesagt(s) ?? throw new ArgumentException(s));

    [Fact] public void HandlungAusDerSeite()
    {
        Assert.Equal(new Handlung.Klicken(Klick.Einfach, new(7)), Lies(Wert.O(("tun", "klick"), ("nr", 7))));
        Assert.Equal(new Handlung.Klicken(Klick.Doppelt, new(0, 12.5, 0)), Lies(Wert.O(("tun", "doppelklick"), ("x", 12.5), ("y", 0))));
        Assert.Equal(new Handlung.Klicken(Klick.Rechts, new(3)), Lies(Wert.O(("tun", "rechtsklick"), ("nr", "3"))));
        Assert.Equal(new Handlung.Ziehen(new(1), new(0, 40, 50)), Lies(Wert.O(("tun", "ziehen"), ("nr", 1), ("nachX", 40), ("nachY", 50))));
        Assert.Equal(new Handlung.Scrollen(Richtung.Runter, 8, null), Lies(Wert.O(("tun", "scrollen"))));
        Assert.Equal(new Handlung.Scrollen(Richtung.Hoch, 60, null), Lies(Wert.O(("tun", "scrollen"), ("richtung", "hoch"), ("menge", 9000))));
        Assert.Equal(new Handlung.Tippen("", null, false, " Satz."), Lies(Wert.O(("tun", "tippen"), ("zurueck", " Satz."))));
        Assert.Throws<LeoFehler>(() => Lies(Wert.O(("tun", "tippen"))));
        Assert.Throws<LeoFehler>(() => Lies(Wert.O(("tun", "tippen"), ("zurueck", "a"), ("nr", 2))));
        Assert.True(Steuern.StehtDavor("Er sagte „Hallo“.\r\nBis bald.", "\"Hallo\".\nBis bald."));
        Assert.False(Steuern.StehtDavor("Bis bald. Gruß", "Bis bald."));
        Assert.False(Steuern.StehtDavor("irgendwas", ""));
        Assert.Equal(4, Steuern.Rueckschritte("ä\r\nß."));
        Assert.Equal(new Handlung.Tippen(" Hallo ", new(2), true), Lies(Wert.O(("tun", "tippen"), ("text", " Hallo "), ("nr", 2), ("ersetzen", true))));
        Assert.Equal(new Handlung.Warten(5), Lies(Wert.O(("tun", "warten"), ("sekunden", 99))));
        foreach (var w in new[] { Wert.Leer, Wert.O(("tun", "klick")), Wert.O(("tun", "klick"), ("x", 4)), Wert.O(("tun", "klick"), ("x", -4), ("y", 3)), Wert.O(("tun", "klick"), ("nr", 0)), Wert.O(("tun", "ziehen"), ("nr", 1)), Wert.O(("tun", "scrollen"), ("richtung", "schräg")),
            Wert.O(("tun", "tippen")), Wert.O(("tun", "tippen"), ("text", "")), Wert.O(("tun", "tippen"), ("text", new string('a', 2001))), Wert.O(("tun", "taste"), ("taste", "Quark")), Wert.O(("tun", "programm")), Wert.O(("tun", "löschen"), ("nr", 1)) })
            Assert.Throws<LeoFehler>(() => Lies(w));
    }

    /// <summary>Eine Handlung gilt nur für den Blick, auf dem sie beruht, und nur für das Fenster darunter.</summary>
    [Fact] public void VorbedingungBlickUndFenster()
    {
        Assert.Null(Steuern.Ueberholt(7, 7, true, "Editor"));
        Assert.Null(Steuern.Ueberholt(null, 7, true, "Editor"));
        Assert.Contains("nicht mehr aktuell", Steuern.Ueberholt(6, 7, true, "Editor"));
        Assert.Contains("nicht mehr aktuell", Steuern.Ueberholt(8, 7, true, "Editor"));
        Assert.Contains("Editor", Steuern.Ueberholt(7, 7, false, "Editor"));
        Assert.Contains("etwas anderes", Steuern.Ueberholt(7, 7, false, ""));
    }
    [Fact] public void TastenAufDeutsch()
    {
        static Tastendruck? t(string s) => Tastendruck.Gesagt(s);
        Assert.Equal(new Tastendruck(Tastendruck.Eingabe), t("Eingabe"));
        Assert.Equal(t("Enter"), t("die Eingabetaste"));
        Assert.Equal(0x28, t("Pfeil nach unten")?.Nummer);
        Assert.Equal(0x21, t("Bild auf")?.Nummer);
        Assert.Equal(0x74, t("F5")?.Nummer);
        Assert.Equal(new Tastendruck(0, 's', Zusatz.Strg), t("Strg S"));
        Assert.Equal(t("Strg S"), t("Befehl S"));
        Assert.Equal(new Tastendruck(0, 'z', Zusatz.Strg | Zusatz.Umschalt), t("ctrl+shift+z"));
        Assert.Equal(new Tastendruck(Tastendruck.F4, null, Zusatz.Alt), t("Alt+F4"));
        Assert.Equal(new Tastendruck(Tastendruck.Tab, null, Zusatz.Strg), t("Strg-Tab"));
        Assert.Equal(new Tastendruck(0, '+', Zusatz.Strg), t("strg++"));
        Assert.Equal(new Tastendruck(0, '-', Zusatz.Strg), t("Strg Minus"));
        Assert.Equal(new Tastendruck(0, null, Zusatz.Win), t("Windowstaste"));
        foreach (var s in new[] { "Strg", "", "irgendwas" }) Assert.Null(t(s));
    }

    [Fact] public void TastenMitFolgen()
    {
        Umstand text = new("notepad", Titel: "Notiz", Fokus: new(Rolle.Textfeld, "")), explorer = new("explorer", Titel: "Downloads"), suche = new("chrome", Fokus: new(Rolle.Feld, "Adress- und Suchleiste")),
            formular = new("chrome", Adresse: "https://beispiel.test/kontakt", Fokus: new(Rolle.Feld, "Adresse")), chat = new("whatsapp", Fokus: new(Rolle.Textfeld, "Nachricht"));
        foreach (var s in new[] { "Tab", "Escape", "Pfeil runter", "Strg C", "Strg T", "Strg Z", "Alt F4", "Rücktaste", "Strg Rücktaste", "Strg D" }) Frei(K(s), text, s);
        Frei(K("Eingabe"), text, "neue Zeile im eigenen Text");
        Frei(K("Eingabe"), suche, "suchen");
        Frage(K("Eingabe"), formular, "Absenden");
        Frage(K("Eingabe"), chat, "Absenden");
        Frei(K("Umschalt Eingabe"), chat);
        Frage(K("Strg Eingabe"), chat, "Absenden");
        Frage(K("Entf"), explorer, "Löschen");
        Frage(K("Strg D"), explorer, "Löschen");
        Nie(K("Umschalt Entf"), explorer, "am Papierkorb vorbei");
        Nie(K("Windows L"), text, "sperren");
        Nie(K("Windows R"), text, "Ausführen");
        Nie(K("Windows X"), text, "Verwaltungsmenü");
        Frei(K("Windows E"), text);
        Frei(K("Windows Pfeil links"), text);
        Nie(K("Strg Alt Entf"), text);
        Nie(K("Alt F4"), new("explorer"), "Schreibtisch: herunterfahren");
        Nie(K("Strg V"), new("notepad", Fokus: new(Rolle.Kennwort, "")), "in ein Kennwortfeld einsetzen");
        Frage(K("Alt S"), new("outlook", Fokus: new(Rolle.Textfeld, "Nachricht")), "Senden");
        Frage(K("Eingabe"), new("searchhost", Fokus: new(Rolle.Suchfeld, "Suchfeld")), "Öffnen");
        Frage(K("Eingabe"), new("explorer", Titel: "Downloads", Fokus: new(Rolle.Feld, "Adressleiste")), "Öffnen");
        // Die Eingabetaste drückt den Knopf, der im Fenster vorgegeben ist.
        Frage(K("Eingabe"), new("explorer", Titel: "Datei löschen", Standard: "Löschen"), "Löschen");
        Nie(K("Eingabe"), new("winstore.app", Fokus: new(Rolle.Feld, "Menge"), Standard: "Jetzt kaufen"), "Kaufknopf hinter einem Feld");
        Frage(K("Leertaste"), new("notepad", Fokus: new(Rolle.Knopf, "Senden")), "Senden");
    }

    [Fact] public void GeldNieUndFolgenMitJa()
    {
        foreach (var n in new[] { "Kaufen", "Jetzt kaufen", "Zahlungspflichtig bestellen", "Zur Kasse", "Mit PayPal", "Bezahlen", "4,99 €", "€ 12", "Überweisen", "Buy now", "Kostenpflichtig buchen" }) { Nie(klick, Auf(n), n); Nie(klick, Auf(n, ja: n), n + ", auch nicht mit Ja"); }
        Frei(klick, Auf("Warum Sie jetzt lieber kein Gold kaufen sollten", Rolle.Link), "eine Überschrift ist kein Kaufknopf");
        Frei(klick, Auf("Verkaufszahlen"));
        foreach (var n in new[] { "Senden", "Löschen", "Veröffentlichen", "Installieren", "Abmelden", "Teilen …", "In den Papierkorb verschieben", "Nicht speichern", "Alle akzeptieren", "Neu starten …", "Konto erstellen", "Als Administrator ausführen", "Task beenden" }) Frage(klick, Auf(n), n);
        foreach (var n in new[] { "Weiter", "Neu laden", "Öffnen", "Suchen", "Anmelden", "Abbrechen", "Bluetooth", "Ablehnen", "Nur notwendige" }) Frei(klick, Auf(n), n);
        Frei(klick, Auf("Senden", ja: "senden"), "das Ja gilt");
        Frage(klick, Auf("Löschen", ja: "Senden"), "Löschen");
        Nie(klick, Auf("Papierkorb leeren", ja: "Papierkorb leeren"), "endgültig");
        Nie(klick, Auf("Endgültig löschen"), "endgültig");
        Frage(klick, Auf("Ablehnen", kennung: "ms-teams"), "Ablehnen");
        Frage(klick, Auf("", kennung: "msedge"), "einen Knopf ohne Beschriftung");
        Frei(klick, Auf(""));
        Frei(new Handlung.Klicken(Klick.Rechts, new(1)), Auf("Senden"), "ein Menü öffnen ist noch nichts");
    }

    [Fact] public void GesperrteProgrammeUndSeiten()
    {
        foreach (var (k, n) in new[] { ("1password", "1Password"), ("bitwarden", "Bitwarden"), ("keepassxc", "KeePassXC"), ("starmoney", "StarMoney"), ("windowsterminal", "Terminal"), ("cmd", "Eingabeaufforderung"), ("powershell", "Windows PowerShell"), ("regedit", "Registrierungs-Editor"), ("consent", ""), ("taskmgr", "") })
        {
            Assert.NotNull(Gesperrt(k, ""));
            Nie(new Handlung.Warten(1), new(k, n), k);
            if (n.Length > 0 && n != "Registrierungs-Editor") Nie(new Handlung.Programm(n), new(), n);
        }
        Nie(new Handlung.Tippen("calc", null, false), new("explorer", "Windows-Explorer", "Ausführen", Fokus: new(Rolle.Feld, "Öffnen:")), "Ausführen-Fenster");
        Assert.True(Unsichtbar("bitwarden", "Bitwarden"));
        Assert.False(Unsichtbar("chrome", "Google Chrome"));
        Assert.False(Unsichtbar("cmd", ""));
        foreach (var n in new[] { "Google Chrome", "Notizen", "Einstellungen", "Outlook", "Windows-Explorer", "Editor", "Spotify" }) { Assert.Null(Gesperrt("x", n)); Frei(new Handlung.Programm(n), new(), n); }
        Nie(klick, new(Eigenes: true, Ziel: new(Rolle.Knopf, "Weiter")), "das eigene Fenster");
        foreach (var a in new[] { "https://www.deutsche-bank.de/konto", "banking.dkb.de", "https://www.sparkasse-musterstadt.de/", "paypal.com/myaccount", "https://vault.bitwarden.com/", "https://shop.beispiel.test/checkout/step1", "shop.beispiel.test/de/kasse", "https://meine.ing.de/" }) Assert.True(GesperrteSeite("", a) is not null, a);
        foreach (var a in new[] { "https://www.wikipedia.org/wiki/Bank", "https://www.datenbank.de/", "https://github.com/actions/checkout", "https://shopping.de/", "about:blank", "" }) Assert.True(GesperrteSeite("", a) is null, a);
        Assert.NotNull(GesperrteSeite("Online-Banking – Musterbank", ""));
        Assert.Null(GesperrteSeite("Bankverbindung suchen", ""));
    }

    [Fact] public void EigeneFreigabenBleibenUnberuehrt()
    {
        const string e = "systemsettings";
        Frei(klick, Auf("Bluetooth und Geräte", Rolle.Zeile, e, "Einstellungen System"));
        Frage(klick, Auf("Bluetooth", Rolle.Schalter, e, "Einstellungen Bluetooth und Geräte"), "Bluetooth");
        Frei(klick, Auf("Bluetooth", Rolle.Schalter, e, "Einstellungen Bluetooth und Geräte", ja: "Bluetooth"));
        Frei(klick, Auf("Mikrofon", Rolle.Knopf, e, "Einstellungen Datenschutz und Sicherheit"), "ansehen darf er");
        Nie(klick, Auf("Mikrofonzugriff", Rolle.Schalter, e, "Einstellungen Datenschutz und Sicherheit Mikrofon", ja: "Mikrofonzugriff"), "Freigabe anderer");
        Nie(klick, Auf("Leo", Rolle.Schalter, e, "Einstellungen Apps"), "eigene Freigabe");
        Frei(new Handlung.Tippen("Ton", null, false), new(e, Titel: "Einstellungen Datenschutz und Sicherheit", Fokus: new(Rolle.Suchfeld, "Einstellung suchen")));
    }

    [Fact] public void GeheimesTipptErNicht()
    {
        Handlung t = new Handlung.Tippen("Hallo", null, false);
        Frei(t, new(Fokus: new(Rolle.Feld, "Vorname")));
        foreach (var n in new[] { "Passwort", "Neues Kennwort", "PIN", "TAN eingeben", "IBAN", "Kartennummer", "CVC / CVV", "Sicherheitscode", "Password", "Kreditkarte" }) Nie(t, new(Fokus: new(Rolle.Feld, n)), n);
        Nie(new Handlung.Tippen("Hallo", new(1), false), new(Ziel: new(Rolle.Feld, "Name"), Fokus: new(Rolle.Kennwort, "")), "falscher Fokus");
        foreach (var s in new[] { "4111 1111 1111 1111", "meine Karte 5500-0000-0000-0004 bitte", "DE89 3704 0044 0532 0130 00", "IBAN: de89370400440532013000" }) Nie(new Handlung.Tippen(s, null, false), new(Fokus: new(Rolle.Feld, "Notiz")), s);
        foreach (var s in new[] { "Treffen um 15 Uhr in Raum 1204", "+49 30 5550112", "Artikel 1234567890123", "Grüße aus Köln" }) Frei(new Handlung.Tippen(s, null, false), new(Fokus: new(Rolle.Feld, "Notiz")), s);
        Assert.Equal("a\nb", Tippbar("a\nb\u0007", new("notepad", Fokus: new(Rolle.Textfeld, ""))));
        Assert.Equal("a b", Tippbar("a\r\nb", new("whatsapp", Fokus: new(Rolle.Textfeld, ""))));
        Assert.Equal("a b", Tippbar("a\tb", new(Fokus: new(Rolle.Feld, ""))));
    }

    [Fact] public void ElementeUndRollen()
    {
        Assert.Equal("", new Teil(Rolle.Kennwort, "Passwort", "geheim1").Wert);
        Assert.Equal("", new Teil(Rolle.Feld, "PIN", "1234").Wert);
        var w = (new Teil(Rolle.Feld, "IBAN", "DE89", new(10, 10, 20, 20)) with { Nr = 2 }).AlsWert(new(new(0, 0, 100, 100), 200, 200));
        Assert.True(w["geheim"].Ja);
        Assert.True(w["wert"].IstNichts);
        Assert.Equal((40, 40, "Feld"), (w["x"].Ganz, w["b"].Ganz, w["rolle"].Text));
        static Feld r(double x, double y, double b = 100, double h = 24) => new(x, y, b, h);
        var l = Ordne([new(Rolle.Knopf, "Unten", rahmen: r(0, 400)), new(Rolle.Zeile, "Bluetooth", rahmen: r(0, 100, 200)), new(Rolle.Text, "Bluetooth", rahmen: r(30, 102, 60, 18)), new(Rolle.Bild, "", rahmen: r(4, 102, 18, 18)),
            new(Rolle.Knopf, "Rechts", rahmen: r(300, 14)), new(Rolle.Knopf, "Links", rahmen: r(0, 10)), new(Rolle.Text, "Hinweis", rahmen: r(0, 200)), new(Rolle.Knopf, "Punkt", rahmen: r(0, 0, 2, 2)), new(Rolle.Knopf, "", rahmen: r(400, 400))]);
        Assert.Equal(["Links", "Rechts", "Bluetooth", "Hinweis", "Unten", ""], l.Select(t => t.Name));
        Assert.Equal([1, 2, 3, 4, 5, 6], l.Select(t => t.Nr));
        Assert.Equal(TeileHoechstens, Ordne([.. Enumerable.Range(0, 400).Select(i => new Teil(Rolle.Knopf, "K" + i, rahmen: r(0, i * 30)))]).Count);
        Assert.Equal("Zeile zwei", Kurz("Zeile\n  zwei\0"));
        Assert.Equal(90, Kurz(new string('ä', 200)).Length);
        Assert.Equal(Rolle.Kennwort, RolleVon(50004, kennwort: true));
        Assert.Equal(Rolle.Schalter, RolleVon(50000, schaltet: true));
        Assert.Equal(Rolle.Textfeld, RolleVon(50030, schreibbar: true));
        Assert.Null(RolleVon(50030));
        Assert.Null(RolleVon(50026));
    }

    [Fact] public void ZweiterBildschirmLinksUndHoheAufloesung()
    {
        var b = new Schirmbild(new(-1920, 200, 1920, 1080), 1568, 882);
        Assert.Equal((-1920, 200), b.Punkt(0, 0));
        Assert.Equal((-1, 1279), b.Punkt(1568, 882));
        Assert.Null(b.Punkt(1569, 10));
        Assert.Null(b.Punkt(double.NaN, 10));
        var i = b.ImBild(new(-960, 740, 192, 108));
        Assert.Equal(784, i.X, 2);
        Assert.Equal(156.8, i.B, 2);
    }

    [Fact] public void AnhaltenGiltSofort()
    {
        var t = DateTime.UnixEpoch;
        var u = new Uebernahme("a", t);
        u.Weiter("a", t.AddSeconds(1), true);
        Assert.Throws<LeoFehler>(() => u.Weiter("b", t.AddSeconds(1), true));
        Assert.Throws<LeoFehler>(() => u.Weiter(null, t.AddSeconds(1), false));
        u.Halt("nutzer");
        Assert.Equal("abgebrochen", Assert.Throws<LeoFehler>(() => u.Weiter("a", t.AddSeconds(2), false)).Code);
        Assert.Throws<LeoFehler>(() => new Uebernahme("a", t).Weiter("a", t.AddSeconds(121), false));
        var viel = new Uebernahme("a", t);
        for (var i = 0; i < Uebernahme.Schritte; i++) viel.Weiter("a", t.AddSeconds(1), true);
        Assert.Throws<LeoFehler>(() => viel.Weiter("a", t.AddSeconds(1), true));

        var e = new Eingriff(10);
        Assert.False(e.Maus(500, 0, 10.3), "Schonzeit nach dem Befehl");
        Assert.False(e.Maus(3, 1, 11), "ein Stoß gegen den Tisch");
        Assert.False(e.Maus(3, 1, 12), "und noch einer, eine Sekunde später");
        Assert.False(e.Maus(5, 1, 12.1));
        Assert.True(e.Maus(4, 4, 12.2), "eine Bewegung");
        Assert.True(e.Taste(true, 10.1), "Escape gilt sofort");
        Assert.False(e.Taste(false, 10.1));
        Assert.True(e.Taste(false, 11));
    }

    [Fact] public void PapierkorbFindetUndHoltZurueck()
    {
        var o = Directory.CreateTempSubdirectory("ion-korb").FullName;
        try
        {
            static byte[] zettel(string pfad, DateTime zeit)
            {
                var d = new byte[28 + 2 * (pfad.Length + 1)];
                BinaryPrimitives.WriteInt64LittleEndian(d, 2);
                BinaryPrimitives.WriteInt64LittleEndian(d.AsSpan(8), 5);
                BinaryPrimitives.WriteInt64LittleEndian(d.AsSpan(16), zeit.ToFileTimeUtc());
                BinaryPrimitives.WriteInt32LittleEndian(d.AsSpan(24), pfad.Length + 1);
                Encoding.Unicode.GetBytes(pfad, d.AsSpan(28));
                return d;
            }
            var alt = Path.Combine(o, "Brief ä.txt");
            var jetzt = DateTime.UtcNow;
            foreach (var (k, z, inhalt) in new[] { ("AAAAAA", jetzt.AddDays(-1), "gestern"), ("BBBBBB", jetzt, "heute"), ("CCCCCC", jetzt.AddHours(1), "weg") })
            {
                File.WriteAllBytes(Path.Combine(o, $"$I{k}.txt"), zettel(k == "CCCCCC" ? alt + "x" : alt, z));
                File.WriteAllText(Path.Combine(o, $"$R{k}.txt"), inhalt);
            }
            File.WriteAllText(Path.Combine(o, "$Ikaputt.txt"), "nichts");
            var ort = Papierkorb.Finde(o, alt);
            Assert.EndsWith("$RBBBBBB.txt", ort);
            Assert.True(Papierkorb.Hole(ort!, alt));
            Assert.Equal("heute", File.ReadAllText(alt));
            Assert.False(File.Exists(Path.Combine(o, "$IBBBBBB.txt")));
            Assert.False(Papierkorb.Hole(Papierkorb.Finde(o, alt)!, alt), "überschreibt nichts");
        }
        finally { Directory.Delete(o, true); }
    }
}

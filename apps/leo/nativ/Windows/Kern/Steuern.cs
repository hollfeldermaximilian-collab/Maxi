using System.Text;

namespace Leo;

/// <summary>
/// Bildschirm bedienen, ohne System: welche Handlung gemeint ist, wo sie hingeht, und ob sie sein darf. Dieselben Regeln wie auf dem Mac (<c>LeoKern/Steuern.swift</c>),
/// übertragen auf Windows. Die Seite prüft vorher schon einmal; was hier steht, gilt auch dann, wenn dort etwas schiefgeht.
/// </summary>
public static class Steuern
{
    public const int TextHoechstens = 2000, TeileHoechstens = 140;

    // ---- Handlungen

    /// <summary>Ein Element mit Nummer oder ein Bildpunkt im letzten Foto, gezählt von oben links.</summary>
    public readonly record struct Ziel(int Nr, double X = 0, double Y = 0);
    public enum Klick { Einfach, Doppelt, Rechts }
    public enum Richtung { Hoch, Runter, Links, Rechts }
    public abstract record Handlung
    {
        public sealed record Klicken(Klick Art, Ziel Wo) : Handlung;
        public sealed record Ziehen(Ziel Von, Ziel Nach) : Handlung;
        public sealed record Scrollen(Richtung Wohin, int Menge, Ziel? Wo) : Handlung;
        /// <param name="Zurueck">Dieser Text muss unmittelbar vor der Schreibmarke stehen. Er wird vorher zurückgenommen, etwa der letzte Satz eines Diktats.</param>
        public sealed record Tippen(string Text, Ziel? Wo, bool Ersetzen, string Zurueck = "") : Handlung;
        public sealed record Taste(Tastendruck Druck) : Handlung;
        public sealed record Programm(string Name) : Handlung;
        public sealed record Warten(double Sekunden) : Handlung;
    }

    /// <summary>Liest genau eine Handlung. Fehlt etwas oder ist es unsinnig, ist es ein Fehler und keine Vermutung.</summary>
    public static Handlung Lies(Wert a)
    {
        Ziel? ziel(string nr, string x, string y)
        {
            if (a[nr].Ganz is { } n) return n is > 0 and < 10_000 ? new Ziel(n) : throw LeoFehler.Fehler("Dieses Element gibt es nicht.");
            if (a[x].Zahl is not { } px || a[y].Zahl is not { } py) return null;
            return double.IsFinite(px) && double.IsFinite(py) && px >= 0 && py >= 0 ? new Ziel(0, px, py) : throw LeoFehler.Fehler("Diese Stelle liegt nicht auf dem Bildschirm.");
        }
        var hier = ziel("nr", "x", "y");
        Ziel noetig() => hier ?? throw LeoFehler.Fehler("Es fehlt: worauf ich klicken soll.");
        switch (a["tun"].Wort)
        {
            case "klick": return new Handlung.Klicken(Klick.Einfach, noetig());
            case "doppelklick": return new Handlung.Klicken(Klick.Doppelt, noetig());
            case "rechtsklick": return new Handlung.Klicken(Klick.Rechts, noetig());
            case "ziehen":
                var nach = ziel("nachNr", "nachX", "nachY") ?? throw LeoFehler.Fehler("Es fehlt: wohin ich ziehen soll.");
                return new Handlung.Ziehen(noetig(), nach);
            case "scrollen":
                Richtung r = (a["richtung"].Wort ?? "runter") switch { "hoch" => Richtung.Hoch, "runter" => Richtung.Runter, "links" => Richtung.Links, "rechts" => Richtung.Rechts, _ => throw LeoFehler.Fehler("Diese Richtung kenne ich nicht.") };
                return new Handlung.Scrollen(r, Math.Clamp(a["menge"].Ganz ?? 8, 1, 60), hier);
            case "tippen":
                var (t, weg, alles) = (a["text"].Text ?? "", a["zurueck"].Text ?? "", a["ersetzen"].Ja == true);
                if (t.Length == 0 && weg.Length == 0) throw LeoFehler.Fehler("Es fehlt: der Text.");
                if (t.Length > TextHoechstens || weg.Length > TextHoechstens) throw LeoFehler.Fehler("Der Text ist zu lang, um ihn zu tippen.");
                // Zurück geht es nur dort, wo die Schreibmarke gerade steht.
                if (weg.Length > 0 && (hier is not null || alles)) throw LeoFehler.Fehler("Zurücknehmen geht nur an der Schreibmarke.");
                return new Handlung.Tippen(t, hier, alles, weg);
            case "taste": return new Handlung.Taste(Tastendruck.Gesagt(a["taste"].Wort ?? "") ?? throw LeoFehler.Fehler("Diese Taste kenne ich nicht."));
            case "programm": return a["name"].Wort is { Length: < 80 } n ? new Handlung.Programm(n) : throw LeoFehler.Fehler("Es fehlt: welches Programm.");
            case "warten": return new Handlung.Warten(Math.Clamp(a["sekunden"].Zahl ?? 1, 0.2, 5));
            default: throw LeoFehler.Fehler("Diese Handlung kenne ich nicht.");
        }
    }

    // ---- Teile der Oberfläche

    public enum Rolle { Knopf, Link, Feld, Textfeld, Suchfeld, Kennwort, Kaestchen, Schalter, Wahl, Auswahl, Menue, Menuepunkt, Reiter, Zeile, Regler, Bild, Text }
    private static readonly string[] rollennamen = ["Knopf", "Link", "Feld", "Textfeld", "Suchfeld", "Kennwortfeld", "Kästchen", "Schalter", "Wahlpunkt", "Auswahl", "Menü", "Menüpunkt", "Reiter", "Zeile", "Regler", "Bild", "Text"];
    private static bool Feldartig(Rolle r) => r is Rolle.Feld or Rolle.Textfeld or Rolle.Suchfeld or Rolle.Kennwort;
    /// <summary>Stellt etwas ein, sobald man es anfasst.</summary>
    private static bool StelltEin(Rolle r) => r is Rolle.Kaestchen or Rolle.Schalter or Rolle.Wahl or Rolle.Auswahl or Rolle.Regler;

    /// <summary>Übersetzt die Arten der Benutzeroberflächenautomatisierung (UI Automation). Null: nichts, womit man etwas tun könnte.</summary>
    /// <param name="art">ControlType, 50000 bis 50040</param>
    /// <param name="web">Rolle laut Webseite, etwa <c>searchbox</c></param>
    /// <param name="hoch">höher als eine Zeile</param>
    public static Rolle? RolleVon(int art, string web = "", bool kennwort = false, bool schaltet = false, bool schreibbar = false, bool hoch = false)
    {
        if (kennwort) return Rolle.Kennwort;
        if (web == "searchbox") return Rolle.Suchfeld;
        if (web == "switch") return Rolle.Schalter;
        return art switch
        {
            50000 => schaltet ? Rolle.Schalter : Rolle.Knopf,
            50031 => Rolle.Knopf,
            50005 => Rolle.Link,
            50004 => hoch ? Rolle.Textfeld : Rolle.Feld,
            50030 => schreibbar ? Rolle.Textfeld : null,
            50002 => Rolle.Kaestchen,
            50013 => Rolle.Wahl,
            50003 => schreibbar ? Rolle.Feld : Rolle.Auswahl,
            50011 => Rolle.Menuepunkt,
            50019 => Rolle.Reiter,
            50007 or 50024 or 50029 => Rolle.Zeile,
            50015 or 50016 => Rolle.Regler,
            50006 => Rolle.Bild,
            50020 => Rolle.Text,
            _ => null
        };
    }

    public sealed record Teil
    {
        public int Nr { get; init; }
        public Rolle Rolle { get; }
        public string Name { get; init; }
        public string Wert { get; }
        public Feld Rahmen { get; init; }
        public bool Geheim { get; }
        public bool Aus { get; }
        public bool Fokus { get; }
        /// <summary>Im Namen oder Inhalt stand ein Schlüssel, eine Karten- oder Kontonummer. Der Text geht nicht hinaus, seine Fläche ist auf dem Bild schwarz.</summary>
        public bool Verdeckt { get; init; }
        /// <summary>Gehört zu dem Dialog, der gerade davor steht.</summary>
        public bool Dialog { get; init; }
        public Teil(Rolle rolle, string name, string wert = "", Feld rahmen = default, bool geheim = false, bool aus = false, bool fokus = false)
        {
            Geheim = geheim || rolle == Rolle.Kennwort || Feldartig(rolle) && GeheimesFeld(name);
            // Geprüft wird vor dem Kürzen, sonst bliebe ein halber Schlüssel stehen.
            bool n = Geheimtext.Drin(name), w = !Geheim && Geheimtext.Drin(wert);
            (Rolle, Name, Wert, Rahmen, Aus, Fokus, Verdeckt) = (rolle, n ? Geheimtext.Ersatz : Kurz(name), Geheim || w ? "" : Kurz(wert), rahmen, aus, fokus, n || w);
        }
        /// <summary>So geht es an die Seite, die Lage in Bildpunkten des Fotos.</summary>
        public Wert AlsWert(Schirmbild s)
        {
            var r = s.ImBild(Rahmen);
            var w = Leo.Wert.O(("nr", Nr), ("rolle", rollennamen[(int)Rolle]), ("name", Name), ("x", Math.Round(r.MitteX)), ("y", Math.Round(r.MitteY)), ("b", Math.Round(r.B)), ("h", Math.Round(r.H)));
            if (Wert.Length > 0) w = w.Mit("wert", Wert);
            if (Geheim) w = w.Mit("geheim", true);
            if (Verdeckt) w = w.Mit("verdeckt", true);
            if (Aus) w = w.Mit("aus", true);
            if (Dialog) w = w.Mit("dialog", true);
            if (!s.Zeigt(Rahmen)) w = w.Mit("draussen", true);
            return Fokus ? w.Mit("fokus", true) : w;
        }
    }

    /// <summary>Eine Zeile, ohne Steuerzeichen, höchstens <paramref name="n"/> Zeichen.</summary>
    public static string Kurz(string t, int n = 90)
    {
        var s = string.Join(' ', new string([.. t.Select(c => char.IsControl(c) ? ' ' : c)]).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (s.Length <= n) return s;
        // Kein halbes Zeichen am Ende
        var k = char.IsHighSurrogate(s[n - 2]) ? n - 2 : n - 1;
        return s[..k] + "…";
    }

    private static bool Drin(Feld f, double x, double y, double rand = 0) => x >= f.X - rand && x <= f.Rechts + rand && y >= f.Y - rand && y <= f.Unten + rand;
    /// <summary>Sichtbares in Leserichtung und nummeriert. Doppeltes fällt weg: die Zeile, die dasselbe sagt wie ihr Text, zählt einmal.</summary>
    public static List<Teil> Ordne(IReadOnlyList<Teil> roh, int hoechstens = TeileHoechstens)
    {
        List<Teil> fest = [];
        foreach (var t in roh)
            if (t.Rolle != Rolle.Text && t.Rahmen is { B: >= 4, H: >= 4 }
                && !fest.Exists(f => f.Name == t.Name && Drin(f.Rahmen, t.Rahmen.MitteX, t.Rahmen.MitteY, 3) && (f.Rolle == t.Rolle || t.Rolle is Rolle.Bild or Rolle.Zeile || f.Rolle == Rolle.Zeile))) fest.Add(t);
        fest.RemoveAll(t => t.Name.Length == 0 && (t.Rolle is Rolle.Bild or Rolle.Zeile));
        // Reicht der Platz nicht, bleibt, was zuerst kam.
        List<Teil> alle = [.. fest.Take(hoechstens)];
        foreach (var t in roh)
            if (alle.Count < hoechstens && t.Rolle == Rolle.Text && t.Name.Length > 0
                && !alle.Exists(a => Drin(a.Rahmen, t.Rahmen.MitteX, t.Rahmen.MitteY) && (a.Rolle == Rolle.Text ? a.Name == t.Name : a.Name.Contains(t.Name)))) alle.Add(t);
        // Was auf acht Punkte genau gleich hoch liegt, ist eine Zeile.
        List<Teil> aus = [];
        foreach (var zeile in Zeilen(alle.OrderBy(t => t.Rahmen.MitteY))) aus.AddRange(zeile.OrderBy(t => t.Rahmen.X));
        return [.. aus.Select((t, i) => t with { Nr = i + 1 })];
    }
    private static IEnumerable<List<Teil>> Zeilen(IEnumerable<Teil> l)
    {
        List<Teil> z = [];
        foreach (var t in l) { if (z.Count > 0 && t.Rahmen.MitteY - z[0].Rahmen.MitteY > 8) { yield return z; z = []; } z.Add(t); }
        if (z.Count > 0) yield return z;
    }

    // ---- Darf er das?

    /// <summary>Frei, erst fragen (das Ja gilt nur für genau diesen Namen) oder nie.</summary>
    public readonly record struct Urteil(Urteil.Sorte Art, string Satz = "")
    {
        public enum Sorte { Frei, Frage, Nie }
        public static readonly Urteil Frei = new(Sorte.Frei);
        public static Urteil Frage(string was) => new(Sorte.Frage, was);
        public static Urteil Nie(string satz) => new(Sorte.Nie, satz);
    }
    /// <summary>Was unmittelbar vor der Handlung gilt, frisch abgelesen und nicht aus dem letzten Foto.</summary>
    /// <param name="Kennung">Name der Programmdatei ohne Endung, klein: <c>chrome</c>, <c>explorer</c></param>
    /// <param name="Titel">Fenstertitel, bei den Einstellungen dazu die Überschrift der Seite</param>
    /// <param name="Standard">Aufschrift des Knopfs, den die Eingabetaste drückt</param>
    public sealed record Umstand(string Kennung = "", string Programm = "", string Titel = "", string Adresse = "", bool Eigenes = false, Teil? Ziel = null, Teil? Fokus = null, string Standard = "", string? Ja = null);

    /// <summary>Beruht die Handlung noch auf dem, was gerade zu sehen ist? Null heißt ja.</summary>
    public static string? Ueberholt(double? blick, int letzter, bool selbesFenster, string vorn) =>
        blick is { } b && (int)b != letzter ? "Das Bild ist nicht mehr aktuell." : selbesFenster ? null : $"Inzwischen liegt {(vorn.Length > 0 ? vorn : "etwas anderes")} vorn.";

    private const string geldSatz = "Kaufen und bezahlen bleibt bei Ihnen. Das drücke ich nicht.", geheimSatz = "Passwörter, PINs und Zahlungsdaten tippen Sie bitte selbst.",
        eigenSatz = "Mein eigenes Fenster und meine Freigaben bediene ich nicht.", endgueltigSatz = "Endgültig löschen überlasse ich Ihnen.", schlussSatz = "Abmelden, sperren und herunterfahren überlasse ich Ihnen.";

    public static Urteil Pruefe(Handlung h, Umstand u)
    {
        if (h is Handlung.Programm p) return Gesperrt("", p.Name) is { } g ? Urteil.Nie(g) : Urteil.Frei;
        if (u.Eigenes || u.Kennung == "leo") return Urteil.Nie(eigenSatz);
        if ((Gesperrt(u.Kennung, u.Programm, u.Titel) ?? GesperrteSeite(u.Titel, u.Adresse)) is { } s) return Urteil.Nie(s);
        Urteil r;
        switch (h)
        {
            case Handlung.Klicken { Art: not Klick.Rechts }: r = Klickt(u.Ziel, u); break;
            case Handlung.Ziehen: r = Einstellungen(u) && Geschuetzt(u.Titel) ? Urteil.Nie(eigenSatz) : u.Ziel?.Rolle == Rolle.Regler ? Klickt(u.Ziel, u) : Urteil.Frei; break;
            case Handlung.Tippen t:
                var feld = t.Wo is null ? u.Fokus : u.Ziel ?? u.Fokus;
                if (feld?.Geheim == true || u.Fokus?.Geheim == true || GeheimerText(t.Text)) return Urteil.Nie(geheimSatz);
                r = Einstellungen(u) && Geschuetzt(u.Titel) && feld?.Rolle != Rolle.Suchfeld ? Urteil.Nie(eigenSatz) : Urteil.Frei;
                break;
            case Handlung.Taste k: r = Tastet(k.Druck, u); break;
            default: r = Urteil.Frei; break;
        }
        return r.Art == Urteil.Sorte.Frage && u.Ja is { } ja && Schlicht(ja) == Schlicht(r.Satz) ? Urteil.Frei : r;
    }

    private static Urteil Klickt(Teil? t, Umstand u)
    {
        if (t is null) return Urteil.Frei;
        if (Einstellungen(u))
        {
            if (Geschuetzt(u.Titel) && (StelltEin(t.Rolle) || t.Rolle is Rolle.Feld or Rolle.Textfeld || t.Rolle == Rolle.Knopf && !Geschuetzt(t.Name) && Schlicht(t.Name) is not ("zuruck" or "vorwarts" or "back" or "forward"))) return Urteil.Nie(eigenSatz);
            if (Woerter(t.Name).FirstOrDefault() == "leo") return Urteil.Nie(eigenSatz);
            if (StelltEin(t.Rolle)) return Urteil.Frage(t.Name.Length == 0 ? "eine Einstellung ohne Beschriftung" : t.Name);
        }
        if (Feldartig(t.Rolle) || t.Rolle == Rolle.Text && t.Name.Length > 60) return Urteil.Frei;
        // Ein langer Link ist eine Überschrift und kein Knopf.
        if (t.Rolle is Rolle.Link or Rolle.Zeile or Rolle.Text && Woerter(t.Name).Length > 5) return Urteil.Frei;
        if (t.Name.Length == 0) return t.Rolle == Rolle.Knopf && (Bote(u) || ImNetz(u)) ? Urteil.Frage("einen Knopf ohne Beschriftung") : Urteil.Frei;
        return Einstufung(t.Name, u);
    }

    /// <summary>Tasten mit der Windows-Taste, die nur etwas zeigen oder ordnen. „R“ und „X“ führen Befehle aus, „L“ sperrt.</summary>
    private const string windowsHarmlos = "deism.,";
    private static Urteil Tastet(Tastendruck k, Umstand u)
    {
        bool strg = k.Zu.HasFlag(Zusatz.Strg), um = k.Zu.HasFlag(Zusatz.Umschalt), alt = k.Zu.HasFlag(Zusatz.Alt), win = k.Zu.HasFlag(Zusatz.Win), imText = u.Fokus is { } fo && Feldartig(fo.Rolle);
        int n = k.Nummer;
        var z = k.Zeichen;
        var weg = n is Tastendruck.Rueck or Tastendruck.Entf;
        if (win)
        {
            if (z == 'l') return Urteil.Nie(schlussSatz);
            return z is { } c ? windowsHarmlos.Contains(c) ? Urteil.Frei : Urteil.Nie("Solche Systemtasten überlasse ich Ihnen.") : n == 0 || n is Tastendruck.Tab or >= 0x25 and <= 0x28 ? Urteil.Frei : Urteil.Nie("Solche Systemtasten überlasse ich Ihnen.");
        }
        if (strg && alt && weg) return Urteil.Nie(schlussSatz);
        // Auf dem leeren Schreibtisch öffnet Alt+F4 das Herunterfahren.
        if (alt && n == Tastendruck.F4) return u.Kennung == "explorer" && u.Titel.Length == 0 ? Urteil.Nie(schlussSatz) : Urteil.Frei;
        if (weg)
        {
            if (um && n == Tastendruck.Entf && !imText) return Urteil.Nie(endgueltigSatz);
            return imText || alt || !(Bote(u) || loescht.Contains(u.Kennung)) ? Urteil.Frei : Urteil.Frage("Löschen");
        }
        if (strg)
        {
            if (n == Tastendruck.Eingabe) return Urteil.Frage("Absenden");
            if (z == 'd' && !um && !imText && (Bote(u) || loescht.Contains(u.Kennung))) return Urteil.Frage("Löschen");
            return z == 'v' && u.Fokus?.Geheim == true ? Urteil.Nie(geheimSatz) : Urteil.Frei;
        }
        // In Outlook schickt Alt+S die Mail ab.
        if (alt && z == 's' && Bote(u)) return Urteil.Frage("Senden");
        if (alt) return Urteil.Frei;
        if (n == Tastendruck.Leer && u.Fokus is { } a && !Feldartig(a.Rolle)) return Klickt(a, u);
        if (n != Tastendruck.Eingabe) return Urteil.Frei;
        if (u.Fokus?.Geheim == true) return Urteil.Frage("Anmelden");
        // In der Startsuche und in der Adresszeile des Explorers startet die Eingabetaste, was dort steht.
        if (starter.Contains(u.Kennung) || u.Kennung == "explorer" && u.Fokus?.Rolle == Rolle.Feld && Woerter(u.Fokus.Name).Any(w => w.StartsWith("adress", StringComparison.Ordinal))) return Urteil.Frage("Öffnen");
        if (u.Fokus is { } f && Feldartig(f.Rolle))
        {
            if (f.Rolle == Rolle.Suchfeld || IstSuchfeld(f.Name) || um && f.Rolle == Rolle.Textfeld) return Urteil.Frei;
            if (u.Standard.Length > 0 && Einstufung(u.Standard, u) is { Art: Urteil.Sorte.Nie } nie) return nie;
            // Im eigenen Text ist es nur eine neue Zeile. Im Netz und in Nachrichten schickt die Taste ab.
            return f.Rolle == Rolle.Textfeld && !Bote(u) && !ImNetz(u) ? Urteil.Frei : Urteil.Frage(u.Standard.Length == 0 ? "Absenden" : u.Standard);
        }
        if (u.Fokus is { Name.Length: > 0, Rolle: Rolle.Knopf or Rolle.Link or Rolle.Menuepunkt } b) return Klickt(b, u);
        return u.Standard.Length == 0 ? Urteil.Frei : Einstufung(u.Standard, u);
    }
    private static readonly HashSet<string> loescht = ["explorer", "photos", "microsoft.photos", "onenote", "onenoteim", "microsoft.notes", "stikynot", "todo", "totalcmd64", "dopus"],
        starter = ["searchhost", "searchapp", "searchui", "startmenuexperiencehost", "powertoys.powerlauncher"];

    // ---- Worte auf Knöpfen

    private static string Schlicht(string t) => string.Join(' ', Namenssuche.Woerter(t));
    private static string[] Woerter(string t) => Namenssuche.Woerter(t);

    private static readonly HashSet<string> geld = ["kaufen", "kaufe", "bezahlen", "bezahle", "zahlungspflichtig", "kostenpflichtig", "bestellen", "uberweisen", "uberweisung", "spenden", "buy", "purchase", "pay", "checkout", "donate", "paypal"],
        folgen = ["senden", "sende", "absenden", "abschicken", "verschicken", "schicken", "send", "submit", "posten", "post", "tweeten", "twittern", "veroffentlichen", "publish", "teilen", "share", "kommentieren", "hochladen", "upload",
            "loschen", "entfernen", "delete", "remove", "verwerfen", "discard", "leeren", "zurucksetzen", "reset", "uberschreiben", "ersetzen", "replace", "formatieren", "installieren", "install", "deinstallieren", "uninstall", "herunterladen", "download", "updaten",
            "abmelden", "ausloggen", "logout", "kundigen", "stornieren", "absagen", "zusagen", "annehmen", "akzeptieren", "accept", "zustimmen", "einwilligen", "bestatigen", "confirm", "unterschreiben", "registrieren", "abonnieren", "subscribe",
            "anrufen", "call", "drucken", "print", "freigeben", "erlauben", "allow", "zulassen", "aktivieren", "deaktivieren", "einschalten", "ausschalten", "neustart", "neustarten", "herunterfahren", "sperren", "beitreten", "folgen", "reservieren", "buchen", "zahlen"];
    private static readonly string[] geldFolgen = ["jetzt zahlen", "zahlen mit", "mit karte zahlen", "zur kasse", "place order", "order now", "apple pay", "google pay", "abo abschliessen", "mitgliedschaft abschliessen", "upgrade kaufen"],
        folgenZwei = ["nicht sichern", "nicht speichern", "don t save", "sign out", "log out", "sign up", "konto erstellen", "neu starten", "sofort beenden", "task beenden", "end task", "gefallt mir", "in den papierkorb", "in den warenkorb", "jetzt aktualisieren", "delete account", "als administrator"];

    /// <summary>Was ein Knopf mit dieser Aufschrift anrichten kann.</summary>
    private static Urteil Einstufung(string name, Umstand u)
    {
        var w = Woerter(name);
        if (w.Length == 0) return NurPreis(name) ? Urteil.Nie(geldSatz) : Urteil.Frei;
        var s = string.Join(' ', w);
        if (geld.Overlaps(w) || geldFolgen.Any(s.Contains) || NurPreis(name)) return Urteil.Nie(geldSatz);
        if (w.Contains("endgultig") || new[] { "papierkorb leeren", "papierkorb entleeren", "sofort loschen", "dauerhaft loschen", "delete immediately", "permanently delete", "delete permanently", "empty trash", "empty recycle bin" }.Any(s.Contains)) return Urteil.Nie(endgueltigSatz);
        if (folgen.Overlaps(w) || folgenZwei.Any(s.Contains)) return Urteil.Frage(Kurz(name));
        if (w.Contains("antworten") && (ImNetz(u) || Bote(u) && !post.Contains(u.Kennung))) return Urteil.Frage(Kurz(name));
        return w.Contains("ablehnen") && Bote(u) ? Urteil.Frage(Kurz(name)) : Urteil.Frei;
    }
    /// <summary>Ein Knopf, auf dem nur ein Preis steht, ist ein Kaufknopf.</summary>
    private static bool NurPreis(string t)
    {
        var s = new string([.. t.ToLowerInvariant().Replace("eur", "€").Where(c => !char.IsWhiteSpace(c))]);
        return (s.StartsWith('€') || s.EndsWith('€') || s.StartsWith('$')) && s.Any(char.IsDigit) && s.All(c => char.IsDigit(c) || "€$.,o".Contains(c));
    }

    private static bool IstSuchfeld(string name) => Woerter(name).Any(w => w.StartsWith("such", StringComparison.Ordinal) || w is "adressleiste" or "search" or "url" or "finden" or "filter");
    private static readonly string[] geheimTeile = ["passwort", "kennwort", "password", "passphrase", "passcode", "geheimzahl", "kartennummer", "kartenprufnummer", "prufziffer", "sicherheitscode", "kontonummer", "bestatigungscode", "einmalcode"],
        geheimWorte = ["pin", "tan", "cvc", "cvv", "cvc2", "cvv2", "iban", "bic", "puk", "otp", "kreditkarte", "ablaufdatum"],
        geheimFolgen = ["card number", "security code", "credit card", "expiry date", "recovery key", "seed phrase", "one time code", "karten nummer", "gultig bis"];
    private static bool GeheimesFeld(string name)
    {
        var w = Woerter(name);
        var s = string.Join(' ', w);
        return w.Any(q => geheimTeile.Any(g => q.StartsWith(g, StringComparison.Ordinal) || q.EndsWith(g, StringComparison.Ordinal))) || w.Any(geheimWorte.Contains) || geheimFolgen.Any(s.Contains);
    }
    /// <summary>Kartennummer oder IBAN im Text selbst, egal wie das Feld heißt.</summary>
    internal static bool GeheimerText(string t)
    {
        static bool karte(string z)
        {
            if (z.Length is < 13 or > 19 || z[0] == '0') return false;
            var s = 0;
            for (var i = 0; i < z.Length; i++) { var n = z[^(i + 1)] - '0'; if (i % 2 == 1) n *= 2; s += n > 9 ? n - 9 : n; }
            return s % 10 == 0;
        }
        var lauf = new StringBuilder();
        foreach (var c in t + ".")
        {
            if (char.IsAsciiDigit(c)) lauf.Append(c);
            else if (c is not (' ' or '-' or '\u00A0')) { if (karte(lauf.ToString())) return true; lauf.Clear(); }
        }
        var k = new string([.. t.ToUpperInvariant().Where(c => !char.IsWhiteSpace(c) && c != '-')]);
        for (var i = 0; i + 15 <= k.Length; i++)
            if (char.IsAsciiLetter(k[i]) && char.IsAsciiLetter(k[i + 1]) && char.IsAsciiDigit(k[i + 2]) && char.IsAsciiDigit(k[i + 3]))
                for (var l = Math.Min(34, k.Length - i); l >= 15; l--) if (Iban(k.AsSpan(i, l))) return true;
        return false;
    }
    internal static bool IstIban(string t) { var k = new string([.. t.ToUpperInvariant().Where(c => !char.IsWhiteSpace(c) && c != '-')]); return k.Length is >= 15 and <= 34 && Iban(k); }
    private static bool Iban(ReadOnlySpan<char> k)
    {
        var r = 0;
        for (var i = 0; i < k.Length; i++)
        {
            var c = k[(i + 4) % k.Length];
            if (char.IsAsciiDigit(c)) r = (r * 10 + c - '0') % 97;
            else if (char.IsAsciiLetter(c)) r = (r * 100 + c - 'A' + 10) % 97;
            else return false;
        }
        return r == 1;
    }

    // ---- Gesperrtes

    private static readonly HashSet<string> netzprogramme = ["chrome", "msedge", "firefox", "brave", "opera", "opera_gx", "vivaldi", "arc", "duckduckgo", "iexplore", "chromium", "zen", "librewolf", "waterfox"],
        post = ["outlook", "olk", "hxoutlook", "hxmail", "thunderbird", "em client", "mailclient", "mailbird"],
        boten = [.. post, "whatsapp", "whatsapp.root", "teams", "ms-teams", "slack", "telegram", "signal", "discord", "zoom", "messenger", "skype", "phoneexperiencehost", "threema", "element"];
    private static bool ImNetz(Umstand u) => u.Adresse.Length > 0 || netzprogramme.Contains(u.Kennung);
    private static bool Bote(Umstand u) => boten.Contains(u.Kennung);
    public static bool IstBrowser(string kennung) => netzprogramme.Contains(kennung);

    private const string kennwortSatz = "Programme für Passwörter fasse ich nicht an.", geldprogrammSatz = "Banking und Geldbörsen fasse ich nicht an.",
        befehlsSatz = "In eine Eingabeaufforderung gebe ich keine Befehle ein. Das bleibt bei Ihnen.", systemSatz = "Diese Abfrage kommt vom System. Die beantworten Sie bitte selbst.", tiefSatz = "Tief im System ändere ich nichts. Das bleibt bei Ihnen.";
    /// <summary>Satz, Programmdateien, Namen</summary>
    private static readonly (string Satz, string[] Dateien, string[] Namen)[] sperre =
    [
        (kennwortSatz, ["1password", "bitwarden", "keepass", "keepassxc", "lastpass", "dashlane", "nordpass", "enpass", "protonpass", "proton pass", "roboform", "robotaskbaricon", "stickypassword", "credwiz"],
            ["passworter", "passwords", "1password", "bitwarden", "keepass", "keepassxc", "lastpass", "dashlane", "nordpass", "enpass", "roboform", "anmeldeinformationsverwaltung"]),
        (geldprogrammSatz, ["starmoney", "startstarmoney", "outbank", "hibiscus", "jameica", "banking4", "quicken", "ledger live", "ledger wallet", "exodus", "electrum", "trezor suite", "profi cash", "sfirm", "moneyplex"],
            ["banking", "banking4", "onlinebanking", "starmoney", "outbank", "finanzblick", "sparkasse", "volksbank", "wallet", "paypal", "metamask", "exodus", "electrum", "hibiscus"]),
        (befehlsSatz, ["cmd", "powershell", "pwsh", "powershell_ise", "windowsterminal", "wt", "openconsole", "conhost", "wsl", "wslhost", "bash", "git-bash", "mintty", "ubuntu", "debian", "alacritty", "wezterm-gui", "hyper", "tabby", "warp", "putty", "wscript", "cscript", "mshta", "autohotkey", "autohotkeyux", "autohotkey64"],
            ["terminal", "powershell", "eingabeaufforderung", "cmd", "command", "bash", "wsl", "alacritty", "wezterm", "putty", "autohotkey"]),
        (tiefSatz, ["regedit", "mmc", "gpedit", "msconfig", "taskmgr", "procexp64", "diskpart", "useraccountcontrolsettings", "sechealthui", "securityhealthsystray", "securityhealthhost", "netplwiz", "systempropertiesadvanced"],
            ["regedit", "registrierungseditor", "registrierungs", "registry", "gruppenrichtlinien", "computerverwaltung", "datentragerverwaltung", "taskmanager", "sicherheit"]),
        (systemSatz, ["consent", "credentialuibroker", "logonui", "lockapp", "winlogon", "pickerhost", "smartscreen", "msiexec"], ["benutzerkontensteuerung"])
    ];
    /// <summary>Programme, die Leo weder ansieht noch bedient.</summary>
    public static string? Gesperrt(string kennung, string programm, string titel = "")
    {
        var w = Woerter(programm);
        var k = kennung.ToLowerInvariant();
        if (k == "leo" || k.Length == 0 && w is ["leo"]) return eigenSatz;
        if (Blickschutz.Eigener(kennung, programm) is { } eigener) return eigener;
        // „Ausführen“ (Windows+R) nimmt Befehle an wie ein Terminal.
        if (k == "explorer" && Schlicht(titel) is "ausfuhren" or "run" && titel.Length > 0) return befehlsSatz;
        foreach (var (satz, dateien, namen) in sperre) if (k.Length > 0 && dateien.Contains(k) || w.Length is > 0 and < 4 && w.Any(namen.Contains)) return satz;
        return null;
    }
    /// <summary>Fragt hier Windows selbst: Kennwort, Freigabe, Anmeldung? Davor tritt alles zurück, was Leo über den Bildschirm legt.</summary>
    public static bool Systemfrage(string kennung, string programm) => Gesperrt(kennung, programm) == systemSatz;
    /// <summary>Solche Fenster kommen auch nicht mit aufs Foto, wenn sie nur im Hintergrund liegen.</summary>
    public static bool Unsichtbar(string kennung, string programm) => Blickschutz.Eigener(kennung, programm) is not null || Gesperrt(kennung, programm) is kennwortSatz or geldprogrammSatz;

    private static readonly string[] geldseiten = ["dkb.de", "ing.de", "n26.com", "comdirect.de", "traderepublic.com", "scalable.capital", "paypal.com", "klarna.com", "klarna.de", "revolut.com", "wise.com", "stripe.com", "binance.com", "coinbase.com", "kraken.com", "bitpanda.com", "pay.google.com", "pay.amazon.de", "pay.amazon.com", "americanexpress.com", "flatex.de"],
        kennwortseiten = ["1password.com", "1password.eu", "bitwarden.com", "bitwarden.eu", "lastpass.com", "dashlane.com", "passwords.google.com", "pass.proton.me", "nordpass.com"],
        keineBank = ["datenbank", "bilddatenbank", "powerbank", "blutbank", "samenbank", "parkbank", "werkbank", "gartenbank"], bezahlpfade = ["checkout", "kasse", "payment", "payments", "zahlung", "bezahlen", "bezahlung"];
    /// <summary>Seiten im Netz, auf denen Leo nichts zu suchen hat: Bank, Bezahlen, Passwörter.</summary>
    public static string? GesperrteSeite(string titel, string adresse)
    {
        // Die Adresszeile der Browser lässt „https://“ gern weg.
        var a = adresse.Contains("://") || adresse.StartsWith("about:", StringComparison.Ordinal) || adresse.Length == 0 ? adresse : "https://" + adresse;
        if (Uri.TryCreate(a, UriKind.Absolute, out var u) && u.Host.Length > 0)
        {
            var host = u.Host.ToLowerInvariant();
            bool auf(string[] l) => l.Any(x => host == x || host.EndsWith("." + x, StringComparison.Ordinal));
            if (auf(kennwortseiten)) return kennwortSatz;
            var teile = host.Split('.')[..^1].SelectMany(t => t.Split('-'));
            if (auf(geldseiten) || teile.Any(t => t is "banking" or "onlinebanking" || t.StartsWith("sparkasse", StringComparison.Ordinal) || t.StartsWith("bankof", StringComparison.Ordinal)
                || (t.EndsWith("bank", StringComparison.Ordinal) || t.EndsWith("banken", StringComparison.Ordinal)) && !keineBank.Contains(t))) return geldprogrammSatz;
            if (!auf(["github.com", "gitlab.com"]) && new string([.. u.AbsolutePath.ToLowerInvariant().Select(c => char.IsLetterOrDigit(c) ? c : ' ')]).Split(' ').Any(bezahlpfade.Contains)) return "Auf einer Bezahlseite klicke ich nichts an. Das bleibt bei Ihnen.";
            return null;
        }
        var s = Schlicht(titel);
        return new[] { "online banking", "onlinebanking", "zur kasse", "paypal" }.Any(s.Contains) ? geldprogrammSatz : null;
    }

    public static bool Einstellungen(Umstand u) => u.Kennung is "systemsettings" or "control" or "shellexperiencehost" or "quicksettings";
    private static readonly string[] geschuetzt = ["datenschutz", "berechtigungen", "sicherheit", "passwort", "kennwort", "konten", "ihre infos", "anmeldeoptionen", "familie", "andere benutzer", "arbeits oder schulkonto", "autostart", "mikrofon", "kamera", "fur entwickler", "entwicklermodus", "geratemanager", "wiederherstellung", "windows defender", "firewall", "windows sicherung", "e mail konten",
        "privacy", "permissions", "security", "password", "accounts", "sign in options", "other users", "startup", "microphone", "camera", "for developers", "device encryption", "gerateverschlusselung", "recovery"];
    /// <summary>Seiten der Einstellungen, auf denen es um Freigaben, Konten und Kennwörter geht. Ansehen und weiterblättern ja, verstellen nie.</summary>
    private static bool Geschuetzt(string titel) { var s = Schlicht(titel); return geschuetzt.Any(s.Contains); }

    /// <summary>Zeilenumbrüche schickt mancher Empfänger gleich ab. Sie bleiben nur, wo sie sicher eine neue Zeile sind.</summary>
    /// <summary>Steht <paramref name="soll"/> unmittelbar vor der Schreibmarke? Manches Programm macht aus geraden Anführungszeichen runde; das ist noch derselbe Text.</summary>
    public static bool StehtDavor(string vor, string soll)
    {
        static string gleich(string t) => string.Concat(t.ReplaceLineEndings("\n").Select(c => c switch { '\u00a0' => ' ', '„' or '“' or '”' or '«' or '»' => '"', '‚' or '‘' or '’' => '\'', _ => c }));
        return soll.Length > 0 && gleich(vor).EndsWith(gleich(soll), StringComparison.Ordinal);
    }
    /// <summary>So oft muss die Rücktaste gedrückt werden, damit <paramref name="t"/> weg ist.</summary>
    public static int Rueckschritte(string t) => new System.Globalization.StringInfo(t.ReplaceLineEndings("\n")).LengthInTextElements;

    public static string Tippbar(string t, Umstand u)
    {
        var mehrzeilig = (u.Ziel ?? u.Fokus)?.Rolle == Rolle.Textfeld && !Bote(u) && !ImNetz(u);
        var s = new StringBuilder();
        foreach (var c in t.ReplaceLineEndings("\n")) { if (c is '\n' or '\t') s.Append(mehrzeilig ? c : ' '); else if (!char.IsControl(c)) s.Append(c); }
        return s.ToString();
    }
}

// ---- Tasten

[Flags] public enum Zusatz { Keine = 0, Strg = 1, Umschalt = 2, Alt = 4, Win = 8 }
/// <summary>Eine Taste mit Zusatztasten. Buchstaben bleiben Zeichen, denn wo „z“ liegt, weiß nur die eingestellte Tastatur.</summary>
/// <param name="Nummer">Virtuelle Tastennummer von Windows, 0 bei Zeichen. Null und kein Zeichen: nur die Windows-Taste.</param>
public readonly record struct Tastendruck(int Nummer, char? Zeichen = null, Zusatz Zu = Zusatz.Keine)
{
    public const int Eingabe = 0x0D, Tab = 0x09, Leer = 0x20, Rueck = 0x08, Esc = 0x1B, Entf = 0x2E, F4 = 0x73;
    // „Befehl“ und „cmd“ sagt, wer vom Mac kommt. Gemeint ist hier Strg.
    private static readonly Dictionary<string, Zusatz> zusaetze = new()
    {
        ["strg"] = Zusatz.Strg, ["ctrl"] = Zusatz.Strg, ["control"] = Zusatz.Strg, ["steuerung"] = Zusatz.Strg, ["befehl"] = Zusatz.Strg, ["befehlstaste"] = Zusatz.Strg, ["cmd"] = Zusatz.Strg, ["command"] = Zusatz.Strg, ["⌘"] = Zusatz.Strg, ["⌃"] = Zusatz.Strg,
        ["umschalt"] = Zusatz.Umschalt, ["umschalttaste"] = Zusatz.Umschalt, ["shift"] = Zusatz.Umschalt, ["⇧"] = Zusatz.Umschalt, ["alt"] = Zusatz.Alt, ["wahl"] = Zusatz.Alt, ["wahltaste"] = Zusatz.Alt, ["option"] = Zusatz.Alt, ["opt"] = Zusatz.Alt, ["⌥"] = Zusatz.Alt,
        ["win"] = Zusatz.Win, ["windows"] = Zusatz.Win, ["windowstaste"] = Zusatz.Win
    };
    private static readonly Dictionary<string, int> tasten = Tabelle();
    private static Dictionary<string, int> Tabelle()
    {
        Dictionary<string, int> d = [];
        foreach (var (n, w) in new (int, string)[] { (Eingabe, "eingabe eingabetaste enter return zeilenschalter"), (Tab, "tab tabulator tabulatortaste"), (Leer, "leer leertaste space"), (Rueck, "rück rücktaste rückschritt backspace löschen löschtaste"),
            (Entf, "entf entfernen delete del"), (Esc, "esc escape"), (0x25, "links pfeillinks left"), (0x27, "rechts pfeilrechts right"), (0x28, "runter unten pfeilrunter pfeilunten down"), (0x26, "hoch oben pfeilhoch pfeiloben up"),
            (0x21, "bildauf seitehoch pageup"), (0x22, "bildab seiterunter pagedown"), (0x24, "pos1 home anfang"), (0x23, "ende end"), (0x2D, "einfg einfügen insert") }) foreach (var x in w.Split(' ')) d[x] = n;
        for (var i = 1; i <= 12; i++) d["f" + i] = 0x6F + i;
        return d;
    }

    /// <summary>„Strg Umschalt S“, „ctrl+s“, „Alt F4“, „Pfeil nach unten“, „Eingabe“.</summary>
    public static Tastendruck? Gesagt(string t)
    {
        var s = t.ToLowerInvariant().Normalize(NormalizationForm.FormC);
        foreach (var z in "⌘⇧⌥⌃") s = s.Replace(z.ToString(), $" {z} ");
        // „strg++“ meint das Pluszeichen, sonst trennt es nur. Ebenso der Strich.
        var zeichen = s.EndsWith("++", StringComparison.Ordinal) || s == "+" || s.EndsWith(" plus", StringComparison.Ordinal) ? "+" : s.EndsWith("+-", StringComparison.Ordinal) || s.EndsWith(" -", StringComparison.Ordinal) || s.EndsWith("minus", StringComparison.Ordinal) ? "-" : null;
        List<string> rest = [];
        var zu = Zusatz.Keine;
        foreach (var w in s.Split(s.Length > 1 ? ['+', ' ', ',', '-'] : ['+', ' '], StringSplitOptions.RemoveEmptyEntries))
        {
            if (zusaetze.TryGetValue(w, out var z)) zu |= z;
            else if (w is not ("die" or "taste" or "und" or "nach" or "plus" or "minus" or "auf") || rest.FirstOrDefault() == "bild") rest.Add(w);
        }
        if (zeichen is not null) rest.Add(zeichen);
        var k = string.Concat(rest);
        if (tasten.TryGetValue(k, out var n) || k.EndsWith("taste", StringComparison.Ordinal) && tasten.TryGetValue(k[..^5], out n)) return new(n, null, zu);
        if (k.Length == 1) return new(0, k[0], zu);
        return k.Length == 0 && zu == Zusatz.Win ? new(0, null, zu) : null;
    }
}

// ---- Bild und Bildschirm

/// <summary>Rechnet zwischen den Bildpunkten des Fotos und denen des Schreibtischs um. Beide zählen von oben links; der zweite Bildschirm darf links daneben liegen.</summary>
public readonly record struct Schirmbild(Feld Schirm, double Breite, double Hoehe)
{
    /// <summary>Null, wenn die Stelle neben dem Bild liegt. Der äußerste Rand zählt noch dazu.</summary>
    public (double X, double Y)? Punkt(double x, double y) => double.IsFinite(x) && double.IsFinite(y) && x >= 0 && y >= 0 && x <= Breite && y <= Hoehe
        ? (Math.Min(Schirm.Rechts - 1, Schirm.X + x / Math.Max(1, Breite) * Schirm.B), Math.Min(Schirm.Unten - 1, Schirm.Y + y / Math.Max(1, Hoehe) * Schirm.H)) : null;
    /// <summary>Liegt die Mitte auf dem Bild? Auf einem Ausschnitt fehlt zum Beispiel die Taskleiste.</summary>
    public bool Zeigt(Feld r) => r.MitteX >= Schirm.X && r.MitteX <= Schirm.Rechts && r.MitteY >= Schirm.Y && r.MitteY <= Schirm.Unten;
    public Feld ImBild(Feld r)
    {
        double fx = Breite / Math.Max(1, Schirm.B), fy = Hoehe / Math.Max(1, Schirm.H);
        return new((r.X - Schirm.X) * fx, (r.Y - Schirm.Y) * fy, r.B * fx, r.H * fy);
    }
}

// ---- Übernahme

/// <summary>Eine Übernahme gilt für einen Auftrag. Sie endet mit ihm, beim Anhalten, nach langer Stille und spätestens nach einer Viertelstunde.</summary>
public sealed class Uebernahme(string id, DateTime jetzt)
{
    public const int Schritte = 60;
    public string Id { get; } = id;
    public string? Ende { get; private set; }
    private readonly DateTime beginn = jetzt;
    private DateTime zuletzt = jetzt;
    private int getan;
    public bool Laeuft(DateTime jetzt) => Ende is null && (jetzt - zuletzt).TotalSeconds < 120 && (jetzt - beginn).TotalSeconds < 900;
    /// <summary>Vor jedem Blick und jeder Handlung. Eine fremde oder beendete Übernahme tut nichts mehr.</summary>
    public void Weiter(string? mit, DateTime jetzt, bool tut)
    {
        if (mit != Id || !Laeuft(jetzt)) throw new LeoFehler("abgebrochen", Ende == "nutzer" ? "Sie haben übernommen, ich halte an." : "Die Übernahme ist beendet.");
        zuletzt = jetzt;
        if (tut && getan++ >= Schritte) throw new LeoFehler("abgebrochen", "Das waren zu viele Schritte auf einmal. Ich höre hier auf.");
    }
    /// <summary>Der Nutzer ist gerade selbst dran. Die Zeit läuft solange nicht gegen den Auftrag.</summary>
    public void Ruhe(DateTime jetzt) { if (Ende is null) zuletzt = jetzt; }
    public void Halt(string grund) => Ende ??= grund;
}

/// <summary>Merkt, ob der Nutzer selbst eingreift. Ein Stoß gegen den Tisch bewegt die Maus auch, deshalb zählt erst ein echtes Stück Weg.</summary>
/// <param name="beginn">Zeiten in Sekunden</param>
public sealed class Eingriff(double beginn)
{
    private const double weg = 14, fenster = 0.6, schonzeit = 0.7;
    private double summe, letzte = double.NegativeInfinity;
    public bool Maus(double dx, double dy, double jetzt)
    {
        if (jetzt - beginn <= schonzeit) return false;
        if (jetzt - letzte > fenster) summe = 0;
        letzte = jetzt;
        summe += Math.Abs(dx) + Math.Abs(dy);
        return summe > weg;
    }
    /// <summary>Klick, Rad oder Taste. Escape gilt sofort, alles andere erst nach der Schonzeit, damit das Ende des Befehls selbst nicht zählt.</summary>
    public bool Taste(bool esc, double jetzt) => esc || jetzt - beginn > schonzeit;
}

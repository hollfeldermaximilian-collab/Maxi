using System.Globalization;
using System.Text.RegularExpressions;

namespace Ion;

/// <summary>Kleine Notizen der App, bis eine richtige Stelle da ist. Nie Inhalte, die der Nutzer gesagt hat.</summary>
public static class Protokoll
{
    public static Action<string> Schreibe { get; set; } = static _ => { };
    public static void Fehler(string wo, Exception e) => Schreibe($"{wo}: {e.GetType().Name}");
    public static void Notiz(string t) => Schreibe(t);
}

/// <summary>Zeiten zwischen Seite und App: ISO mit Zeitzone, Tage als JJJJ-MM-TT.</summary>
public static partial class Zeit
{
    public static double Ms(DateTimeOffset? d = null) => (d ?? DateTimeOffset.UtcNow).ToUnixTimeMilliseconds();
    public static string Text(DateTimeOffset d) => d.ToString("yyyy-MM-dd'T'HH:mm:sszzz", CultureInfo.InvariantCulture);
    public static string Tag(DateTimeOffset d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    public static bool IstNurTag(string t) => NurTag().IsMatch(t);

    /// <summary>Liest ISO mit und ohne Zone (ohne gilt die Ortszeit), reine Tage und Millisekunden.</summary>
    public static DateTimeOffset? Lies(Wert w, TimeZoneInfo? zone = null)
    {
        if (w.IstZahl) return w.Zahl is { } z && z is > 1e11 and < 1e14 ? DateTimeOffset.FromUnixTimeMilliseconds((long)z) : null;
        if (w.Wort is not { } t) return null;
        if (MitZone().IsMatch(t)) return DateTimeOffset.TryParse(t, CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;
        if (!DateTime.TryParseExact(t, ["yyyy-MM-dd", "yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd HH:mm", "yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd'T'HH:mm:ss.fff"], CultureInfo.InvariantCulture, DateTimeStyles.None, out var o)) return null;
        zone ??= TimeZoneInfo.Local;
        // Die Stunde, die es bei der Umstellung auf die Sommerzeit nicht gibt, rückt eine weiter.
        if (zone.IsInvalidTime(o)) o = o.AddHours(1);
        return new DateTimeOffset(o, zone.GetUtcOffset(o));
    }
    [GeneratedRegex(@"^\d{4}-\d\d-\d\d$")] private static partial Regex NurTag();
    [GeneratedRegex(@"T.*(?:Z|[+-]\d\d:?\d\d)$")] private static partial Regex MitZone();
}

/// <summary>Wer welche Sprache spricht: Ions eigene Stimme oder eine von Windows.</summary>
public static class Sprachen
{
    /// <summary>Was das eigene Sprachmodell kann. Dieselbe Liste steht in der Seite als <c>KEHLSPR</c>.</summary>
    public static readonly HashSet<string> Eigene = ["de", "en", "es", "fr", "it", "pt", "nl", "pl", "tr", "ru", "uk", "ar", "ja", "ko", "cs", "hr", "el", "sv", "da", "ro", "hu", "hi", "bg", "fi", "et", "lt", "lv", "sk", "sl", "id", "vi"];

    /// <summary>Das Kürzel, unter dem die Seite eine Sprache führt: „nb-NO“ wird „no“, „fil-PH“ wird „tl“, Kantonesisch bekommt ein eigenes.</summary>
    public static string Kuerzel(string kennung)
    {
        var t = kennung.ToLowerInvariant().Split('-', '_');
        return t[0] switch { "nb" or "nn" => "no", "fil" => "tl", "iw" => "he", "zh" when t.Contains("hk") || t.Contains("mo") => "yue", var k => k };
    }
}

public sealed record Rufnummer(string Waehlbar, Rufnummer.Sorte Art)
{
    public enum Sorte { Normal, Notruf, Kurzwahl, Kostenpflichtig }
    public string Ziffern => new([.. Waehlbar.Where(char.IsAsciiDigit)]);
    /// <summary>Die letzten neun Ziffern genügen, um dieselbe Nummer in anderer Schreibweise zu erkennen.</summary>
    public static bool Gleich(string a, string b)
    {
        static string z(string t) { var x = new string([.. t.Where(char.IsAsciiDigit)]); return x.Length > 9 ? x[^9..] : x; }
        return z(a) is { Length: >= 6 } x && x == z(b);
    }
}

public static class Rufnummern
{
    public static readonly Dictionary<string, string> Vorwahlen = new() { ["DE"] = "+49", ["AT"] = "+43", ["CH"] = "+41", ["LI"] = "+423", ["LU"] = "+352" };
    private static readonly HashSet<string> notrufe = ["110", "112", "116116", "116117", "144", "133", "122", "117", "118", "911", "999"];
    private static readonly Dictionary<string, string[]> teuer = new()
    {
        ["+49"] = ["900", "190", "180", "137", "138", "118", "19", "12"],
        ["+43"] = ["900", "901", "930", "931", "939", "810", "820", "821", "828"],
        ["+41"] = ["900", "901", "906"]
    };
    /// <summary>Satelliten- und internationale Mehrwertnetze</summary>
    private static readonly string[] teuerWeltweit = ["+881", "+882", "+883", "+870", "+979"];

    public static Rufnummer? Lies(string roh, string land)
    {
        // Endziffern hinter Komma, Semikolon oder Raute (Durchwahltöne) bleiben weg.
        var t = roh.Split([',', ';', '#'], StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "";
        t = t.Replace("(0)", "").Trim();
        var plus = t.StartsWith('+') || t.StartsWith('＋');
        if (t.Any(char.IsLetter)) return null;
        var ziffern = new string([.. t.Where(char.IsAsciiDigit)]);
        if (ziffern.Length == 0) return null;
        if (!plus && notrufe.Contains(ziffern)) return new(ziffern, Rufnummer.Sorte.Notruf);

        var vorwahl = Vorwahlen.GetValueOrDefault(land.ToUpperInvariant(), "+49");
        string e164;
        if (plus) e164 = "+" + ziffern;
        else if (ziffern.StartsWith("00")) e164 = "+" + ziffern[2..];
        else if (ziffern.StartsWith('0')) e164 = vorwahl + ziffern[1..];
        // Ohne Vorwahl: Kurzwahl oder Ortsnetz. Auskunftsdienste (118xx) sind teuer.
        else if (ziffern.StartsWith("118") && ziffern.Length >= 5) return new(ziffern, Rufnummer.Sorte.Kostenpflichtig);
        else return ziffern.Length >= 3 ? new(ziffern, Rufnummer.Sorte.Kurzwahl) : null;
        // Manche schreiben +49 0171 …
        foreach (var v in Vorwahlen.Values) if (v is not ("+423" or "+352") && e164.StartsWith(v + "0")) e164 = v + e164[(v.Length + 1)..];
        if (e164.Length is < 8 or > 16) return null;
        var kostet = teuerWeltweit.Any(e164.StartsWith) || teuer.Any(p => p.Value.Any(x => e164.StartsWith(p.Key + x)));
        return new(e164, kostet ? Rufnummer.Sorte.Kostenpflichtig : Rufnummer.Sorte.Normal);
    }
}

/// <summary>Adressen, mit denen Windows andere Programme bittet, etwas zu tun.</summary>
public static class Adressen
{
    /// <summary>Prüft die Nummer und lehnt teure Dienste ab.</summary>
    public static Rufnummer Nummer(string roh, string? land = null)
    {
        var n = Rufnummern.Lies(roh, land ?? Land) ?? throw IonFehler.Fehler("Diese Nummer lässt sich nicht wählen.");
        return n.Art != Rufnummer.Sorte.Kostenpflichtig ? n : throw IonFehler.NichtErlaubt("Das ist eine kostenpflichtige Sondernummer. Die wähle ich nicht.");
    }
    public static string Land { get { try { return RegionInfo.CurrentRegion.TwoLetterISORegionName is { Length: 2 } l && char.IsLetter(l[0]) ? l : "DE"; } catch (ArgumentException) { return "DE"; } } }

    public static string Telefon(Rufnummer n) => "tel:" + n.Waehlbar;
    public static string WhatsApp(Rufnummer n, string text) => n.Art == Rufnummer.Sorte.Normal && n.Waehlbar.StartsWith('+')
        ? $"whatsapp://send?phone={n.Ziffern}" + (text.Length == 0 ? "" : "&text=" + Kodiert(text))
        : throw IonFehler.Fehler("WhatsApp braucht die Nummer mit Landesvorwahl.");
    /// <summary>Ein Entwurf im Mailprogramm. Gesendet wird er dort von Hand.</summary>
    public static string Mail(IEnumerable<string> an, string betreff, string text)
    {
        var ziele = an.Select(a => a.Trim()).Where(a => a.Length > 0).ToList();
        foreach (var a in ziele) if (!Regex.IsMatch(a, @"^[^\s@<>?&,;""]+@[^\s@<>?&,;""]+\.[^\s@<>?&,;""]+$")) throw IonFehler.Fehler($"„{a}“ ist keine Mailadresse.");
        var u = "mailto:" + string.Join(',', ziele.Select(a => Kodiert(a).Replace("%40", "@"))) + "?subject=" + Kodiert(betreff) + "&body=" + Kodiert(text.ReplaceLineEndings("\r\n"));
        // Windows kürzt längere Adressen stillschweigend. Dann lieber gar nicht als mit halbem Text.
        return u.Length <= 2000 ? u : throw IonFehler.Fehler("Der Text ist zu lang für einen Entwurf über das Mailprogramm. Ich lege ihn stattdessen gern in die Zwischenablage.");
    }
    /// <summary>Strenge Kodierung: Ein nacktes „+“ käme sonst als Leerzeichen an, ein „&amp;“ schnitte den Text ab.</summary>
    public static string Kodiert(string t) => Uri.EscapeDataString(t);

    private static readonly HashSet<string> erlaubt = ["https", "http", "mailto", "spotify", "whatsapp", "webcal", "ms-settings", "bingmaps"];
    /// <summary>Adressen, die Ion auf Befehl öffnen darf. Keine Dateien, keine Skripte, keine fremden Protokolle.</summary>
    public static Uri Oeffenbar(string t)
    {
        var roh = t.Trim();
        if (!Uri.TryCreate(roh.Contains(':') ? roh : "https://" + roh, UriKind.Absolute, out var u)) throw IonFehler.Fehler("Diese Adresse ist unlesbar.");
        if (!erlaubt.Contains(u.Scheme.ToLowerInvariant()) || u.Scheme is "http" or "https" && u.Host.Length == 0) throw IonFehler.NichtErlaubt("Solche Adressen öffne ich nicht.");
        return u;
    }
}

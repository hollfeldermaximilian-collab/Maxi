namespace Leo;

/// <summary>
/// „Wo war ich?“: was von einem offenen Fenster gemerkt werden darf. Dieselben Regeln wie auf dem Mac (<c>LeoKern/Arbeitsstand.swift</c>).
/// Im Zweifel lieber nur der Name des Programms: Bank, Kennwörter, private Fenster, Nachrichten und Titel mit Zugangs- oder Kontodaten bleiben ganz draußen.
/// </summary>
public static class Arbeitsstand
{
    public sealed record Eintrag(string Programm, string Titel, string Datei, string Adresse);
    /// <summary>Titel und Seiten höchstens so lang.</summary>
    public const int Hoechstens = 160;

    private static readonly HashSet<string> browser = ["chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "safari", "arc", "chromium", "iexplore", "waterfox", "librewolf", "zen", "duckduckgo", "orion"],
        niemals = ["tor", "torbrowser", "tor browser", "lockapp", "logonui", "consent", "credentialuibroker", "searchhost", "startmenuexperiencehost", "shellexperiencehost", "textinputhost", "screenclippinghost", "snippingtool"],
        gespraeche = ["whatsapp", "signal", "telegram", "discord", "slack", "teams", "threema", "skype", "messenger", "viber", "wire", "element", "imessage", "nachrichten", "messages", "outlook", "olk", "hxoutlook", "thunderbird", "mail", "facetime", "zoom", "webex"];
    private static readonly string[] privat = ["inprivate", "inkognito", "incognito", "privates fenster", "privater modus", "privates surfen", "private browsing", "private window", "private navigation"],
        geheim = ["passwort", "passworter", "password", "passwords", "kennwort", "kennworter", "zugangsdaten", "geheimzahl", "tan", "pin", "puk", "iban", "kreditkarte", "kontoauszug", "kontoauszuge", "kontonummer", "depotauszug", "recovery", "seed", "login", "anmelden", "anmeldung", "einloggen", "diagnose", "befund", "arztbrief"];

    public static bool Browser(string kennung) => browser.Contains(kennung.ToLowerInvariant());
    private static bool Einer(HashSet<string> l, string kennung, string programm)
    {
        var w = Namenssuche.Woerter(programm);
        return l.Contains(kennung.ToLowerInvariant()) || w.Length is > 0 and < 4 && w.Any(l.Contains);
    }
    /// <summary>Nennt der Titel das Fenster privat?</summary>
    public static bool Privat(string titel)
    {
        var s = " " + string.Join(' ', Namenssuche.Woerter(titel)) + " ";
        return privat.Any(p => s.Contains(" " + p + " ", StringComparison.Ordinal));
    }
    /// <summary>Steht etwas darin, das nirgends liegen bleiben soll?</summary>
    public static bool Heikel(string text)
    {
        var w = Namenssuche.Woerter(text);
        return Privat(text) || w.Any(geheim.Contains) || Steuern.GesperrteSeite(text, "") is not null;
    }

    /// <summary>Null heißt: nichts merken. <paramref name="offen"/> sagt, ob sicher ist, dass das Fenster kein privates ist.</summary>
    public static Eintrag? Aus(string kennung, string programm, string titel, string datei = "", string adresse = "", bool offen = true)
    {
        programm = programm.Trim();
        if (programm.Length == 0 || Einer(niemals, kennung, programm) || Steuern.Unsichtbar(kennung, programm) || Steuern.Gesperrt(kennung, programm) is { } g && g.StartsWith("Diese Abfrage", StringComparison.Ordinal)) return null;
        var nur = new Eintrag(Kurz(programm), "", "", "");
        // Bei Browsern verrät nicht jeder Titel, ob das Fenster ein privates ist. Ohne diese Gewissheit bleibt es beim Namen des Programms.
        if (Browser(kennung) || adresse.Length > 0)
        {
            if (!offen || adresse.Length == 0) return nur;
            return Seite(adresse) is { } u && !Heikel(titel) && Steuern.GesperrteSeite(titel, u) is null ? new(nur.Programm, Kurz(titel), "", u) : null;
        }
        if (Einer(gespraeche, kennung, programm)) return nur;
        if (Heikel(titel) || Heikel(Path.GetFileName(datei.Replace('\\', '/')))) return null;
        return new(Kurz(programm), Kurz(titel), Brauchbar(datei) ? datei : "", "");
    }

    /// <summary>Nur gewöhnliche Seiten, und keine Adresse, die selbst ein Schlüssel ist.</summary>
    public static string? Seite(string adresse)
    {
        if (!Uri.TryCreate(adresse, UriKind.Absolute, out var u) || u.Scheme is not ("https" or "http") || u.UserInfo.Length > 0 || adresse.Length > 900 || u.IsLoopback) return null;
        var w = Namenssuche.Woerter(Uri.UnescapeDataString(u.AbsolutePath + " " + u.Query));
        if (w.Any(x => x is "token" or "session" or "sessionid" or "auth" or "oauth" or "signature" or "sig" or "key" or "apikey" or "code" or "secret" or "reset" or "verify" or "logout" || geheim.Contains(x))) return null;
        return u.GetLeftPart(UriPartial.Query);
    }
    /// <summary>Eigene, örtliche Dateien. Netzpfade verrieten beim Öffnen die Anmeldung.</summary>
    private static bool Brauchbar(string p) => p.Length is > 0 and < 500 && !p.StartsWith(@"\\", StringComparison.Ordinal) && !p.StartsWith("//", StringComparison.Ordinal);
    private static string Kurz(string t) { t = string.Join(' ', t.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)); return t.Length > Hoechstens ? t[..Hoechstens] : t; }

    /// <summary>Welche der zuletzt benutzten Dateien steht im Titel? Nur bei genau einem Treffer.</summary>
    public static string? DateiZum(string titel, IEnumerable<string> namen)
    {
        List<string> l = [.. namen.Where(n => n.Length > 3 && Path.HasExtension(n) && Beginnt(titel, n)).Distinct(StringComparer.OrdinalIgnoreCase)];
        if (l.Count == 0) l = [.. namen.Where(n => Path.HasExtension(n) && Path.GetFileNameWithoutExtension(n) is { Length: > 3 } o && Beginnt(titel, o)).Distinct(StringComparer.OrdinalIgnoreCase)];
        return l.Count == 1 ? l[0] : null;
        // „Brief.docx - Word“, „*Notiz.txt – Editor“
        static bool Beginnt(string titel, string n) { var t = titel.TrimStart('*', '●', ' '); return t.StartsWith(n, StringComparison.OrdinalIgnoreCase) && (t.Length == n.Length || t[n.Length..].TrimStart() is ['-' or '–' or '—' or '[' or '(' or '*' or '•', ..]); }
    }
}

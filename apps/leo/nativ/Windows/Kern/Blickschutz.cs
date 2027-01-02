namespace Leo;

/// <summary>
/// Was Leo nicht ansieht, auch wenn er auf den Bildschirm schauen soll: Passwörter, Geld, private Fenster und was der Nutzer selbst gesperrt hat.
/// Dieselben Regeln wie auf dem Mac (<c>LeoKern/Blickschutz.swift</c>).
/// </summary>
public static class Blickschutz
{
    public const string PrivatSatz = "Das ist ein privates Fenster. Da sehe ich nicht hin.";
    private static volatile string[] liste = [];
    private static volatile bool privatErlaubt;

    /// <summary>Vom Nutzer gesperrte Programme, so wie er sie genannt hat.</summary>
    public static IReadOnlyList<string> Eigene => liste;
    /// <summary>Hat der Nutzer private Fenster freigegeben?</summary>
    public static bool PrivatErlaubt { get => privatErlaubt; set => privatErlaubt = value; }
    public static void Setze(IEnumerable<string> l) =>
        liste = [.. l.Select(n => string.Join(' ', n.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))).Where(n => Namenssuche.Woerter(n) is { Length: > 0 } w && w is not ["leo"] && n.Length <= 60).Take(60)];
    /// <summary>Sperrt ein Programm oder gibt es wieder frei. Falsch, wenn sich dadurch nichts ändert.</summary>
    public static bool Merke(string name, bool gesperrt)
    {
        var vor = liste;
        if (gesperrt) { if (!vor.Any(e => Gleich(e, name))) Setze([.. vor, name]); }
        else Setze(vor.Where(e => !Gleich(e, name) && !Trifft(e, "", name)));
        return !vor.SequenceEqual(liste);
    }
    private static bool Gleich(string a, string b) => string.Concat(Namenssuche.Woerter(a)) == string.Concat(Namenssuche.Woerter(b));

    /// <summary>„Word“ meint „Microsoft Word“, „whats app“ meint „WhatsApp“, aber „Mail“ nicht „Mailbutler“.</summary>
    public static bool Trifft(string eintrag, string kennung, string programm)
    {
        string[] e = Namenssuche.Woerter(eintrag), p = Namenssuche.Woerter(programm);
        if (e.Length == 0) return false;
        var eins = string.Concat(e);
        if (p.Length > 0 && (string.Concat(p) == eins || Enumerable.Range(0, Math.Max(0, p.Length - e.Length + 1)).Any(i => p.AsSpan(i, e.Length).SequenceEqual(e)))) return true;
        return kennung.Length > 0 && string.Concat(Namenssuche.Woerter(kennung)) == eins;
    }
    /// <summary>Der Satz dazu, wenn der Nutzer dieses Programm gesperrt hat.</summary>
    public static string? Eigener(string kennung, string programm) =>
        liste.Any(e => Trifft(e, kennung, programm)) ? $"„{(programm.Length > 0 ? programm : kennung)}“ haben Sie für mich gesperrt." : null;

    /// <summary>Warum Leo ein Fenster nicht ansieht, sonst null. <paramref name="titel"/>: alle Titel, unter denen Windows das Fenster führt.</summary>
    public static string? Grund(string kennung, string programm, params ReadOnlySpan<string> titel)
    {
        if (Steuern.Unsichtbar(kennung, programm)) return Steuern.Gesperrt(kennung, programm);
        var tor = Namenssuche.Woerter(programm) is ["tor", "browser"];
        if (!tor && !Arbeitsstand.Browser(kennung)) return null;
        if (!privatErlaubt) { if (tor) return PrivatSatz; foreach (var t in titel) if (Arbeitsstand.Privat(t)) return PrivatSatz; }
        foreach (var t in titel) if (Steuern.GesperrteSeite(t, "") is { } s) return s;
        return null;
    }
}

/// <summary>Welcher Bildschirm gemeint ist, wenn jemand „der rechte“ oder „der andere“ sagt.</summary>
public static class Schirmwahl
{
    /// <param name="mitten">die Mitte jedes Bildschirms, y nach unten</param>
    /// <param name="haupt">Stelle des Hauptbildschirms</param>
    /// <param name="jetzt">Stelle des Bildschirms, auf dem gerade gearbeitet wird</param>
    public static int? Finde(string wunsch, IReadOnlyList<(double X, double Y)> mitten, int haupt, int jetzt)
    {
        var w = string.Concat(Namenssuche.Woerter(wunsch));
        var n = mitten.Count;
        if (n == 0) return null;
        if (w == "haupt") return haupt;
        int[] reihe = [.. Enumerable.Range(0, n).OrderBy(i => mitten[i].X).ThenBy(i => mitten[i].Y)];
        if (int.TryParse(w, out var z)) return z >= 1 && z <= n ? reihe[z - 1] : null;
        if (n < 2) return null;
        bool breit = mitten.Max(m => m.X) - mitten.Min(m => m.X) >= 200, hoch = mitten.Max(m => m.Y) - mitten.Min(m => m.Y) >= 200;
        return w switch
        {
            "links" when breit => reihe[0],
            "rechts" when breit => reihe[^1],
            "mitte" when breit && n % 2 == 1 => reihe[n / 2],
            "oben" when hoch => Enumerable.Range(0, n).MinBy(i => mitten[i].Y),
            "unten" when hoch => Enumerable.Range(0, n).MaxBy(i => mitten[i].Y),
            "anderer" when n == 2 => 1 - jetzt,
            _ => null
        };
    }
    /// <summary>Warum es den gewünschten nicht gibt.</summary>
    public static string Fehlt(int zahl) => zahl < 2 ? "Es ist nur ein Bildschirm angeschlossen." : $"So einen Bildschirm finde ich hier nicht. Angeschlossen sind {zahl}.";
}

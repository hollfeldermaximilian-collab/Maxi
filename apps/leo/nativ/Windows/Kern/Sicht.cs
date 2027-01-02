using System.Text.RegularExpressions;

namespace Leo;

/// <summary>Was beim Hinsehen schwarz wird: Zugangsschlüssel, Kartennummern und IBANs im Text. Dieselben Regeln wie auf dem Mac (<c>LeoKern/Sicht.swift</c>).</summary>
public static partial class Geheimtext
{
    public const string Ersatz = "geschwärzt";
    private const int hoechstens = 40_000;

    // Zugangsschlüssel verraten sich durch ihren Anfang. Zufällig aussehende Folgen allein zählen nicht, sonst fehlte jede zweite Adresse.
    [GeneratedRegex("""
        \bsk-[A-Za-z0-9_-]{16,}|\b(?:sk|pk|rk|whsec)_(?:live_|test_)?[A-Za-z0-9]{16,}|\bgh[opsur]_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bglpat-[A-Za-z0-9_-]{16,}
        |\bxox[abeoprs]-[A-Za-z0-9-]{10,}|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bAIza[A-Za-z0-9_-]{30,}|\bhf_[A-Za-z0-9]{20,}|\bnpm_[A-Za-z0-9]{30,}|\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}
        |\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}|-----BEGIN[ ][A-Z ]*PRIVATE[ ]KEY-----|\b[Bb]earer\s+(?=[^\s]*[0-9])[A-Za-z0-9._~+/=-]{20,}
        |\b(?i:pass(?:wor[dt]|phrase|code)|kennwort|api[ _-]?key|secret|token|pin|puk|cvc|cvv)["']?\s*[:=]\s*["']?(?=[^\s"']*[0-9])[^\s"']{3,}
        """, RegexOptions.IgnorePatternWhitespace | RegexOptions.CultureInvariant)] private static partial Regex Schluessel();
    [GeneratedRegex(@"(?<![0-9])[1-9](?:[ \u00A0-]?[0-9]){12,18}(?![0-9])")] private static partial Regex Karten();
    [GeneratedRegex(@"(?<![A-Za-z0-9])[A-Za-z]{2}[0-9]{2}(?:[ \u00A0-]?[A-Za-z0-9]){11,30}")] private static partial Regex Konten();

    /// <summary>Wo im Text Schlüssel, Kartennummern oder IBANs stehen.</summary>
    public static List<(int Ab, int Lang)> Stellen(string t)
    {
        if (t.Length > hoechstens) t = t[..hoechstens];
        if (t.Length < 6) return [];
        List<(int, int)> l = [.. Schluessel().Matches(t).Select(m => (m.Index, m.Length)), .. Karten().Matches(t).Where(m => Steuern.GeheimerText(m.Value)).Select(m => (m.Index, m.Length))];
        // Hinter der IBAN geht der Satz oft ohne Satzzeichen weiter. Es zählt das längste Stück, das aufgeht.
        foreach (Match m in Konten().Matches(t))
            for (var n = m.Length; n >= 15; n--)
                if (!char.IsWhiteSpace(m.Value[n - 1]) && Steuern.IstIban(m.Value[..n])) { l.Add((m.Index, n)); break; }
        l.Sort();
        return l;
    }
    public static bool Drin(string t) => t.Length > 0 && (Stellen(t).Count > 0 || Steuern.GeheimerText(t.Length > hoechstens ? t[..hoechstens] : t));
}

/// <summary>Welches Stück des Bildschirms nötig ist, um mit dem vorderen Fenster zu arbeiten.</summary>
public static class Ausschnitt
{
    public const double Rand = 14, KleinB = 360, KleinH = 260, Fast = .85;

    /// <param name="fenster">das Fenster, in dem gearbeitet wird</param>
    /// <param name="davor">was darüber liegt, von unten nach oben: Menüs, Dialoge, auch von anderen Programmen</param>
    /// <returns>Null, wenn der ganze Bildschirm genauso gut ist</returns>
    public static Feld? Waehle(Feld schirm, Feld fenster, IReadOnlyList<Feld>? davor = null)
    {
        static Feld? schnitt(Feld a, Feld b)
        {
            double x = Math.Max(a.X, b.X), y = Math.Max(a.Y, b.Y), w = Math.Min(a.Rechts, b.Rechts) - x, h = Math.Min(a.Unten, b.Unten) - y;
            return w < 2 || h < 2 ? null : new(x, y, w, h);
        }
        if (schirm.B <= 0 || schirm.H <= 0 || schnitt(fenster, schirm) is not { } r) return null;
        // Ein Menü darf über den Rand des Fensters hinausgehen, dann gehört es ganz dazu.
        foreach (var d in davor ?? [])
            if (schnitt(d, schirm) is { } s && s.X - 4 < r.Rechts && s.Rechts + 4 > r.X && s.Y - 4 < r.Unten && s.Unten + 4 > r.Y)
            {
                double x = Math.Min(r.X, s.X), y = Math.Min(r.Y, s.Y);
                r = new(x, y, Math.Max(r.Rechts, s.Rechts) - x, Math.Max(r.Unten, s.Unten) - y);
            }
        r = new(r.X - Rand, r.Y - Rand, r.B + 2 * Rand, r.H + 2 * Rand);
        if (r.B < KleinB) r = r with { X = r.X + (r.B - KleinB) / 2, B = KleinB };
        if (r.H < KleinH) r = r with { Y = r.Y + (r.H - KleinH) / 2, H = KleinH };
        // Erst hineinschieben, dann beschneiden: So bleibt auch am Rand genug zu sehen.
        r = r with { X = Math.Min(Math.Max(r.X, schirm.X), Math.Max(schirm.X, schirm.Rechts - r.B)), Y = Math.Min(Math.Max(r.Y, schirm.Y), Math.Max(schirm.Y, schirm.Unten - r.H)) };
        double l = Math.Floor(r.X), o = Math.Floor(r.Y);
        return schnitt(new(l, o, Math.Ceiling(r.Rechts) - l, Math.Ceiling(r.Unten) - o), schirm) is { } e && e.B * e.H < Fast * schirm.B * schirm.H ? e : null;
    }
}

/// <summary>Ein Dialog, der vor der eigentlichen Arbeit steht.</summary>
public sealed record Dialog(string Titel, string Text, string Art)
{
    /// <param name="sicher">Windows selbst nennt es einen Dialog, der beantwortet werden will. Sonst zählt es nur, wenn es nach Fehler, Warnung oder Frage klingt.</param>
    public static Dialog? Aus(string titel, IEnumerable<string> texte, IReadOnlyList<string> knoepfe, bool sicher)
    {
        List<string> l = [.. texte.Select(t => Steuern.Kurz(t, 300)).Where(t => t.Length > 0 && t != titel).Distinct()];
        var text = Steuern.Kurz(string.Join(' ', l), 500);
        var a = ArtVon(titel + " " + text, knoepfe);
        // Ein Dialog mit vielen Feldern ist ein Formular, keine Meldung.
        return sicher || a != "hinweis" && knoepfe.Count <= 4 && l.Count <= 8 ? new(Steuern.Kurz(titel, 120), text, a) : null;
    }
    private static readonly string[] fehler = ["fehler", "fehlgeschlagen", "gescheitert", "konnte nicht", "konnten nicht", "kann nicht", "konnen nicht", "nicht moglich", "nicht gefunden", "nicht geoffnet werden", "ungultig", "abgesturzt", "unerwartet beendet", "reagiert nicht", "verweigert", "nicht berechtigt", "keine berechtigung", "nicht verfugbar", "abgebrochen", "nicht unterstutzt", "beschadigt",
            "error", "failed", "failure", "could not", "couldn t", "cannot", "can t", "unable to", "not found", "invalid", "crashed", "quit unexpectedly", "not responding", "stopped working", "denied", "not available", "not supported", "corrupt"],
        warnung = ["warnung", "achtung", "vorsicht", "warning", "caution", "ruckgangig gemacht", "nicht ruckgangig", "unwiderruflich", "endgultig", "dauerhaft", "geht verloren", "gehen verloren", "permanently", "be undone", "will be lost", "be lost"],
        frage = ["mochten sie", "mochtest du", "wollen sie", "willst du", "sollen die", "soll die", "sind sie sicher", "bist du sicher", "do you want", "would you like", "are you sure", "save changes", "anderungen speichern", "anderungen sichern"];
    private static string ArtVon(string text, IReadOnlyList<string> knoepfe)
    {
        var s = " " + string.Join(' ', Namenssuche.Woerter(text)) + " ";
        if (warnung.Any(s.Contains)) return "warnung";
        if (frage.Any(s.Contains)) return "frage";
        if (fehler.Any(s.Contains)) return "fehler";
        return knoepfe.SelectMany(Namenssuche.Woerter).Any(w => w is "abbrechen" or "cancel" or "nein" or "no") && (text.Contains('?') || knoepfe.Count > 2) ? "frage" : "hinweis";
    }
    public Wert AlsWert => Wert.O(("titel", Titel), ("text", Text), ("art", Art));
}

/// <summary>„Das Fenster mit der Rechnung“: sucht unter den offenen Fenstern nach dem Titel.</summary>
public static class Fensterwahl
{
    private static readonly HashSet<string> leer = ["das", "die", "der", "den", "dem", "ein", "eine", "einem", "einer", "mein", "meine", "meinem", "meiner", "meinen", "fenster", "mit", "von", "vom", "zu", "zum", "zur", "und", "in", "im", "wo", "steht", "ist", "offen", "offene", "offenen", "tab", "seite", "dokument", "datei"];

    /// <summary>Stellen aller Fenster, deren Titel zum Gesagten passt. Mehrere gleich gute bleiben alle stehen: Dann fragt Leo nach.</summary>
    public static List<int> Finde(string wunsch, IReadOnlyList<string> titel)
    {
        string[] alle = Namenssuche.Woerter(wunsch), rest = [.. alle.Where(w => !leer.Contains(w))], w = rest.Length == 0 ? alle : rest;
        if (w.Length == 0) return [];
        List<double> punkte = [.. titel.Select(t =>
        {
            var n = Namenssuche.Woerter(t);
            if (n.Length == 0) return 0;
            var p = 0.0;
            foreach (var q in w)
            {
                // „Rechnung“ steckt auch in „Stromrechnung“ und „Rechnungen“. Verhört: ein Buchstabe daneben.
                if (n.Contains(q)) p += 1;
                else if (n.Any(x => x.StartsWith(q, StringComparison.Ordinal) || q.Length >= 4 && x.Contains(q) || q.Length >= 6 && x.Length >= 5 && q.StartsWith(x, StringComparison.Ordinal))) p += .8;
                else if (q.Length >= 5 && n.Any(x => Namenssuche.Abstand(q, x) <= 1)) p += .6;
                else return 0;
            }
            return p / w.Length;
        })];
        var best = punkte.Count == 0 ? 0 : punkte.Max();
        return best <= 0 ? [] : [.. Enumerable.Range(0, punkte.Count).Where(i => punkte[i] >= best - .001)];
    }
}

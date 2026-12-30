using System.Text.RegularExpressions;

namespace Leo;

/// <summary>„Hey Leo“ am Anfang eines erkannten Satzes. Muster wie in <c>Zuhoeren.swift</c>.</summary>
public static partial class Rufwort
{
    private const string anrede = @"(?:hey+|hei|hej|hay|hai|hi|ey|he|hä|key|hallo|okay|ok)";
    /// <summary>So schreibt die Erkennung „Leo“, wenn sie es nicht kennt.</summary>
    private const string name = @"(?:leo|lio|le[- ]o|leeo|leoh|léo|leos)";
    /// <summary>In einem Wort geschrieben: „Helio, wie spät …“</summary>
    private const string kleb = @"(?:(?:h(?:ey|ei|ay|ai|i|e|ä)|k(?:ey|ei|ay|e|a|y)|t(?:e|ay)|d(?:e|ay)|e|ei|ey|a|ä|ae|ay|pa)-?(?:leo|lio))";
    /// <summary>Was sie noch daraus macht. Gilt nur, wenn der Baustein den Ruf schon gehört hat: „Hey Rio“ allein ist kein Ruf.</summary>
    private const string verhoert = @"(?:" + name + @"|lea|leah|leu|li|lee?|leh|lia|lyo|rio|neo|lilo|eo|io)";
    private const string ende = @"(?![\p{L}\p{N}])", danach = @"[\s,.!?:–-]*";
    private const RegexOptions wie = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
    [GeneratedRegex(@"^\W*(?:" + anrede + @"[\s,.!]+" + name + "|" + kleb + ")" + ende + danach, wie)] private static partial Regex Muster();
    [GeneratedRegex(@"(?<![\p{L}\p{N}])(?:" + anrede + @"[\s,.!]+" + verhoert + "|" + kleb + ")" + ende + danach, wie)] private static partial Regex Irgendwo();
    /// <summary>Hält sie den Ruf für ein einziges oder ein anderes Wort: „Heile, wie …“, „Helium …“.</summary>
    [GeneratedRegex(@"^\W*(?:" + name + @"|h(?:ei|e|ai)(?:le?|lle(?: er)?|li|lium|lia|lier|ligen|yo)|haile|tello|eyo|pilo|clio|kelia|(?:hey|hei|hej|hay)(?:[\s,.!]+(?:lehn|leg|ja|du|oh?|theo|leon))?)" + ende + danach, wie)] private static partial Regex Verklebt();
    [GeneratedRegex(@"(?<![\p{L}\p{N}])(?:" + anrede + @"|ha+i?|he+[iy]?|hi+|" + verhoert + "|" + kleb + @")(?![\p{L}\p{N}])", wie)] private static partial Regex Anklang();

    /// <summary>Was nach dem Rufwort im selben Atemzug folgte (auch leer). <c>null</c>: Leo war nicht gemeint.</summary>
    public static string? Rest(string t) => Muster().Match(t) is { Success: true } m ? t[(m.Index + m.Length)..].Trim() : null;
    /// <summary>Wie <see cref="Rest"/>, aber an jedem Satzanfang: „Moment. Hey Leo, wie spät ist es?“</summary>
    public static string? ImText(string t)
    {
        if (Rest(t) is { } r) return r;
        for (var i = 0; i + 1 < t.Length; i++) if (t[i] is '.' or '!' or '?' or '…' && char.IsWhiteSpace(t[i + 1]) && Rest(t[(i + 1)..]) is { } s) return s;
        return null;
    }
    /// <summary>Steht der Ruf irgendwo im Text? Nur fragen, wenn schon feststeht, dass er gefallen ist oder sein könnte.</summary>
    public static bool Enthalten(string t) => Irgendwo().IsMatch(t);
    /// <summary>Läuft gerade ein anderer Satz, etwa im Fernsehen, und klingt nichts am Ende nach einem Ruf? Dann hat sich der Baustein wohl verhört. Am Anfang und bei zwei, drei Wörtern gilt er allein.</summary>
    public static bool Mitten(string t)
    {
        var w = t.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        return w.Length > 3 && !Anklang().IsMatch(string.Join(' ', w[^4..]));
    }
    /// <summary>Was nach dem Rufwort kam, wenn schon feststeht, dass es gefallen ist, gleich wie die Erkennung es geschrieben hat.</summary>
    public static string Ohne(string t)
    {
        if (ImText(t) is { } r) return r;
        var m = Irgendwo().Match(t);
        if (!m.Success) m = Verklebt().Match(t);
        return (m.Success ? t[(m.Index + m.Length)..] : t).Trim();
    }
}

/// <summary>Findet Beginn und Ende von Gesprochenem am Pegel, damit im Leerlauf keine Erkennung läuft.</summary>
/// <param name="beginn">So viele Sekunden muss es laut sein.</param>
/// <param name="ende">So lange Stille beendet den Satz.</param>
public sealed class Sprechpause(double beginn = 0.06, double ende = 0.9)
{
    /// <summary>Pegel in Dezibel, der als Grundrauschen gilt. Folgt leiser Umgebung schnell, lauter langsam.</summary>
    public double Grund { get; private set; } = -55;
    public bool Spricht { get; private set; }
    /// <summary>Darf sich ändern, während jemand spricht (siehe <see cref="Geduld"/>).</summary>
    public double Ende { get; set; } = ende;
    private double ueber, unter, tief, fenster;
    /// <summary>Die leisesten Augenblicke der letzten zwei Sekunden. Rede hat immer Lücken, ein Lüfter nicht.</summary>
    private readonly Queue<double> tiefen = new();

    /// <summary>Jemand spricht sicher schon, etwa weil das Rufwort eben erkannt wurde.</summary>
    public void SprichtNun() { Spricht = true; unter = 0; }
    /// <summary>Der nächste Satz zählt neu; das Grundrauschen bleibt bekannt.</summary>
    public void VonVorn(double e) { Spricht = false; ueber = unter = 0; Ende = e; }

    public static double Pegel(ReadOnlySpan<float> p)
    {
        if (p.IsEmpty) return -120;
        float s = 0;
        foreach (var v in p) s += v * v;
        return 10 * Math.Log10((double)s / p.Length + 1e-12);
    }
    /// <returns>Wahr: beginnt. Falsch: endet.</returns>
    public bool? Nimm(double db, double dauer)
    {
        tief = Math.Min(tief, db);
        fenster += dauer;
        if (fenster >= 0.4)
        {
            tiefen.Enqueue(tief);
            if (tiefen.Count > 5) tiefen.Dequeue();
            tief = fenster = 0;
            if (tiefen.Count == 5 && tiefen.Min() is var t && t > Grund) Grund = Math.Min(t, -25);
        }
        var laut = db > Math.Max(Grund + 9, -52);
        if (!laut || !Spricht) Grund = Math.Clamp(Grund + (db - Grund) * Math.Min(1, dauer * (db < Grund ? 4 : 0.25)), -75, -25);
        if (laut) { ueber += dauer; unter = 0; } else { unter += dauer; if (unter > 0.1) ueber = 0; }
        if (!Spricht && ueber >= beginn) { Spricht = true; return true; }
        if (Spricht && unter >= Ende) { Spricht = false; ueber = 0; return false; }
        return null;
    }
}

/// <summary>Die letzten Sekunden Ton, nur im Speicher. Damit fehlt nach „Hey Leo“ kein Wort.</summary>
public sealed class Ringpuffer(int anzahl)
{
    private readonly float[] werte = new float[Math.Max(1, anzahl)];
    private int stelle;
    private bool voll;
    public void Nimm(ReadOnlySpan<float> p) { foreach (var v in p) { werte[stelle++] = v; if (stelle == werte.Length) { stelle = 0; voll = true; } } }
    /// <summary>Inhalt in zeitlicher Folge.</summary>
    public float[] Inhalt => voll ? [.. werte.AsSpan(stelle), .. werte.AsSpan(0, stelle)] : werte[..stelle];
    /// <summary>Vergisst alles bis auf die letzten Werte.</summary>
    public void Behalte(int n) { var i = Inhalt; Leere(); Nimm(i.AsSpan(Math.Max(0, i.Length - n))); }
    /// <summary>Überschreibt auch, was darin stand.</summary>
    public void Leere() { Array.Clear(werte); stelle = 0; voll = false; }
}

/// <summary>Wie lange nach dem letzten Wort noch gewartet wird. Vollständige kurze Befehle gelten sofort, offene Enden bekommen Zeit.</summary>
public static partial class Geduld
{
    private const RegexOptions wie = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
    /// <summary>„mach das Licht an“: Das abgetrennte Wort am Ende schließt den Satz.</summary>
    [GeneratedRegex(@"^(?:bitte )?(?:ruf|hör|mach|schalt|stell|leg|trag|sag|lies|hak|nimm|füg|schreib|halt|häng|bring|setz|gib|spiel|brich|schau|sieh|teil|richt)\w*\s.+\s(?:an|auf|ab|aus|ein|vor|mit|zu|um|hinzu|dazu|zurück|weiter|weg|nach|bei|los|durch)$", wie)] private static partial Regex Getrennt();
    [GeneratedRegex(@"(?:^|\s)(?:und|oder|aber|sondern|dass|weil|wenn|ob|als|wie|der|die|das|den|dem|des|ein|eine|einen|einem|einer|mein|meine|meinen|meinem|meiner|dein|deine|mit|ohne|für|auf|an|in|im|am|um|zu|zum|zur|von|vom|bei|beim|nach|vor|über|unter|bis|ab|per|noch|also|äh+m*|hm+|nämlich|ist|sind|hat|kann|soll|möchte|will|erinnere|erinner|schreib|schreibe|sag|frag|ruf|rufe|stell|stelle|setz|setze|spiel|spiele|öffne|übersetze|timer|wecker|termin)$", wie)] private static partial Regex Offen();
    [GeneratedRegex(@"^(?:ja|nein|nö|jep|genau|richtig|stopp?|halt|danke|weiter|lauter|leiser|pause|lagebericht|hilfe|wie bitte|noch ?mal|alle|beide|alles|wie spät ist es|wie ?viel uhr ist es|guten morgen|gute nacht|hallo|senden|abbrechen|erledigt|das war'?s)$|(?:^|\s)(?:minuten?|stunden?|sekunden?|uhr|prozent|euro|grad|heute|morgen|übermorgen|bitte|erledigt|einkaufsliste|aufgabenliste|spotify|whatsapp|wetter|geburtstag|bescheid|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)$", wie)] private static partial Regex Rund();
    [GeneratedRegex(@"^[\s\p{P}]+|[\s\p{P}]+$")] private static partial Regex Rand();

    /// <summary>Sekunden Stille, bis der Satz als beendet gilt.</summary>
    public static double Sekunden(string text)
    {
        var t = Rand().Replace(Rufwort.Rest(text) ?? text, "");
        // Nur „Hey Leo“: kurz abwarten, ob noch etwas kommt.
        if (t.Length == 0) return 0.7;
        if (Getrennt().IsMatch(t)) return 0.45;
        if (Offen().IsMatch(t)) return 1.6;
        if (Rund().IsMatch(t)) return 0.45;
        return t.Count(c => c == ' ') > 11 ? 0.9 : 0.7;
    }
}

/// <summary>Unterscheidet den Nutzer von Leos eigener Stimme, die trotz Echounterdrückung im Mikrofon landen kann.</summary>
public static class Echo
{
    private static string[] Worte(string t) => new string([.. t.ToLowerInvariant().Select(c => char.IsLetterOrDigit(c) ? c : ' ')]).Split(' ', StringSplitOptions.RemoveEmptyEntries);
    /// <summary>Ist das Gehörte nur, was Leo gerade selbst gesagt hat? Kurze Einwürfe wie „stopp“ zählen nie als Echo, außer Leo sagt genau das.</summary>
    public static bool IstEigenes(string gehoert, string gesagt)
    {
        string[] g = Worte(gehoert), s = Worte(gesagt);
        if (g.Length == 0 || s.Length == 0) return false;
        // Längste gemeinsame Folge: Reihenfolge zählt, einzelne Hörfehler nicht.
        var z = new int[s.Length + 1];
        foreach (var a in g)
        {
            var diagonal = 0;
            for (var i = 0; i < s.Length; i++) { var oben = z[i + 1]; z[i + 1] = Aehnlich(a, s[i]) ? diagonal + 1 : Math.Max(oben, z[i]); diagonal = oben; }
        }
        return (double)z[^1] / g.Length >= (g.Length < 3 ? 1 : 0.7);
    }
    private static bool Aehnlich(string a, string b) => a == b || a.Length > 4 && b.Length > 4 && a[..4] == b[..4] && Math.Abs(a.Length - b.Length) < 4;
}

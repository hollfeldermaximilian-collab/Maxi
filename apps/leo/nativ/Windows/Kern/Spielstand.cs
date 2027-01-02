using System.Globalization;
using System.Text.RegularExpressions;

namespace Leo;

/// <summary>
/// Findet die Spielstände eines Spiels an den Orten, an denen Spiele sie ablegen, kopiert sie in einen eigenen Ordner und holt eine Kopie zurück. Gegenstück: <c>Spielstand.swift</c>.
/// Ein Ort kommt immer aus der eigenen Suche. Eine Kopie gilt erst, wenn sie nachgezählt ist, und der alte Stand geht erst, wenn der neue ganz liegt.
/// </summary>
public static partial class Spielstand
{
    /// <param name="Wo">wie der Ort beim Vorlesen heißt, ohne den ganzen Pfad</param>
    /// <param name="Rein">hier legen Spiele nur Eigenes ab; in den Ordnern für Programmdaten liegt auch Zwischenspeicher</param>
    public sealed record Ort(string Pfad, string Wo, bool Rein = true);
    public readonly record struct Umfang(int Zahl, long Groesse, DateTime? Zuletzt);
    /// <param name="Von"><c>nutzer</c>, <c>selbst</c> nach dem Spiel oder <c>vorher</c>, die Kopie vor dem Zurückholen</param>
    public sealed record Kopie(string Kennung, string Spiel, DateTime Zeit, int Zahl, long Groesse, string Von, List<Ort> Orte, string Ordner);
    public const long Grenze = 3L << 30;
    /// <summary>Der Ordner für die Kopien, in den Dokumenten. Dort sucht er nie, sonst fände er sich selbst.</summary>
    public const string Haus = "L.E.O. Spielstände";
    private const string zettel = "sicherung.json", uhr = "yyyy-MM-dd HH.mm.ss";

    // ---- Suchen

    [GeneratedRegex(@"\s*[-–:(]?\s*\b(?:game of the year|goty|definitive|deluxe|ultimate|complete|enhanced|standard|legendary|gold|premium|anniversary|remastered|directors? cut)\b(?: edition)?\)?\s*$|\s+edition\s*$", RegexOptions.IgnoreCase)] private static partial Regex Fassung();
    [GeneratedRegex("^(?:saves?|saved|savedata|savedgames?|savegames?|savefiles?|gamesaves?|spielstaende|spielstande|speicherstande|worlds?|slots?|profiles?)$")] private static partial Regex Standordner();
    private static string Eng(string t) => string.Concat(Namenssuche.Woerter(t));
    /// <summary>Unter welchen Namen ein Spiel seinen Ordner anlegt, der genaueste zuerst: „Beispiel III: Wilde Jagd“ auch unter dem Titel vor oder nach dem Doppelpunkt.</summary>
    public static List<string> Namen(string spiel)
    {
        var n = spiel.Replace("™", "").Replace("®", "").Replace("©", "").Trim();
        var ohne = Fassung().Replace(n, "");
        List<string> l = [n, ohne];
        foreach (var t in new[] { n, ohne })
        {
            var i = t.IndexOfAny([':', '–', '—']);
            if (i < 0) i = t.IndexOf(" - ", StringComparison.Ordinal);
            if (i > 0) { l.Add(t[(i + 1)..].TrimStart('-', ' ')); l.Add(t[..i]); }
        }
        return [.. l.Select(Eng).Where((x, i) => x.Length >= (i < 2 ? 2 : 5)).Distinct()];
    }
    /// <param name="wurzeln">Ordner, in denen Spiele Stände ablegen</param>
    /// <param name="steam">der Ordner von Steam, darin liegt je Konto, was mit der Wolke abgeglichen wird</param>
    public static List<Ort> Suche(string spiel, string? steamNr, IReadOnlyList<Ort> wurzeln, string? steam, string spielordner)
    {
        var namen = Namen(spiel);
        List<(int Rang, Ort Ort)> fund = [];
        foreach (var w in wurzeln)
            foreach (var d in Unter(w.Pfad).Where(d => Path.GetFileName(d) != Haus).SelectMany(d => Unter(d).Prepend(d)))
            {
                var r = namen.IndexOf(Eng(Path.GetFileName(d)));
                if (r < 0) continue;
                var kern = Standorte(d, 4);
                var wo = $"{w.Wo}, {Path.GetFileName(d)}";
                if (kern.Count > 0) fund.AddRange(kern.Select(k => (r, new Ort(k, wo))));
                else if (w.Rein || Nachspielstand(d)) fund.Add((r, new(d, wo)));
            }
        // „Beispiel“ allein kann ein anderer Teil derselben Reihe sein. Es zählt nur, wenn nichts Genaueres da ist.
        var l = fund.Where(f => f.Rang == fund.Min(g => g.Rang)).Select(f => f.Ort).ToList();
        if (steam is not null && steamNr is { Length: > 0 } nr && nr.All(char.IsAsciiDigit))
            foreach (var konto in Unter(Path.Combine(steam, "userdata")))
                if (Path.Combine(konto, nr, "remote") is var p && Miss([new(p, "")]).Zahl > 0) l.Add(new(p, "Steam"));
        if (spielordner.Length > 3) l.AddRange(Standorte(spielordner, 3).Where(p => Miss([new(p, "")]) is { Zahl: > 0, Groesse: < Grenze }).Select(p => new Ort(p, "im Ordner des Spiels")));
        return [.. l.DistinctBy(o => o.Pfad).Where(o => !l.Any(x => x.Pfad != o.Pfad && Innen(x.Pfad, o.Pfad)) && Miss([o]).Zahl > 0)];
    }
    /// <summary>Ordner, die schon dem Namen nach Spielstände enthalten. Was darunter liegt, gehört dazu.</summary>
    private static List<string> Standorte(string ort, int tief) => tief == 0 ? [] : [.. Unter(ort).SelectMany(d => Standordner().IsMatch(Eng(Path.GetFileName(d))) ? Standorte(d, 1) is { Count: > 0 } k && !Dateien(d, false).Any() ? k : [d] : Standorte(d, tief - 1))];
    /// <summary>Zwischen Programmdaten zählt ein Ordner nur, wenn darin etwas wie ein Spielstand liegt und er klein ist.</summary>
    private static bool Nachspielstand(string d) => Miss([new(d, "")]) is { Zahl: > 0, Groesse: < 300 << 20 } && Dateien(d).Any(f => Path.GetExtension(f).ToLowerInvariant() is ".sav" or ".save" or ".savegame" or ".sl2" or ".ess" or ".slot" or ".profile" || Path.GetFileName(f).Contains("save", StringComparison.OrdinalIgnoreCase));

    // ---- Dateien

    private static readonly EnumerationOptions flach = new() { IgnoreInaccessible = true, AttributesToSkip = 0 }, ganz = new() { IgnoreInaccessible = true, AttributesToSkip = 0, RecurseSubdirectories = false };
    private static bool Verweis(FileSystemInfo i) => (i.Attributes & FileAttributes.ReparsePoint) != 0 && i.LinkTarget is not null;
    private static List<string> Unter(string ort)
    {
        try { return Directory.Exists(ort) ? [.. new DirectoryInfo(ort).EnumerateDirectories("*", flach).Where(d => !Verweis(d)).Select(d => d.FullName).Order(StringComparer.Ordinal)] : []; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; }
    }
    /// <summary>Verknüpfungen folgt er nicht: Sonst käme mit, was gar nicht zum Spiel gehört.</summary>
    private static IEnumerable<string> Dateien(string ort, bool tief = true)
    {
        if (!Directory.Exists(ort)) yield break;
        foreach (var f in new DirectoryInfo(ort).EnumerateFiles("*", ganz)) if (!Verweis(f)) yield return f.FullName;
        if (tief) foreach (var d in Unter(ort)) foreach (var f in Dateien(d)) yield return f;
    }
    private static bool Innen(string wurzel, string pfad) => Path.GetRelativePath(wurzel, pfad) is var r && r != "." && !r.StartsWith("..", StringComparison.Ordinal) && !Path.IsPathRooted(r);
    public static Umfang Miss(IEnumerable<Ort> orte)
    {
        var (n, g, z) = (0, 0L, (DateTime?)null);
        foreach (var f in orte.SelectMany(o => Dateien(o.Pfad)))
            try { var i = new FileInfo(f); g += i.Length; n++; if (z is null || i.LastWriteTimeUtc > z) z = i.LastWriteTimeUtc; } catch (IOException) { }
        return new(n, g, z);
    }
    private static Umfang Kopiere(string von, string nach)
    {
        var (n, g) = (0, 0L);
        foreach (var f in Dateien(von))
        {
            var ziel = Path.Combine(nach, Path.GetRelativePath(von, f));
            Directory.CreateDirectory(Path.GetDirectoryName(ziel)!);
            File.Copy(f, ziel);
            n++; g += new FileInfo(ziel).Length;
        }
        return new(n, g, null);
    }
    private static void Weg(string ort) { try { if (Directory.Exists(ort)) Directory.Delete(ort, true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }

    // ---- Sichern

    private static string Sauber(string t) => string.Concat(t.Select(c => char.IsLetterOrDigit(c) || c is ' ' or '-' or '_' or '\'' ? c : ' ')).Trim() is var s && Regex.Replace(s, " {2,}", " ") is { Length: > 0 } x ? x.Length > 80 ? x[..80].Trim() : x : "Spiel";
    public static Kopie Sichere(string ziel, string spiel, List<Ort> orte, DateTime jetzt, string von = "nutzer")
    {
        var u = Miss(orte);
        if (u.Zahl == 0) throw LeoFehler.NichtDa($"Zu {spiel} finde ich keinen Spielstand.");
        if (u.Groesse > Grenze) throw LeoFehler.Fehler($"Die Spielstände von {spiel} sind größer als drei Gigabyte. So viel kopiere ich nicht.");
        var haus = Path.Combine(ziel, Sauber(spiel));
        while (Directory.Exists(Path.Combine(haus, jetzt.ToString(uhr, CultureInfo.InvariantCulture)))) jetzt = jetzt.AddSeconds(1);
        string kennung = jetzt.ToString(uhr, CultureInfo.InvariantCulture), fertig = Path.Combine(haus, kennung), halb = fertig + ".unfertig";
        try
        {
            Directory.CreateDirectory(halb);
            if (new DriveInfo(Path.GetFullPath(halb)).AvailableFreeSpace < u.Groesse + (200 << 20)) throw LeoFehler.Fehler("Dafür ist auf dem Laufwerk zu wenig Platz.");
            var (n, g) = (0, 0L);
            for (var i = 0; i < orte.Count; i++) { var k = Kopiere(orte[i].Pfad, Path.Combine(halb, (i + 1).ToString(CultureInfo.InvariantCulture))); n += k.Zahl; g += k.Groesse; }
            if (n != u.Zahl || g != u.Groesse) throw LeoFehler.Fehler($"{spiel} schreibt gerade an seinem Spielstand. Versuchen Sie es gleich noch einmal.");
            var w = Wert.O(("spiel", spiel), ("zeit", jetzt.ToString("s", CultureInfo.InvariantCulture)), ("zahl", n), ("groesse", g), ("von", von), ("orte", Wert.Liste(orte.Select(o => Wert.O(("pfad", o.Pfad), ("wo", o.Wo))))));
            File.WriteAllText(Path.Combine(halb, zettel), w.Json());
            Directory.Move(halb, fertig);
            return new(kennung, spiel, jetzt, n, g, von, orte, fertig);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { throw LeoFehler.Fehler($"Der Spielstand von {spiel} ließ sich nicht kopieren, wahrscheinlich benutzt ihn das Spiel gerade."); }
        finally { Weg(halb); }
    }
    /// <summary>Die Kopien eines Spiels, die neueste zuerst. Was keinen lesbaren Zettel hat, stammt nicht von hier.</summary>
    public static List<Kopie> Liste(string ziel, string spiel) => [.. Unter(Path.Combine(ziel, Sauber(spiel))).Select(Lies).OfType<Kopie>().OrderByDescending(k => k.Kennung, StringComparer.Ordinal)];
    private static Kopie? Lies(string ordner)
    {
        try
        {
            if (Wert.Versuche(File.ReadAllText(Path.Combine(ordner, zettel))) is not { } w || w["spiel"].Wort is not { } spiel || !DateTime.TryParseExact(w["zeit"].Wort, "s", CultureInfo.InvariantCulture, DateTimeStyles.None, out var zeit)) return null;
            return new(Path.GetFileName(ordner), spiel, zeit, (int)(w["zahl"].Zahl ?? 0), (long)(w["groesse"].Zahl ?? 0), w["von"].Wort ?? "nutzer", [.. (w["orte"].Elemente ?? []).Select(o => new Ort(o["pfad"].Wort ?? "", o["wo"].Wort ?? ""))], ordner);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }
    /// <summary>Seit dieser Kopie hat sich nichts geändert.</summary>
    public static bool Gleich(Kopie k, Umfang u) => u.Zahl == k.Zahl && u.Groesse == k.Groesse && (u.Zuletzt is not { } z || z <= k.Zeit.ToUniversalTime());
    /// <summary>Von den selbst angelegten bleiben die neuesten. Was der Nutzer gesichert hat, bleibt immer.</summary>
    public static void Raeume(string ziel, string spiel, int behalte = 5) { foreach (var k in Liste(ziel, spiel).Where(k => k.Von == "selbst").Skip(behalte)) Weg(k.Ordner); }

    // ---- Zurückholen

    /// <param name="erlaubt">Darf dieser Ort beschrieben werden? Der Zettel liegt in einem offenen Ordner, ihm allein glaubt er nicht.</param>
    public static int HolZurueck(Kopie k, Func<string, bool> erlaubt)
    {
        var orte = k.Orte.Select((o, i) => (Ziel: o.Pfad, Von: Path.Combine(k.Ordner, (i + 1).ToString(CultureInfo.InvariantCulture)))).ToList();
        if (orte.Count == 0 || orte.Any(o => o.Ziel.Length == 0 || !Path.IsPathFullyQualified(o.Ziel) || !erlaubt(o.Ziel))) throw LeoFehler.NichtErlaubt("Diese Sicherung nennt einen Ort, an dem kein Spielstand hingehört.");
        if (Miss(orte.Select(o => new Ort(o.Von, ""))) is var u && (u.Zahl != k.Zahl || u.Groesse != k.Groesse)) throw LeoFehler.Fehler("Diese Sicherung ist nicht mehr vollständig.");
        List<(string Ziel, bool Alt)> getauscht = [];
        try
        {
            var n = 0;
            foreach (var (ziel, von) in orte) { Weg(ziel + ".leo-neu"); n += Kopiere(von, ziel + ".leo-neu").Zahl; }
            if (n != k.Zahl) throw LeoFehler.Fehler("Die Kopie kam nicht vollständig an. Der jetzige Stand ist unverändert.");
            foreach (var (ziel, _) in orte)
            {
                var da = Directory.Exists(ziel);
                if (da) { Weg(ziel + ".leo-alt"); Directory.Move(ziel, ziel + ".leo-alt"); }
                getauscht.Add((ziel, da));
                Directory.Move(ziel + ".leo-neu", ziel);
            }
            foreach (var (ziel, _) in orte) Weg(ziel + ".leo-alt");
            return n;
        }
        catch (Exception e)
        {
            // Lieber der alte Stand ganz als der neue halb.
            foreach (var (ziel, da) in Enumerable.Reverse(getauscht)) try { Weg(ziel); if (da) Directory.Move(ziel + ".leo-alt", ziel); } catch (Exception x) when (x is IOException or UnauthorizedAccessException) { }
            foreach (var (ziel, _) in orte) Weg(ziel + ".leo-neu");
            if (e is IOException or UnauthorizedAccessException) throw LeoFehler.Fehler("Der Spielstand wird gerade benutzt. Beende erst das Spiel. Geändert ist nichts.");
            throw;
        }
    }
}

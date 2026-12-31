namespace Leo;

/// <summary>
/// Räumt einen Ordner auf, in drei getrennten Schritten: planen (ändert nichts), ausführen (nur den vorgelesenen Plan), zurücknehmen.
/// Gelöscht wird nie. Überschrieben auch nicht: Liegt am Ziel schon etwas, bekommt die Datei eine Nummer. Regeln wie in <c>Ordnen.swift</c>.
/// </summary>
public static class Ordnen
{
    public sealed record Datei(string Name, DateTime Geaendert, bool Ordner = false, bool Verborgen = false);
    /// <summary>Ein Schritt: volle Pfade, damit er sich genau so zurücknehmen lässt.</summary>
    public sealed record Zug(string Von, string Nach);

    private static readonly (string Name, HashSet<string> Endungen)[] arten = [
        ("Bilder", ["jpg", "jpeg", "jfif", "png", "gif", "heic", "heif", "webp", "tif", "tiff", "bmp", "svg", "raw", "dng", "cr2", "nef", "arw", "psd", "ai", "avif", "icns", "ico"]),
        ("Dokumente", ["pdf", "doc", "docx", "odt", "rtf", "txt", "md", "pages", "epub", "tex", "eml", "msg", "vcf", "ics", "xps"]),
        ("Tabellen", ["xls", "xlsx", "csv", "tsv", "ods", "numbers"]),
        ("Präsentationen", ["ppt", "pptx", "key", "odp"]),
        ("Videos", ["mp4", "mov", "m4v", "avi", "mkv", "webm", "mpg", "mpeg", "3gp", "wmv"]),
        ("Musik", ["mp3", "m4a", "wav", "aac", "flac", "aiff", "aif", "ogg", "opus", "mid", "midi", "m4b", "wma"]),
        ("Archive", ["zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "cab"]),
        ("Installer", ["dmg", "pkg", "mpkg", "iso", "ipa", "exe", "msi", "msix", "appx", "appinstaller"]),
        ("Schriften", ["ttf", "otf", "woff", "woff2", "ttc"]),
        ("Programmierung", ["py", "js", "ts", "html", "css", "json", "xml", "yml", "yaml", "swift", "java", "c", "h", "cpp", "cs", "rb", "php", "sh", "ps1", "bat", "sql", "ipynb"])];

    private static string Endung(string n) => n.LastIndexOf('.') is > 0 and var p ? n[(p + 1)..].ToLowerInvariant() : "";
    public static string Gruppe(string name) { var e = Endung(name); return arten.FirstOrDefault(a => a.Endungen.Contains(e)).Name ?? "Sonstiges"; }

    /// <summary>Warum eine Datei liegen bleibt. <c>null</c>: Sie darf mit.</summary>
    private static string? Bleibt(Datei d, DateTime jetzt) =>
        d.Verborgen || d.Name[0] == '.' || d.Name.StartsWith("~$", StringComparison.Ordinal) || d.Name.ToLowerInvariant() is "desktop.ini" or "thumbs.db" ? "verborgen"
        // Verknüpfungen liegen dort, damit man sie anklickt.
        : d.Ordner || Endung(d.Name) is "lnk" or "url" ? "ordner"
        : Endung(d.Name) is "crdownload" or "download" or "part" or "partial" or "tmp" or "opdownload" ? "laedt"
        // Daran wird vielleicht gerade gearbeitet.
        : (jetzt - d.Geaendert).TotalSeconds < 600 ? "frisch" : null;

    /// <summary>Ein freier Name in einem Ordner: „Plan.pdf“, „Plan 2.pdf“, „Plan 3.pdf“.</summary>
    internal static string Frei(string name, Func<string, bool> belegt)
    {
        if (!belegt(name)) return name;
        var e = Endung(name);
        string roh = e.Length == 0 ? name : name[..^(e.Length + 1)], rest = e.Length == 0 ? "" : name[^(e.Length + 1)..];
        for (var i = 2; i < 10_000; i++) if ($"{roh} {i}{rest}" is var n && !belegt(n)) return n;
        return $"{roh} {Guid.NewGuid():N}{rest}";
    }

    /// <param name="da">Liegt unter diesem Pfad schon etwas?</param>
    public static Plan Plane(IEnumerable<Datei> dateien, string ordner, bool nachMonat, DateTime jetzt, Func<string, bool> da)
    {
        List<Zug> zuege = [];
        Dictionary<string, int> bleiben = [];
        HashSet<string> vergeben = new(StringComparer.OrdinalIgnoreCase);
        foreach (var d in dateien.OrderBy(d => d.Name, StringComparer.CurrentCultureIgnoreCase))
        {
            if (Bleibt(d, jetzt) is { } g) { if (g != "verborgen") bleiben[g] = bleiben.GetValueOrDefault(g) + 1; continue; }
            var ziel = Path.Combine(ordner, nachMonat ? d.Geaendert.ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture) : Gruppe(d.Name));
            var n = Frei(d.Name, x => vergeben.Contains(Path.Combine(ziel, x)) || da(Path.Combine(ziel, x)));
            vergeben.Add(Path.Combine(ziel, n));
            zuege.Add(new(Path.Combine(ordner, d.Name), Path.Combine(ziel, n)));
        }
        return new(ordner, zuege, bleiben);
    }

    private static readonly HashSet<string> gesperrt = new(["con", "prn", "aux", "nul", .. Enumerable.Range(1, 9).SelectMany(i => new[] { $"com{i}", $"lpt{i}" })], StringComparer.OrdinalIgnoreCase);
    /// <summary>Ein neuer Name ohne Zeichen, die eine Platte nicht mag. Die Endung bleibt, sonst ginge die Datei nicht mehr auf.</summary>
    public static string? NeuerName(string alt, string wunsch)
    {
        var n = string.Join(' ', string.Concat(wunsch.Select(c => c is '/' or '\\' or ':' or '*' or '?' or '"' or '<' or '>' or '|' || char.IsControl(c) ? ' ' : c)).Split(' ', StringSplitOptions.RemoveEmptyEntries));
        var e = Endung(alt);
        var rest = e.Length == 0 ? "" : alt[^(e.Length + 1)..];
        if (e.Length > 0 && n.EndsWith("." + e, StringComparison.OrdinalIgnoreCase)) n = n[..^(e.Length + 1)];
        n = (n.Length > 120 ? n[..120] : n).Trim(' ', '.');
        return n.Length == 0 || gesperrt.Contains(n) ? null : n + rest;
    }

    /// <summary>Eine genannte Datei umbenennen.</summary>
    public static Plan Umbenenne(string pfad, string name, Func<string, bool> da)
    {
        string o = Path.GetDirectoryName(pfad)!, alt = Path.GetFileName(pfad), n = NeuerName(alt, name) ?? throw LeoFehler.Fehler("Dieser Name geht nicht.");
        if (n == alt) throw LeoFehler.Fehler("So heißt sie schon.");
        // Nur groß und klein geändert: Die Platte hält beides für dieselbe Datei.
        if (!n.Equals(alt, StringComparison.OrdinalIgnoreCase) && da(Path.Combine(o, n))) throw LeoFehler.Fehler($"„{n}“ gibt es dort schon.");
        return new(o, [new(pfad, Path.Combine(o, n))], new Dictionary<string, int>(), Worte: $"„{alt}“ hieße dann „{n}“.");
    }

    /// <summary>Alle Dateien eines Ordners oder einer Art durchnummerieren, die älteste zuerst: „Urlaub 01.jpg“, „Urlaub 02.jpg“.</summary>
    public static Plan Nummeriere(IEnumerable<Datei> dateien, string ordner, string stamm, string? gruppe, DateTime jetzt, Func<string, bool> da)
    {
        if (NeuerName("x", stamm) is null) throw LeoFehler.Fehler("Dieser Name geht nicht.");
        Dictionary<string, int> bleiben = [];
        List<Datei> mit = [];
        foreach (var d in dateien.Where(d => gruppe is null || Gruppe(d.Name) == gruppe))
            if (Bleibt(d, jetzt) is { } b) { if (b != "verborgen") bleiben[b] = bleiben.GetValueOrDefault(b) + 1; } else mit.Add(d);
        List<Zug> zuege = [];
        int i = 0, stellen = mit.Count.ToString(System.Globalization.CultureInfo.InvariantCulture).Length;
        foreach (var d in mit.OrderBy(d => d.Geaendert).ThenBy(d => d.Name, StringComparer.Ordinal))
        {
            string n;
            do n = NeuerName(d.Name, $"{stamm} {(++i).ToString(System.Globalization.CultureInfo.InvariantCulture).PadLeft(stellen, '0')}") ?? d.Name; while (da(Path.Combine(ordner, n)));
            zuege.Add(new(Path.Combine(ordner, d.Name), Path.Combine(ordner, n)));
        }
        var wo = Path.GetFileName(ordner);
        return new(ordner, zuege, bleiben, Worte: zuege.Count switch
        {
            0 => $"In „{wo}“ finde ich dazu nichts.",
            1 => $"„{Path.GetFileName(zuege[0].Von)}“ hieße dann „{Path.GetFileName(zuege[0].Nach)}“.",
            _ => $"In „{wo}“ bekämen {zuege.Count} Dateien neue Namen, von „{Path.GetFileName(zuege[0].Nach)}“ bis „{Path.GetFileName(zuege[^1].Nach)}“, die älteste zuerst.",
        });
    }

    /// <summary>Eine genannte Datei in einen anderen Ordner legen.</summary>
    public static Plan Verschiebe(string pfad, string ordner, Func<string, bool> da)
    {
        var alt = Path.GetFileName(pfad);
        if (string.Equals(Path.GetDirectoryName(pfad), ordner, StringComparison.OrdinalIgnoreCase)) throw LeoFehler.Fehler("Sie liegt schon dort.");
        var n = Frei(alt, x => da(Path.Combine(ordner, x)));
        return new(ordner, [new(pfad, Path.Combine(ordner, n))], new Dictionary<string, int>(), Worte: $"„{alt}“ käme nach „{Path.GetFileName(ordner)}“" + (n == alt ? "." : $", dort als „{n}“."));
    }
    /// <summary>Mehrere Dateien auf einmal, etwa alle ausgewählten. Was schon dort liegt, bleibt, wo es ist.</summary>
    public static Plan Verschiebe(IReadOnlyList<string> pfade, string ordner, Func<string, bool> da)
    {
        string[] mit = [.. pfade.Distinct(StringComparer.OrdinalIgnoreCase).Where(p => !string.Equals(Path.GetDirectoryName(p), ordner, StringComparison.OrdinalIgnoreCase))];
        if (pfade.Count == 1) return Verschiebe(pfade[0], ordner, da);
        if (mit.Length == 0) throw LeoFehler.Fehler("Sie liegen schon dort.");
        HashSet<string> vergeben = new(StringComparer.OrdinalIgnoreCase);
        List<Zug> zuege = [];
        var neu = 0;
        foreach (var p in mit)
        {
            string alt = Path.GetFileName(p), n = Frei(alt, x => vergeben.Contains(x) || da(Path.Combine(ordner, x)));
            vergeben.Add(n);
            if (n != alt) neu++;
            zuege.Add(new(p, Path.Combine(ordner, n)));
        }
        int schon = pfade.Count - mit.Length, z = zuege.Count;
        return new(ordner, zuege, new Dictionary<string, int>(), Worte: (z == 1 ? $"„{Path.GetFileName(mit[0])}“ käme" : $"{z} Dateien kämen") + $" nach „{Path.GetFileName(ordner)}“" + (neu == 0 ? "." : $", {(neu == 1 ? "eine davon" : $"{neu} davon")} mit neuer Nummer, weil es den Namen dort schon gibt.") + (schon == 0 ? "" : schon == 1 ? " Eine liegt schon dort." : $" {schon} liegen schon dort."));
    }
    public static string? Art(string? a) => arten.Any(x => x.Name == a) ? a : null;
}

/// <summary>Was geschehen würde. Der Plan ändert nichts, er wird gezeigt und vorgelesen.</summary>
/// <param name="Bleiben">Was liegen bleibt, je Grund: <c>ordner</c>, <c>laedt</c>, <c>frisch</c>.</param>
/// <param name="Papierkorb">In den Papierkorb statt in einen Ordner.</param>
/// <param name="Worte">Eigener Satz, etwa beim Umbenennen. Dann zeigt die Seite jede Änderung einzeln.</param>
public sealed record Plan(string Ordner, IReadOnlyList<Ordnen.Zug> Zuege, IReadOnlyDictionary<string, int> Bleiben, bool Papierkorb = false, string? Worte = null)
{
    /// <summary>Zielordner mit Anzahl, der größte zuerst.</summary>
    public IReadOnlyList<(string Name, int Zahl, string[] Beispiele)> Gruppen =>
        [.. Zuege.GroupBy(z => Path.GetFileName(Path.GetDirectoryName(z.Nach)) ?? "").Select(g => (g.Key, g.Count(), g.Take(3).Select(z => Path.GetFileName(z.Von)).ToArray())).OrderByDescending(g => g.Item2).ThenBy(g => g.Key, StringComparer.CurrentCulture)];
    /// <summary>Zwei Pläne mit derselben Kennung täten genau dasselbe. Daran hängt das Ja: Weicht sie ab, wird neu gefragt.</summary>
    public string Kennung
    {
        get
        {
            var h = 0xcbf29ce484222325UL;
            foreach (var b in System.Text.Encoding.UTF8.GetBytes((Papierkorb ? "korb" : "zug") + "\n" + string.Join("\n", Zuege.Select(z => z.Von + "\0" + z.Nach)))) h = unchecked((h ^ b) * 0x100000001b3UL);
            return $"{Zuege.Count}-{h:x}";
        }
    }
    /// <summary>Für die Anzeige: welche Datei woher wohin käme. Nur Namen, keine Pfade.</summary>
    public IReadOnlyList<(string Name, string Quelle, string Ziel)> Zeigbar(int hoechstens = 2000)
    {
        static string ordnerVon(string p) => Path.GetFileName(Path.GetDirectoryName(p)) ?? "";
        return [.. Zuege.Take(hoechstens).Select(z => (Path.GetFileName(z.Von), ordnerVon(z.Von), Papierkorb ? "Papierkorb" : ordnerVon(z.Nach)))];
    }
    /// <summary>Zum Vorlesen, ohne Ja oder Nein.</summary>
    public string Satz
    {
        get
        {
            if (Worte is not null) return Worte;
            var z = Zuege.Count;
            if (Papierkorb) return z == 0 ? "Dazu finde ich nichts." : z == 1 ? $"„{Path.GetFileName(Zuege[0].Von)}“ käme in den Papierkorb." : $"{z} Dateien kämen in den Papierkorb.";
            var n = Path.GetFileName(Ordner);
            if (z == 0) return $"In „{n}“ gibt es nichts einzuräumen.";
            var g = Gruppen;
            string[] t = [.. g.Take(4).Select(x => $"{x.Zahl} nach {x.Name}")];
            return $"In „{n}“ würde ich {(z == 1 ? "eine Datei" : $"{z} Dateien")} einräumen: " + (t.Length > 1 ? string.Join(", ", t[..^1]) + " und " + t[^1] : t[0]) + (g.Count > 4 ? $", dazu {g.Count - 4} weitere Ordner." : ".") + " Gelöscht wird nichts.";
        }
    }
}

/// <summary>Führt Pläne aus und nimmt sie zurück. Jeder Schritt steht im Tagebuch, bevor der nächste beginnt: Auch nach einem Absturz lässt sich alles zurücknehmen.</summary>
/// <param name="papierkorb">Legt etwas in den Papierkorb. Liefert, womit <paramref name="ausPapierkorb"/> es wiederfindet.</param>
/// <param name="ausPapierkorb">Holt es an seinen alten Platz zurück; falsch, wenn es dort nicht mehr liegt.</param>
public sealed class Ordnungswerk(string tagebuch, Func<string, string> papierkorb, Func<string, string, bool> ausPapierkorb)
{
    public static bool Da(string pfad) => File.Exists(pfad) || Directory.Exists(pfad);

    /// <summary>Alles, was unmittelbar in diesem Ordner liegt. In Unterordner sieht er nicht hinein.</summary>
    public static List<Ordnen.Datei> Lies(string ordner) => [.. new DirectoryInfo(ordner).EnumerateFileSystemInfos().Select(i => new Ordnen.Datei(i.Name, i.LastWriteTimeUtc,
        // Verweise zählen als Ordner: Sie bleiben, wo sie sind. Ebenso, was nur in der Cloud liegt; es zu verschieben hieße, es zu laden.
        i is DirectoryInfo || i.Attributes.HasFlag(FileAttributes.ReparsePoint) && i.LinkTarget is not null || i.Attributes.HasFlag(FileAttributes.Offline),
        i.Attributes.HasFlag(FileAttributes.Hidden) || i.Attributes.HasFlag(FileAttributes.System)))];
    public static Plan Plane(string ordner, bool nachMonat, DateTime? jetzt = null)
    {
        var o = Path.TrimEndingDirectorySeparator(Path.GetFullPath(ordner));
        return Ordnen.Plane(Lies(o), o, nachMonat, jetzt ?? DateTime.UtcNow, Da);
    }

    public static Plan Nummeriere(string ordner, string stamm, string? gruppe, DateTime? jetzt = null)
    {
        var o = Path.TrimEndingDirectorySeparator(Path.GetFullPath(ordner));
        return Ordnen.Nummeriere(Lies(o), o, stamm, gruppe, jetzt ?? DateTime.UtcNow, Da);
    }
    /// <summary>Nur diese Dateien, etwa die im Explorer ausgewählten. Sie sind ausdrücklich gemeint, auch wenn sie eben erst entstanden sind.</summary>
    public static Plan Nummeriere(IReadOnlyList<string> pfade, string stamm)
    {
        var o = Path.GetDirectoryName(pfade[0])!;
        if (pfade.Any(p => !string.Equals(Path.GetDirectoryName(p), o, StringComparison.OrdinalIgnoreCase))) throw LeoFehler.NichtErlaubt("Sie liegen in verschiedenen Ordnern. Zusammen umbenennen kann ich nur, was in einem Ordner liegt.");
        var namen = pfade.Select(p => Path.GetFileName(p)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        return Ordnen.Nummeriere(Lies(o).Where(d => namen.Contains(d.Name)), o, stamm, null, DateTime.UtcNow.AddMinutes(11), Da);
    }
    /// <summary>Derselbe Ort, nur anders geschrieben, etwa „plan.pdf“ und „Plan.pdf“.</summary>
    private static bool Gleich(Ordnen.Zug z) => z.Von.Equals(z.Nach, StringComparison.OrdinalIgnoreCase);

    /// <summary>Verschiebt genau das, was im Plan steht. Was inzwischen fehlt oder nicht geht, bleibt liegen und wird gezählt.</summary>
    public (int Getan, int Geblieben) FuehreAus(Plan p)
    {
        List<Ordnen.Zug> getan = [];
        List<string> ordner = [];
        var fehl = 0;
        foreach (var z in p.Zuege)
        {
            if (!File.Exists(z.Von) || !p.Papierkorb && Da(z.Nach) && !Gleich(z)) { fehl++; continue; }
            try
            {
                if (p.Papierkorb) getan.Add(z with { Nach = papierkorb(z.Von) });
                else
                {
                    var o = Path.GetDirectoryName(z.Nach)!;
                    if (!Da(o)) { Directory.CreateDirectory(o); ordner.Add(o); }
                    // Überschreibt nie, sondern scheitert.
                    File.Move(z.Von, z.Nach, false);
                    getan.Add(z);
                }
                Merke(getan, ordner, p.Papierkorb);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or LeoFehler) { fehl++; }
        }
        return (getan.Count, fehl);
    }

    /// <summary>Sieht nach dem Ausführen oder Zurücknehmen auf der Platte nach, statt den eigenen Zählern zu glauben: Liegt die Datei am neuen Ort und nicht mehr am alten?</summary>
    public static bool[] LiegtDort(Plan p) => [.. p.Zuege.Select(z => p.Papierkorb ? !File.Exists(z.Von)
        // Nur groß und klein geändert: Beide Namen meinen dieselbe Datei, also zählt, wie sie wirklich heißt.
        : Gleich(z) ? Path.GetDirectoryName(z.Nach) is { } o && Directory.Exists(o) && new DirectoryInfo(o).EnumerateFiles().Any(f => f.Name == Path.GetFileName(z.Nach))
        : File.Exists(z.Nach) && !File.Exists(z.Von))];

    /// <summary>Nimmt den letzten Lauf zurück. Liegt am alten Platz inzwischen etwas anderes, bleibt die Datei, wo sie ist.</summary>
    public (int Getan, int Geblieben) NimmZurueck()
    {
        Wert l = default;
        try { l = Wert.Versuche(File.ReadAllBytes(tagebuch)) ?? default; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        List<Ordnen.Zug> zuege = [.. l["zuege"].Elemente.Select(z => new Ordnen.Zug(z["von"].Text ?? "", z["nach"].Text ?? ""))];
        List<string> ordner = [.. l["ordner"].Elemente.Select(o => o.Text ?? "")];
        if (zuege.Count == 0) throw LeoFehler.NichtDa("Es gibt nichts zurückzunehmen.");
        var korb = l["papierkorb"].Ja == true;
        var n = 0;
        foreach (var z in Enumerable.Reverse(zuege).ToList())
        {
            if (Da(z.Von) && !Gleich(z)) continue;
            try { if (korb) { if (!ausPapierkorb(z.Nach, z.Von)) continue; } else { if (!File.Exists(z.Nach)) continue; File.Move(z.Nach, z.Von, false); } }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { continue; }
            zuege.Remove(z);
            n++;
            Merke(zuege, ordner, korb);
        }
        // Nur Ordner, die er selbst angelegt hat und die wieder leer sind.
        foreach (var o in Enumerable.Reverse(ordner)) try { if (Directory.Exists(o) && !Directory.EnumerateFileSystemEntries(o).Any()) Directory.Delete(o); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        try { File.Delete(tagebuch); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return (n, zuege.Count);
    }

    private void Merke(List<Ordnen.Zug> zuege, List<string> ordner, bool korb) =>
        Dateien.Schreibe(tagebuch, Wert.O(("zeit", Zeit.Ms()), ("papierkorb", korb), ("zuege", Wert.Liste(zuege.Select(z => Wert.O(("von", z.Von), ("nach", z.Nach))))), ("ordner", Wert.Liste(ordner.Select(o => (Wert)o)))).Daten());
}

/// <summary>Welche Ordner Leo aufräumen darf und wie man sie nennt.</summary>
public static class Ordnerwahl
{
    /// <summary><c>Downloads</c>, <c>Desktop</c> oder <c>Documents</c>. Wo sie liegen, weiß das System.</summary>
    public static string? Name(string t)
    {
        var w = Namenssuche.Woerter(t).ToHashSet();
        return w.Overlaps(["downloads", "download", "heruntergeladenes", "ladeordner"]) ? "Downloads" : w.Overlaps(["schreibtisch", "desktop"]) ? "Desktop" : w.Overlaps(["dokumente", "documents", "dokumentenordner"]) ? "Documents" : null;
    }
    /// <summary>Ein eigener Ordner beim Namen genannt, etwa „Urlaub“: gesucht in den großen Ordnern und eine Ebene darunter. Mehrere Treffer heißt: nachfragen, nicht raten.</summary>
    public static List<string> Finde(string gesagt, string zuhause, IEnumerable<string>? eigene = null)
    {
        string[] egal = ["ordner", "der", "die", "das", "den", "dem", "mein", "meine", "meinen", "meinem"], wo = [.. eigene ?? []];
        (string Ganz, string Knapp) namen(string t) { var w = Namenssuche.Woerter(t).ToList(); return (string.Join(' ', w), string.Join(' ', w.Where(x => !egal.Contains(x)))); }
        var q = namen(gesagt);
        if (q.Ganz.Length == 0) return [];
        IEnumerable<string> unter(string o)
        {
            try { return [.. new DirectoryInfo(o).EnumerateDirectories().Where(d => !d.Attributes.HasFlag(FileAttributes.ReparsePoint) && !d.Attributes.HasFlag(FileAttributes.Hidden) && Erlaubt(d.FullName, zuhause, wo)).Select(d => d.FullName)]; }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; }
        }
        var gleich = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
        // Zweimal einmalig: „Bilder“ liegt vielleicht in OneDrive und steht zugleich unter den eigenen Ordnern.
        var alle = unter(zuhause).Concat(wo.Where(Directory.Exists)).Distinct(gleich).SelectMany(o => unter(o).Prepend(o)).Distinct(gleich).Select(o => (Pfad: o, Name: namen(Path.GetFileName(o)))).ToList();
        // „Foto Ordner“ heißt vielleicht genau so, vielleicht nur „Foto“: Der genauere Treffer geht vor.
        foreach (var passt in new Func<(string Ganz, string Knapp), bool>[] { n => n.Ganz == q.Ganz, n => n.Ganz == q.Knapp, n => q.Knapp.Length > 0 && n.Knapp == q.Knapp })
        {
            var t = alle.Where(o => passt(o.Name)).Select(o => o.Pfad).Order(StringComparer.Ordinal).ToList();
            if (t.Count > 0) return t;
        }
        return [];
    }
    /// <summary>Legt einen Ordner an. Gibt es dort schon etwas mit diesem Namen, bleibt alles, wie es ist.</summary>
    public static string Anlegen(string name, string ort, string zuhause, IEnumerable<string>? eigene = null)
    {
        var n = Ordnen.NeuerName("x", name) ?? throw LeoFehler.Fehler("Dieser Name geht nicht.");
        var p = Path.Combine(ort, n);
        if (!Erlaubt(p, zuhause, eigene)) throw LeoFehler.NichtErlaubt("Ordner lege ich nur in deinen eigenen Ordnern an.");
        if (File.Exists(p) || Directory.Exists(p)) throw LeoFehler.Fehler($"„{n}“ gibt es dort schon.");
        Directory.CreateDirectory(p);
        return p;
    }
    /// <summary>Nimmt einen selbst angelegten Ordner wieder weg, aber nur, solange er leer ist.</summary>
    public static void NimmLeerenWeg(string p)
    {
        if (!Directory.Exists(p)) throw LeoFehler.NichtDa("Den Ordner gibt es nicht mehr.");
        if (Directory.EnumerateFileSystemEntries(p).Any(e => !Path.GetFileName(e).Equals("desktop.ini", StringComparison.OrdinalIgnoreCase))) throw LeoFehler.Fehler("Darin liegt inzwischen etwas. Deshalb lasse ich ihn stehen.");
        Directory.Delete(p, true);
    }
    /// <summary>Nur eigene Ordner, nie Programmdaten, nie Verborgenes, nie das ganze Benutzerverzeichnis.</summary>
    /// <param name="eigene">Ordner des Nutzers, die woanders liegen, etwa Downloads auf einem zweiten Laufwerk.</param>
    public static bool Erlaubt(string pfad, string zuhause, IEnumerable<string>? eigene = null)
    {
        static string voll(string p) => Path.TrimEndingDirectorySeparator(Path.GetFullPath(p));
        var art = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        string p = voll(pfad), z = voll(zuhause);
        // Netzfreigaben und Gerätepfade bleiben außen vor.
        if (p.StartsWith(@"\\", StringComparison.Ordinal)) return false;
        string? rest = null;
        if (p.StartsWith(z + Path.DirectorySeparatorChar, art)) rest = p[(z.Length + 1)..];
        else foreach (var e in eigene ?? []) if (voll(e) is var o && Path.GetPathRoot(o) != o && (p.Equals(o, art) || p.StartsWith(o + Path.DirectorySeparatorChar, art))) { rest = Path.GetFileName(o) + p[o.Length..]; break; }
        if (rest is null) return false;
        var t = rest.Split(Path.DirectorySeparatorChar);
        return !t[0].Equals("AppData", StringComparison.OrdinalIgnoreCase) && !t[0].StartsWith("NTUSER", StringComparison.OrdinalIgnoreCase) && !t.Any(x => x.StartsWith('.') || x.StartsWith('$'));
    }
}

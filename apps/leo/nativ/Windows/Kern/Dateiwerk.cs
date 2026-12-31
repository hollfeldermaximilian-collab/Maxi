using System.IO.Compression;

namespace Leo;

/// <summary>Dateien kopieren und als Zip packen, dazu Doppelte und Große finden. Überschrieben wird nie, gelöscht auch nicht: Was nicht ganz fertig wird, räumt er selbst wieder weg.</summary>
public static class Dateiwerk
{
    public sealed record Stueck(string Pfad, long Bytes, DateTime Geaendert);
    /// <param name="Neu">Was neu auf der Platte liegt.</param>
    /// <param name="Verweise">Verknüpfte Ordner und Dateien, die nicht mitkamen.</param>
    public sealed record Ergebnis(IReadOnlyList<string> Neu, int Dateien, long Bytes, int Verweise);
    /// <param name="Alles">Falsch, wenn die Zeit nicht für alles reichte.</param>
    public sealed record Fund<T>(IReadOnlyList<T> Liste, bool Alles);
    private sealed record Teil(string Von, string Rel, long Bytes, bool Ordner);

    public const long ZipGrenze = 4_000_000_000;
    private const int Viele = 20_000, Stufe = 1 << 16;
    /// <summary>Darunter lohnt das Vergleichen nicht: Vorschaubilder, Symbole, Einstellungen.</summary>
    public const long Klein = 100_000;
    // Liegt nur in der Cloud: Lesen lüde die Datei erst herunter. Sie belegt hier auch keinen Platz.
    private const FileAttributes nurCloud = FileAttributes.Offline | (FileAttributes)0x40000 | (FileAttributes)0x400000;

    // ---- Kopieren und Packen

    /// <summary>Darf er das kopieren oder packen? Nur Dateien und Ordner aus den eigenen Ordnern.</summary>
    public static bool Erlaubt(string pfad, string zuhause, IEnumerable<string>? eigene = null) => Ordnerwahl.Erlaubt(pfad, zuhause, eigene) && Path.GetPathRoot(pfad) != pfad;

    private static void Sammle(string p, string rel, List<Teil> l, ref int verweise)
    {
        if (l.Count >= Viele) throw LeoFehler.NichtErlaubt("Das sind über 20.000 Dateien. So viel auf einmal fasse ich nicht an.");
        var a = File.GetAttributes(p);
        var ordner = a.HasFlag(FileAttributes.Directory);
        if (a.HasFlag(FileAttributes.ReparsePoint) && (ordner ? new DirectoryInfo(p).LinkTarget : new FileInfo(p).LinkTarget) is not null) { verweise++; return; }
        if (!ordner) { l.Add(new(p, rel, new FileInfo(p).Length, false)); return; }
        l.Add(new(p, rel, 0, true));
        foreach (var k in Directory.EnumerateFileSystemEntries(p).Order(StringComparer.OrdinalIgnoreCase)) Sammle(k, rel + "/" + Path.GetFileName(k), l, ref verweise);
    }
    private static List<List<Teil>> Teile(IEnumerable<string> pfade, out int verweise)
    {
        List<List<Teil>> l = [];
        verweise = 0;
        foreach (var p in pfade.Select(p => Path.TrimEndingDirectorySeparator(Path.GetFullPath(p))).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            if (!Ordnungswerk.Da(p)) throw LeoFehler.NichtDa($"„{Path.GetFileName(p)}“ gibt es nicht mehr.");
            List<Teil> t = [];
            Sammle(p, Path.GetFileName(p), t, ref verweise);
            if (t.Count > 0) l.Add(t);
        }
        return l.Count > 0 ? l : throw LeoFehler.NichtDa("Da ist nichts, was ich nehmen könnte.");
    }
    /// <summary>Bei Ordnern gehört ein Punkt zum Namen, nicht zur Endung.</summary>
    private static string Frei(Teil t, Func<string, bool> belegt)
    {
        if (!t.Ordner || !belegt(t.Rel)) return Ordnen.Frei(t.Rel, belegt);
        var i = 2;
        while (belegt($"{t.Rel} {i}")) i++;
        return $"{t.Rel} {i}";
    }
    private static void Weg(string p) { try { if (Directory.Exists(p)) Directory.Delete(p, true); else File.Delete(p); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }

    /// <summary>Kopiert Dateien und Ordner. Gibt es den Namen dort schon, bekommt die Kopie eine Nummer. Klappt eine nicht, bleibt keine liegen.</summary>
    /// <param name="frei">Wie viel Platz am Ziel ist, in Bytes.</param>
    public static Ergebnis Kopiere(IEnumerable<string> pfade, string ziel, Func<string, long> frei)
    {
        ziel = Path.TrimEndingDirectorySeparator(Path.GetFullPath(ziel));
        var l = Teile(pfade, out var verweise);
        foreach (var t in l) if (t[0].Ordner && (ziel + Path.DirectorySeparatorChar).StartsWith(t[0].Von + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw LeoFehler.NichtErlaubt("Ein Ordner passt nicht in sich selbst.");
        var bytes = l.Sum(t => t.Sum(x => x.Bytes));
        if (frei(ziel) < bytes + 200_000_000) throw LeoFehler.NichtErlaubt("Dafür ist auf dem Laufwerk zu wenig Platz.");
        List<string> neu = [];
        try
        {
            foreach (var t in l)
            {
                var name = t[0].Rel;
                var z = Path.Combine(ziel, Frei(t[0], x => Ordnungswerk.Da(Path.Combine(ziel, x))));
                neu.Add(z);
                foreach (var x in t)
                {
                    var wo = z + x.Rel[name.Length..].Replace('/', Path.DirectorySeparatorChar);
                    if (x.Ordner) { Directory.CreateDirectory(wo); continue; }
                    File.Copy(x.Von, wo, false);
                    if (new FileInfo(wo).Length != x.Bytes) throw LeoFehler.Fehler($"„{Path.GetFileName(x.Von)}“ hat sich beim Kopieren geändert. Es ist nichts Halbes liegen geblieben.");
                }
            }
        }
        catch { neu.ForEach(Weg); throw; }
        return new(neu, l.Sum(t => t.Count(x => !x.Ordner)), bytes, verweise);
    }

    // Schon dicht: Noch einmal packen kostet nur Zeit.
    private static readonly HashSet<string> dicht = [".jpg", ".jpeg", ".png", ".heic", ".webp", ".gif", ".mp4", ".mov", ".m4v", ".mkv", ".webm", ".mp3", ".m4a", ".aac", ".zip", ".7z", ".rar", ".gz", ".docx", ".xlsx", ".pptx"];

    /// <summary>Packt alles in ein neues Zip und liest es danach zur Probe ganz zurück. Erst dann bekommt es seinen Namen.</summary>
    public static Ergebnis Packe(IEnumerable<string> pfade, string ziel, string? name, Func<string, long> frei)
    {
        var l = Teile(pfade, out var verweise);
        var bytes = l.Sum(t => t.Sum(x => x.Bytes));
        if (bytes > ZipGrenze) throw LeoFehler.NichtErlaubt("Das sind über 4 GB. So große Zips packe ich nicht.");
        if (frei(ziel) < bytes + 200_000_000) throw LeoFehler.NichtErlaubt("Dafür ist auf dem Laufwerk zu wenig Platz.");
        var stamm = name ?? (l.Count == 1 ? l[0][0].Ordner ? l[0][0].Rel : Path.GetFileNameWithoutExtension(l[0][0].Rel) : "Dateien");
        var n = Ordnen.NeuerName("x.zip", stamm) ?? throw LeoFehler.Fehler("Dieser Name geht nicht.");
        string z = Path.Combine(ziel, Ordnen.Frei(n, x => Ordnungswerk.Da(Path.Combine(ziel, x)))), halb = z + ".teil";
        if (Ordnungswerk.Da(halb)) throw LeoFehler.Fehler($"„{Path.GetFileName(halb)}“ liegt schon da. Vielleicht packe ich gerade noch.");
        HashSet<string> vergeben = new(StringComparer.OrdinalIgnoreCase);
        Dictionary<string, long> soll = [];
        try
        {
            using (var f = new FileStream(halb, FileMode.CreateNew))
            using (var a = new ZipArchive(f, ZipArchiveMode.Create))
                foreach (var t in l)
                {
                    var alt = t[0].Rel;
                    var oben = Frei(t[0], vergeben.Contains);
                    vergeben.Add(oben);
                    foreach (var x in t)
                    {
                        var rel = (oben + x.Rel[alt.Length..]).Normalize() + (x.Ordner ? "/" : "");
                        var e = a.CreateEntry(rel, dicht.Contains(Path.GetExtension(rel).ToLowerInvariant()) ? CompressionLevel.NoCompression : CompressionLevel.Optimal);
                        var zeit = File.GetLastWriteTime(x.Von);
                        e.LastWriteTime = zeit.Year is >= 1980 and < 2107 ? zeit : new DateTime(1980, 1, 1);
                        soll[rel] = x.Bytes;
                        if (x.Ordner) continue;
                        // Auch was gerade in einem Programm offen ist, darf mit.
                        using var von = new FileStream(x.Von, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                        using var hin = e.Open();
                        von.CopyTo(hin);
                    }
                }
            using (var a = ZipFile.OpenRead(halb))
            {
                if (a.Entries.Count != soll.Count) throw LeoFehler.Fehler("Das Zip ist unvollständig geworden. Ich habe es wieder weggenommen.");
                var puffer = new byte[Stufe];
                foreach (var e in a.Entries)
                {
                    long da = 0;
                    using (var s = e.Open()) for (int k; (k = s.Read(puffer)) > 0;) da += k;
                    if (!soll.TryGetValue(e.FullName, out var b) || b != da) throw LeoFehler.Fehler($"„{e.Name}“ hat sich beim Packen geändert. Ich habe das Zip wieder weggenommen.");
                }
            }
            File.Move(halb, z, false);
        }
        catch { Weg(halb); throw; }
        return new([z], l.Sum(t => t.Count(x => !x.Ordner)), new FileInfo(z).Length, verweise);
    }

    /// <summary>Woran sich erkennen lässt, ob seitdem jemand daran war. Leer, wenn es weg ist.</summary>
    public static string Abdruck(string p)
    {
        if (!Ordnungswerk.Da(p)) return "";
        FileInfo[] d = File.Exists(p) ? [new(p)] : [.. new DirectoryInfo(p).EnumerateFiles("*", new EnumerationOptions { RecurseSubdirectories = true, AttributesToSkip = FileAttributes.ReparsePoint })];
        return $"{d.Length} {d.Sum(x => x.Length)} {(d.Length > 0 ? d.Max(x => x.LastWriteTimeUtc.Ticks) : 0)}";
    }

    // ---- Durchsehen

    /// <summary>Alle Dateien in diesen Ordnern, ohne Verborgenes, Verknüpftes und was nur in der Cloud liegt. Ändert nichts.</summary>
    /// <param name="projekte">Auch in Ordner mit Quelltext sehen. Dort gehört Doppeltes oft dazu.</param>
    public static Fund<Stueck> Durchsuche(IEnumerable<string> ordner, DateTime bis, bool projekte)
    {
        List<Stueck> l = [];
        HashSet<string> war = new(StringComparer.OrdinalIgnoreCase);
        Stack<string> offen = new(ordner.Select(o => Path.TrimEndingDirectorySeparator(Path.GetFullPath(o))).Reverse());
        var wie = new EnumerationOptions { IgnoreInaccessible = true, AttributesToSkip = FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReparsePoint };
        while (offen.TryPop(out var o))
        {
            if (!war.Add(o) || !Directory.Exists(o)) continue;
            if (!projekte && (Ordnungswerk.Da(Path.Combine(o, ".git")) || Ordnungswerk.Da(Path.Combine(o, "package.json")))) continue;
            try
            {
                foreach (var d in new DirectoryInfo(o).EnumerateFileSystemInfos("*", wie))
                {
                    if (DateTime.UtcNow > bis) return new(l, false);
                    if (d.Name[0] is '.' or '$' || d.Name.StartsWith("~$", StringComparison.Ordinal) || (d.Attributes & nurCloud) != 0) continue;
                    if (d is FileInfo f) l.Add(new(f.FullName, f.Length, f.LastWriteTime));
                    else if (!d.Name.Equals("node_modules", StringComparison.OrdinalIgnoreCase)) offen.Push(d.FullName);
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        return new(l, true);
    }

    /// <summary>Dateien mit gleichem Inhalt, Byte für Byte verglichen, die größten zuerst. Namen spielen keine Rolle.</summary>
    public static Fund<IReadOnlyList<Stueck>> Doppelte(IEnumerable<Stueck> alle, DateTime bis)
    {
        List<IReadOnlyList<Stueck>> r = [];
        var ganz = true;
        foreach (var gross in alle.Where(s => s.Bytes >= Klein).GroupBy(s => s.Bytes).Where(g => g.Count() > 1).OrderByDescending(g => g.Key))
        {
            if (DateTime.UtcNow > bis) return new(r, false);
            foreach (var kopf in gross.GroupBy(s => Kopf(s.Pfad)).Where(g => g.Key is not null && g.Count() > 1))
            {
                List<List<Stueck>> klassen = [];
                foreach (var s in kopf)
                {
                    List<Stueck>? zu = null;
                    var offen = false;
                    foreach (var k in klassen) { var g = Gleich(k[0].Pfad, s.Pfad, bis); if (g == true) { zu = k; break; } offen |= g is null; }
                    if (zu is not null) zu.Add(s); else if (offen) ganz = false; else klassen.Add([s]);
                }
                r.AddRange(klassen.Where(k => k.Count > 1));
            }
        }
        return new(r, ganz);
    }
    /// <summary>Kennzahl der ersten 64 KB. Was sich darin unterscheidet, muss er nicht ganz lesen.</summary>
    private static ulong? Kopf(string p)
    {
        try
        {
            using var f = Lies(p);
            var b = new byte[Stufe];
            var n = f.ReadAtLeast(b, Stufe, false);
            var h = 0xcbf29ce484222325UL;
            foreach (var x in b.AsSpan(0, n)) h = unchecked((h ^ x) * 0x100000001b3UL);
            return h;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }
    /// <summary>Null, wenn die Zeit nicht reichte oder eine nicht zu lesen war.</summary>
    private static bool? Gleich(string a, string b, DateTime bis)
    {
        try
        {
            using FileStream x = Lies(a), y = Lies(b);
            byte[] p = new byte[Stufe * 8], q = new byte[Stufe * 8];
            while (true)
            {
                if (DateTime.UtcNow > bis) return null;
                int n = x.ReadAtLeast(p, p.Length, false), m = y.ReadAtLeast(q, q.Length, false);
                if (n != m || !p.AsSpan(0, n).SequenceEqual(q.AsSpan(0, m))) return false;
                if (n < p.Length) return true;
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }
    private static FileStream Lies(string p) => new(p, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, Stufe, FileOptions.SequentialScan);

    /// <summary>Die größten zuerst. <paramref name="vor"/>: nur, was seit damals niemand geändert hat.</summary>
    public static IReadOnlyList<Stueck> Grosse(IEnumerable<Stueck> alle, DateTime? vor, int zahl = 60) => [.. alle.Where(s => s.Bytes >= 1_000_000 && (vor is null || s.Geaendert < vor)).OrderByDescending(s => s.Bytes).ThenBy(s => s.Pfad, StringComparer.OrdinalIgnoreCase).Take(zahl)];
}

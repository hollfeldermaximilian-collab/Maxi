using System.IO.Compression;
using Xunit;

namespace Leo.Proben;

public sealed class DateiProben : IDisposable
{
    private readonly string ort = Directory.CreateTempSubdirectory("leo-dateien-").FullName;
    private string A => Path.Combine(ort, "Downloads");
    private string B => Path.Combine(ort, "Documents");
    private static DateTime Bald => DateTime.UtcNow.AddSeconds(20);
    private static long Platz(string _) => long.MaxValue / 2;
    public DateiProben() { Directory.CreateDirectory(A); Directory.CreateDirectory(B); }
    public void Dispose() => Directory.Delete(ort, true);

    [Fact]
    public void OrdnerblickMeldetErstFertiges()
    {
        var b = new Ordnerblick();
        string S(params (string, long)[] l) => string.Join(' ', b.Sieh(l).Select(d => $"{d.Name}:{d.Groesse}"));
        Assert.Equal("", S(("alt.pdf", 5), ("leer.zip", 0)));
        Assert.Equal("", S(("alt.pdf", 9), ("leer.zip", 0), ("neu.pdf.crdownload", 3), ("~$brief.docx", 1), ("desktop.ini", 1)));
        Assert.Equal("", S(("alt.pdf", 9), ("leer.zip", 40), ("neu.pdf", 7)));
        Assert.Equal("neu.pdf:7", S(("alt.pdf", 9), ("leer.zip", 60), ("neu.pdf", 7)));
        Assert.Equal("leer.zip:60", S(("leer.zip", 60), ("neu.pdf", 7)));
        // Was weg war und wiederkommt, ist neu.
        Assert.Equal("", S(("alt.pdf", 9), ("leer.zip", 60), ("neu.pdf", 7)));
        Assert.Equal("alt.pdf:9", S(("alt.pdf", 9), ("leer.zip", 60), ("neu.pdf", 7)));
        Assert.True(Ordnerblick.Unfertig("Film.mp4.CRDOWNLOAD") && Ordnerblick.Unfertig("Unbestätigt 12.part") && !Ordnerblick.Unfertig("part.pdf"));
    }
    private string Lege(string n, string inhalt = "x", int tage = 1)
    {
        var p = Path.Combine(ort, n); Directory.CreateDirectory(Path.GetDirectoryName(p)!); File.WriteAllText(p, inhalt); File.SetLastWriteTime(p, DateTime.Now.AddDays(-tage)); return p;
    }
    private string Gross(string n, char c, int bytes, char? ende = null) => Lege(n, new string(c, bytes - 1) + (ende ?? c));
    private string Alle() => string.Join('|', Directory.EnumerateFiles(ort, "*", SearchOption.AllDirectories).Select(f => Path.GetRelativePath(ort, f).Replace('\\', '/')).Order(StringComparer.Ordinal));

    [Fact] public void KopierenUeberschreibtNie()
    {
        var p = Lege("Downloads/Plan.pdf", "neu"); Lege("Documents/Plan.pdf", "alt"); Lege("Downloads/Reise/Tag 1/a.txt", "1"); Lege("Downloads/Reise/b.txt", "22"); Directory.CreateDirectory(Path.Combine(A, "Reise", "leer"));
        var e = Dateiwerk.Kopiere([p, Path.Combine(A, "Reise")], B, Platz);
        Assert.Equal((3, 6L, 0), (e.Dateien, e.Bytes, e.Verweise)); Assert.Equal(["Plan 2.pdf", "Reise"], e.Neu.Select(x => Path.GetFileName(x)));
        Assert.Equal("alt", File.ReadAllText(Path.Combine(B, "Plan.pdf"))); Assert.Equal("neu", File.ReadAllText(Path.Combine(B, "Plan 2.pdf"))); Assert.Equal("1", File.ReadAllText(Path.Combine(B, "Reise", "Tag 1", "a.txt"))); Assert.True(Directory.Exists(Path.Combine(B, "Reise", "leer")));
        Assert.True(File.Exists(p));
        // In denselben Ordner: ein Zwilling mit Nummer. Beim Ordner gehört der Punkt zum Namen.
        Assert.Equal("Plan 2.pdf", Path.GetFileName(Dateiwerk.Kopiere([p], A, Platz).Neu[0]));
        Lege("Downloads/Fotos 2.2026/x"); Assert.Equal("Fotos 2.2026 2", Path.GetFileName(Dateiwerk.Kopiere([Path.Combine(A, "Fotos 2.2026")], A, Platz).Neu[0]));
    }
    [Fact] public void KopierenHaeltGrenzenEin()
    {
        Lege("Downloads/Reise/b.txt"); var r = Path.Combine(A, "Reise"); var vorher = Alle();
        Assert.Contains("nicht in sich selbst", Assert.Throws<LeoFehler>(() => Dateiwerk.Kopiere([r], r, Platz)).Satz);
        Assert.Contains("zu wenig Platz", Assert.Throws<LeoFehler>(() => Dateiwerk.Kopiere([r], B, _ => 100)).Satz);
        Assert.Contains("gibt es nicht mehr", Assert.Throws<LeoFehler>(() => Dateiwerk.Kopiere([Path.Combine(A, "weg.txt")], B, Platz)).Satz);
        Assert.Equal(vorher, Alle());
        Assert.False(Dateiwerk.Erlaubt(Path.Combine(ort, "AppData", "x"), ort)); Assert.False(Dateiwerk.Erlaubt("/etc/passwd", ort)); Assert.False(Dateiwerk.Erlaubt(Path.Combine(A, ".geheim"), ort)); Assert.True(Dateiwerk.Erlaubt(Path.Combine(A, "x.pdf"), ort)); Assert.False(Dateiwerk.Erlaubt(Path.Combine(A, "..", "..", "x"), ort));
    }
    [Fact] public void VerknuepftesBleibtDraussen()
    {
        if (OperatingSystem.IsWindows()) return;
        Lege("Downloads/Reise/b.txt"); Lege("geheim/z.txt"); Directory.CreateSymbolicLink(Path.Combine(A, "Reise", "hin"), Path.Combine(ort, "geheim")); File.CreateSymbolicLink(Path.Combine(A, "Reise", "z"), Path.Combine(ort, "geheim", "z.txt"));
        var e = Dateiwerk.Kopiere([Path.Combine(A, "Reise")], B, Platz); Assert.Equal((1, 2), (e.Dateien, e.Verweise)); Assert.Single(Directory.EnumerateFileSystemEntries(Path.Combine(B, "Reise")));
        var z = Dateiwerk.Packe([Path.Combine(A, "Reise")], B, null, Platz); Assert.Equal((1, 2), (z.Dateien, z.Verweise));
        Assert.DoesNotContain(Dateiwerk.Durchsuche([A], Bald, true).Liste, s => s.Pfad.Contains("hin") || s.Pfad.EndsWith("/z", StringComparison.Ordinal));
    }
    [Fact] public void PackenUndZurueckgelesen()
    {
        var p = Lege("Downloads/Übung größer.txt", new string('ä', 5000)); Lege("Downloads/Reise/Tag 1/a.jpg", "1"); Directory.CreateDirectory(Path.Combine(A, "Reise", "leer")); Lege("Documents/Übung größer.txt", "zweite");
        var e = Dateiwerk.Packe([p, Path.Combine(A, "Reise"), Path.Combine(B, "Übung größer.txt")], A, null, Platz);
        Assert.Equal("Dateien.zip", Path.GetFileName(e.Neu[0])); Assert.Equal(3, e.Dateien);
        using (var a = ZipFile.OpenRead(e.Neu[0]))
        {
            Assert.Equal(["Reise/", "Reise/Tag 1/", "Reise/Tag 1/a.jpg", "Reise/leer/", "Übung größer 2.txt", "Übung größer.txt"], a.Entries.Select(x => x.FullName).Order(StringComparer.Ordinal));
            Assert.Equal(10000, a.GetEntry("Übung größer.txt")!.Length); Assert.True(a.GetEntry("Übung größer.txt")!.CompressedLength < 200);
        }
        Assert.Equal("Übung größer.zip", Path.GetFileName(Dateiwerk.Packe([p], A, null, Platz).Neu[0])); Assert.Equal("Übung größer 2.zip", Path.GetFileName(Dateiwerk.Packe([p], A, null, Platz).Neu[0]));
        Assert.Equal("Für Oma.zip", Path.GetFileName(Dateiwerk.Packe([p], A, "Für: Oma.zip", Platz).Neu[0])); Assert.DoesNotContain(".teil", Alle());
        Assert.Throws<LeoFehler>(() => Dateiwerk.Packe([p], A, "x", _ => 5)); Assert.DoesNotContain("x.zip", Alle());
    }
    [Fact] public void AbdruckMerktAenderungen()
    {
        var p = Lege("Downloads/a.txt", "1"); var o = Path.Combine(A, "O"); Lege("Downloads/O/b.txt"); string a = Dateiwerk.Abdruck(p), b = Dateiwerk.Abdruck(o);
        Assert.Equal((a, b), (Dateiwerk.Abdruck(p), Dateiwerk.Abdruck(o))); File.AppendAllText(p, "2"); Lege("Downloads/O/c.txt"); Assert.NotEqual(a, Dateiwerk.Abdruck(p)); Assert.NotEqual(b, Dateiwerk.Abdruck(o)); Assert.Equal("", Dateiwerk.Abdruck(Path.Combine(A, "weg")));
    }
    [Fact] public void DoppelteNachInhaltNichtNachName()
    {
        const int n = 300_000;
        Gross("Downloads/Urlaub.jpg", 'a', n); Gross("Documents/anders.jpg", 'a', n); Gross("Downloads/Reise/Urlaub (1).jpg", 'a', n);
        Gross("Downloads/gleich lang.jpg", 'a', n, 'b');                                                      // Erst das letzte Byte ist anders.
        Gross("Downloads/Kopf anders.jpg", 'c', n); Gross("Downloads/klein1.txt", 'k', 50); Gross("Downloads/klein2.txt", 'k', 50);
        Gross("Downloads/Film.mp4", 'f', n * 2); Gross("Documents/Film.mp4", 'f', n * 2); Gross("Downloads/.verborgen", 'a', n); Gross("Documents/code/p1.bin", 'a', n); Lege("Documents/code/package.json");
        var s = Dateiwerk.Durchsuche([A, B, A], Bald, false); Assert.True(s.Alles); Assert.Equal(9, s.Liste.Count);
        var r = Dateiwerk.Doppelte(s.Liste, Bald); Assert.True(r.Alles);
        Assert.Equal(["Film.mp4+Film.mp4", "Urlaub (1).jpg+Urlaub.jpg+anders.jpg"], r.Liste.Select(g => string.Join('+', g.Select(x => Path.GetFileName(x.Pfad)).Order(StringComparer.Ordinal))));
        // Ohne Zeit behauptet er nichts.
        var knapp = Dateiwerk.Doppelte(s.Liste, DateTime.UtcNow.AddSeconds(-1)); Assert.False(knapp.Alles); Assert.Empty(knapp.Liste); Assert.False(Dateiwerk.Durchsuche([A], DateTime.UtcNow.AddSeconds(-1), true).Alles);
    }
    [Fact] public void GrosseUndAlte()
    {
        Gross("Downloads/a.iso", 'a', 3_000_000); Gross("Documents/b.mov", 'b', 5_000_000); Lege("Documents/c.txt"); File.SetLastWriteTime(Path.Combine(A, "a.iso"), DateTime.Now.AddDays(-400));
        var s = Dateiwerk.Durchsuche([A, B], Bald, true).Liste;
        Assert.Equal(["b.mov", "a.iso"], Dateiwerk.Grosse(s, null).Select(x => Path.GetFileName(x.Pfad))); Assert.Equal(["a.iso"], Dateiwerk.Grosse(s, DateTime.Now.AddMonths(-6)).Select(x => Path.GetFileName(x.Pfad))); Assert.Single(Dateiwerk.Grosse(s, null, 1));
    }
    [Fact] public void MehrereVerschiebenUndUmbenennen()
    {
        string a = Lege("Downloads/a.pdf", "1", 3), b = Lege("Downloads/b.pdf", "2", 2), c = Lege("Documents/b.pdf", "3");
        var p = Ordnen.Verschiebe([a, b, c], B, Ordnungswerk.Da);
        Assert.Equal("2 Dateien kämen nach „Documents“, eine davon mit neuer Nummer, weil es den Namen dort schon gibt. Eine liegt schon dort.", p.Satz); Assert.Equal(["a.pdf", "b 2.pdf"], p.Zuege.Select(z => Path.GetFileName(z.Nach)));
        Assert.Equal("Sie liegen schon dort.", Assert.Throws<LeoFehler>(() => Ordnen.Verschiebe([c, c], B, Ordnungswerk.Da)).Satz); Assert.Equal("Sie liegt schon dort.", Assert.Throws<LeoFehler>(() => Ordnen.Verschiebe([c], B, Ordnungswerk.Da)).Satz);
        File.SetLastWriteTimeUtc(b, DateTime.UtcNow);
        Assert.Equal(["a.pdf>Brief 1.pdf", "b.pdf>Brief 2.pdf"], Ordnungswerk.Nummeriere([b, a], "Brief").Zuege.Select(z => Path.GetFileName(z.Von) + ">" + Path.GetFileName(z.Nach)));
        Assert.Throws<LeoFehler>(() => Ordnungswerk.Nummeriere([a, c], "Brief"));
    }
}

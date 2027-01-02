namespace Leo.Proben;

/// <summary>Alles in frischen Ordnern mit erfundenem Inhalt.</summary>
public sealed class ProjektProben : IDisposable
{
    private readonly string ort = Directory.CreateTempSubdirectory("projekt-").FullName, o;
    private readonly string? git = Prueflauf.Finde("git");
    public ProjektProben() { o = Path.Combine(ort, "p"); Directory.CreateDirectory(o); }
    public void Dispose() { foreach (var f in Directory.EnumerateFiles(ort, "*", new EnumerationOptions { RecurseSubdirectories = true, AttributesToSkip = FileAttributes.ReparsePoint })) File.SetAttributes(f, FileAttributes.Normal); Directory.Delete(ort, true); }
    private Projektwerk Neu(params (string Name, string Text)[] l) { foreach (var (n, t) in l) Schreib(n, t); return new(o, Path.Combine(ort, "daten", "sicherung.json"), git); }
    private void Schreib(string n, string t) { var u = Path.Combine(o, n); Directory.CreateDirectory(Path.GetDirectoryName(u)!); File.WriteAllText(u, t); }
    private string? Lies(string n) => Path.Combine(o, n) is var u && File.Exists(u) ? File.ReadAllText(u) : null;
    private static string Satz(Action f) { try { f(); return ""; } catch (LeoFehler e) { return e.Message; } }

    [Fact] public void BleibtImOrdner()
    {
        var w = Neu(("a.txt", "eins"));
        File.WriteAllText(Path.Combine(ort, "fremd.txt"), "fremd");
        List<string> n = ["../fremd.txt", "/etc/passwd", "~/x", "a/../../fremd.txt", ".git/config", ".GIT/config", @"C:\x", @"..\fremd.txt", @"\\rechner\x", "a.txt:zweit", ""];
        // Verweise anlegen darf unter Windows nicht jeder.
        try { Directory.CreateSymbolicLink(Path.Combine(o, "tuer"), ort); n.AddRange(["tuer/fremd.txt", "tuer/neu.txt"]); } catch (IOException) { }
        if (OperatingSystem.IsWindows()) n.AddRange([".env.", ".env ", "a.txt."]);
        foreach (var x in n) { Assert.NotEqual("", Satz(() => w.Lies(x))); Assert.NotEqual("", Satz(() => w.SchlageVor([new(x, "", "x")]))); }
        Assert.Contains("zu viel", Satz(() => _ = new Projektwerk(Path.GetPathRoot(o)!, ort, null)));
        Assert.Contains("zu viel", Satz(() => _ = new Projektwerk(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ort, null)));
    }

    [Fact] public void SchluesselBleibenZu()
    {
        var w = Neu((".env", "GEHEIM=1234567"), (".env.local", "GEHEIM=1234567"), ("keys/server.pem", "GEHEIM=1234567"), ("secrets.yml", "GEHEIM=1234567"), (".env.example", "GEHEIM="), ("app.js", "const GEHEIM = lies()"));
        foreach (var n in new[] { ".env", ".env.local", "keys/server.pem", "secrets.yml" }) { Assert.Contains("Schlüssel", Satz(() => w.Lies(n))); Assert.Contains("Schlüssel", Satz(() => w.SchlageVor([new(n, "GEHEIM", "X")]))); }
        try { File.CreateSymbolicLink(Path.Combine(o, "harmlos.txt"), Path.Combine(o, ".env")); Assert.NotEqual("", Satz(() => w.Lies("harmlos.txt"))); } catch (IOException) { }
        var s = w.Suche("geheim").Json(true);
        Assert.DoesNotContain("1234567", s); Assert.Contains("app.js", s); Assert.Contains(".env.example", s);
        Assert.DoesNotContain("server.pem", w.Uebersicht().Json(true));
        Assert.True(Prueflauf.Vertraulich("OPENAI_API_KEY") && Prueflauf.Vertraulich("GH_TOKEN") && Prueflauf.Vertraulich("db_password") && !Prueflauf.Vertraulich("PATH") && !Prueflauf.Vertraulich("SystemRoot"));
    }

    [Fact] public void AendertNurDieGezeigteStelle()
    {
        var w = Neu(("a.js", "eins\nzwei\ndrei\n"), ("win.txt", "eins\r\nzwei\r\ndrei\r\n"));
        var v = w.SchlageVor([new("a.js", "zwei\ndrei", "zwei\nvier"), new("neu/b.js", "", "x\n"), new("win.txt", "eins\nzwei", "eins\nfünf")]);
        Assert.Equal("eins\nzwei\ndrei\n", Lies("a.js")); Assert.Null(Lies("neu/b.js"));
        Assert.Equal(("a.js", 3, "drei", "vier", false), (v.Stellen[0].Datei, v.Stellen[0].Zeile, string.Join('|', v.Stellen[0].Weg), string.Join('|', v.Stellen[0].Dazu), v.Stellen[0].Angelegt));
        Assert.Equal(("zwei", "fünf", 2), (string.Join('|', v.Stellen[2].Weg), string.Join('|', v.Stellen[2].Dazu), v.Stellen[2].Zeile));
        w.Schreibe(v);
        Assert.Equal(("eins\nzwei\nvier\n", "x\n", "eins\r\nfünf\r\ndrei\r\n"), (Lies("a.js"), Lies("neu/b.js"), Lies("win.txt")));
        var (zurueck, geblieben) = w.NimmZurueck();
        Assert.Equal(3, zurueck.Count); Assert.Empty(geblieben);
        Assert.Equal(("eins\nzwei\ndrei\n", null, "eins\r\nzwei\r\ndrei\r\n"), (Lies("a.js"), Lies("neu/b.js"), Lies("win.txt")));
        Assert.Contains("nichts zurückzunehmen", Satz(() => w.NimmZurueck()));
        // Zwei Änderungen in derselben Datei bauen aufeinander auf.
        w.Schreibe(w.SchlageVor([new("a.js", "eins", "1"), new("a.js", "1\nzwei", "1\n2")]));
        Assert.Equal("1\n2\ndrei\n", Lies("a.js"));
        Assert.Equal(["a.js", "win.txt"], Directory.EnumerateFiles(o).Select(f => Path.GetFileName(f)).Order());
    }

    [Fact] public void FremdeAenderungenGehenVor()
    {
        var w = Neu(("a.js", "eins\nzwei\n"), ("b.js", "b\n"), ("zu.js", "zu\n"), ("doppelt.js", "x\nx\n"));
        var v = w.SchlageVor([new("b.js", "b", "c"), new("a.js", "zwei", "drei")]);
        Schreib("a.js", "eins\nzwei\nselbst getippt\n");
        Assert.Contains("seit der Vorschau geändert", Satz(() => w.Schreibe(v))); Assert.Equal("b\n", Lies("b.js"));
        w.Schreibe(w.SchlageVor([new("a.js", "zwei", "drei")]));
        Schreib("a.js", "eins\ndrei\nweiter getippt\n");
        Assert.Equal(["a.js"], w.NimmZurueck().Geblieben); Assert.Equal("eins\ndrei\nweiter getippt\n", Lies("a.js"));
        Assert.Contains("mehrmals", Satz(() => w.SchlageVor([new("doppelt.js", "x", "y")])));
        Assert.Contains("finde ich nicht", Satz(() => w.SchlageVor([new("a.js", "gibt es nicht", "y")])));
        Assert.Contains("gibt es schon", Satz(() => w.SchlageVor([new("a.js", "", "y")])));
        File.SetAttributes(Path.Combine(o, "zu.js"), FileAttributes.ReadOnly);
        if (OperatingSystem.IsWindows() || Environment.UserName != "root") Assert.Contains("schreibgeschützt", Satz(() => w.SchlageVor([new("zu.js", "zu", "y")])));
    }

    [Fact] public void KenntDasProjekt()
    {
        var w = Neu(("package.json", """{"scripts":{"test":"node t.js","build":"x","deploy":"rm","start":"y"}}"""), ("src/a.ts", "a"), ("src/b.ts", "b"), ("node_modules/x/i.js", "x"), ("README.md", "r"), ("Makefile", "test:\n\ttrue\nrelease:\n\ttrue\n"));
        Assert.Equal(["npm run test", "npm run build", "make test"], w.Pruefungen().Select(p => string.Join(' ', p.Befehl)));
        var u = w.Uebersicht();
        Assert.Equal((5, "TypeScript", false, "README.md"), (u["dateien"].Ganz, u["sprachen"][0].Text, u["git"].Ja, u["anweisungen"][0].Text));
        if (git is null) return;
        void Ruf(params string[] a) { var (code, aus) = new Prueflauf().Laufe([git, "-c", "user.name=Probe", "-c", "user.email=probe@example.org", .. a], o); Assert.True(code == 0, aus); }
        Ruf("init", "-q", "-b", "haupt"); Ruf("add", "."); Ruf("commit", "-q", "-m", "erster");
        Schreib("src/a.ts", "eigene Änderung"); Schreib("src/größe.ts", "ä");
        u = w.Uebersicht();
        Assert.Equal("haupt", u["zweig"].Text); Assert.Equal(["src/a.ts", "src/größe.ts"], u["offen"].Elemente.Select(e => e.Text).Order(StringComparer.Ordinal));
    }

    [Fact] public void PrueftUndHaeltAn()
    {
        var win = OperatingSystem.IsWindows();
        Schreib(win ? "t.cmd" : "t.sh", win ? "@echo gut\r\n@echo schlecht 1>&2\r\n@exit /b 3\r\n" : "echo gut; echo schlecht >&2; exit 3\n");
        Schreib(win ? "lang.cmd" : "lang.sh", win ? "@echo los\r\n@ping -n 60 127.0.0.1 >nul\r\n" : "sleep 60 & echo los; wait\n");
        string[] kurz = win ? ["cmd", "/d", "/c", "t.cmd"] : ["sh", "t.sh"], lang = win ? ["cmd", "/d", "/c", "lang.cmd"] : ["sh", "lang.sh"];
        var (code, aus) = new Prueflauf().Laufe(kurz, o);
        Assert.Equal(3, code); Assert.Contains("gut", aus); Assert.Contains("schlecht", aus);
        Assert.Contains("nicht installiert", Satz(() => new Prueflauf().Laufe(["gibt-es-nicht-xy"], o)));
        Assert.Contains("angehalten", Satz(() => new Prueflauf().Laufe(lang, o, TimeSpan.FromMilliseconds(500))));
        var l = new Prueflauf(); var uhr = System.Diagnostics.Stopwatch.StartNew();
        using var t = new Timer(_ => l.Halt(), null, 400, Timeout.Infinite);
        Assert.Equal("Abgebrochen.", Satz(() => l.Laufe(lang, o)));
        Assert.True(uhr.Elapsed.TotalSeconds < 15, $"{uhr.Elapsed.TotalSeconds:0.0} s");
    }
}

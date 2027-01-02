using System.Diagnostics;
using System.Text;
using System.Text.Json;

namespace Leo;

/// <summary>Arbeitet in genau einem Ordner, den der Nutzer selbst gewählt hat: lesen, suchen, Änderungen vorschlagen, Prüfungen starten. Dieselben Regeln wie <c>Projekt.swift</c>.
/// Geschrieben wird nur, was vorher als Vorschau zu sehen war, und jede Änderung lässt sich zurücknehmen. Schlüssel und Kennwörter bleiben zu.</summary>
public static class Projekt
{
    /// <summary>Eine Stelle ersetzen (<c>Alt</c> und <c>Neu</c>) oder eine neue Datei anlegen (<c>Alt</c> ist leer).</summary>
    public sealed record Aenderung(string Datei, string Alt, string Neu);
    /// <summary>Eine geänderte Stelle zum Ansehen.</summary>
    public sealed record Stelle(string Datei, int Zeile, string[] Weg, string[] Dazu, bool Angelegt);
    /// <param name="Texte">Datei, Inhalt vorher (<c>null</c>: gab es nicht) und nachher. Genau das wird geschrieben, sonst nichts.</param>
    public sealed record Vorschlag(List<Stelle> Stellen, List<(string Datei, string? Vorher, string Nachher)> Texte);
    public sealed record Pruefung(string Name, string[] Befehl);

    internal static readonly HashSet<string> Ausgelassen = new([".git", ".hg", ".svn", "node_modules", ".venv", "venv", "__pycache__", ".build", "build", "dist", "target", "bin", "obj", "Pods", "DerivedData", ".next", ".nuxt", ".gradle", ".idea", ".vs", ".cache", "coverage", "vendor"], StringComparer.OrdinalIgnoreCase);
    internal const int Hoechstens = 400_000;
    private static readonly string[] schluesselarten = ["pem", "key", "p12", "pfx", "keystore", "jks", "kdbx", "ppk", "mobileprovision", "keychain", "asc", "gpg"],
        schluesseldateien = ["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", ".npmrc", ".pypirc", ".netrc", "_netrc", ".git-credentials", ".htpasswd", "credentials", "credentials.json", "secrets.json", "local.settings.json"],
        textarten = ["json", "yml", "yaml", "toml", "txt", "ini", "xml"];

    /// <summary>Hier stehen üblicherweise Schlüssel und Kennwörter. Solche Dateien liest und ändert er nie.</summary>
    public static bool Geheim(string pfad)
    {
        // Windows sieht über Punkte und Leerzeichen am Ende hinweg.
        var n = pfad.Replace('\\', '/').Split('/')[^1].TrimEnd('.', ' ').ToLowerInvariant();
        var e = Path.GetExtension(n).TrimStart('.');
        if (n == ".env" || n.StartsWith(".env.", StringComparison.Ordinal)) return !(n.EndsWith(".example", StringComparison.Ordinal) || n.EndsWith(".sample", StringComparison.Ordinal) || n.EndsWith(".template", StringComparison.Ordinal));
        if (schluesselarten.Contains(e) || schluesseldateien.Contains(n)) return true;
        return (n.StartsWith("secret", StringComparison.Ordinal) || n.StartsWith("service-account", StringComparison.Ordinal)) && textarten.Contains(e);
    }

    /// <summary>Löst alle Verweise auf dem Weg auf, auch in Ordnern darüber.</summary>
    internal static string Echt(string pfad)
    {
        var wurzel = Path.GetPathRoot(pfad) ?? "";
        var ist = wurzel;
        foreach (var teil in pfad[wurzel.Length..].Split(Path.DirectorySeparatorChar, StringSplitOptions.RemoveEmptyEntries))
        {
            ist = Path.Combine(ist, teil);
            FileSystemInfo i = Directory.Exists(ist) ? new DirectoryInfo(ist) : new FileInfo(ist);
            try { if (i.LinkTarget is not null && i.ResolveLinkTarget(true) is { } z) ist = z.FullName; } catch (IOException) { throw LeoFehler.NichtErlaubt("Diesem Verweis kann ich nicht folgen."); }
        }
        return ist;
    }
    private static StringComparison Gleich => OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
    internal static bool Innen(string pfad, string wurzel) => pfad.Equals(wurzel, Gleich) || pfad.StartsWith(wurzel.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar, Gleich);

    /// <summary>Der volle Pfad, wenn er wirklich im Ordner liegt. Verweise, die hinausführen, zählen nicht.</summary>
    internal static string Pfad(string wurzel, string datei)
    {
        var d = datei.Replace('\\', '/');
        var teile = d.Split('/');
        if (d.Length is 0 or >= 400 || d[0] is '/' or '~' || teile.Contains("..") || teile.Contains("") || d.Contains(':') || d.Any(char.IsControl) || OperatingSystem.IsWindows() && teile.Any(t => t != "." && t.TrimEnd('.', ' ') != t)) throw LeoFehler.NichtErlaubt("Ich arbeite nur im gewählten Ordner.");
        if (teile.Contains(".git", StringComparer.OrdinalIgnoreCase)) throw LeoFehler.NichtErlaubt("Die Verwaltung von Git fasse ich nicht an.");
        if (Geheim(d)) throw LeoFehler.NichtErlaubt($"„{teile[^1]}“ kann Schlüssel oder Kennwörter enthalten. Die lese und ändere ich nicht.");
        var u = Echt(Path.Combine([wurzel, .. teile.Where(t => t != ".")]));
        if (!Innen(u, wurzel)) throw LeoFehler.NichtErlaubt("Dieser Verweis führt aus dem Ordner hinaus.");
        if (Geheim(u)) throw LeoFehler.NichtErlaubt("Dahinter können Schlüssel oder Kennwörter stecken. Das lese ich nicht.");
        return u;
    }

    internal static List<string> Zeilen(string t) => [.. t.ReplaceLineEndings("\n").Split('\n')];
    /// <summary>Vergleicht zwei Fassungen einer Stelle: Gleiche Zeilen am Anfang und Ende fallen weg.</summary>
    internal static Stelle Vergleiche(string datei, string text, int ab, string alt, string neu)
    {
        var anfang = ab == 0 ? 0 : text.LastIndexOf('\n', ab - 1) + 1;
        var bis = ab + alt.Length;
        var ende = text.IndexOf('\n', bis) is var x and >= 0 ? x : text.Length;
        List<string> a = Zeilen(text[anfang..ende].TrimEnd('\r')), b = Zeilen((text[anfang..ab] + neu + text[bis..ende]).TrimEnd('\r'));
        var z = 1 + text.AsSpan(0, anfang).Count('\n');
        while (a.Count > 0 && b.Count > 0 && a[0] == b[0]) { a.RemoveAt(0); b.RemoveAt(0); z++; }
        while (a.Count > 0 && b.Count > 0 && a[^1] == b[^1]) { a.RemoveAt(a.Count - 1); b.RemoveAt(b.Count - 1); }
        return new(datei, z, [.. a], [.. b], false);
    }

    /// <summary>Womit sich das Projekt prüfen lässt. Nur, was darin selbst so vorgesehen ist; nie veröffentlichen, ausliefern oder starten.</summary>
    internal static List<Pruefung> Pruefungen(Func<string, bool> da, Func<string, string?> lies, string[] namen)
    {
        List<Pruefung> l = [];
        if (lies("package.json") is { } t && Wert.Versuche(t) is { } w && w["scripts"] is { IstObjekt: true } s)
        {
            var mit = da("pnpm-lock.yaml") ? "pnpm" : da("yarn.lock") ? "yarn" : da("bun.lockb") || da("bun.lock") ? "bun" : "npm";
            foreach (var (k, n) in new[] { ("test", "Tests"), ("typecheck", "Typen"), ("type-check", "Typen"), ("lint", "Stil"), ("check", "Prüfung"), ("build", "Bau") }) if (s[k].Wort is { } b && !b.Contains("no test specified", StringComparison.Ordinal)) l.Add(new(n, [mit, "run", k]));
        }
        if (da("Package.swift")) l.AddRange([new("Tests", ["swift", "test"]), new("Bau", ["swift", "build"])]);
        if (da("Cargo.toml")) l.AddRange([new("Tests", ["cargo", "test"]), new("Bau", ["cargo", "build"])]);
        if (da("go.mod")) l.AddRange([new("Tests", ["go", "test", "./..."]), new("Bau", ["go", "build", "./..."])]);
        if (namen.Any(n => n.EndsWith(".sln", StringComparison.OrdinalIgnoreCase) || n.EndsWith(".slnx", StringComparison.OrdinalIgnoreCase) || n.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase))) l.AddRange([new("Tests", ["dotnet", "test"]), new("Bau", ["dotnet", "build"])]);
        if (da("pytest.ini") || da("conftest.py") || da("tests") && (da("pyproject.toml") || da("requirements.txt") || da("setup.py") || da("setup.cfg"))) l.Add(new("Tests", [OperatingSystem.IsWindows() ? "python" : "python3", "-m", "pytest", "-q"]));
        if (lies("Makefile") is { } m) foreach (var (k, n) in new[] { ("test", "Tests"), ("check", "Prüfung") }) if (Zeilen(m).Any(z => z.StartsWith(k + ":", StringComparison.Ordinal))) l.Add(new(n, ["make", k]));
        return l;
    }

    internal static readonly Dictionary<string, string> Sprachen = new(StringComparer.OrdinalIgnoreCase) { [".swift"] = "Swift", [".ts"] = "TypeScript", [".tsx"] = "TypeScript", [".js"] = "JavaScript", [".jsx"] = "JavaScript", [".mjs"] = "JavaScript", [".cjs"] = "JavaScript", [".py"] = "Python", [".cs"] = "C#", [".java"] = "Java", [".kt"] = "Kotlin", [".go"] = "Go", [".rs"] = "Rust", [".rb"] = "Ruby", [".php"] = "PHP", [".c"] = "C", [".h"] = "C", [".cpp"] = "C++", [".hpp"] = "C++", [".cc"] = "C++", [".dart"] = "Dart", [".vue"] = "Vue", [".svelte"] = "Svelte", [".html"] = "HTML", [".css"] = "CSS", [".scss"] = "CSS", [".sql"] = "SQL", [".sh"] = "Shell", [".ps1"] = "PowerShell", [".lua"] = "Lua" };
}

/// <summary>Das geöffnete Projekt. Alles läuft auf derselben Platte, nichts geht von hier ins Netz.</summary>
public sealed class Projektwerk
{
    private sealed record Teil(string Datei, string? Vorher, string Nachher);
    private sealed record Sicherung(string Ordner, DateTime Zeit, List<Teil> Dateien);
    private static readonly UTF8Encoding streng = new(false, true);
    private readonly string ablage;
    private readonly string? git;
    public string Ordner { get; }
    public string Name => Path.GetFileName(Ordner);

    /// <param name="ablage">Datei mit den Sicherungen, außerhalb des Projekts.</param>
    /// <param name="git">Pfad zu Git, wenn eines da ist. Gefragt wird nur nach dem Zustand.</param>
    public Projektwerk(string ordner, string ablage, string? git)
    {
        if (!Path.IsPathFullyQualified(ordner) || ordner.StartsWith(@"\\", StringComparison.Ordinal)) throw LeoFehler.NichtErlaubt("Projekte im Netz öffne ich nicht. Bitte wähle einen Ordner auf diesem PC.");
        if (!Directory.Exists(ordner)) throw LeoFehler.NichtDa("Diesen Ordner gibt es nicht mehr.");
        var o = Projekt.Echt(Path.TrimEndingDirectorySeparator(Path.GetFullPath(ordner)));
        var heim = Projekt.Echt(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile));
        string[] fremd = [.. new[] { Environment.SpecialFolder.Windows, Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.CommonApplicationData, Environment.SpecialFolder.ApplicationData }.Select(Environment.GetFolderPath).Where(p => p.Length > 3)];
        if (Path.GetPathRoot(o) == o || Projekt.Innen(heim, o) || fremd.Any(f => Projekt.Innen(o, f))) throw LeoFehler.NichtErlaubt("Das ist zu viel auf einmal. Bitte wähle den Ordner eines einzelnen Projekts.");
        (Ordner, this.ablage, this.git) = (o, ablage, git);
    }

    private string Voll(string n) => Path.Combine(Ordner, n);
    /// <summary>Alle Dateien, die zum Projekt gehören, ohne Fremdes und Erzeugtes.</summary>
    internal List<string> Dateien(int grenze = 6000)
    {
        List<string> l = [];
        Stack<string> offen = new([Ordner]);
        while (offen.Count > 0 && l.Count < grenze)
        {
            try
            {
                foreach (var i in new DirectoryInfo(offen.Pop()).EnumerateFileSystemInfos())
                {
                    if (i.Attributes.HasFlag(FileAttributes.ReparsePoint)) continue;
                    if (i is DirectoryInfo) { if (!Projekt.Ausgelassen.Contains(i.Name)) offen.Push(i.FullName); }
                    else if (l.Count < grenze) l.Add(Path.GetRelativePath(Ordner, i.FullName).Replace('\\', '/'));
                }
            }
            catch (Exception e) when (e is UnauthorizedAccessException or IOException) { }
        }
        l.Sort(StringComparer.Ordinal);
        return l;
    }
    private static string? Text(string u)
    {
        try
        {
            var i = new FileInfo(u);
            if (!i.Exists || i.Length > Projekt.Hoechstens) return null;
            var d = File.ReadAllBytes(u);
            return d.AsSpan(0, Math.Min(d.Length, 4000)).Contains((byte)0) ? null : streng.GetString(d);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or DecoderFallbackException) { return null; }
    }

    /// <summary>Dateien mit eigenen Änderungen, die noch nicht in Git stehen. <c>null</c>: kein Git.</summary>
    public List<string>? Offen()
    {
        if (git is null || !Path.Exists(Voll(".git"))) return null;
        try
        {
            var (code, aus) = new Prueflauf().Laufe([git, "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.quotePath=false", "status", "--porcelain", "-uall"], Ordner, TimeSpan.FromSeconds(8), true);
            return code != 0 ? null : [.. aus.Split('\n', StringSplitOptions.RemoveEmptyEntries).Where(z => z.Length > 3).Select(z => z[3..].TrimEnd('\r').Split(" -> ")[^1].Trim('"'))];
        }
        catch (LeoFehler) { return null; }
    }
    private string Zweig()
    {
        try { var k = File.ReadAllText(Voll(".git/HEAD")); return k.StartsWith("ref: refs/heads/", StringComparison.Ordinal) ? k[16..].Trim() : ""; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return ""; }
    }

    public List<Projekt.Pruefung> Pruefungen() => Projekt.Pruefungen(n => Path.Exists(Voll(n)), n => Text(Voll(n)), [.. Directory.EnumerateFiles(Ordner).Select(f => Path.GetFileName(f))]);

    public Wert Uebersicht()
    {
        var l = Dateien();
        var o = Offen();
        var s = l.Select(d => Projekt.Sprachen.GetValueOrDefault(Path.GetExtension(d))).OfType<string>().GroupBy(x => x).OrderByDescending(g => g.Count()).ThenBy(g => g.Key, StringComparer.Ordinal).Take(3).Select(g => (Wert)g.Key);
        return Wert.O(("name", Name), ("dateien", l.Count), ("sprachen", Wert.Liste(s)), ("zweig", Zweig()), ("git", o is not null), ("offen", Wert.Liste((o ?? []).Take(60).Select(x => (Wert)x))),
            ("anweisungen", Wert.Liste(new[] { "CLAUDE.md", "AGENTS.md", "README.md", "readme.md", "CONTRIBUTING.md" }.Where(l.Contains).Select(x => (Wert)x))),
            ("pruefungen", Wert.Liste(Pruefungen().Select(p => Wert.O(("name", p.Name), ("befehl", string.Join(' ', p.Befehl)))))), ("liste", Wert.Liste(l.Where(d => !Projekt.Geheim(d)).Take(700).Select(x => (Wert)x))));
    }

    public Wert Lies(string datei, int von = 1, int bis = 0)
    {
        var u = Projekt.Pfad(Ordner, datei);
        if (!File.Exists(u)) throw LeoFehler.NichtDa($"„{datei}“ gibt es nicht.");
        var z = Projekt.Zeilen(Text(u) ?? throw LeoFehler.Fehler($"„{datei}“ ist zu groß oder kein Text."));
        int a = Math.Max(1, von), b = Math.Min(z.Count, bis > 0 ? bis : a + 599);
        if (a > b) throw LeoFehler.Fehler($"So viele Zeilen hat die Datei nicht, es sind {z.Count}.");
        return Wert.O(("datei", datei), ("zeilen", z.Count), ("von", a), ("bis", b), ("text", string.Join('\n', z[(a - 1)..b])));
    }

    /// <summary>Findet Text in allen Dateien, ohne Groß und Klein.</summary>
    public Wert Suche(string was)
    {
        var w = was.Trim();
        if (w.Length < 2) throw LeoFehler.Fehler("Danach kann ich nicht suchen.");
        List<Wert> l = [];
        var n = 0;
        foreach (var d in Dateien().Where(d => !Projekt.Geheim(d)))
        {
            if (Text(Voll(d)) is not { } t || !t.Contains(w, StringComparison.OrdinalIgnoreCase)) continue;
            foreach (var (z, i) in Projekt.Zeilen(t).Select((z, i) => (z, i)).Where(x => x.z.Contains(w, StringComparison.OrdinalIgnoreCase)))
            {
                n++;
                if (l.Count < 80) l.Add(Wert.O(("datei", d), ("zeile", i + 1), ("text", z.Trim() is { Length: > 200 } k ? k[..200] : z.Trim())));
            }
        }
        return Wert.O(("anzahl", n), ("stellen", l));
    }

    /// <summary>Rechnet die Änderungen aus, ohne etwas zu schreiben.</summary>
    public Projekt.Vorschlag SchlageVor(IReadOnlyList<Projekt.Aenderung> l)
    {
        if (l.Count is 0 or > 40) throw LeoFehler.Fehler(l.Count == 0 ? "Es steht keine Änderung darin." : "Das sind zu viele Änderungen auf einmal.");
        Projekt.Vorschlag v = new([], []);
        foreach (var a in l)
        {
            var u = Projekt.Pfad(Ordner, a.Datei);
            var i = v.Texte.FindIndex(t => t.Datei == a.Datei);
            var da = Path.Exists(u);
            if (a.Alt.Length == 0)
            {
                if (da || i >= 0) throw LeoFehler.Fehler($"„{a.Datei}“ gibt es schon. Zum Ändern brauche ich die Stelle, die ersetzt wird.");
                if (Encoding.UTF8.GetByteCount(a.Neu) > Projekt.Hoechstens) throw LeoFehler.Fehler("Diese Datei wäre zu groß.");
                v.Texte.Add((a.Datei, null, a.Neu));
                v.Stellen.Add(new(a.Datei, 1, [], [.. Projekt.Zeilen(a.Neu)], true));
                continue;
            }
            if (i < 0 && !da) throw LeoFehler.NichtDa($"„{a.Datei}“ gibt es nicht.");
            if (i < 0 && !Beschreibbar(u)) throw LeoFehler.NichtErlaubt($"„{a.Datei}“ ist schreibgeschützt oder gerade woanders geöffnet.");
            var jetzt = (i >= 0 ? v.Texte[i].Nachher : Text(u)) ?? throw LeoFehler.Fehler($"„{a.Datei}“ ist zu groß oder kein Text.");
            // Zeilenenden bleiben, wie die Datei sie hat.
            var windows = jetzt.Contains("\r\n", StringComparison.Ordinal);
            string Um(string s) => windows ? s.ReplaceLineEndings("\r\n") : s;
            string alt = Um(a.Alt), neu = Um(a.Neu);
            var ab = jetzt.IndexOf(alt, StringComparison.Ordinal);
            if (ab < 0) throw LeoFehler.NichtDa($"Die Stelle in „{a.Datei}“ finde ich nicht. Vielleicht wurde sie inzwischen geändert.");
            if (jetzt.IndexOf(alt, ab + 1, StringComparison.Ordinal) >= 0) throw LeoFehler.Fehler($"Diese Stelle gibt es in „{a.Datei}“ mehrmals. Sie muss eindeutig sein.");
            if (alt == neu) throw LeoFehler.Fehler("Daran würde sich nichts ändern.");
            v.Stellen.Add(Projekt.Vergleiche(a.Datei, jetzt, ab, alt, neu));
            var danach = string.Concat(jetzt.AsSpan(0, ab), neu, jetzt.AsSpan(ab + alt.Length));
            if (i >= 0) v.Texte[i] = v.Texte[i] with { Nachher = danach }; else v.Texte.Add((a.Datei, jetzt, danach));
        }
        return v;
    }
    private static bool Beschreibbar(string u)
    {
        try { using var f = new FileStream(u, FileMode.Open, FileAccess.Write, FileShare.ReadWrite); return true; }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException) { return false; }
    }

    /// <summary>Schreibt genau die Vorschau, alles oder nichts. Hat sich eine Datei seitdem geändert, bleibt alles, wie es ist.</summary>
    public void Schreibe(Projekt.Vorschlag v)
    {
        foreach (var t in v.Texte)
        {
            var u = Projekt.Pfad(Ordner, t.Datei);
            if ((Path.Exists(u) ? Text(u) ?? "\0" : null) != t.Vorher) throw LeoFehler.Fehler($"„{t.Datei}“ hat sich seit der Vorschau geändert. Ich habe nichts angefasst.");
        }
        // Erst die Sicherung, dann die Dateien: So lässt sich auch nach einem Absturz alles zurücknehmen.
        var alle = Sicherungen();
        alle.Add(new(Ordner, DateTime.UtcNow, [.. v.Texte.Select(t => new Teil(t.Datei, t.Vorher, t.Nachher))]));
        Sichere(alle.TakeLast(20));
        List<(string Pfad, string? Vorher)> fertig = [];
        try
        {
            foreach (var t in v.Texte)
            {
                var u = Projekt.Pfad(Ordner, t.Datei);
                Directory.CreateDirectory(Path.GetDirectoryName(u)!);
                Leg(t.Nachher, u);
                fertig.Add((u, t.Vorher));
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            foreach (var (u, vorher) in fertig) try { if (vorher is not null) Leg(vorher, u); else File.Delete(u); } catch (Exception f) when (f is IOException or UnauthorizedAccessException) { }
            Sichere(alle.SkipLast(1));
            throw LeoFehler.Fehler("Das Schreiben gelang nicht. Alles ist wieder wie vorher.");
        }
    }
    /// <summary>Erst daneben schreiben, dann tauschen: Es gibt nie eine halbe Datei. Rechte bleiben erhalten.</summary>
    private static void Leg(string t, string u)
    {
        var neben = u + "." + Guid.NewGuid().ToString("N")[..8] + ".tmp";
        try
        {
            File.WriteAllText(neben, t, streng);
            if (File.Exists(u)) { if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(neben, File.GetUnixFileMode(u)); File.Replace(neben, u, null); } else File.Move(neben, u);
        }
        finally { if (File.Exists(neben)) File.Delete(neben); }
    }

    /// <summary>Nimmt die letzte Änderung in diesem Projekt zurück. Was seither weiterbearbeitet wurde, bleibt stehen und wird genannt.</summary>
    public (List<string> Zurueck, List<string> Geblieben) NimmZurueck()
    {
        var alle = Sicherungen();
        var i = alle.FindLastIndex(s => s.Ordner == Ordner);
        if (i < 0) throw LeoFehler.NichtDa("In diesem Projekt habe ich nichts zurückzunehmen.");
        List<string> gut = [], rest = [];
        foreach (var d in alle[i].Dateien)
        {
            try
            {
                var u = Projekt.Pfad(Ordner, d.Datei);
                if (Text(u) != d.Nachher) { rest.Add(d.Datei); continue; }
                if (d.Vorher is { } v) Leg(v, u); else File.Delete(u);
                gut.Add(d.Datei);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or LeoFehler) { rest.Add(d.Datei); }
        }
        alle.RemoveAt(i);
        Sichere(alle);
        return (gut, rest);
    }
    private List<Sicherung> Sicherungen() { try { return JsonSerializer.Deserialize<List<Sicherung>>(File.ReadAllText(ablage)) ?? []; } catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { return []; } }
    private void Sichere(IEnumerable<Sicherung> l) { Directory.CreateDirectory(Path.GetDirectoryName(ablage)!); File.WriteAllText(ablage, JsonSerializer.Serialize(l.ToList())); }
}

/// <summary>Ein Prüfbefehl im Projekt. Er läuft nur dort, bekommt keine Schlüssel mit und endet auf Zuruf samt allem, was er gestartet hat.</summary>
public sealed class Prueflauf
{
    private readonly Lock schloss = new();
    private Process? p;
    private bool angehalten;
    private static readonly string[] vertraulich = ["KEY", "TOKEN", "SECRET", "PASS", "CREDENTIAL", "AUTH", "GIT_CONFIG"];

    internal static bool Vertraulich(string name) => vertraulich.Any(v => name.Contains(v, StringComparison.OrdinalIgnoreCase));

    /// <summary>Sucht ein Programm auf dem Suchpfad, nie im Projektordner: Dort könnte ein falsches liegen.</summary>
    public static string? Finde(string name)
    {
        if (Path.IsPathFullyQualified(name)) return File.Exists(name) ? name : null;
        string[] enden = OperatingSystem.IsWindows() ? [".exe", ".cmd", ".bat"] : [""];
        return (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries).Where(Path.IsPathFullyQualified).SelectMany(o => enden.Select(e => Path.Combine(o, name + e))).FirstOrDefault(File.Exists);
    }

    /// <summary>Läuft bis zum Ende, höchstens so lange wie die Frist. Behalten werden der Anfang und vor allem das Ende der Ausgabe.</summary>
    public (int Code, string Aus) Laufe(IReadOnlyList<string> b, string ordner, TimeSpan? frist = null, bool nurAus = false)
    {
        var bis = frist ?? TimeSpan.FromMinutes(10);
        var prog = Finde(b[0]) ?? throw LeoFehler.NichtDa($"„{b[0]}“ ist auf diesem PC nicht installiert.");
        var s = new ProcessStartInfo(prog) { WorkingDirectory = ordner, UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
        foreach (var a in b.Skip(1)) s.ArgumentList.Add(a);
        foreach (var k in s.Environment.Keys.Where(Vertraulich).ToList()) s.Environment.Remove(k);
        // Prüfprogramme sollen einmal laufen und dann enden, ohne Farben und Rückfragen.
        (s.Environment["CI"], s.Environment["NO_COLOR"], s.Environment["GIT_OPTIONAL_LOCKS"], s.Environment["GIT_TERMINAL_PROMPT"], s.Environment["DOTNET_CLI_UI_LANGUAGE"]) = ("1", "1", "0", "0", "en");
        StringBuilder kopf = new();
        Queue<string> schluss = new();
        var laenge = 0;
        void Nimm(string? z)
        {
            if (z is null) return;
            lock (kopf)
            {
                if (kopf.Length < 20_000) { kopf.Append(z).Append('\n'); return; }
                schluss.Enqueue(z);
                laenge += z.Length;
                while (laenge > 200_000 && schluss.Count > 1) laenge -= schluss.Dequeue().Length;
            }
        }
        using var l = new Process { StartInfo = s };
        lock (schloss)
        {
            if (angehalten) throw LeoFehler.Abgebrochen;
            try { l.Start(); } catch (System.ComponentModel.Win32Exception) { throw LeoFehler.Fehler($"„{b[0]}“ ließ sich nicht starten."); }
            p = l;
        }
        l.StandardInput.Close();
        // Jede Ausgabe hat ihren eigenen Leser. Über den gemeinsamen Vorrat kam sie auf einem ausgelasteten PC zu spät, und dann sah es aus, als hätte das Programm nichts gesagt.
        Thread Leser(StreamReader r, bool behalten)
        {
            var f = new Thread(() => { try { while (r.ReadLine() is { } z) if (behalten) Nimm(z); } catch (Exception e) when (e is IOException or ObjectDisposedException or InvalidOperationException) { } }) { IsBackground = true, Name = "Ausgabe lesen" };
            f.Start();
            return f;
        }
        Thread[] leser = [Leser(l.StandardOutput, true), Leser(l.StandardError, !nurAus)];
        var rechtzeitig = l.WaitForExit((int)bis.TotalMilliseconds);
        if (!rechtzeitig) Toete(l);
        // Nach dem Ende kommen noch letzte Zeilen. Hält ein Überlebender die Ausgabe offen, wartet niemand auf ihn.
        if (rechtzeitig) { var ende = Environment.TickCount64 + 3000; foreach (var f in leser) f.Join((int)Math.Max(0, ende - Environment.TickCount64)); }
        lock (schloss) p = null;
        if (!rechtzeitig) throw LeoFehler.Fehler($"Das dauerte länger als {(int)bis.TotalMinutes} Minuten, ich habe es angehalten.");
        if (angehalten) throw LeoFehler.Abgebrochen;
        lock (kopf) return (l.ExitCode, kopf + string.Join('\n', schluss));
    }

    public void Halt() { lock (schloss) { angehalten = true; if (p is { } l) Toete(l); } }
    private static void Toete(Process l) { try { l.Kill(true); } catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception or AggregateException) { } }
}

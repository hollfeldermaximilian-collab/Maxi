using System.Globalization;
using System.Text;

namespace Leo;

/// <summary>Findet Programme nach dem, was jemand sagt: „Word“ meint „Microsoft Word“, „whats app“ meint „WhatsApp“. Regeln wie in <c>Suche.swift</c>.</summary>
public static class Namenssuche
{
    public static string Schlicht(string t)
    {
        var s = new StringBuilder(t.Length);
        foreach (var c in t.ToLowerInvariant().Replace("ß", "ss").Normalize(NormalizationForm.FormD))
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) s.Append(char.IsLetterOrDigit(c) ? c : ' ');
        return s.ToString().Normalize(NormalizationForm.FormC);
    }
    public static string[] Woerter(string t) => Schlicht(t).Split(' ', StringSplitOptions.RemoveEmptyEntries);

    private static readonly HashSet<string> fueller = ["die", "der", "das", "den", "dem", "app", "programm"];
    /// <summary>Stelle des besten Treffers oder -1. Jeder Kandidat darf mehrere Namen tragen, etwa den gezeigten und den der Datei.</summary>
    public static int Beste(string frage, IReadOnlyList<string[]> kandidaten)
    {
        string[] f = Woerter(frage), ohne = [.. f.Where(w => !fueller.Contains(w))];
        var i = Beste(f, kandidaten);
        return i < 0 && ohne.Length < f.Length ? Beste(ohne, kandidaten) : i;
    }
    private static int Beste(string[] f, IReadOnlyList<string[]> kandidaten)
    {
        if (f.Length == 0) return -1;
        var (stelle, wert) = (-1, 0.0);
        for (var i = 0; i < kandidaten.Count; i++)
            foreach (var n in kandidaten[i])
                if (Passt(f, Woerter(n)) is { } w && w > wert) (stelle, wert) = (i, w);
        return stelle;
    }

    private static double? Passt(string[] f, string[] n)
    {
        if (n.Length == 0) return null;
        string a = string.Concat(f), b = string.Concat(n);
        if (f.SequenceEqual(n)) return 100;
        if (a == b) return 96;
        double mehr = Math.Max(0, b.Length - a.Length);
        if (f.All(n.Contains)) return 85 - Math.Min(20, mehr);
        if (a.Length < 3) return null;
        if (b.StartsWith(a, StringComparison.Ordinal)) return 64 - Math.Min(20, mehr);
        if (f.All(w => n.Any(x => x.StartsWith(w, StringComparison.Ordinal)))) return 42 - Math.Min(10, mehr);
        // Verhört: ein Buchstabe daneben, bei langen Namen zwei.
        var d = Abstand(a, b);
        return a.Length >= 5 && d <= (a.Length >= 9 ? 2 : 1) ? 30 - d : null;
    }

    public static int Abstand(string a, string b)
    {
        if (Math.Abs(a.Length - b.Length) > 3) return 9;
        var z = Enumerable.Range(0, b.Length + 1).ToArray();
        for (var i = 0; i < a.Length; i++)
        {
            var schraeg = z[0];
            z[0] = i + 1;
            for (var j = 0; j < b.Length; j++)
            {
                var neu = Math.Min(Math.Min(z[j + 1] + 1, z[j] + 1), schraeg + (a[i] == b[j] ? 0 : 1));
                schraeg = z[j + 1];
                z[j + 1] = neu;
            }
        }
        return z[b.Length];
    }
}

/// <summary>Von wann bis wann, das Ende nicht mehr dabei.</summary>
public sealed record Zeitspanne(DateTimeOffset Von, DateTimeOffset Bis)
{
    /// <summary>Aus der Seite: <c>von</c> und <c>bis</c> als Zeitpunkte. Unsinniges ist ein Fehler, keine Vermutung. Ohne beides null.</summary>
    public static Zeitspanne? Aus(Wert a)
    {
        if (a["von"].Wort is null && a["bis"].Wort is null) return null;
        var bis = a["bis"].Wort is null ? DateTimeOffset.Now : Zeit.Lies(a["bis"]);
        return Zeit.Lies(a["von"]) is { } v && bis is { } b && v < b ? new(v, b) : throw LeoFehler.Fehler("Diesen Zeitraum verstehe ich nicht.");
    }
    public bool Trifft(DateTimeOffset d) => d >= Von && d < Bis;
    /// <summary>Bedingung für das Suchverzeichnis von Windows. Es rechnet in Weltzeit.</summary>
    public string Sql
    {
        get
        {
            string z(DateTimeOffset d) => "'" + d.UtcDateTime.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture) + "'";
            return $"System.DateModified >= {z(Von)} AND System.DateModified < {z(Bis)}";
        }
    }
}

/// <summary>Anfragen an die Dateisuche.</summary>
public static class Dateifrage
{
    private static readonly HashSet<string> leer = ["die", "der", "das", "den", "dem", "ein", "eine", "einen", "mein", "meine", "meinen", "datei", "dateien", "dokument", "dokumente", "ordner", "von", "vom", "mit", "zu", "zum", "zur", "und", "nach", "namens"];
    public static string[] Teile(string frage)
    {
        var s = new StringBuilder();
        foreach (var c in frage.ToLowerInvariant()) s.Append(char.IsLetterOrDigit(c) || c is '-' or '_' ? c : ' ');
        string[] w = s.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries), rest = [.. w.Where(x => !leer.Contains(x))];
        return [.. (rest.Length == 0 ? w : rest).Take(6)];
    }
    /// <summary>Passt der Name zu allen gesagten Wörtern? „rechnung pdf“ verlangt die Endung.</summary>
    public static bool Passt(string name, string[] teile)
    {
        if (teile.Length == 0) return false;
        var n = Namenssuche.Schlicht(Path.GetFileNameWithoutExtension(name)).Replace(" ", "");
        var endung = Path.GetExtension(name).TrimStart('.').ToLowerInvariant();
        return teile.All(t => teile.Length > 1 && t == "pdf" ? endung == "pdf" : n.Contains(Namenssuche.Schlicht(t).Replace(" ", "")) || t == endung);
    }

    private static readonly HashSet<string> nebenbei = ["tmp", "log", "lock", "cache", "db", "sqlite", "sqlite3", "db-wal", "db-shm", "plist", "ini", "dat", "bak", "part", "crdownload", "download", "ds_store", "o", "pyc", "class", "map", "localstorage", "ldb"];
    /// <summary>Ohne Wörter, nur nach Zeit, käme auch alles zurück, was Programme nebenbei schreiben. Ein Dokument ist, was ein Mensch öffnet.</summary>
    public static bool IstDokument(string name) => name.Length > 0 && name[0] != '.' && !name.StartsWith("~$", StringComparison.Ordinal) && Path.HasExtension(name) && !FuehrtAus(name) && !nebenbei.Contains(Path.GetExtension(name).TrimStart('.').ToLowerInvariant());

    // Diese Dateien führen etwas aus, sobald man sie öffnet. Leo zeigt sie nur im Explorer.
    private static readonly HashSet<string> laufende = ["exe", "com", "scr", "pif", "bat", "cmd", "ps1", "ps1xml", "ps2", "psc1", "psm1", "psd1", "vbs", "vbe", "js", "jse", "ws", "wsf", "wsc", "wsh", "hta", "msi", "msp", "mst", "msix", "msixbundle", "appx", "appxbundle", "appinstaller", "application", "appref-ms",
        "jar", "py", "pyw", "pyz", "rb", "pl", "sh", "bash", "lnk", "url", "website", "reg", "inf", "cpl", "msc", "gadget", "chm", "hlp", "scf", "sct", "library-ms", "search-ms", "settingcontent-ms", "diagcab", "theme", "themepack", "rdp", "iso", "img", "vhd", "vhdx", "xll", "ade", "adp", "mde", "accde", "ocx", "dll", "sys", "xbap", "cab", "one", "slk", "iqy", "crx", "docm", "dotm", "xlsm", "xltm", "xlam", "pptm", "potm", "ppam", "ppsm", "sldm"];
    public static bool FuehrtAus(string name)
    {
        // Windows schneidet Punkte und Leerzeichen am Ende ab: „bild.exe. “ ist ein Programm.
        var e = Path.GetExtension(name.TrimEnd('.', ' ')).TrimStart('.').ToLowerInvariant();
        return laufende.Contains(e) || name.Contains(':') && name.IndexOf(':') > 1;
    }
}

using System.Text;
using System.Text.RegularExpressions;

namespace Leo;

/// <summary>
/// Was L.E.O. darf, wenn er am Rechner mit Dateien und Befehlen arbeitet. Dieselben Regeln wie <c>Werkregel.swift</c>, geprüft an derselben Tafel.
/// Frei ist, was nur liest oder sich zurücknehmen lässt. Alles andere wartet auf ein Ja, und manches geht nie: Verwaltungsrechte, Kennwörter und Schlüssel,
/// endgültiges Löschen, alles außerhalb des Benutzerordners. Was sich nicht sicher lesen lässt, gilt als fraglich und nicht als harmlos.
/// </summary>
public static partial class Werkregel
{
    public enum Art { Frei, Frage, Nie }
    public readonly record struct Urteil(Art Art, string Satz = "")
    {
        public static readonly Urteil Frei = new(Art.Frei);
        public static Urteil Frage(string was) => new(Art.Frage, was);
        public static Urteil Nie(string grund) => new(Art.Nie, grund);
    }
    /// <param name="Heim">Benutzerordner</param>
    /// <param name="Ordner">worin gerade gearbeitet wird</param>
    /// <param name="Streng">„Erst fragen“: Auch Änderungen an Dateien warten auf ein Ja.</param>
    public sealed record Lage(string Heim, string Ordner, bool Streng = false, bool Netz = false)
    {
        public Lage(string heim) : this(Path.TrimEndingDirectorySeparator(Path.GetFullPath(heim)), Path.TrimEndingDirectorySeparator(Path.GetFullPath(heim))) { }
    }

    private const string drinnen = "Ich arbeite nur in Ihrem Benutzerordner.", geheim = "Dort können Kennwörter oder Schlüssel liegen. Das lese und ändere ich nicht.",
        system = "Diesen Ordner brauchen Windows und Ihre Programme für sich. Den fasse ich nicht an.", korb = "Endgültig gelöscht wird nichts. Nimm dafür das Werkzeug papierkorb.",
        umzug = "Nimm dafür das Werkzeug verschiebe, dann lässt es sich zurücknehmen.", zuGross = "Der ganze Benutzerordner ist dafür zu viel, und darin liegt auch Privates. Nenne einen Unterordner.";
    private static readonly StringComparison wie = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
    private static readonly char[] trenner = ['/', '\\'];

    // ---- Pfade

    /// <summary>Der wirkliche Ort: Verweise aufgelöst, auch wenn es das Ende des Pfades noch nicht gibt.</summary>
    public static string Echt(string pfad, Lage l)
    {
        var p = pfad;
        if (OperatingSystem.IsWindows() && Laufwerk().Match(p) is { Success: true } m) p = m.Groups[1].Value + ":/" + m.Groups[2].Value;
        if (p == "~") p = l.Heim; else if (p.StartsWith("~/") || p.StartsWith("~\\")) p = Path.Combine(l.Heim, p[2..]); else if (!Path.IsPathRooted(p)) p = Path.Combine(l.Ordner, p);
        return Aufgeloest(Path.TrimEndingDirectorySeparator(Path.GetFullPath(p)));
    }
    /// <summary>So schreibt es die Bash unter Windows: <c>/c/Users/…</c></summary>
    [GeneratedRegex("^/([A-Za-z])(?:/(.*))?$", RegexOptions.Singleline)] private static partial Regex Laufwerk();
    private static string Aufgeloest(string p, int tiefe = 0)
    {
        var wurzel = Path.GetPathRoot(p) ?? "";
        var da = wurzel;
        var teile = p[wurzel.Length..].Split(trenner, StringSplitOptions.RemoveEmptyEntries);
        for (var i = 0; i < teile.Length; i++)
        {
            da = Path.Combine(da, teile[i]);
            FileSystemInfo f = Directory.Exists(da) ? new DirectoryInfo(da) : new FileInfo(da);
            if (f.LinkTarget is not { } ziel) continue;
            // Im Kreis führende Verweise enden außerhalb und damit verboten.
            if (tiefe > 20) return wurzel;
            return Aufgeloest(Path.GetFullPath(Path.Combine([Path.Combine(Path.GetDirectoryName(da)!, ziel), .. teile[(i + 1)..]])), tiefe + 1);
        }
        return Path.TrimEndingDirectorySeparator(da);
    }
    /// <summary>Warum er dort nicht hin darf. Null: darf er.</summary>
    public static string? Verboten(string pfad, Lage l, bool schreiben)
    {
        if (pfad.Contains('\0') || pfad.StartsWith('~') && pfad.Length > 1 && !trenner.Contains(pfad[1])) return drinnen;
        // Zweite Datenströme, Gerätenamen und Netzfreigaben sind keine gewöhnlichen Dateien.
        if (OperatingSystem.IsWindows() && (pfad.StartsWith(@"\\", StringComparison.Ordinal) || pfad.StartsWith("//", StringComparison.Ordinal) || pfad.LastIndexOf(':') > 1)) return drinnen;
        string heim = Aufgeloest(l.Heim), p;
        try { p = Echt(pfad, l); } catch (Exception e) when (e is ArgumentException or IOException or UnauthorizedAccessException or NotSupportedException) { return drinnen; }
        if (p.Equals(heim, wie)) return schreiben ? drinnen : null;
        if (!p.StartsWith(heim + Path.DirectorySeparatorChar, wie)) return drinnen;
        return Innen(p[(heim.Length + 1)..].Split(trenner, StringSplitOptions.RemoveEmptyEntries), schreiben);
    }
    private static string? Innen(string[] teile, bool schreiben)
    {
        if (teile.Length == 0) return null;
        var e = teile[0];
        if (e.Equals("AppData", StringComparison.OrdinalIgnoreCase) || e.StartsWith("NTUSER", StringComparison.OrdinalIgnoreCase)) return system;
        if (e.Equals("Library", StringComparison.OrdinalIgnoreCase)) return teile.Length > 2 && teile[1] is "Mobile Documents" or "CloudStorage" ? Geheimes(teile[2..], schreiben) : system;
        // Verborgenes direkt im Benutzerordner gehört Programmen: Anmeldungen, Schlüssel, Startdateien.
        if (e.StartsWith('.')) return geheim;
        return Geheimes(teile, schreiben);
    }
    private static string? Geheimes(string[] teile, bool schreiben)
    {
        foreach (var t in teile)
        {
            var n = t.Normalize().ToLowerInvariant();
            if (n is ".ssh" or ".gnupg" or ".aws" or ".azure" or ".kube" or ".docker" or ".password-store" || Kennwort().IsMatch(n)) return geheim;
            if (schreiben && n == ".git") return "Die Verwaltung von Git fasse ich nicht an.";
        }
        return Projekt.Geheim(string.Join('/', teile)) ? geheim : null;
    }
    [GeneratedRegex("passw(?:or|ör)|kennw(?:or|ör)t|keychain|schlüsselbund|1password|bitwarden|keepass")] private static partial Regex Kennwort();
    private static bool IstHeim(string p, Lage l)
    {
        try { var (heim, u) = (Aufgeloest(l.Heim), Echt(p, l)); return u.Equals(heim, wie) || heim.StartsWith(Path.EndsInDirectorySeparator(u) ? u : u + Path.DirectorySeparatorChar, wie); }
        catch (Exception e) when (e is ArgumentException or IOException or UnauthorizedAccessException or NotSupportedException) { return true; }
    }

    // ---- Werkzeuge

    /// <summary>Die eigenen Werkzeuge; sie prüfen ihre Pfade selbst.</summary>
    public static readonly IReadOnlySet<string> Eigene = new HashSet<string> { "verschiebe", "kopiere", "papierkorb", "ordner_anlegen", "frage_nutzer", "am_bildschirm", "oeffne" };

    public static Urteil Pruefe(string werkzeug, Wert e, Lage l)
    {
        string? ort(params string[] f) => f.Select(n => e[n].Wort).FirstOrDefault(w => w is not null);
        Urteil lesen(string p) => Verboten(p, l, false) is { } n ? Urteil.Nie(n) : Urteil.Frei;
        switch (werkzeug)
        {
            case "Read": return ort("file_path", "notebook_path") is { } r ? lesen(r) : Urteil.Nie("Es fehlt der Pfad.");
            case "Glob":
                var m = e["pattern"].Text ?? "";
                var teile = m.Split(trenner);
                var wo = ort("path") ?? l.Ordner;
                if (Path.IsPathRooted(m) || m.StartsWith('/') || m.StartsWith('~') || m.Contains(':') || teile.Contains("..")) return Urteil.Nie(drinnen);
                if (teile.Any(t => t.StartsWith('.') && t != ".") && (Verboten(wo, l, false) is not null || IstHeim(wo, l))) return Urteil.Nie(geheim);
                return lesen(wo);
            case "Grep":
                var g = ort("path") ?? l.Ordner;
                return IstHeim(g, l) ? Urteil.Nie(zuGross) : lesen(g);
            case "Write" or "Edit" or "MultiEdit" or "NotebookEdit":
                if (ort("file_path", "notebook_path") is not { } p) return Urteil.Nie("Es fehlt der Pfad.");
                if (Verboten(p, l, true) is { } nein) return Urteil.Nie(nein);
                if (!l.Streng) return Urteil.Frei;
                var u = Echt(p, l);
                return Urteil.Frage($"„{Path.GetFileName(u)}“ in „{Path.GetFileName(Path.GetDirectoryName(u))}“ {(File.Exists(u) ? "ändern" : "anlegen")}");
            case "Bash": return Befehl(e["command"].Text ?? "", l);
            case "PowerShell": var z = e["command"].Text ?? ""; return z.Trim().Length == 0 ? Urteil.Nie("Es fehlt der Befehl.") : NieBefehl(z) ?? Urteil.Frage(Kurz(z));
            case "WebSearch": return l.Netz ? Urteil.Frei : Urteil.Nie("Ins Netz geht dieser Auftrag nicht.");
            default: return Eigene.Contains(werkzeug.StartsWith("mcp__ion__", StringComparison.Ordinal) ? werkzeug[10..] : werkzeug) ? Urteil.Frei : Urteil.Nie("Dieses Werkzeug gibt es hier nicht.");
        }
    }
    internal static string Kurz(string t) { var z = t.Trim(); return z.Length > 400 ? z[..399] + "…" : z; }

    // ---- Befehle

    /// <summary>Diese Programme lesen nur. Alles andere ist fraglich.</summary>
    private static readonly HashSet<string> liest = ["ls", "pwd", "cat", "head", "tail", "wc", "file", "stat", "du", "df", "find", "grep", "egrep", "fgrep", "rg", "sort", "uniq", "cut", "tr", "diff", "cmp", "basename", "dirname", "date", "which", "echo", "printf", "mdls", "mdfind", "sw_vers", "uname", "whoami", "md5", "shasum", "cd", "true", "mkdir", "open"];
    private const string nieProgramm = @"sudo|su|doas|pkexec|runas|security|tccutil|csrutil|spctl|dscl|passwd|chpasswd|visudo|mkfs\S*|newfs\S*|dd|fdisk|diskutil|launchctl|crontab|nvram|systemsetup|shutdown|reboot|halt|fdesetup|profiles|reg|schtasks|bcdedit|vssadmin|cipher|net|netsh|sc|icacls|takeown|diskpart|format|Set-ExecutionPolicy|New-LocalUser|Start-BitsTransfer";
    private const string loescht = "rm|rmdir|unlink|shred|srm|del|erase|rd|Remove-Item|ri|Clear-RecycleBin";
    /// <summary>Hier beginnt in einer Befehlszeile ein Programm.</summary>
    private const string anfang = @"(?:^|[;&|(\n`{]|\$\(|\b(?:then|do|else|exec|xargs|env|command|nohup|time|builtin|eval)\s)\s*(?:\w+=\S*\s+)*[""'\\]?(?:[\w./~-]*/)?";

    /// <summary>Auch in einer Zeile, die er nicht zerlegen kann, erkennt er, was nie geht.</summary>
    internal static Urteil? NieBefehl(string t)
    {
        bool hat(string m) => Regex.IsMatch(t, m, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        if (hat(anfang + $@"(?:{loescht})(?=[\s;&|""')]|$)") || hat(@"\s-(?:delete|exec(?:dir)?\s+\S*rm)\b")) return Urteil.Nie(korb);
        if (hat(anfang + $@"(?:{nieProgramm})(?:\.exe)?(?=[\s;&|""')]|$)")) return Urteil.Nie("Das greift in das System ein. Das mache ich nicht.");
        if (hat(@"(?:curl|wget|iwr|Invoke-WebRequest|base64)\b[^\n]*\|\s*(?:\S*/)?(?:ba|z|k|da|fi)?sh\b") || hat(@"(?:curl|wget|iwr|Invoke-WebRequest|irm|Invoke-RestMethod|base64)\b[^\n]*\|\s*(?:python\S*|node|perl|ruby|osascript|iex|Invoke-Expression)\b") || hat(@"(?:ba|z)?sh\s+(?:-c\s+)?[""']?(?:<\(|\$\()\s*(?:curl|wget)") || hat(@"(?:iex|Invoke-Expression)\b[^\n]*(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)")) return Urteil.Nie("Fremdes aus dem Netz führe ich nicht ungesehen aus.");
        if (hat(@"(?:^|[\s""'=/~\\])(?:\.ssh|\.gnupg|\.aws|\.netrc|\.git-credentials|\.claude(?:\.json)?|\.config/gcloud|Library/(?:Keychains|Cookies|Application Support|LaunchAgents|Preferences)|AppData|\$env:(?:LOCAL)?APPDATA|%(?:LOCAL)?APPDATA%)(?:[/\\\s""']|$)") || hat(@"\bid_(?:rsa|ed25519|ecdsa|dsa)\b")) return Urteil.Nie(geheim);
        if (hat(@">\s*/dev/(?:r?disk|sd|nvme)") || hat(@":\(\)\s*\{")) return Urteil.Nie("Das richtet Schaden an. Das mache ich nicht.");
        return null;
    }

    public static Urteil Befehl(string zeile, Lage l)
    {
        var t = zeile.Trim();
        if (t.Length == 0) return Urteil.Nie("Es fehlt der Befehl.");
        if (NieBefehl(t) is { } nein) return nein;
        var frage = Urteil.Frage(Kurz(t));
        if (Zerlege(t) is not { } stuecke) return frage;
        var hier = l;
        foreach (var s in stuecke)
        {
            var roh = s[0].Text;
            var p = roh[(roh.LastIndexOfAny(trenner) + 1)..];
            List<(string Text, bool Muster)> rest = s[1..];
            List<string> schalter = [.. rest.Where(r => r.Text.Length > 1 && r.Text[0] == '-').Select(r => r.Text)];
            if (p == "mv") return Urteil.Nie(umzug);
            if (!liest.Contains(p) || roh.Contains('/') && !roh.StartsWith("/bin/") && !roh.StartsWith("/usr/bin/")) return frage;
            if (p == "find" && schalter.Exists(x => FindTut().IsMatch(x))) return frage;
            if (p == "tail" && schalter.Exists(x => !x.StartsWith("--") && x.Contains('f', StringComparison.OrdinalIgnoreCase) || x.StartsWith("--follow"))) return frage;
            if (p == "sort" && schalter.Exists(x => x.StartsWith("-o") || x.StartsWith("--output") || x.StartsWith("--compress"))) return frage;
            if (p == "open" && (rest.Count != 1 || rest[0].Text.Contains("://") || Dateifrage.FuehrtAus(rest[0].Text) || MacTut().IsMatch(rest[0].Text))) return frage;
            if (p is "echo" or "printf" or "tr" or "date" or "which" or "true") continue;
            var wege = rest.Where(r => !r.Text.StartsWith('-')).ToList();
            if (p is "grep" or "egrep" or "fgrep" or "rg")
            {
                if (schalter.Exists(x => x.StartsWith("-f") || x.StartsWith("--file") || x.StartsWith("--pre"))) return frage;
                if (!schalter.Exists(x => x.StartsWith("-e") || x.StartsWith("--regexp")) && wege.Count > 0) wege.RemoveAt(0);
                // Nur das eigene Suchwerkzeug lässt Dateien mit Schlüsseln aus.
                if (p == "rg" || schalter.Exists(x => x.StartsWith("--recursive") || !x.StartsWith("--") && x.Contains('r', StringComparison.OrdinalIgnoreCase))) return Urteil.Nie("Nimm dafür das Werkzeug Grep.");
            }
            wege.AddRange(schalter.Where(x => x.StartsWith("--") && x.Contains('=')).Select(x => (x[(x.IndexOf('=') + 1)..], false)));
            foreach (var (text, muster) in wege)
            {
                if (muster && text.Contains('/') && text.IndexOfAny(['*', '?', '[']) is >= 0 and var i)
                {
                    var vor = text[..i];
                    if (IstHeim(vor.LastIndexOf('/') is >= 0 and var k ? vor[..(k + 1)] : ".", hier)) return vor.Split('/', StringSplitOptions.RemoveEmptyEntries).LastOrDefault()?.StartsWith('.') == true || text[0] is 'L' or 'A' ? Urteil.Nie(geheim) : frage;
                }
                if (Verboten(text, hier, p == "mkdir") is { } n) return Urteil.Nie(n);
                // Ein Muster könnte eine Datei mit Schlüsseln treffen.
                if (muster && p is not ("ls" or "find" or "stat" or "du" or "file") && Path.GetDirectoryName(Echt(text, hier)) is { } o && Directory.Exists(o) && Directory.EnumerateFileSystemEntries(o).Any(f => Projekt.Geheim(Path.GetFileName(f)))) return frage;
            }
            if (p == "cd") hier = hier with { Ordner = wege.Count > 0 ? Echt(wege[0].Text, hier) : hier.Heim };
        }
        return Urteil.Frei;
    }
    [GeneratedRegex("^-(?:exec|ok|delete|fprint|fls)")] private static partial Regex FindTut();

    /// <summary>Was auf dem Mac beim Öffnen etwas ausführt. Die Regeln gelten auf beiden Rechnern gleich.</summary>
    [GeneratedRegex("\\.(?:command|app|pkg|mpkg|dmg|scpt|workflow|terminal|sh|tool)/?$", RegexOptions.IgnoreCase)] private static partial Regex MacTut();

    /// <summary>Zerlegt eine einfache Befehlszeile. Null, wenn mehr darin steckt: Ersetzungen, Umleitungen in Dateien, Klammern, Hintergrund.</summary>
    internal static List<List<(string Text, bool Muster)>>? Zerlege(string t)
    {
        List<List<(string, bool)>> alle = [[]];
        var w = new StringBuilder();
        bool da = false, muster = false;
        void fertig() { if (da) alle[^1].Add((w.ToString(), muster)); w.Clear(); da = muster = false; }
        void neu() { fertig(); if (alle[^1].Count > 0) alle.Add([]); }
        for (var i = 0; i < t.Length; i++)
        {
            var c = t[i];
            var n = i + 1 < t.Length ? t[i + 1] : '\0';
            switch (c)
            {
                case '\'':
                    var e = t.IndexOf('\'', i + 1);
                    if (e < 0) return null;
                    w.Append(t, i + 1, e - i - 1); da = true; i = e; break;
                case '"':
                    var k = i + 1;
                    for (; k < t.Length && t[k] != '"'; k++)
                    {
                        if (t[k] is '$' or '`') return null;
                        if (t[k] == '\\' && ++k >= t.Length) return null;
                        w.Append(t[k]);
                    }
                    if (k >= t.Length) return null;
                    da = true; i = k; break;
                case '\\':
                    if (n is '\0' or '\n') return null;
                    w.Append(n); da = true; i++; break;
                case ' ' or '\t': fertig(); break;
                case '\n' or ';': neu(); break;
                case '|': neu(); if (n == '|') i++; else if (n == '&') return null; break;
                case '&': if (n != '&') return null; neu(); i++; break;
                case '>':
                    // Nur ins Leere oder zusammen mit der normalen Ausgabe.
                    var rest = t[(i + 1)..];
                    if (Array.Find(["/dev/null", " /dev/null", "&1", "&2"], rest.StartsWith) is not { } ziel) return null;
                    if (w.ToString() is "1" or "2") { w.Clear(); da = false; }
                    fertig(); i += ziel.Length; break;
                case '$' or '`' or '(' or ')' or '{' or '}' or '<' or '#' or '!' or '\r': return null;
                case '*' or '?' or '[': muster = da = true; w.Append(c); break;
                default: w.Append(c); da = true; break;
            }
        }
        fertig();
        return [.. alle.Where(s => s.Count > 0)];
    }
}

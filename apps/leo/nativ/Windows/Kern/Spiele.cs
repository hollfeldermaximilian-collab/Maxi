using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace Leo;

/// <summary>Wie ein Spiel startet. Steht immer im Fund selbst und kommt nie von der Seite.</summary>
public abstract record Startweg
{
    /// <summary>Eine Adresse, die der Spieleladen selbst angemeldet hat.</summary>
    public sealed record Adresse(string Url) : Startweg;
    public sealed record Datei(string Pfad, string Ordner, string Mit) : Startweg;
    /// <summary>Ein Eintrag des Startmenüs.</summary>
    public sealed record App(string Kennung) : Startweg;
}

/// <param name="Id">Quelle und Kennung, etwa <c>steam:730</c>. Nur damit wird gestartet.</param>
public sealed record Spiel(string Id, string Name, string Quelle, Startweg Start)
{
    /// <summary>Worin das Spiel liegt. Daran ist zu erkennen, ob es läuft. Leer, wenn unbekannt.</summary>
    public string Ordner { get; init; } = "";
    public DateTimeOffset? Zuletzt { get; init; }
    public long? Groesse { get; init; }
    /// <summary>Eine Bilddatei, die schon auf diesem PC liegt.</summary>
    public string? Bild { get; init; }
    /// <summary>Die Programmdatei, deren Zeichen gilt, wenn es kein Bild gibt.</summary>
    public string? Zeichen { get; init; }
}

/// <summary>Ein Eintrag des Startmenüs. <c>Ziel</c> ist die Programmdatei dahinter, soweit Windows sie nennt.</summary>
public sealed record Menueeintrag(string Name, string Kennung, string? Ziel = null);

/// <summary>Das Textformat, in dem Steam seine Bibliotheken beschreibt: Name und Wert oder Name und Klammer.</summary>
public static class Vdf
{
    /// <summary>Namen kommen klein zurück. Unlesbares bleibt weg, ein Rest wird nicht geraten.</summary>
    public static Wert Lies(string t) { var i = 0; return Block(t, ref i, 0); }

    private static Wert Block(string t, ref int i, int tief)
    {
        var o = new Dictionary<string, Wert>();
        while (Wort(t, ref i) is { } name)
        {
            if (name is "}") break;
            if (name is "{" || Wort(t, ref i) is not { } wert || wert is "}") break;
            o[name[1..].ToLowerInvariant()] = wert is "{" ? tief < 24 ? Block(t, ref i, tief + 1) : throw LeoFehler.Fehler("Diese Datei ist zu tief verschachtelt.") : wert[1..];
        }
        return o;
    }
    /// <summary>Klammern kommen als sie selbst, alles andere mit einem Anführungszeichen vorn: So ist ein Spiel namens „}“ keine Klammer.</summary>
    private static string? Wort(string t, ref int i)
    {
        while (i < t.Length)
        {
            var z = t[i];
            if (char.IsWhiteSpace(z)) { i++; continue; }
            if (z == '/' && i + 1 < t.Length && t[i + 1] == '/') { while (i < t.Length && t[i] != '\n') i++; continue; }
            if (z is '{' or '}') { i++; return z.ToString(); }
            var b = new StringBuilder("\"");
            if (z == '"')
            {
                for (i++; i < t.Length && t[i] != '"'; i++) b.Append(t[i] == '\\' && i + 1 < t.Length ? t[++i] switch { 'n' => '\n', 't' => '\t', var c => c } : t[i]);
                i++;
            }
            else while (i < t.Length && !char.IsWhiteSpace(t[i]) && t[i] is not ('{' or '}' or '"')) b.Append(t[i++]);
            return b.ToString();
        }
        return null;
    }
}

/// <summary>
/// Findet installierte Spiele in den Angaben der Läden, ohne sie zu fragen und ohne Netz. Jede Quelle ist eine eigene Funktion über einem Ordner; eine weitere kommt einfach dazu.
/// Was unleserlich ist, fehlt in der Liste, der Rest bleibt.
/// </summary>
public static partial class Spielfund
{
    // ---- Steam

    /// <param name="steam">der Ordner von Steam selbst</param>
    public static List<Spiel> Steam(string steam)
    {
        var l = new List<Spiel>();
        foreach (var b in Bibliotheken(steam))
        {
            var apps = Path.Combine(b, "steamapps");
            foreach (var d in Dateien(apps, "appmanifest_*.acf"))
            {
                var a = Lies(d, t => Vdf.Lies(t)["appstate"]);
                if (a["appid"].Wort is not { } id || !id.All(char.IsAsciiDigit) || a["name"].Wort is not { } name || Beiwerk(name)) continue;
                // Bit 4 heißt: vollständig da. Ohne es lädt Steam noch.
                if (((int)(a["stateflags"].Zahl ?? 4) & 4) == 0) continue;
                var ort = a["installdir"].Wort is { } o ? Path.Combine(apps, "common", o) : "";
                l.Add(new("steam:" + id, name, "Steam", new Startweg.Adresse("steam://rungameid/" + id))
                {
                    Ordner = ort, Groesse = a["sizeondisk"].Zahl is > 0 and var g ? (long)g : null,
                    Zuletzt = a["lastplayed"].Zahl is > 1e9 and < 1e11 and var z ? DateTimeOffset.FromUnixTimeSeconds((long)z) : null, Bild = Steambild(steam, id)
                });
            }
        }
        return [.. l.DistinctBy(s => s.Id)];
    }
    /// <summary>Alle Orte, an denen Steam Spiele ablegt. Ältere Fassungen schrieben den Pfad ohne Klammer dahinter.</summary>
    public static List<string> Bibliotheken(string steam)
    {
        List<string> l = [steam];
        var w = Lies(Path.Combine(steam, "steamapps", "libraryfolders.vdf"), Vdf.Lies)["libraryfolders"];
        l.AddRange(w.Felder.Where(f => f.Key.All(char.IsAsciiDigit)).Select(f => f.Value["path"].Wort ?? f.Value.Wort).OfType<string>());
        return [.. l.Select(Path.TrimEndingDirectorySeparator).Distinct(StringComparer.OrdinalIgnoreCase).Where(Directory.Exists)];
    }
    /// <summary>Hochkant zuerst, sonst das breite Bild. Seit 2024 liegt je Spiel ein Ordner da, mitunter noch einer darin.</summary>
    private static string? Steambild(string steam, string id)
    {
        var lager = Path.Combine(steam, "appcache", "librarycache");
        foreach (var n in (string[])["library_600x900.jpg", "library_capsule.jpg", "header.jpg", "library_header.jpg"])
        {
            if (File.Exists(Path.Combine(lager, $"{id}_{n}"))) return Path.Combine(lager, $"{id}_{n}");
            var eigen = Path.Combine(lager, id);
            if (File.Exists(Path.Combine(eigen, n))) return Path.Combine(eigen, n);
            if (Unterordner(eigen).Select(o => Path.Combine(o, n)).FirstOrDefault(File.Exists) is { } p) return p;
        }
        return null;
    }
    /// <summary>Was Steam mitinstalliert, ohne dass jemand es spielt.</summary>
    [GeneratedRegex(@"^(?:Steamworks Common Redist|Proton\b|Steam Linux Runtime|SteamVR\b|Steam Controller)|\bDedicated Server\b|\bSoundtrack$", RegexOptions.IgnoreCase)] private static partial Regex Steamzeug();
    private static bool Beiwerk(string name) => Steamzeug().IsMatch(name);

    // ---- Epic

    [GeneratedRegex(@"^[\w.\-]{1,200}$")] private static partial Regex Kennung();
    /// <param name="ordner">worin je Spiel eine Datei <c>*.item</c> liegt</param>
    public static List<Spiel> Epic(string ordner)
    {
        var l = new List<Spiel>();
        foreach (var d in Dateien(ordner, "*.item"))
        {
            var a = Lies(d, t => Wert.Versuche(t) ?? default);
            if (a["AppName"].Wort is not { } app || a["DisplayName"].Wort is not { } name || a["bIsIncompleteInstall"].Ja == true) continue;
            // Erweiterungen und die Werkzeuge der Unreal Engine stehen als eigene Einträge da.
            if (a["MainGameAppName"].Wort is { } haupt && haupt != app || a["AppCategories"].Elemente is { Count: > 0 } k && !k.Any(x => x.Text == "games")) continue;
            string?[] teile = [a["CatalogNamespace"].Wort, a["CatalogItemId"].Wort, app];
            if (!teile.All(t => t is not null && Kennung().IsMatch(t))) continue;
            l.Add(new("epic:" + app, name, "Epic", new Startweg.Adresse($"com.epicgames.launcher://apps/{string.Join("%3A", teile)}?action=launch&silent=true"))
            { Ordner = a["InstallLocation"].Wort ?? "", Groesse = a["InstallSize"].Zahl is > 0 and var g ? (long)g : null, Zeichen = a["InstallLocation"].Wort is { } ort && a["LaunchExecutable"].Wort is { } start ? Innen(ort, start) : null });
        }
        return [.. l.DistinctBy(s => s.Id)];
    }

    // ---- GOG

    /// <param name="ordner">Ordner einzelner Spiele, wie das Setup sie vermerkt hat</param>
    public static List<Spiel> Gog(IEnumerable<string> ordner)
    {
        var l = new List<Spiel>();
        foreach (var o in ordner)
            foreach (var d in Dateien(o, "goggame-*.info"))
            {
                var a = Lies(d, t => Wert.Versuche(t) ?? default);
                if (a["gameId"].Wort is not { } id || a["name"].Wort is not { } name || a["rootGameId"].Wort is { } haupt && haupt != id) continue;
                var s = a["playTasks"].Elemente.FirstOrDefault(p => p["isPrimary"].Ja == true && p["path"].Wort is not null);
                if (s.IstNichts || Innen(o, s["path"].Text!) is not { } datei || !datei.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || !File.Exists(datei)) continue;
                l.Add(new("gog:" + id, name, "GOG", new Startweg.Datei(datei, Innen(o, s["workingDir"].Wort ?? "") ?? o, s["arguments"].Wort ?? "")) { Ordner = o, Zeichen = datei });
            }
        return [.. l.DistinctBy(s => s.Id)];
    }

    // ---- Xbox

    /// <param name="wurzeln">Ordner <c>XboxGames</c> der Laufwerke</param>
    /// <param name="menue">das Startmenü; nur was darin steht, lässt sich starten</param>
    public static List<Spiel> Xbox(IEnumerable<string> wurzeln, IReadOnlyList<Menueeintrag> menue)
    {
        var l = new List<Spiel>();
        foreach (var o in wurzeln.SelectMany(Unterordner))
        {
            var innen = Path.Combine(o, "Content");
            var x = Lies<XElement?>(Path.Combine(innen, "MicrosoftGame.config"), t => XmlReader.Create(new StringReader(t), new() { DtdProcessing = DtdProcessing.Prohibit }) is var r ? XDocument.Load(r).Root : null);
            XElement? feld(string n) => x?.Elements().FirstOrDefault(e => e.Name.LocalName == n);
            if (feld("Identity")?.Attribute("Name")?.Value is not { Length: > 0 } id || menue.FirstOrDefault(m => m.Kennung.StartsWith(id + "_", StringComparison.OrdinalIgnoreCase)) is not { } m) continue;
            var bild = feld("ShellVisuals")?.Attribute("Square480x480Logo")?.Value is { Length: > 0 } b ? Innen(innen, b) : null;
            l.Add(new("xbox:" + id, m.Name, "Xbox", new Startweg.App(m.Kennung)) { Ordner = o, Bild = File.Exists(bild) ? bild : null });
        }
        return [.. l.DistinctBy(s => s.Id)];
    }

    // ---- Startmenü

    /// <summary>Spiele mit eigenem Starter, die in keinem Laden stehen. Der Name muss ganz passen oder so anfangen.</summary>
    [GeneratedRegex(@"^(?:valorant|league of legends|teamfight tactics|legends of runeterra|minecraft(?: launcher| for windows| dungeons| education)?|roblox(?: player)?|fortnite|overwatch(?: 2)?|diablo.*|world of warcraft.*|warcraft.*|hearthstone|starcraft.*|heroes of the storm|call of duty.*|genshin impact|honkai.*|zenless zone zero|wuthering waves|apex legends|battlefield.*|ea sports fc.*|fifa \d+|die sims.*|the sims.*|rocket league|(?:tom clancy s )?rainbow six.*|assassin s creed.*|far cry.*|anno \d+.*|osu|among us|lunar client|badlion client|feather client|labymod.*|fivem|rage multiplayer|grand theft auto.*|gta.*|red dead.*|escape from tarkov|star citizen|rsi launcher|world of (?:tanks|warships).*|war thunder|runelite|old school runescape|final fantasy.*|lost ark|path of exile.*|geforce now|counter strike.*|dota 2|garry s mod|euro truck simulator.*|farming simulator.*|landwirtschafts simulator.*|fall guys|stumble guys|clash (?:royale|of clans)|brawl stars|asphalt.*|forza.*|sea of thieves|microsoft flight simulator.*|age of empires.*|halo.*|solitaire.*|microsoft (?:solitaire|mahjong|minesweeper).*)$")]
    private static partial Regex Bekannt();
    /// <param name="erkannt">Programmdateien, die Windows selbst schon als Spiel erkannt hat</param>
    /// <param name="eigene">Kennungen, die der Nutzer selbst dazugenommen hat</param>
    public static List<Spiel> Startmenue(IEnumerable<Menueeintrag> menue, IReadOnlyCollection<string> erkannt, IReadOnlyCollection<string> eigene)
    {
        var l = new List<Spiel>();
        foreach (var m in menue)
        {
            var ort = m.Ziel is { Length: > 0 } z ? Verzeichnis(z) : "";
            var selbst = eigene.Contains(m.Kennung);
            if (!selbst && !Bekannt().IsMatch(string.Join(' ', Namenssuche.Woerter(m.Name))) && !(Eigen(ort) && erkannt.Any(e => Drin(ort, e)))) continue;
            l.Add(new("app:" + m.Kennung, m.Name, selbst ? "Von Ihnen" : "Startmenü", new Startweg.App(m.Kennung)) { Ordner = Eigen(ort) ? ort : "" });
        }
        return [.. l.DistinctBy(s => s.Id)];
    }

    /// <summary>Alles in eine Liste: Derselbe Titel und derselbe Ordner zählen einmal, der Laden geht vor dem Startmenü. Zuletzt Gespieltes steht vorn.</summary>
    /// <param name="gespielt">wann ein Spiel laut L.E.O. oder Windows zuletzt lief, nach Kennung</param>
    public static List<Spiel> Ordne(IEnumerable<Spiel> alle, Func<Spiel, DateTimeOffset?>? gespielt = null)
    {
        var l = new List<Spiel>();
        var da = new HashSet<string>();
        foreach (var s in alle)
        {
            if (!da.Add(string.Concat(Namenssuche.Woerter(s.Name))) || s.Id.StartsWith("app:", StringComparison.Ordinal) && s.Quelle != "Von Ihnen" && s.Ordner.Length > 0 && l.Any(x => x.Ordner.Length > 0 && Drin(x.Ordner, s.Ordner))) continue;
            var z = gespielt?.Invoke(s);
            l.Add(z > (s.Zuletzt ?? DateTimeOffset.MinValue) ? s with { Zuletzt = z } : s);
        }
        return [.. l.OrderByDescending(s => s.Zuletzt ?? DateTimeOffset.MinValue).ThenBy(s => s.Name, StringComparer.CurrentCultureIgnoreCase)];
    }

    // ---- Wege

    private static string Gerade(string p) => p.Replace('/', '\\').TrimEnd('\\');
    private static string Verzeichnis(string p) { var g = Gerade(p); var i = g.LastIndexOf('\\'); return i > 0 ? p[..i] : ""; }
    /// <summary>Liegt das in diesem Ordner oder ist es er selbst?</summary>
    public static bool Drin(string ordner, string pfad)
    {
        string o = Gerade(ordner), p = Gerade(pfad);
        return o.Length > 3 && p.StartsWith(o, StringComparison.OrdinalIgnoreCase) && (p.Length == o.Length || p[o.Length] == '\\');
    }
    /// <summary>Gehört der Ordner einem Programm allein? In „Programme“ oder „Windows“ liegt alles Mögliche, daran ist nichts zu erkennen.</summary>
    private static bool Eigen(string ordner) => Gerade(ordner) is { Length: > 3 } o && !Sammel().IsMatch(o);
    [GeneratedRegex(@"^[a-z]:\\(?:program files(?: \(x86\))?|programme|windows(?:\\.*)?|games|spiele|users(?:\\[^\\]+(?:\\(?:desktop|downloads|documents|appdata(?:\\[^\\]+(?:\\programs)?)?))?)?)$", RegexOptions.IgnoreCase)] private static partial Regex Sammel();
    /// <summary>Ein Pfad aus einer Angabe, nur wenn er im Ordner bleibt.</summary>
    private static string? Innen(string ordner, string teil)
    {
        try { var p = Path.GetFullPath(Path.Combine(ordner, teil.Replace('\\', Path.DirectorySeparatorChar))); return Drin(Path.GetFullPath(ordner), p) ? p : null; } catch (ArgumentException) { return null; }
    }
    private static IEnumerable<string> Dateien(string ordner, string muster) { try { return Directory.Exists(ordner) ? Directory.GetFiles(ordner, muster) : []; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; } }
    private static IEnumerable<string> Unterordner(string ordner) { try { return Directory.Exists(ordner) ? Directory.GetDirectories(ordner) : []; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; } }
    /// <summary>Liest eine Angabe. Ist sie weg, gesperrt oder kaputt, gilt sie als leer.</summary>
    private static T? Lies<T>(string datei, Func<string, T> f)
    {
        try { return new FileInfo(datei) is { Exists: true, Length: < 8_000_000 } ? f(File.ReadAllText(datei)) : default; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or LeoFehler or XmlException) { return default; }
    }
}

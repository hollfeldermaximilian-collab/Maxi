using System.Diagnostics;
using Microsoft.Win32;

namespace Leo;

/// <summary>
/// Findet und startet Spiele. Gestartet wird nur, was die eigene Suche gefunden hat, nie ein Pfad von der Seite. Was die Läden wissen, steht in ihren eigenen Dateien; ins Netz geht dafür nichts.
/// </summary>
internal sealed class Spieldienst : IDisposable
{
    private const string gespielt = "spiele.gespielt", eigene = "spiele.eigene", versteckt = "spiele.versteckt";
    private readonly Huelle huelle;
    private readonly Dictionary<(int, string), string> orte = [];
    private (DateTime Zeit, List<Spiel> Liste, List<string> Fehler)? stand;
    private CancellationTokenSource? wache;

    /// <summary>Das laufende Spiel mit seinem Prozess, <c>null</c> danach. Auf dem Hauptfaden.</summary>
    public Action<Spiel?, int> BeiLauf { get; set; } = static (_, _) => { };

    public Spieldienst(Huelle h)
    {
        huelle = h;
        h.Biete("spiele.liste", async a =>
        {
            var l = await Hol(a["neu"].Ja == true);
            var laufen = await Task.Run(() => Laufende(l));
            return Wert.O(("spiele", Wert.Liste(l.Select(s => Als(s, laufen.ContainsKey(s.Id))))), ("fehler", Wert.Liste(stand!.Value.Fehler.Select(f => (Wert)f))));
        });
        h.Biete("spiele.bild", async a => { var s = await Genannt(a); return Wert.O(("bild", await Nebenbei.Tu(() => Bild(s)) ?? throw LeoFehler.NichtDa("Dazu liegt hier kein Bild."))); });
        h.Biete("spiele.start", async a => await Starte(await Genannt(a)));
        // Dazu kommt nur, was im Startmenü steht. Die Seite nennt einen Namen, keinen Ort.
        h.Biete("spiele.dazu", async a =>
        {
            var name = a.Pflicht("name", "welches Programm");
            var m = await Programmdienst.Lies();
            var i = Namenssuche.Beste(name, [.. m.Select(e => e.Namen)]);
            if (i < 0) throw LeoFehler.NichtDa($"„{name}“ finde ich im Startmenü nicht.");
            var id = "app:" + m[i].Kennung;
            // Was schon als Spiel gilt und nur ausgeblendet war, kommt so zurück.
            Merke(versteckt, Gemerkt(versteckt).Except([id]));
            if ((await Hol(true)).Find(s => s.Id == id || Namenssuche.Schlicht(s.Name) == Namenssuche.Schlicht(m[i].Namen[0])) is null) { Merke(eigene, Gemerkt(eigene).Append(m[i].Kennung)); await Hol(true); }
            return Wert.O(("name", m[i].Namen[0]));
        });
        h.Biete("spiele.weg", async a =>
        {
            var s = await Genannt(a);
            if (s.Start is Startweg.App p && Gemerkt(eigene).Contains(p.Kennung)) Merke(eigene, Gemerkt(eigene).Except([p.Kennung])); else Merke(versteckt, Gemerkt(versteckt).Append(s.Id));
            await Hol(true);
            return Wert.O(("name", s.Name));
        });
        h.Biete("spiele.zeigen", async _ => { var n = Gemerkt(versteckt).Count(); Merke(versteckt, []); await Hol(true); return Wert.O(("zahl", n)); });
    }
    public void Dispose() => wache?.Cancel();

    private static Wert Als(Spiel s, bool laeuft) => Wert.O(("id", s.Id), ("name", s.Name), ("quelle", s.Quelle), ("zuletzt", s.Zuletzt is { } z ? z.ToUnixTimeMilliseconds() : default(Wert)), ("groesse", s.Groesse is { } g ? g : default(Wert)), ("laeuft", laeuft));
    private static IEnumerable<string> Gemerkt(string k) => (Orte.Merker.Text(k) ?? "").Split('\n', StringSplitOptions.RemoveEmptyEntries);
    private static void Merke(string k, IEnumerable<string> l) => Orte.Merker.Setze(k, string.Join('\n', l.Distinct()));

    // ---- Suchen

    /// <summary>Was alle Quellen gemeinsam brauchen: das Startmenü und was Windows selbst schon als Spiel erkannt hat.</summary>
    private sealed record Umfeld(List<Menueeintrag> Menue, List<(string Datei, DateTimeOffset? Zuletzt)> Erkannt);
    /// <summary>Die Quellen der Reihe nach; was früher steht, gilt bei gleichem Titel. Eine neue Quelle ist eine neue Zeile.</summary>
    private static readonly (string Name, Func<Umfeld, IEnumerable<Spiel>> Finde)[] quellen =
    [
        ("Steam", _ => Steamordner() is { } o ? Spielfund.Steam(o) : []),
        ("Epic", _ => Spielfund.Epic(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Epic", "EpicGamesLauncher", "Data", "Manifests"))),
        ("GOG", _ => Spielfund.Gog(Unter(Registry.LocalMachine, @"SOFTWARE\WOW6432Node\GOG.com\Games").Select(k => k["path"] as string).OfType<string>().ToList())),
        ("Xbox", u => Spielfund.Xbox(DriveInfo.GetDrives().Where(d => d.DriveType == DriveType.Fixed && d.IsReady).Select(d => Path.Combine(d.Name, "XboxGames")), u.Menue)),
        ("Startmenü", u => Spielfund.Startmenue(u.Menue, [.. u.Erkannt.Select(e => e.Datei)], [.. Gemerkt(eigene)]))
    ];
    public static string? Steamordner() => Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "SteamPath", null) as string is { Length: > 0 } p ? Path.GetFullPath(p) : null;
    /// <summary>Alle Werte aller Unterschlüssel.</summary>
    private static List<Dictionary<string, object?>> Unter(RegistryKey wurzel, string pfad)
    {
        List<Dictionary<string, object?>> l = [];
        using var k = wurzel.OpenSubKey(pfad);
        foreach (var n in k?.GetSubKeyNames() ?? []) { using var u = k!.OpenSubKey(n); if (u is not null) l.Add(u.GetValueNames().ToDictionary(w => w, u.GetValue, StringComparer.OrdinalIgnoreCase)); }
        return l;
    }

    private async Task<List<Spiel>> Hol(bool neu)
    {
        if (!neu && stand is { } s && (DateTime.UtcNow - s.Zeit).TotalMinutes < 3) return s.Liste;
        var menue = await Programmdienst.Lies(true);
        var (l, f) = await Task.Run(() =>
        {
            List<string> fehler = [];
            var erkannt = Unter(Registry.CurrentUser, @"System\GameConfigStore\Children").Where(k => k.GetValueOrDefault("MatchedExeFullPath") is string { Length: > 0 })
                .Select(k => ((string)k["MatchedExeFullPath"]!, k.GetValueOrDefault("LastAccessed") is long z and > 0 and < 2650467743999999999 ? DateTimeOffset.FromFileTime(z) : (DateTimeOffset?)null)).ToList();
            var u = new Umfeld([.. menue.Select(e => new Menueeintrag(e.Namen[0], e.Kennung, e.Ziel))], erkannt);
            List<Spiel> alle = [];
            foreach (var (name, finde) in quellen) try { alle.AddRange(finde(u)); } catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException or ArgumentException) { Protokoll.Fehler("Spiele " + name, e); fehler.Add(name); }
            var mein = Wert.Versuche(Orte.Merker.Text(gespielt) ?? "{}") ?? default;
            HashSet<string> weg = [.. Gemerkt(versteckt)];
            return (Spielfund.Ordne(alle.Where(x => !weg.Contains(x.Id)), x =>
            {
                var ich = mein[x.Id].Zahl is { } ms ? DateTimeOffset.FromUnixTimeMilliseconds((long)ms) : (DateTimeOffset?)null;
                var win = x.Ordner.Length > 0 ? erkannt.Where(e => Spielfund.Drin(x.Ordner, e.Item1)).Max(e => e.Item2) : null;
                return ich > win || win is null ? ich : win;
            }), fehler);
        });
        stand = (DateTime.UtcNow, l, f);
        return l;
    }
    public async Task<Spiel> Genannt(Wert a)
    {
        var id = a.Pflicht("id", "welches Spiel");
        return (await Hol(false)).Find(s => s.Id == id) ?? (await Hol(true)).Find(s => s.Id == id) ?? throw LeoFehler.NichtDa("Dieses Spiel finde ich hier nicht mehr.");
    }

    private static string? Bild(Spiel s)
    {
        if (s.Bild is { } b && new FileInfo(b) is { Exists: true, Length: < 4_000_000 }) return $"data:image/{(b.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ? "png" : "jpeg")};base64,{Convert.ToBase64String(File.ReadAllBytes(b))}";
        var ort = s.Start is Startweg.App a ? @"shell:AppsFolder\" + a.Kennung : File.Exists(s.Zeichen) ? s.Zeichen : null;
        return ort is not null && Win32.Zeichen(ort) is { } z ? "data:image/png;base64," + Convert.ToBase64String(z) : null;
    }

    // ---- Starten

    private async Task<Wert> Starte(Spiel s)
    {
        switch (s.Start)
        {
            case Startweg.Adresse w: await Kontaktwege.Oeffne(w.Url, $"{s.Quelle} ist auf diesem PC nicht eingerichtet."); break;
            case Startweg.App w: Programmdienst.Starte("explorer.exe", @"shell:AppsFolder\" + w.Kennung); break;
            case Startweg.Datei w:
                try { Process.Start(new ProcessStartInfo(w.Pfad, w.Mit) { WorkingDirectory = w.Ordner, UseShellExecute = true })?.Dispose(); }
                catch (System.ComponentModel.Win32Exception) { throw LeoFehler.Fehler($"{s.Name} ließ sich nicht starten."); }
                break;
        }
        var mein = Wert.Versuche(Orte.Merker.Text(gespielt) ?? "{}") ?? Wert.Leer;
        Orte.Merker.Setze(gespielt, mein.Mit(s.Id, Zeit.Ms()).Json());
        if (stand is { } st) stand = (st.Zeit, Spielfund.Ordne(st.Liste, x => x.Id == s.Id ? DateTimeOffset.UtcNow : null), st.Fehler);
        Beobachte(s);
        // Manche Läden prüfen erst auf Neues. So lange wartet hier niemand, die Meldung kommt nach.
        var da = false;
        for (var i = 0; s.Ordner.Length > 0 && i < 12 && !da; i++) { await Task.Delay(700); da = laeuft?.Id == s.Id; }
        return Wert.O(("name", s.Name), ("quelle", s.Quelle), ("laeuft", s.Ordner.Length > 0 ? da : default(Wert)));
    }

    // ---- Läuft es?

    private Spiel? laeuft;
    public Spiel? Laeuft => laeuft;
    public bool LaeuftGerade(Spiel s) => Laufende([s]).Count > 0;
    /// <summary>Welche Spiele laufen und mit welchem Prozess. Erkannt wird am Ordner; es gilt der Prozess mit dem meisten Speicher, denn daneben laufen oft Helfer.</summary>
    private Dictionary<string, Vorgang> Laufende(IReadOnlyList<Spiel> l)
    {
        var alle = Win32.Vorgaenge() ?? [];
        lock (orte)
        {
            foreach (var k in orte.Keys.Except(alle.Select(v => (v.Pid, v.Name))).ToList()) orte.Remove(k);
            foreach (var v in alle) if (v.Pid != 0) orte.TryAdd((v.Pid, v.Name), Win32.Datei(v.Pid));
            return l.Where(s => s.Ordner.Length > 0).Select(s => (s.Id, V: alle.Where(v => orte.TryGetValue((v.Pid, v.Name), out var o) && o.Length > 0 && Spielfund.Drin(s.Ordner, o)).OrderByDescending(v => v.Speicher).FirstOrDefault()))
                .Where(x => x.V.Pid != 0).ToDictionary(x => x.Id, x => x.V);
        }
    }
    /// <summary>Sucht ein Spiel, das schon läuft, auch wenn der Nutzer es selbst gestartet hat, und begleitet es.</summary>
    public async Task Suche()
    {
        if (laeuft is { } l) { BeiLauf(l, pid); return; }
        var alle = await Hol(false);
        if ((await Task.Run(() => Laufende(alle))).Keys.FirstOrDefault() is { } id) Beobachte(alle.First(s => s.Id == id));
    }
    private int pid;
    private async void Beobachte(Spiel s)
    {
        wache?.Cancel();
        var t = (wache = new()).Token;
        if (s.Ordner.Length == 0) return;
        try
        {
            var u = Stopwatch.StartNew();
            var fehlt = 0;
            for (var da = false; !t.IsCancellationRequested; await Task.Delay(da ? 5000 : 1500, t))
            {
                var v = (await Task.Run(() => Laufende([s]), t)).GetValueOrDefault(s.Id);
                if (t.IsCancellationRequested) return;
                if (v.Pid != 0) { fehlt = 0; if (da && v.Pid == pid) continue; (laeuft, pid) = (s, v.Pid); if (!da) { u.Restart(); huelle.Melde("spiele.laeuft", Wert.O(("id", s.Id), ("name", s.Name), ("an", true))); } da = true; BeiLauf(s, pid); }
                // Zwischen Starter und Spiel klafft manchmal eine Lücke. Erst wenn es zweimal fehlt, ist es zu Ende.
                else if (da && ++fehlt > 1)
                {
                    laeuft = null; pid = 0;
                    BeiLauf(null, 0);
                    huelle.Melde("spiele.laeuft", Wert.O(("id", s.Id), ("name", s.Name), ("an", false), ("minuten", Math.Round(u.Elapsed.TotalMinutes))));
                    return;
                }
                else if (!da && u.Elapsed.TotalMinutes > 10) return;
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception e) { Protokoll.Fehler("Spiel beobachten", e); }
    }
}

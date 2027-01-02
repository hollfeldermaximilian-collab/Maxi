using System.Diagnostics;
using Microsoft.Win32;

namespace Leo;

/// <summary>
/// Spielmodus und Aufräumen. Alles ohne Administratorrechte: Was sie bräuchte, sagt es und lässt es. Es wird nichts an Windows gedreht, dessen Wirkung unklar ist; jede Umstellung kennt ihren Rückweg.
/// Schließen und Löschen geht nur für das, was vorher in einer Liste stand; die Seite nennt daraus Kennungen, nie Orte.
/// </summary>
internal sealed class Leistungsdienst : IDisposable
{
    private sealed record Offen(string Id, string Name, int Pid, List<IntPtr> Fenster, bool Sperre);
    private sealed record Start(string Id, string Name, bool An, RegistryKey Wurzel, string Vermerk, string Eintrag);
    private const string ordnerstart = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\", laeuft = @"Software\Microsoft\Windows\CurrentVersion\Run";

    private readonly Energiewechsel energie = new(new Win32.Energie(), Orte.Merker);
    private readonly Hintergrund hintergrund;
    private readonly Spieldienst spiele;
    private (string Id, List<Offen> Liste) offen = ("", []);
    private (string Id, DateTime Zeit, List<Restplatz> Liste) reste = ("", default, []);
    /// <summary>Was zuletzt in den Papierkorb kam: wo es jetzt liegt und wo es war.</summary>
    private readonly List<(string Ort, string Alt)> korb = [];
    private DateTimeOffset? an;
    private bool ruhe, rang;
    /// <summary>Was beim Einschalten nicht ging, als Satz.</summary>
    private string? fehlt;
    private Spiel? spiel;
    /// <summary>Der Prozess des Spiels und seine Rangstufe davor.</summary>
    private (int Pid, ProcessPriorityClass Davor)? hoeher;

    public Leistungsdienst(Huelle h, Hintergrund hg, Spieldienst sp)
    {
        (hintergrund, spiele) = (hg, sp);
        // Endete die App mitten im Spielmodus, gilt jetzt wieder der vorige Energieplan.
        if (energie.Laeuft && energie.Ende() is { } rest) Protokoll.Notiz(rest);
        sp.BeiLauf = (s, pid) => { spiel = s; if (s is null) hoeher = null; else if (an is not null && rang) Hebe(pid); };

        h.Biete("leistung.stand", async _ => await Task.Run(Stand));
        h.Biete("leistung.modus", async a =>
        {
            if (a["an"].Ja ?? true) await Beginne(a); else Beende();
            return await Task.Run(Stand);
        });
        h.Biete("leistung.programme", async _ => await Programme());
        h.Biete("leistung.schliessen", Schliesse);
        h.Biete("leistung.reste", async _ => await Task.Run(Zaehle));
        h.Biete("leistung.raeume", async a => await Nebenbei.Tu(() => Raeume(a)));
        h.Biete("leistung.zurueck", _ => Hole());
        h.Biete("leistung.autostart", async _ => { var l = await Task.Run(Autostarts); return Wert.Liste(l.Select(s => Wert.O(("id", s.Id), ("name", s.Name), ("an", s.An), ("darf", Darf(s)), ("grund", Darf(s) ? default(Wert) : "gilt für alle Benutzer und braucht Administratorrechte")))); });
        h.Biete("leistung.autostart.setze", async a =>
        {
            var (id, soll) = (a.Pflicht("id", "welcher Eintrag"), a["an"].Ja ?? throw LeoFehler.Fehler("Es fehlt: an oder aus."));
            var s = (await Task.Run(Autostarts)).Find(s => s.Id == id) ?? throw LeoFehler.NichtDa("Diesen Eintrag gibt es nicht mehr.");
            if (!Darf(s)) throw LeoFehler.NichtErlaubt($"{s.Name} gilt für alle Benutzer. Das braucht Administratorrechte, im Task-Manager unter „Autostart“ geht es.");
            using (var k = s.Wurzel.CreateSubKey(ordnerstart + s.Vermerk)) k.SetValue(s.Eintrag, Autostart.Vermerk(soll, DateTime.UtcNow), RegistryValueKind.Binary);
            if (Autostarts().Find(x => x.Id == id)?.An != soll) throw LeoFehler.Fehler($"Windows hat die Änderung an {s.Name} nicht angenommen.");
            return Wert.O(("name", s.Name), ("an", soll));
        });
        h.Biete("leistung.einstellung", async a =>
        {
            var seite = a["seite"].Wort switch { "autostart" => "startupapps", "energie" => "powersleep", "speicher" => "storagesense", "spielmodus" => "gaming-gamemode", _ => throw LeoFehler.NichtDa("Diese Seite kenne ich nicht.") };
            await Kontaktwege.Oeffne("ms-settings:" + seite, "Die Einstellungen von Windows ließen sich nicht öffnen.");
            return Wert.Leer;
        });
    }
    /// <summary>Mit der App endet auch der Spielmodus. Der Hintergrund ist da schon weg und soll nicht wiederkommen.</summary>
    public void Dispose() { ruhe = false; if (an is not null) Beende(); }

    // ---- Stand

    /// <summary>Nur Gemessenes. Vorher und nachher zu vergleichen, ist Sache der Seite.</summary>
    private Wert Stand()
    {
        var plan = new Win32.Energie();
        var (voll, ganz) = Win32.Speicher();
        var aktiv = plan.Aktiv;
        return Wert.O(("an", an is not null), ("seit", an is { } z ? z.ToUnixTimeMilliseconds() : default(Wert)), ("spiel", spiel?.Name), ("fehlt", fehlt),
            ("plan", aktiv is null ? default : Wert.O(("name", energie.Name(aktiv)), ("hoechst", aktiv == Energiewechsel.Hoechst), ("gibt", energie.Gibt))),
            // So heißt der Schalter in den Einstellungen. Ohne Eintrag ist er an.
            ("windows", Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\GameBar", "AutoGameModeEnabled", null) is not 0),
            ("rang", hoeher is not null), ("ruhe", ruhe), ("akku", Win32.Akkustand() is { AmNetz: false }), ("sparsam", Win32.Sparsam),
            ("ram", ganz > 0 ? Wert.O(("frei", ganz - voll), ("ganz", ganz)) : default), ("prozesse", Win32.Vorgaenge()?.Count(p => p.Pid != 0) ?? 0), ("laufwerke", Laufwerke()), ("laeuft", Environment.TickCount64 / 1000));
    }
    private static Wert Laufwerke()
    {
        List<Wert> l = [];
        foreach (var d in DriveInfo.GetDrives()) try { if (d.DriveType is DriveType.Fixed or DriveType.Removable && d.IsReady && d.TotalSize > 0) l.Add(Wert.O(("name", d.Name.TrimEnd('\\')), ("titel", d.VolumeLabel is { Length: > 0 } t ? t : default(Wert)), ("frei", d.AvailableFreeSpace), ("ganz", d.TotalSize))); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return Wert.Liste(l);
    }

    // ---- Spielmodus

    /// <summary>Jeder Teil für sich: Geht einer nicht, gehen die anderen trotzdem, und der Grund steht im Stand.</summary>
    private async Task Beginne(Wert a)
    {
        an ??= DateTimeOffset.UtcNow;
        fehlt = (a["plan"].Ja ?? true) ? energie.Beginne() : null;
        if ((a["ruhe"].Ja ?? true) && !ruhe) { ruhe = true; hintergrund.Ruhe(true); }
        rang = a["rang"].Ja ?? true;
        await spiele.Suche();
    }
    private void Beende()
    {
        an = null;
        fehlt = null;
        if (ruhe) { ruhe = false; hintergrund.Ruhe(false); }
        if (hoeher is { } p) { hoeher = null; try { using var x = Process.GetProcessById(p.Pid); x.PriorityClass = p.Davor; } catch (Exception e) when (e is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception) { } }
        if (energie.Ende() is { } grund) throw LeoFehler.Fehler(grund);
    }
    /// <summary>Eine Stufe über normal. Mehr nähme Ton und Eingaben die Luft. Schützt sich das Spiel davor, bleibt es, wie es ist.</summary>
    private void Hebe(int pid)
    {
        if (hoeher?.Pid == pid) return;
        try
        {
            using var p = Process.GetProcessById(pid);
            var davor = p.PriorityClass;
            if (davor is not (ProcessPriorityClass.Normal or ProcessPriorityClass.BelowNormal)) return;
            p.PriorityClass = ProcessPriorityClass.AboveNormal;
            hoeher = (pid, davor);
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception) { Protokoll.Fehler("Rang des Spiels", e); }
    }

    // ---- Programme

    private static string Kennung(string programm) => Path.GetFileNameWithoutExtension(programm).ToLowerInvariant();
    /// <summary>Alles mit einem Fenster, dazu die großen Brocken ohne. Ohne Fenster gibt es kein höfliches Schließen, deshalb werden sie nur genannt.</summary>
    private async Task<Wert> Programme()
    {
        var alt = Win32.Vorgaenge();
        var uhr = Stopwatch.StartNew();
        await Task.Delay(800);
        return await Task.Run(() =>
        {
            var neu = Win32.Vorgaenge() ?? [];
            var last = Auslastung.Hungrige(alt, neu, uhr.Elapsed.TotalSeconds, Environment.ProcessorCount, int.MaxValue).DistinctBy(v => Kennung(v.Name)).ToDictionary(v => Kennung(v.Name));
            var l = Fremdes.Offene().GroupBy(w => w.Kennung).Select(g =>
            {
                var grund = Schutz.Nie(g.Key) ?? (spiel is { Ordner.Length: > 0 } s && Spielfund.Drin(s.Ordner, g.First().Datei) ? "das Spiel selbst" : g.Any(w => Win32.Erhoeht(w.Pid)) ? "läuft mit Administratorrechten" : null);
                var v = last.GetValueOrDefault(g.Key);
                return (Offen: new Offen(g.Key, g.First().Name, g.First().Pid, [.. g.Select(w => w.F)], grund is not null), Wert: Wert.O(("id", g.Key), ("name", g.First().Name), ("ram", v?.Speicher ?? 0), ("cpu", Auslastung.Rund(v?.Anteil ?? 0)), ("fenster", g.Count()), ("sperre", grund), ("rolle", Schutz.Rolle(g.Key))), Ram: v?.Speicher ?? 0);
            }).OrderByDescending(x => x.Ram).ToList();
            offen = (Guid.NewGuid().ToString(), [.. l.Select(x => x.Offen)]);
            var dahinter = last.Where(v => v.Value.Speicher > 150_000_000 && Schutz.Nie(v.Key) is null && !offen.Liste.Exists(o => o.Id == v.Key)).OrderByDescending(v => v.Value.Speicher).Take(6);
            return Wert.O(("stand", offen.Id), ("programme", Wert.Liste(l.Select(x => x.Wert))), ("dahinter", Wert.Liste(dahinter.Select(v => Wert.O(("name", Name(v.Value)), ("ram", v.Value.Speicher), ("cpu", Auslastung.Rund(v.Value.Anteil)))))));
        });
    }
    private static string Name(Verbrauch v) => Beschreibung(Win32.Datei(v.Pid)) ?? Path.GetFileNameWithoutExtension(v.Name);
    private static string? Beschreibung(string datei) { try { return datei.Length > 0 && FileVersionInfo.GetVersionInfo(datei).FileDescription?.Trim() is { Length: > 0 and < 60 } n ? n : null; } catch (Exception e) when (e is IOException or ArgumentException or UnauthorizedAccessException) { return null; } }

    /// <summary>Wie ein Klick auf das Kreuz. Ungesichertes fragt das Programm selbst ab, und dann bleibt es offen. Erzwungen wird nichts.</summary>
    private async Task<Wert> Schliesse(Wert a)
    {
        if (a["stand"].Text != offen.Id) throw LeoFehler.NichtDa("Die Liste ist nicht mehr aktuell. Bitte noch einmal ansehen.");
        HashSet<string> ids = [.. a["ids"].Elemente.Select(w => w.Text ?? "")];
        var l = offen.Liste.Where(o => ids.Contains(o.Id) && !o.Sperre).ToList();
        foreach (var f in l.SelectMany(o => o.Fenster)) Win32.PostMessage(f, Win32.WM_CLOSE, 0, 0);
        static bool da(Offen o) => o.Fenster.Exists(f => Win32.IsWindow(f) && Win32.IsWindowVisible(f));
        for (var i = 0; i < 60 && l.Exists(da); i++) await Task.Delay(100);
        return Wert.O(("zu", Wert.Liste(l.Where(o => !da(o)).Select(o => (Wert)o.Name))), ("offen", Wert.Liste(l.Where(da).Select(o => (Wert)o.Name))));
    }

    // ---- Aufräumen

    private static List<Restplatz> Plaetze()
    {
        string lokal = Orte.Lokal, wandernd = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        string[] speicher = ["Cache", "Code Cache", "GPUCache"];
        const string text = "Seiten laden beim nächsten Mal neu, Anmeldungen bleiben";
        // Chrome und seine Verwandten legen je Profil einen Ordner an.
        Restplatz chromium(string id, string name, string ordner, string programm) => new(id, name, text, [.. Profile(ordner).SelectMany(p => speicher.Select(s => Path.Combine(p, s)))], Belegt: programm);
        var firefox = Path.Combine(lokal, "Mozilla", "Firefox", "Profiles");
        List<Restplatz> l =
        [
            // Nach einer Woche rechnet auch Windows nicht mehr damit, dass jemand sie braucht. In „.net“ liegen Teile laufender Programme, auch meine.
            new("temp", "Temporäre Dateien", "älter als eine Woche", [Path.Combine(lokal, "Temp")], 7) { Ausser = [".net"] },
            new("absturz", "Absturzberichte", "Aufzeichnungen abgestürzter Programme", [Path.Combine(lokal, "CrashDumps")]),
            chromium("chrome", "Zwischenspeicher von Chrome", Path.Combine(lokal, "Google", "Chrome", "User Data"), "chrome"),
            chromium("edge", "Zwischenspeicher von Edge", Path.Combine(lokal, "Microsoft", "Edge", "User Data"), "msedge"),
            chromium("brave", "Zwischenspeicher von Brave", Path.Combine(lokal, "BraveSoftware", "Brave-Browser", "User Data"), "brave"),
            new("firefox", "Zwischenspeicher von Firefox", text, [.. Unterordner(firefox).Select(p => Path.Combine(p, "cache2"))], Belegt: "firefox"),
            new("discord", "Zwischenspeicher von Discord", "Bilder laden beim nächsten Mal neu", [.. speicher.Select(s => Path.Combine(wandernd, "discord", s))], Belegt: "discord")
        ];
        if (Orte.Bekannt("Downloads") is { } d)
            l.AddRange(((string[])["*.exe", "*.msi"]).Select((m, i) => new Restplatz(i == 0 ? "setup" : "msi", i == 0 ? "Alte Installationsdateien" : "Alte Installationspakete", "in Downloads, älter als 30 Tage", [d], 30, Muster: m) { Korb = true }));
        return l;
    }
    private static IEnumerable<string> Profile(string ordner) => Unterordner(ordner).Where(p => Path.GetFileName(p) is "Default" || Path.GetFileName(p).StartsWith("Profile ", StringComparison.Ordinal));
    private static string[] Unterordner(string o) { try { return Directory.Exists(o) ? Directory.GetDirectories(o) : []; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; } }

    private Wert Zaehle()
    {
        var jetzt = DateTime.UtcNow;
        HashSet<string> laufen = [.. (Win32.Vorgaenge() ?? []).Select(v => Kennung(v.Name))];
        var l = Plaetze().Select(p => (P: p, Z: Reste.Zaehle(p, jetzt))).Where(x => x.Z.Zahl > 0).ToList();
        reste = (Guid.NewGuid().ToString(), jetzt, [.. l.Select(x => x.P)]);
        var zeilen = l.OrderByDescending(x => x.Z.Groesse).Select(x => Wert.O(("id", x.P.Id), ("name", x.P.Name), ("text", x.P.Text), ("groesse", x.Z.Groesse), ("zahl", x.Z.Zahl), ("wie", x.P.Korb ? "korb" : "loeschen"), ("sperre", x.P.Belegt is { } b && laufen.Contains(b) ? "erst schließen, es läuft gerade" : default(Wert)))).ToList();
        if (Win32.Korb() is { Zahl: > 0 } k) zeilen.Add(Wert.O(("id", "papierkorb"), ("name", "Papierkorb"), ("text", "danach ist nichts mehr zurückzuholen"), ("groesse", k.Groesse), ("zahl", k.Zahl), ("wie", "leeren")));
        return Wert.O(("stand", reste.Id), ("reste", Wert.Liste(zeilen)));
    }
    private Wert Raeume(Wert a)
    {
        if (a["stand"].Text != reste.Id) throw LeoFehler.NichtDa("Die Liste ist nicht mehr aktuell. Bitte noch einmal ansehen.");
        HashSet<string> ids = [.. a["ids"].Elemente.Select(w => w.Text ?? "")], laufen = [.. (Win32.Vorgaenge() ?? []).Select(v => Kennung(v.Name))];
        long frei = 0; int weg = 0, geblieben = 0, abgelegt = 0;
        // Zuerst leeren: Was gleich hineinkommt, soll darin liegen bleiben.
        if (ids.Contains("papierkorb") && Win32.Korb() is { Zahl: > 0 } k) { if (Win32.LeereKorb()) { frei += k.Groesse; weg += (int)k.Zahl; korb.Clear(); } else geblieben += (int)k.Zahl; }
        if (reste.Liste.Exists(p => p.Korb && ids.Contains(p.Id))) korb.Clear();
        foreach (var p in reste.Liste.Where(p => ids.Contains(p.Id)))
        {
            if (p.Belegt is { } b && laufen.Contains(b)) { geblieben += Reste.Zaehle(p, reste.Zeit).Zahl; continue; }
            if (!p.Korb) { var r = Reste.Leere(p, reste.Zeit); frei += r.Frei; weg += r.Weg; geblieben += r.Geblieben; continue; }
            foreach (var f in Reste.Dateien(p, reste.Zeit).Select(f => f.FullName).ToList())
                try { korb.Add((Dateidienst.InDenPapierkorb(f), f)); abgelegt++; } catch (Exception e) when (e is LeoFehler or IOException or UnauthorizedAccessException) { geblieben++; }
        }
        return Wert.O(("frei", frei), ("weg", weg), ("korb", abgelegt), ("geblieben", geblieben));
    }
    private Wert Hole()
    {
        if (korb.Count == 0) throw LeoFehler.NichtDa("Es liegt nichts mehr bereit, was ich zurückholen könnte.");
        var n = 0;
        foreach (var (ort, alt) in korb) try { if (Papierkorb.Hole(ort, alt)) n++; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        var rest = korb.Count - n;
        korb.Clear();
        return Wert.O(("zurueck", n), ("geblieben", rest));
    }

    // ---- Autostart

    private static bool Darf(Start s) => s.Wurzel == Registry.CurrentUser;
    /// <summary>Dieselben Einträge wie im Task-Manager, ohne die Apps aus dem Store; die stehen nur in den Einstellungen.</summary>
    private static List<Start> Autostarts()
    {
        List<Start> l = [];
        foreach (var (kurz, wurzel, pfad, vermerk) in ((string, RegistryKey, string, string)[])[("ich", Registry.CurrentUser, laeuft, "Run"), ("alle", Registry.LocalMachine, laeuft, "Run"), ("alle32", Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run", "Run32")])
        {
            using var k = wurzel.OpenSubKey(pfad);
            using var d = wurzel.OpenSubKey(ordnerstart + vermerk);
            foreach (var n in k?.GetValueNames() ?? [])
                if (n.Length > 0 && k!.GetValue(n) is string { Length: > 0 } befehl)
                    l.Add(new($"{kurz}:{n}", n == "Leo" ? "L.E.O." : Beschreibung(Environment.ExpandEnvironmentVariables(Autostart.Datei(befehl))) ?? n, Autostart.An(d?.GetValue(n) as byte[]), wurzel, vermerk, n));
        }
        foreach (var (kurz, wurzel, ordner) in ((string, RegistryKey, Environment.SpecialFolder)[])[("ordner", Registry.CurrentUser, Environment.SpecialFolder.Startup), ("ordneralle", Registry.LocalMachine, Environment.SpecialFolder.CommonStartup)])
        {
            using var d = wurzel.OpenSubKey(ordnerstart + "StartupFolder");
            foreach (var f in Directory.Exists(Environment.GetFolderPath(ordner)) ? Directory.GetFiles(Environment.GetFolderPath(ordner)) : [])
                if (Path.GetFileName(f) is var n && !n.Equals("desktop.ini", StringComparison.OrdinalIgnoreCase)) l.Add(new($"{kurz}:{n}", Path.GetFileNameWithoutExtension(n), Autostart.An(d?.GetValue(n) as byte[]), wurzel, "StartupFolder", n));
        }
        return [.. l.OrderByDescending(s => s.An).ThenBy(s => s.Name, StringComparer.CurrentCultureIgnoreCase)];
    }
}

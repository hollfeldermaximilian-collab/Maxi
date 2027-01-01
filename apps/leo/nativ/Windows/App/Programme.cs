using System.Diagnostics;

namespace Leo;

/// <summary>Ein Fenster eines anderen Programms.</summary>
/// <param name="Datei">Pfad der Programmdatei</param>
internal sealed record Fremdfenster(IntPtr F, int Pid, string Datei, string Titel)
{
    /// <summary>Name der Datei ohne Endung, klein. Danach richten sich die Sperren.</summary>
    public string Kennung => Path.GetFileNameWithoutExtension(Datei).ToLowerInvariant();
    /// <summary>Wie das Programm heißt: laut Datei, bei Apps aus dem Store laut Fenster.</summary>
    public string Name
    {
        get
        {
            string? n = null;
            try { n = FileVersionInfo.GetVersionInfo(Datei).FileDescription?.Trim(); } catch (Exception e) when (e is IOException or ArgumentException or UnauthorizedAccessException) { }
            if (!string.IsNullOrEmpty(n) && !n.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && !n.StartsWith("Application Frame", StringComparison.Ordinal)) return n;
            var teil = Titel.Split([" - ", " – ", " — "], StringSplitOptions.RemoveEmptyEntries).LastOrDefault()?.Trim();
            return !string.IsNullOrEmpty(teil) ? teil : Path.GetFileNameWithoutExtension(Datei);
        }
    }
    public Rectangle Rahmen => Win32.Rahmen(F)?.Rechteck ?? default;
}

/// <summary>Weiß, welche Fenster offen sind und welches vorn liegt oder zuletzt vorn lag, Leo selbst nicht mitgezählt.</summary>
internal static class Fremdes
{
    private static IntPtr letztes;
    private static Win32.EreignisRuf? ruf;
    /// <summary>Auf dem Hauptfaden zu rufen, denn dort kommen die Meldungen an.</summary>
    public static void Beginne()
    {
        letztes = Win32.GetForegroundWindow();
        ruf = static (_, _, f, _, _, _, _) => { if (Echt(f)) letztes = f; };
        Win32.SetWinEventHook(3, 3, 0, ruf, 0, 0, 2);
    }

    /// <summary>Kein Teil des Schreibtischs, kein Schatten, nicht Leo.</summary>
    private static bool Echt(IntPtr f) => f != 0 && Win32.IsWindowVisible(f) && !Win32.Verhuellt(f) && !Meins(f) && !Grund(Win32.Klasse(f));
    public static bool Meins(IntPtr f) { _ = Win32.GetWindowThreadProcessId(f, out var pid); return pid == Environment.ProcessId; }
    /// <summary>Schreibtisch, Taskleiste und was sonst zu Windows selbst gehört.</summary>
    public static bool Grund(string klasse) => klasse is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd" or "XamlExplorerHostIslandWindow" or "ForegroundStaging" or "NotifyIconOverflowWindow" or "TopLevelWindowForOverflowXamlIsland" or "MultitaskingViewFrame";
    public static Fremdfenster Von(IntPtr f)
    {
        _ = Win32.GetWindowThreadProcessId(f, out var pid);
        var klasse = Win32.Klasse(f);
        // Apps aus dem Store stecken in einem Rahmen von Windows. Gemeint ist, was darin läuft.
        if (klasse == "ApplicationFrameWindow")
        {
            var innen = pid;
            Win32.EnumChildWindows(f, (k, p) => { _ = Win32.GetWindowThreadProcessId(k, out var q); if (q == pid) return 1; innen = q; return 0; }, 0);
            pid = innen;
        }
        return new(f, pid, Win32.Datei(pid), Grund(klasse) ? "" : Win32.Titel(f));
    }
    /// <summary>Alle Fenster, die auch Alt+Tab zeigt, das vorderste zuerst.</summary>
    public static List<Fremdfenster> Offene()
    {
        List<Fremdfenster> l = [];
        Win32.EnumWindows((f, _) =>
        {
            long wie = Win32.GetWindowLongPtr(f, -20);
            if (Echt(f) && (wie & 0x80) == 0 && ((wie & 0x40000) != 0 || Win32.GetWindow(f, Win32.GW_OWNER) == 0) && Win32.Titel(f).Length > 0) l.Add(Von(f));
            return 1;
        }, 0);
        return [.. l.Where(w => w.Pid != Environment.ProcessId)];
    }
    /// <summary>Das vordere Fenster; liegt Leo selbst vorn, das dahinter.</summary>
    public static Fremdfenster? Vorn()
    {
        var f = Win32.GetForegroundWindow();
        if (Echt(f)) return Von(f);
        return Win32.IsWindow(letztes) && Echt(letztes) && !Win32.IsIconic(letztes) ? Von(letztes) : Offene().FirstOrDefault(w => !Win32.IsIconic(w.F));
    }

    public static async Task<bool> NachVorn(IntPtr f)
    {
        if (Win32.IsIconic(f)) Win32.ShowWindowAsync(f, Win32.SW_RESTORE);
        for (var i = 0; i < 4; i++)
        {
            // Windows lässt nur nach vorn, wer die letzte Eingabe bekam. Eine Mausbewegung um null genügt dafür.
            Hand.Regung();
            Win32.SetForegroundWindow(f);
            await Task.Delay(70);
            var v = Win32.GetForegroundWindow();
            if (v == f || Win32.GetAncestor(v, Win32.GA_ROOTOWNER) == f) return true;
        }
        return false;
    }

    /// <summary>Legt ein Fenster in diesen Rahmen.</summary>
    /// <returns>Falsch, wenn es nur ungefähr dort liegt: Manche Programme haben eine Mindestgröße.</returns>
    public static async Task<bool> Setze(Fremdfenster w, Feld ziel)
    {
        var f = w.F;
        var alt = new Win32.Lage { Laenge = 44 };
        Win32.GetWindowPlacement(f, ref alt);
        if (alt.Zeige != 1) { Win32.ShowWindowAsync(f, Win32.SW_RESTORE); await Task.Delay(220); }
        if (Win32.Rahmen(f) is not { } vor || !Win32.GetWindowRect(f, out var ganz)) throw LeoFehler.Fehler($"{w.Name} verrät nicht, wo sein Fenster liegt.");
        // Gesetzt wird mit dem unsichtbaren Rand, gemeint ist der sichtbare Rahmen.
        int l = vor.L - ganz.L, o = vor.O - ganz.O, r = ganz.R - vor.R, u = ganz.U - vor.U;
        Win32.SetWindowPos(f, 0, (int)ziel.X - l, (int)ziel.Y - o, (int)ziel.B + l + r, (int)ziel.H + o + u, Win32.SWP_NOZORDER | Win32.SWP_NOACTIVATE | Win32.SWP_ASYNC);
        await Task.Delay(180);
        var nun = Win32.Rahmen(f) is { } n ? new Feld(n.L, n.O, n.R - n.L, n.U - n.O) : default;
        if (nun == new Feld(vor.L, vor.O, vor.R - vor.L, vor.U - vor.O) && !nun.Ungefaehr(ziel)) throw LeoFehler.Fehler($"{w.Name} lässt sein Fenster nicht bewegen.");
        return nun.Ungefaehr(ziel);
    }

    /// <summary>Die Fenster des genannten Programms, ohne Namen das vordere. Mit Titel nur die, die dazu passen; passen mehrere gleich gut, alle.</summary>
    public static List<Fremdfenster> Gemeint(string? name, string? titel = null)
    {
        if (titel is not null)
        {
            var alle = name is null ? Offene() : Gemeint(name);
            // Wer genau diesen Titel nennt, meint genau dieses Fenster.
            if (alle.Find(w => w.Titel == titel || Steuern.Kurz(w.Titel, 120) == titel) is { } genau) return [genau];
            List<Fremdfenster> da = [.. Fensterwahl.Finde(titel, [.. alle.Select(w => w.Titel)]).Select(i => alle[i])];
            return da.Count > 0 ? da : throw LeoFehler.NichtDa($"Ein Fenster mit „{titel}“ ist gerade nicht offen.");
        }
        if (name is null) return Vorn() is { } v ? [v] : throw LeoFehler.NichtDa("Es ist gerade kein anderes Programm offen.");
        if (Browser(name)) name = Win32.Zustaendig("https") ?? name;
        var l = Offene();
        var i = Namenssuche.Beste(name, [.. l.Select(w => new[] { w.Name, w.Kennung }.Where(n => n.Length > 0).ToArray())]);
        if (i < 0) throw LeoFehler.NichtDa($"„{name}“ ist gerade nicht offen.");
        return [.. l.Where(w => w.Datei == l[i].Datei && w.Name == l[i].Name)];
    }
    public static bool Browser(string name) => name.ToLowerInvariant() is "browser" or "der browser" or "internet";
}

/// <summary>Öffnet, zeigt, schließt und ordnet Programme.</summary>
internal sealed class Programmdienst
{
    /// <summary>Wo ein Fenster vor dem letzten Verschieben war.</summary>
    private readonly Dictionary<IntPtr, Win32.Lage> vorher = [];

    public Programmdienst(Huelle h)
    {
        h.Biete("programm.offen", _ =>
        {
            var v = Fremdes.Vorn();
            return Wert.Liste(Fremdes.Offene().GroupBy(w => w.Name).Select(g => Wert.O(("name", g.Key), ("vorn", v is not null && g.Any(w => w.Pid == v.Pid)))));
        });
        h.Biete("programm.oeffnen", async a =>
        {
            var name = a.Pflicht("name", "welches Programm");
            var p = await Finde(name);
            HashSet<IntPtr> da = [.. Fremdes.Offene().Select(w => w.F)];
            var vorn = Win32.GetForegroundWindow();
            Starte("explorer.exe", @"shell:AppsFolder\" + p.Kennung);
            // Offen ist es, wenn ein Fenster davon zu sehen ist.
            for (var i = 0; i < 60; i++)
            {
                await Task.Delay(100);
                var jetzt = Win32.GetForegroundWindow();
                if (Fremdes.Offene().Any(w => !da.Contains(w.F)) || jetzt != vorn && Fremdes.Vorn() is { } v && v.F == jetzt) return Wert.O(("name", p.Namen[0]));
            }
            if (Fremdes.Vorn() is { } f && Namenssuche.Beste(p.Namen[0], [[f.Name, f.Kennung]]) == 0) return Wert.O(("name", p.Namen[0]));
            throw LeoFehler.Fehler($"{p.Namen[0]} ist gestartet, zeigt aber noch kein Fenster.");
        });
        h.Biete("programm.vorn", async a =>
        {
            if (a["titel"].Wort is null) a.Pflicht("name", "welches Programm");
            var l = Fremdes.Gemeint(a["name"].Wort, a["titel"].Wort);
            if (a["titel"].Wort is not null && l.Count > 1) return Wert.O(("auswahl", Wert.Liste(l.Take(6).Select(w => Wert.O(("programm", w.Name), ("titel", Steuern.Kurz(w.Titel, 120)))))));
            var w = l[0];
            return await Fremdes.NachVorn(w.F) ? Wert.O(("name", w.Name), ("titel", Steuern.Kurz(w.Titel, 120))) : throw LeoFehler.Fehler($"{w.Name} kam nicht nach vorn.");
        });
        h.Biete("programm.schliessen", async a =>
        {
            var l = Fremdes.Gemeint(a["name"].Wort);
            var name = l[0].Name;
            // Wie ein Klick auf das Kreuz: Ungesichertes fragt das Programm selbst ab. Erzwungen wird nichts.
            foreach (var w in l) if (!Win32.PostMessage(w.F, Win32.WM_CLOSE, 0, 0)) throw LeoFehler.Fehler(Win32.Erhoeht(w.Pid) ? $"{name} läuft mit Administratorrechten, das schließen Sie bitte selbst." : $"{name} lässt sich gerade nicht schließen.");
            bool offen() => l.Exists(w => Win32.IsWindow(w.F) && Win32.IsWindowVisible(w.F));
            for (var i = 0; i < 40 && offen(); i++) await Task.Delay(100);
            return Wert.O(("name", name), ("zu", !offen()));
        });
        h.Biete("programm.fenster", Ordne);
    }

    // ---- Installierte Programme

    /// <param name="Ziel">die Programmdatei hinter der Verknüpfung, nur auf Wunsch gelesen</param>
    internal sealed record Eintrag(string[] Namen, string Kennung, string? Ziel = null);
    private (DateTime Zeit, List<Eintrag> Liste)? bekannt;

    /// <summary>Alles, was das Startmenü kennt, auch Apps aus dem Store.</summary>
    internal static Task<List<Eintrag>> Lies(bool ziele = false) => Nebenbei.Tu(() =>
    {
        List<Eintrag> l = [];
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application") ?? throw LeoFehler.NichtDa("Das Startmenü ist gerade nicht lesbar."))!;
        foreach (var i in shell.NameSpace("shell:AppsFolder").Items())
        {
            string name = i.Name, kennung = i.Path;
            // Links ins Netz, Hilfen und Deinstallationen sind keine Programme.
            if (name.Length == 0 || kennung.Contains("://") || Namenssuche.Woerter(name).Any(w => w is "deinstallieren" or "uninstall" or "uninstaller" or "readme" or "hilfe" or "website")) continue;
            var datei = kennung.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? Path.GetFileNameWithoutExtension(kennung) : null;
            l.Add(new(datei is null || datei.Equals(name, StringComparison.OrdinalIgnoreCase) ? [name] : [name, datei], kennung, ziele ? i.ExtendedProperty("System.Link.TargetParsingPath") as string : null));
        }
        return l;
    });
    private async Task<Eintrag> Finde(string name)
    {
        if (bekannt is not { } b || (DateTime.UtcNow - b.Zeit).TotalMinutes > 5) { b = (DateTime.UtcNow, await Lies()); bekannt = b; }
        if (Fremdes.Browser(name)) name = Win32.Zustaendig("https") ?? name;
        var i = Namenssuche.Beste(name, [.. b.Liste.Select(e => e.Namen)]);
        return i >= 0 ? b.Liste[i] : throw LeoFehler.NichtDa($"„{name}“ finde ich auf diesem PC nicht.");
    }
    public static void Starte(string programm, params string[] mit) { var p = new ProcessStartInfo(programm) { UseShellExecute = false }; foreach (var m in mit) p.ArgumentList.Add(m); Process.Start(p)?.Dispose(); }

    // ---- Fenster anordnen

    private async Task<Wert> Ordne(Wert a)
    {
        var w = Fremdes.Gemeint(a["name"].Wort)[0];
        var (name, wohin, f) = (w.Name, a.Pflicht("platz", "wohin das Fenster soll"), w.F);
        if (Win32.Erhoeht(w.Pid)) throw LeoFehler.NichtErlaubt($"{name} läuft mit Administratorrechten. Sein Fenster darf ich nicht bewegen.");
        if (Win32.IsHungAppWindow(f)) throw LeoFehler.Fehler($"{name} reagiert gerade nicht.");
        Wert fertig(string platz, bool genau) => Wert.O(("name", name), ("platz", platz), ("genau", genau));
        async Task<bool> bis(Func<bool> ist) { for (var i = 0; i < 15; i++) { if (ist()) return true; await Task.Delay(60); } return ist(); }

        var alt = new Win32.Lage { Laenge = 44 };
        Win32.GetWindowPlacement(f, ref alt);
        if (wohin == "zu")
        {
            // Wie ein Klick auf das Kreuz. Fragt das Programm noch nach dem Sichern, bleibt es stehen.
            if (!Win32.PostMessage(f, Win32.WM_CLOSE, 0, 0)) throw LeoFehler.Fehler($"{name} lässt dieses Fenster nicht schließen.");
            bool weg() => !Win32.IsWindow(f) || !Win32.IsWindowVisible(f);
            return fertig("zu", await bis(weg) || await bis(weg));
        }
        if (wohin == "ablegen")
        {
            Win32.ShowWindowAsync(f, Win32.SW_MINIMIZE);
            if (!await bis(() => Win32.IsIconic(f))) throw LeoFehler.Fehler($"{name} lässt sein Fenster nicht ablegen.");
            vorher[f] = alt;
            return fertig("ablegen", true);
        }
        if (wohin == "zurueck")
        {
            if (!vorher.Remove(f, out var v)) throw LeoFehler.NichtDa("Dieses Fenster habe ich noch nicht bewegt.");
            v.Wie = 4;                                                         // nicht auf das Programm warten
            Win32.SetWindowPlacement(f, v);
            vorher[f] = alt;
            await Task.Delay(150);
            return fertig("zurueck", true);
        }
        // Echtes Vollbild kennt unter Windows jedes Programm nur selbst. Groß heißt hier: so groß, wie ein Fenster wird.
        var platz = wohin == "vollbild" ? "gross" : Fensterplatz.Gesagt(wohin) ?? throw LeoFehler.Fehler("Diesen Platz kenne ich nicht.");
        if (platz == "gross")
        {
            Win32.ShowWindowAsync(f, Win32.SW_MAXIMIZE);
            if (!await bis(() => (Win32.GetWindowLongPtr(f, -16) & 0x01000000) != 0)) throw LeoFehler.Fehler($"{name} lässt sein Fenster nicht vergrößern.");
            vorher[f] = alt;
            return fertig("gross", true);
        }
        var frei = Screen.FromHandle(f).WorkingArea;
        var genau = await Fremdes.Setze(w, Fensterplatz.Rahmen(platz, new(frei.X, frei.Y, frei.Width, frei.Height)));
        vorher[f] = alt;
        return fertig(platz, genau);
    }
}

/// <summary>Arbeit neben der Oberfläche, auf einem Faden, wie ihn die Shell von Windows braucht.</summary>
internal static class Nebenbei
{
    public static Task<T> Tu<T>(Func<T> f)
    {
        var t = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        var faden = new Thread(() => { try { t.SetResult(f()); } catch (Exception e) { t.SetException(e); } }) { IsBackground = true, Name = "Leo nebenbei" };
        faden.SetApartmentState(ApartmentState.STA);
        faden.Start();
        return t.Task;
    }
}

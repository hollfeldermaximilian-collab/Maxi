namespace Leo;

/// <summary>
/// Liest und legt Fenster ganzer Arbeitsplätze: <c>anordnung.lesen</c>, <c>anordnung.legen</c>. Titel und Inhalte nennt er nicht, gemerkt wird auf der Seite.
/// Bewegt werden nur Fenster, die schon offen sind. Geöffnet wird mit <c>programm.oeffnen</c>, geschlossen nie.
/// </summary>
internal static class Anordnungsdienst
{
    public static void Biete(Huelle h)
    {
        h.Biete("anordnung.lesen", async a =>
        {
            var s = Schirme();
            var start = a["start"].Ja == true ? await Startnamen() : [];
            return Wert.O(("schirme", s.Count), ("fenster", Wert.Liste(Offen(false).Select(w => Beschreibe(w.F, w.Nr, s, start)))));
        });
        h.Biete("anordnung.legen", Lege);
    }

    /// <summary>Von links nach rechts, so bleibt die Nummer dieselbe, auch wenn Windows die Bildschirme anders zählt.</summary>
    private static List<Screen> Schirme() => [.. Screen.AllScreens.OrderBy(s => s.Bounds.X).ThenBy(s => s.Bounds.Y)];
    private static Feld Frei(Screen s) => new(s.WorkingArea.X, s.WorkingArea.Y, s.WorkingArea.Width, s.WorkingArea.Height);
    /// <summary>Jedes Fenster mit seiner Nummer innerhalb des Programms, das vorderste zuerst.</summary>
    private static List<(Fremdfenster F, int Nr)> Offen(bool auchKleine)
    {
        Dictionary<string, int> zahl = [];
        List<(Fremdfenster, int)> l = [];
        foreach (var w in Fremdes.Offene())
        {
            if (w.Kennung.Length == 0 || !auchKleine && Win32.IsIconic(w.F)) continue;
            var n = zahl.GetValueOrDefault(Schluessel(w));
            zahl[Schluessel(w)] = n + 1;
            l.Add((w, n));
        }
        return l;
    }
    /// <summary>Apps aus dem Store teilen sich manchmal eine Programmdatei. Dann zählt der Name mit.</summary>
    private static string Schluessel(Fremdfenster w) => w.Kennung is "applicationframehost" or "wwahost" ? $"{w.Kennung}|{w.Name}" : w.Kennung;

    private static Wert Beschreibe(Fremdfenster w, int nr, List<Screen> schirme, Dictionary<string, string> start)
    {
        var l = new Win32.Lage { Laenge = 44 };
        Win32.GetWindowPlacement(w.F, ref l);
        var r = w.Rahmen;
        var f = new Feld(r.X, r.Y, r.Width, r.Height);
        var i = Anordnung.Schirm(f, [.. schirme.Select(s => new Feld(s.Bounds.X, s.Bounds.Y, s.Bounds.Width, s.Bounds.Height))]);
        var wie = l.Zeige == 2 ? "klein" : l.Zeige == 3 || r.Contains(schirme[i].Bounds) ? "gross" : "normal";
        var a = Anordnung.Anteil(f, Frei(schirme[i]));
        return Wert.O(("name", w.Name), ("programm", Schluessel(w)), ("start", start.GetValueOrDefault(w.Datei.ToLowerInvariant())), ("nr", nr), ("schirm", i), ("wie", wie), ("x", a.X), ("y", a.Y), ("b", a.B), ("h", a.H));
    }
    /// <summary>Programmdatei zu dem Namen, unter dem das Startmenü sie kennt. Ein Fenster heißt oft anders.</summary>
    private static async Task<Dictionary<string, string>> Startnamen()
    {
        try { return (await Programmdienst.Lies(true)).Where(e => !string.IsNullOrEmpty(e.Ziel)).GroupBy(e => e.Ziel!.ToLowerInvariant()).ToDictionary(g => g.Key, g => g.First().Namen[0]); }
        catch (Exception e) when (e is LeoFehler or System.Runtime.InteropServices.COMException) { return []; }
    }

    private static async Task<Wert> Lege(Wert a)
    {
        var soll = (a["fenster"].Elemente ?? []).Take(60).Select(Anordnung.Eintrag.Lies).ToList();
        if (soll.Count == 0) throw LeoFehler.Fehler("Es gibt nichts anzuordnen.");
        var schirme = Schirme();
        var offen = Offen(true);
        List<Wert> da = [], vorher = [];
        // Von hinten nach vorn, damit das vorderste am Ende wieder vorn liegt.
        foreach (var s in Enumerable.Reverse(soll))
        {
            var (w, nr) = offen.FirstOrDefault(o => Schluessel(o.F) == s.Programm && o.Nr == s.Nr);
            if (w is null) { da.Insert(0, Wert.O(("programm", s.Programm), ("nr", s.Nr), ("stand", "fehlt"))); continue; }
            string stand, grund = "";
            try
            {
                if (Win32.Erhoeht(w.Pid)) throw LeoFehler.NichtErlaubt($"{w.Name} läuft mit Administratorrechten.");
                if (Win32.IsHungAppWindow(w.F)) throw LeoFehler.Fehler($"{w.Name} reagiert gerade nicht.");
                vorher.Insert(0, Beschreibe(w, nr, schirme, []));
                stand = await Setze(w, s, Frei(schirme[Anordnung.Gibt(s.Schirm, schirme.Count)])) ? "da" : "ungefaehr";
            }
            catch (LeoFehler e) { (stand, grund) = ("nein", e.Message); }
            da.Insert(0, Wert.O(("programm", s.Programm), ("nr", s.Nr), ("name", w.Name), ("stand", stand), ("grund", grund.Length > 0 ? grund : null)));
        }
        return Wert.O(("schirme", schirme.Count), ("fenster", Wert.Liste(da)), ("vorher", Wert.Liste(vorher)));
    }
    private static async Task<bool> Setze(Fremdfenster w, Anordnung.Eintrag s, Feld frei)
    {
        async Task<bool> bis(Func<bool> ist) { for (var i = 0; i < 15; i++) { if (ist()) return true; await Task.Delay(60); } return ist(); }
        bool ganz() => (Win32.GetWindowLongPtr(w.F, -16) & 0x01000000) != 0;
        if (s.Wie == "klein") { Win32.ShowWindowAsync(w.F, Win32.SW_MINIMIZE); return await bis(() => Win32.IsIconic(w.F)); }
        if (s.Wie == "normal")
        {
            var ziel = Anordnung.Rahmen(s.Anteil, frei);
            // Auf einem Bildschirm mit anderer Vergrößerung ändert das Fenster beim Ankommen noch einmal seine Größe.
            return await Fremdes.Setze(w, ziel) || await Fremdes.Setze(w, ziel);
        }
        // Groß wird ein Fenster immer dort, wo es liegt: Also erst hinüber, dann groß.
        var r = w.Rahmen;
        var hier = !Win32.IsIconic(w.F) && frei.X <= r.X + r.Width / 2d && r.X + r.Width / 2d < frei.Rechts && frei.Y <= r.Y + r.Height / 2d && r.Y + r.Height / 2d < frei.Unten;
        if (hier && ganz()) return true;
        if (!hier) await Fremdes.Setze(w, Fensterplatz.Rahmen("mitte", frei));
        Win32.ShowWindowAsync(w.F, Win32.SW_MAXIMIZE);
        return await bis(ganz);
    }
}

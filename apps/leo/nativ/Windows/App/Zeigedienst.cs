using System.Runtime.InteropServices;

namespace Leo;

/// <summary>
/// Zeigt, statt zu tun: ein Ring um das Element, das der Nutzer sucht, dazu Pfeil und kurze Notiz, durchsichtig über allen Programmen. Er klickt hier nie und braucht nur die Erlaubnis zu sehen.
/// Jede Zeichnung geht weg über ihr X, auf Zuruf, und von selbst, sobald darunter etwas anderes liegt.
/// </summary>
internal sealed class Zeigedienst : IDisposable
{
    private sealed class Gezeigt
    {
        public required string Id;
        public required IntPtr Fenster;
        public required string Titel, Notiz;
        public required Color Farbe;
        public required double Mass;
        public required Feld Schirm;
        public required Rectangle Lage;
        public string? Art;
        public Abtaster.Stueck? Stueck;
        public Feld Ziel;
        public Zeigen.Zeichnung Bild = null!;
        public readonly Blatt Blatt = new();
        public Blatt? Kreuz;
        public byte[]? Fleck;
        public DateTime Seit = DateTime.UtcNow;
        public DateTime? Geht;
        public Rectangle Fleckort { get { var r = Rectangle.Round(new RectangleF((float)Bild.Ring.X, (float)Bild.Ring.Y, (float)Bild.Ring.B, (float)Bild.Ring.H)); return r with { Width = Math.Max(8, r.Width), Height = Math.Max(8, r.Height) }; } }
    }

    private readonly Huelle huelle;
    private readonly Bildschirm bildschirm;
    private readonly Auge auge;
    private readonly List<Gezeigt> alle = [];
    private readonly System.Windows.Forms.Timer uhr = new() { Interval = 50 };
    private Klickohr? ohr;
    private DateTime geprueft;
    private bool prueft;
    private int zahl;

    public Zeigedienst(Huelle h, Bildschirm b)
    {
        (huelle, bildschirm, auge) = (h, b, new(b));
        h.Biete("zeigen.sehen", Sehen);
        h.Biete("zeigen.male", Male);
        h.Biete("zeigen.weg", a => { var id = a["id"].Wort; foreach (var g in alle.Where(g => id is null || g.Id == id)) Nimm(g); return Wert.O(("offen", alle.Count(g => g.Geht is null))); });
        uhr.Tick += (_, _) => Schlag();
    }

    private async Task<Wert> Sehen(Wert a)
    {
        bildschirm.Erbitte();
        var p = await Steuerdienst.NachVorn();
        var s = Bildschirm.Schirm(p.F);
        using var rahmen = new Leuchtrahmen(s, null);
        return await auge.Sieh(p, s, Wert.O(("programm", p.Name)), a["bild"].Ja ?? true, Auge.Kante(a), a["ganz"].Ja == true, static () => { });
    }

    private async Task<Wert> Male(Wert a)
    {
        if (auge.Blick is not { } b) throw LeoFehler.Fehler("Ich muss erst hinsehen.");
        if (Fremdes.Vorn() is not { } p || p.F != auge.Fenster) throw LeoFehler.NichtDa("Inzwischen liegt etwas anderes vorn.");
        Abtaster.Stueck? stueck = null;
        Feld ziel;
        if (a["nr"].Zahl is > 0 and var nr)
        {
            stueck = auge.Fund.Teile.FirstOrDefault(t => t.Teil.Nr == (int)nr) ?? throw LeoFehler.NichtDa("Dieses Element gibt es nicht mehr.");
            ziel = await Task.Run(() => Abtaster.Rahmen(stueck));
            if (ziel is not { B: >= 2, H: >= 2 }) throw LeoFehler.NichtDa($"„{stueck.Teil.Name}“ ist nicht mehr zu sehen.");
        }
        else
        {
            if (a["x"].Zahl is not { } x || a["y"].Zahl is not { } y || b.Punkt(x, y) is not { } o) throw LeoFehler.Fehler("Diese Stelle liegt nicht auf dem Bildschirm.");
            double w = Math.Clamp(a["b"].Zahl ?? 0, 0, b.Breite) * b.Schirm.B / Math.Max(1, b.Breite), h = Math.Clamp(a["h"].Zahl ?? 0, 0, b.Hoehe) * b.Schirm.H / Math.Max(1, b.Hoehe);
            ziel = new(o.X - w / 2, o.Y - h / 2, w, h);
        }
        if (a["dazu"].Ja != true || alle.Count > 3) foreach (var g in alle) Nimm(g);
        var c = Zeigen.Farbe(a["farbe"].Text) ?? (114, 208, 255);
        var neu = new Gezeigt
        {
            Id = "z" + ++zahl, Fenster = p.F, Titel = p.Titel, Lage = p.Rahmen, Schirm = auge.Schirm, Stueck = stueck, Ziel = ziel, Art = a["art"].Wort,
            Notiz = Steuern.Kurz(a["notiz"].Text ?? "", 110), Farbe = Color.FromArgb(c.Item1, c.Item2, c.Item3), Mass = Blatt.Mass(new((int)ziel.MitteX, (int)ziel.MitteY))
        };
        Zeichne(neu);
        alle.Add(neu);
        // Ohne Klickohr zeigt er trotzdem, er merkt nur nicht, dass geklickt wurde.
        ohr ??= Klickohr.Baue(o => huelle.Hauptfaden(() => Geklickt(o)));
        uhr.Start();
        return Wert.O(("stand", "gezeigt"), ("id", neu.Id), ("merkt", ohr is not null));
    }
    private static void Zeichne(Gezeigt g)
    {
        var (b, h) = Zeichner.Miss(g.Notiz, g.Mass);
        g.Bild = Zeigen.Lege(g.Ziel, g.Schirm, b, h, g.Mass, g.Art);
        using var bild = Zeichner.Male(g.Bild, g.Notiz, g.Farbe, g.Mass);
        g.Blatt.Lege(bild, new((int)g.Bild.Flaeche.X, (int)g.Bild.Flaeche.Y), Hell(g));
        g.Fleck = null;
    }
    private static double Hell(Gezeigt g) => g.Geht is { } e ? 1 - (DateTime.UtcNow - e).TotalMilliseconds / 160 : Fenster.Ruhig ? 1 : Math.Min(1, (DateTime.UtcNow - g.Seit).TotalMilliseconds / 200);
    /// <summary>Verblasst und ist dann fort.</summary>
    private void Nimm(Gezeigt g, string? melde = null)
    {
        if (g.Geht is not null) return;
        g.Geht = DateTime.UtcNow;
        g.Kreuz?.Dispose();
        g.Kreuz = null;
        if (melde is not null) huelle.Melde("zeigen.weg", Wert.O(("id", g.Id), ("grund", melde)));
    }

    private void Schlag()
    {
        var jetzt = DateTime.UtcNow;
        var maus = Cursor.Position;
        foreach (var g in alle.ToArray())
        {
            var hell = Hell(g);
            if (g.Geht is not null && hell <= 0) { g.Blatt.Dispose(); alle.Remove(g); continue; }
            if (g.Geht is not null || (jetzt - g.Seit).TotalMilliseconds < 320) g.Blatt.Hell(hell);
            if (g.Geht is null) Kreuzen(g, Zeigen.Darauf(g.Bild, maus.X, maus.Y, g.Mass));
        }
        if (alle.Count == 0) { uhr.Stop(); ohr?.Dispose(); ohr = null; return; }
        if (!prueft && (jetzt - geprueft).TotalMilliseconds > 240) _ = Pruefe();
    }
    private void Kreuzen(Gezeigt g, bool da)
    {
        if (!da) { g.Kreuz?.Dispose(); g.Kreuz = null; return; }
        if (g.Kreuz is not null) return;
        g.Kreuz = new(true) { Cursor = Cursors.Hand };
        g.Kreuz.MouseDown += (_, _) => Nimm(g, "kreuz");
        using var b = Zeichner.Kreuz(g.Bild.Kreuz.B, g.Mass);
        g.Kreuz.Lege(b, new((int)g.Bild.Kreuz.X, (int)g.Bild.Kreuz.Y), 1);
    }

    /// <summary>Zeigt die Zeichnung noch auf das Richtige? Nachgesehen wird neben dem Hauptfaden, denn ein fremdes Programm antwortet manchmal langsam.</summary>
    private async Task Pruefe()
    {
        prueft = true;
        try
        {
            foreach (var g in alle.Where(g => g.Geht is null).ToArray())
            {
                var vorn = Win32.GetForegroundWindow();
                // Ein aufgeklapptes Menü gehört noch zum selben Programm.
                if (vorn != 0 && vorn != g.Fenster && !Fremdes.Meins(vorn) && Win32.GetAncestor(vorn, Win32.GA_ROOTOWNER) != g.Fenster && !Fremdes.Grund(Win32.Klasse(vorn)) || !Win32.IsWindowVisible(g.Fenster) || Win32.IsIconic(g.Fenster)) { Nimm(g, "fenster"); continue; }
                if (g.Stueck is { } s)
                {
                    var r = await Task.Run(() => Abtaster.Rahmen(s));
                    if (g.Geht is not null) continue;
                    switch (Zeigen.Danach(g.Ziel, r, g.Mass))
                    {
                        case Zeigen.Folge.Weg: Nimm(g, "fenster"); break;
                        case Zeigen.Folge.Nachziehen: g.Ziel = r; g.Kreuz?.Dispose(); g.Kreuz = null; Zeichne(g); break;
                    }
                    continue;
                }
                // Eine Stelle im Bild hat keinen Namen. Sie gilt, solange Fenster, Titel und der Fleck darunter dieselben sind.
                if (Win32.Titel(g.Fenster) != g.Titel || (Win32.Rahmen(g.Fenster)?.Rechteck ?? default) != g.Lage) { Nimm(g, "fenster"); continue; }
                if ((DateTime.UtcNow - g.Seit).TotalMilliseconds < 500 || Zeigen.Darauf(g.Bild, Cursor.Position.X, Cursor.Position.Y, 6 * g.Mass)) continue;
                var fleck = Win32.Graubild(g.Fleckort, 16, 16);
                if (g.Fleck is { } alt && Ruhemesser.Anders(alt, fleck)) Nimm(g, "fenster"); else g.Fleck ??= fleck;
            }
        }
        finally { prueft = false; geprueft = DateTime.UtcNow; }
    }
    private void Geklickt(Point p)
    {
        foreach (var g in alle.Where(g => g.Geht is null && Zeigen.Trifft(g.Bild, p.X, p.Y, g.Mass)).ToArray()) { Nimm(g); huelle.Melde("zeigen.klick", Wert.O(("id", g.Id))); }
    }
    /// <summary>Für den Selbsttest.</summary>
    internal (IntPtr F, Zeigen.Zeichnung Bild)? Zuletzt => alle.LastOrDefault(g => g.Geht is null) is { } g ? (g.Blatt.Handle, g.Bild) : null;

    public void Dispose()
    {
        uhr.Dispose();
        ohr?.Dispose();
        foreach (var g in alle) { g.Kreuz?.Dispose(); g.Blatt.Dispose(); }
        alle.Clear();
    }
}

/// <summary>Merkt, wo der Nutzer klickt, solange eine Zeichnung steht. Nur Ort und Augenblick, keine Tasten, und nichts davon wird behalten.</summary>
internal sealed class Klickohr : IDisposable
{
    private readonly Win32.HakenRuf ruf;
    private readonly Thread faden;
    private uint nummer;
    private bool geht;

    /// <returns>null, wenn Windows es nicht zulässt</returns>
    public static Klickohr? Baue(Action<Point> melde) { var k = new Klickohr(melde); if (k.geht) return k; k.Dispose(); return null; }
    private unsafe Klickohr(Action<Point> melde)
    {
        ruf = (nr, w, l) =>
        {
            if (nr == 0 && w == 0x201 && *(Win32.Maushaken*)l is var e && e.Marke != Waechter.Marke) melde(new(e.Ort.X, e.Ort.Y));
            return Win32.CallNextHookEx(0, nr, w, l);
        };
        using var bereit = new ManualResetEventSlim();
        faden = new(() =>
        {
            nummer = Waechter.GetCurrentThreadId();
            var m = Win32.SetWindowsHookEx(14, ruf, Waechter.GetModuleHandle(0), 0);
            geht = m != 0;
            bereit.Set();
            while (geht && Waechter.GetMessage(out _, 0, 0, 0) > 0) { }
            if (m != 0) Win32.UnhookWindowsHookEx(m);
        }) { IsBackground = true, Name = "Leo Klickohr" };
        faden.Start();
        bereit.Wait();
    }
    public void Dispose() => Waechter.PostThreadMessage(nummer, 0x12, 0, 0);
}

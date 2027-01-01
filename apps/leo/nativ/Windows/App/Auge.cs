namespace Leo;

/// <summary>
/// Sieht sich ein Fenster an: Elementliste, auf Wunsch mit Bild. Merkt sich, was zu welcher Nummer gehört. Bedienen und Zeigen haben je ein eigenes, damit sich ihre Nummern nicht vermischen.
/// </summary>
internal sealed class Auge(Bildschirm bildschirm)
{
    private readonly HashSet<int> geweckt = [];
    private (IntPtr F, string Titel, DateTime Um, Abtaster.Fund Fund)? vorrat;
    private Task voraus = Task.CompletedTask;
    public Abtaster.Fund Fund { get; private set; } = new();
    public Schirmbild? Blick { get; private set; }
    /// <summary>Der Bildschirm, auf dem das Fenster liegt. Der Blick kann nur ein Stück davon sein.</summary>
    public Feld Schirm { get; private set; }
    /// <summary>Das Fenster, das er zuletzt angesehen hat.</summary>
    public IntPtr Fenster { get; private set; }
    /// <summary>Zählt die Blicke. Eine Handlung nennt den, auf dem sie beruht, und gilt nur für diesen.</summary>
    public int Folge { get; private set; }

    public void Vergiss() { geweckt.Clear(); (Fund, Blick, Fenster, vorrat) = (new(), null, 0, null); }

    public static Feld Flaeche(Screen s) => new(s.Bounds.X, s.Bounds.Y, s.Bounds.Width, s.Bounds.Height);
    private async Task Wecke(Fremdfenster p)
    {
        if (geweckt.Add(p.Pid)) await Weckruf(p);
    }
    public static async Task Weckruf(Fremdfenster p)
    {
        await Task.Run(() => Abtaster.Wecke(p.F));
        if (Steuern.IstBrowser(p.Kennung)) await Task.Delay(450);
    }
    /// <summary>Während der Satz noch läuft: weckt das Fenster und liest seine Liste schon. Kein Bild, keine Handlung, und nach zwei Sekunden ist es vergessen.</summary>
    public Task Voraus(Fremdfenster p) => voraus.IsCompleted ? voraus = Lies(p) : voraus;
    private async Task Lies(Fremdfenster p)
    {
        if (Steuern.Gesperrt(p.Kennung, p.Name, p.Titel) is not null || vorrat is { } v && v.F == p.F && (DateTime.UtcNow - v.Um).TotalSeconds < 1) return;
        await Wecke(p);
        var f = await Task.Run(() => Abtaster.Lies(p.F, Flaeche(Bildschirm.Schirm(p.F))));
        vorrat = (p.F, f.Titel, DateTime.UtcNow, f);
    }

    /// <param name="w">womit die Antwort beginnt</param>
    /// <param name="kante">längste Seite des Bildes</param>
    /// <param name="wach">wirft, wenn inzwischen angehalten wurde</param>
    /// <param name="ganz">den ganzen Bildschirm statt nur des vorderen Fensters</param>
    public async Task<Wert> Sieh(Fremdfenster p, Screen s, Wert w, bool mitBild, int kante, bool ganz, Action wach)
    {
        // Was gesperrt ist, sieht er sich gar nicht erst an.
        if ((Steuern.Gesperrt(p.Kennung, p.Name, p.Titel) ?? await Bildschirm.Grund(p)) is { } satz) return w.Mit("gesperrt", satz);
        var flaeche = Flaeche(s);
        try { await voraus; } catch (LeoFehler) { }
        if (vorrat is { } v && v.F == p.F && v.Titel == Win32.Titel(p.F) && (DateTime.UtcNow - v.Um).TotalSeconds < 2) Fund = v.Fund;
        else { await Wecke(p); Fund = await Task.Run(() => Abtaster.Lies(p.F, flaeche)); }
        vorrat = null;
        (Fenster, Schirm) = (p.F, flaeche);
        w = w.Mit("blick", ++Folge);
        wach();
        if (Steuern.GesperrteSeite(Fund.Titel, Fund.Adresse) is { } seite) return w.Mit("gesperrt", seite);
        var bild = new Schirmbild(flaeche, flaeche.B, flaeche.H);
        if (mitBild)
        {
            // Nur das Stück, das er braucht: das vordere Fenster und was davor aufgeklappt ist. Alle Stellen werden danach auf dieses Stück umgerechnet.
            var stueck = ganz ? null : Ausschnitt.Waehle(flaeche, Als(p.Rahmen), Davor(p.F));
            var r = stueck is { } t ? new Rectangle((int)t.X, (int)t.Y, (int)t.B, (int)t.H) : s.Bounds;
            var geheim = await bildschirm.Geheimes(r, p.F, Fund);
            using var b = await bildschirm.Foto(s, kante, r, geheim);
            bild = new(Als(r), b.Width, b.Height);
            w = geheim.Dazu(w.Mit("bild", Bildschirm.Jpeg(b, kante < Bildschirm.Kante ? 62 : 74)));
            if (stueck is not null) w = w.Mit("ausschnitt", true);
        }
        wach();
        Blick = bild;
        if (Fund.Dialog is { } d) w = w.Mit("dialog", d.AlsWert);
        return w.Mit("titel", Steuern.Kurz(Fund.Titel, 160)).Mit("adresse", Fund.Adresse.Length == 0 ? default(Wert) : Steuern.Kurz(Fund.Adresse, 200)).Mit("breite", bild.Breite).Mit("hoehe", bild.Hoehe).Mit("elemente", Wert.Liste(Fund.Teile.Select(t => t.Teil.AlsWert(bild))));
    }
    private static Feld Als(Rectangle r) => new(r.X, r.Y, r.Width, r.Height);
    /// <summary>Was über diesem Fenster liegt, von unten nach oben: aufgeklappte Menüs, Abfragen, auch von anderen Programmen. Die Taskleiste und durchlässige Schichten zählen nicht.</summary>
    private static List<Feld> Davor(IntPtr f)
    {
        List<Feld> l = [];
        Win32.EnumWindows((w, _) =>
        {
            if (w == f) return 0;
            if (Win32.IsWindowVisible(w) && !Win32.Verhuellt(w) && !Win32.IsIconic(w) && !Fremdes.Meins(w) && !Fremdes.Grund(Win32.Klasse(w)) && (Win32.GetWindowLongPtr(w, -20) & 0x20) == 0 && Win32.Rahmen(w)?.Rechteck is { Width: > 12, Height: > 12 } r) l.Add(Als(r));
            return 1;
        }, 0);
        l.Reverse();
        return l;
    }
    public static int Kante(Wert a) => (int)Math.Clamp(a["kante"].Zahl ?? Bildschirm.Kante, 640, Bildschirm.Kante);

    /// <summary>Wartet nach einer Handlung, bis sich im Fenster nichts mehr bewegt.</summary>
    /// <param name="vorher">Graubild von vor der Handlung</param>
    public static async Task Ruhe(Rectangle r, byte[] vorher, Action wach)
    {
        var m = new Ruhemesser(vorher);
        var uhr = System.Diagnostics.Stopwatch.StartNew();
        do { await Task.Delay(Ruhemesser.Takt); wach(); } while (!m.Steht(Win32.Graubild(r), (int)uhr.ElapsedMilliseconds));
    }
    /// <summary>Der Teil des Fensters, auf den es ankommt. Der leuchtende Rahmen am Bildschirmrand atmet und zählt nicht.</summary>
    public static Rectangle Sicht(Fremdfenster p)
    {
        var s = Rectangle.Inflate(Bildschirm.Schirm(p.F).Bounds, -34, -34);
        var r = Rectangle.Intersect(p.Rahmen, s);
        return r is { Width: > 40, Height: > 40 } ? r : s;
    }
}

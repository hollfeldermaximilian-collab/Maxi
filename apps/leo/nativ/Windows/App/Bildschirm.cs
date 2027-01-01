using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;

namespace Leo;

/// <summary>Sieht auf Befehl auf den Bildschirm, nie von selbst. Währenddessen steht ein blauer Rahmen darum. Das Bild geht an die Seite und mit der Frage an den Verstand; gespeichert wird es nicht.</summary>
internal sealed class Bildschirm
{
    private readonly Freigaben freigaben;
    private readonly Func<Fenster?> fenster;
    public Bildschirm(Huelle h, Freigaben f, Func<Fenster?> eigenes)
    {
        (freigaben, fenster) = (f, eigenes);
        h.Biete("bildschirm.vorne", _ => Vorne());
        Blickschutz.Setze((Orte.Merker.Text("blick.gesperrt") ?? "").Split('\n', StringSplitOptions.RemoveEmptyEntries));
        Blickschutz.PrivatErlaubt = Orte.Merker.Ja("blick.privat");
        h.Biete("blickschutz.stand", _ => Sperren());
        h.Biete("blickschutz.setze", a =>
        {
            if (a["privat"].Ja is { } p) { Blickschutz.PrivatErlaubt = p; Orte.Merker.Setze("blick.privat", p); }
            if (a["programm"].Wort is not { } n) return Sperren();
            var neu = Blickschutz.Merke(n, a["an"].Ja ?? true);
            Orte.Merker.Setze("blick.gesperrt", string.Join('\n', Blickschutz.Eigene));
            // Heißt gerade nichts so, soll der Nutzer das wissen: Vielleicht hat er sich versprochen.
            return Sperren().Mit("neu", neu).Mit("laeuft", Fremdes.Offene().FirstOrDefault(w => Blickschutz.Trifft(n, w.Kennung, w.Name))?.Name ?? "");
        });
        h.Biete("bildschirm.sehen", async a =>
        {
            Erbitte();
            if (a["fenster"].Ja == true || a["programm"].Wort is not null || a["titel"].Wort is not null)
            {
                var l = Fremdes.Gemeint(a["programm"].Wort, a["titel"].Wort);
                // Mehrere passen gleich gut: Der Nutzer wählt, geraten wird nicht.
                return a["titel"].Wort is not null && l.Count > 1 ? Wert.O(("auswahl", Wert.Liste(l.Take(6).Select(w => Wert.O(("programm", w.Name), ("titel", Steuern.Kurz(w.Titel, 120))))))) : await EinFenster(l[0]);
            }
            var genannt = a["schirm"].Wort is { } wunsch ? Gewuenscht(wunsch) : null;
            var vorn = Fremdes.Vorn();
            var s = genannt ?? Schirm(vorn?.F);
            // Liegt dort etwas vorn, das er nicht ansehen soll, sieht er gar nicht erst hin.
            if (vorn is { } p && Schirm(p.F).Equals(s) && await Grund(p) is { } satz) return Wert.O(("programm", p.Name), ("gesperrt", satz));
            using var rahmen = new Leuchtrahmen(s, null);
            var geheim = await Geheimes(s.Bounds);
            using var b = await Foto(s, geheim: geheim);
            return geheim.Dazu((genannt is null ? Vorne() : Wert.Leer).Mit("bild", Jpeg(b)).Mit("verdeckt", Wert.Liste([.. abgedeckt.Select(n => (Wert)n)])));
        });
        f.Nimm("bildschirm");
    }
    private static Wert Sperren() => Wert.O(("eigene", Wert.Liste([.. Blickschutz.Eigene.Select(n => (Wert)n)])), ("privat", Blickschutz.PrivatErlaubt));
    /// <summary>Warum er sich dieses Fenster nicht ansieht, sonst null.</summary>
    public static async Task<string?> Grund(Fremdfenster w) =>
        Blickschutz.Grund(w.Kennung, w.Name, w.Titel, Arbeitsstand.Browser(w.Kennung) ? await Nebenbei.Tu(() => Abtaster.Name(w.F)) : "");

    // ---- Geheimes schwärzen

    /// <summary>Was auf dem nächsten Bild schwarz sein muss. Gemessen wird vor und nach dem Foto: Rollt der Inhalt gerade, werden beide Lagen schwarz.</summary>
    internal sealed class Geheim(List<(IntPtr F, List<Abtaster.Versteck> Was)> fenster, bool ganz)
    {
        public readonly List<(IntPtr F, List<Abtaster.Versteck> Was)> Fenster = fenster;
        public Dictionary<IntPtr, List<Feld>> Flecken { get; } = fenster.ToDictionary(f => f.F, f => Abtaster.Flecken(f.Was));
        public int Zahl { get; private set; }
        public void Miss() { foreach (var (f, was) in Fenster) Flecken[f].AddRange(Abtaster.Flecken(was)); Zahl = Fenster.Count(f => Flecken[f.F].Count > 0) == 0 ? 0 : Fenster.Sum(f => f.Was.Count); }
        /// <summary>Sagt der Seite, dass etwas schwarz ist, und ehrlich, wenn nicht alles nachgesehen werden konnte.</summary>
        public Wert Dazu(Wert w) { if (Zahl > 0) w = w.Mit("geschwaerzt", Zahl); return ganz ? w : w.Mit("geprueft", false); }
    }
    private static Rectangle Rand(Feld f) => Rectangle.Inflate(Rectangle.Round(new((float)f.X, (float)f.Y, (float)f.B, (float)f.H)), 4, 3);
    private readonly Dictionary<int, DateTime> geweckt = [];
    /// <summary>Sucht Kennwortfelder, Schlüssel, Karten- und Kontonummern in allen Fenstern, die auf diesem Stück Bildschirm zu sehen sind.</summary>
    /// <param name="bekannt">dieses Fenster ist schon gelesen</param>
    internal async Task<Geheim> Geheimes(Rectangle r, IntPtr bekannt = 0, Abtaster.Fund? fund = null)
    {
        List<(IntPtr F, List<Abtaster.Versteck> Was)> l = fund is null ? [] : [(bekannt, [.. fund.Geheim])];
        var ganz = fund?.Ganz ?? true;
        List<Rectangle> davor = bekannt != 0 && Win32.Rahmen(bekannt)?.Rechteck is { } b ? [b] : [];
        List<Fremdfenster> sichtbar = [];
        foreach (var w in Fremdes.Offene().Where(w => w.F != bekannt && !Win32.IsIconic(w.F)))
        {
            var lage = w.Rahmen;
            using var frei = new Region(Rectangle.Intersect(lage, r));
            foreach (var d in davor) frei.Exclude(d);
            davor.Add(lage);
            using var m = new Matrix();
            if (!lage.IntersectsWith(r) || !frei.GetRegionScans(m).Any(x => x is { Width: >= 20, Height: >= 12 })) continue;
            // Gesperrtes wird ohnehin ganz abgedeckt und deshalb auch nicht gelesen.
            if (await Grund(w) is null) sichtbar.Add(w);
        }
        async Task<(IntPtr, Abtaster.Fund)> lies(Fremdfenster w)
        {
            if (!geweckt.TryGetValue(w.Pid, out var um) || (DateTime.UtcNow - um).TotalSeconds > 60) { geweckt[w.Pid] = DateTime.UtcNow; await Auge.Weckruf(w); }
            return (w.F, await Task.Run(() => Abtaster.Lies(w.F, new(r.X, r.Y, r.Width, r.Height), 1100)));
        }
        List<Task<(IntPtr F, Abtaster.Fund Fund)>> laufen = [.. sichtbar.Take(8).Select(lies)];
        // Ein hängendes Programm hält das Hinsehen nicht auf.
        if (laufen.Count > 0) await Task.WhenAny(Task.WhenAll(laufen), Task.Delay(1900));
        foreach (var t in laufen)
            if (t.IsCompletedSuccessfully) { l.Add((t.Result.F, [.. t.Result.Fund.Geheim])); ganz &= t.Result.Fund.Ganz; } else ganz = false;
        return await Task.Run(() => new Geheim(l, ganz && sichtbar.Count <= 8));
    }

    /// <summary>Nur dieses eine Fenster. Was davor liegt, kommt nicht mit aufs Bild.</summary>
    private async Task<Wert> EinFenster(Fremdfenster w)
    {
        if (await Grund(w) is { } satz) return Wert.O(("programm", w.Name), ("gesperrt", satz));
        if (Win32.IsIconic(w.F)) throw LeoFehler.NichtDa($"Das Fenster von {w.Name} liegt in der Taskleiste. Hol es hoch, dann sehe ich hin.");
        var r = w.Rahmen;
        if (Win32.IsHungAppWindow(w.F)) throw LeoFehler.Fehler($"{w.Name} reagiert gerade nicht.");
        if (r.Width < 8 || r.Height < 8 || !Win32.GetWindowRect(w.F, out var ganz)) throw LeoFehler.NichtDa($"Von {w.Name} ist gerade kein Fenster zu sehen.");
        using var rahmen = new Leuchtrahmen(r, null);
        await Auge.Weckruf(w);
        var geheim = await Task.Run(() => { var x = Abtaster.Lies(w.F, new(r.X, r.Y, r.Width, r.Height), 1400); return new Geheim([(w.F, [.. x.Geheim])], x.Ganz); });
        var malt = Nebenbei.Tu(() =>
        {
            var bild = new Bitmap(Math.Max(1, ganz.R - ganz.L), Math.Max(1, ganz.U - ganz.O), PixelFormat.Format32bppRgb);
            using var g = Graphics.FromImage(bild);
            var dc = g.GetHdc();
            // 2: auch, was die Grafikkarte zeichnet. Sonst bliebe jeder Browser schwarz.
            var ging = false;
            try { ging = Win32.PrintWindow(w.F, dc, 2); } finally { g.ReleaseHdc(dc); }
            if (ging) return bild;
            bild.Dispose();
            return null;
        });
        // Das fremde Programm malt selbst. Hängt es dabei, wartet er nicht mit.
        if (await Task.WhenAny(malt, Task.Delay(5000)) != malt) throw LeoFehler.Fehler($"{w.Name} reagiert gerade nicht.");
        using var b = await malt;
        if (b is null || Leer(b)) throw LeoFehler.Fehler($"{w.Name} gibt kein Bild von seinem Fenster her. Sagen Sie „Schau auf meinen Bildschirm“, dann sehe ich den ganzen.");
        // In der Zwischenzeit könnte daraus ein privates Fenster geworden sein.
        if (await Grund(Fremdes.Von(w.F)) is { } nun) return Wert.O(("programm", w.Name), ("gesperrt", nun));
        await Task.Run(geheim.Miss);
        using (var g = Graphics.FromImage(b)) foreach (var x in geheim.Flecken[w.F]) { var q = Rand(x); q.Offset(-ganz.L, -ganz.O); g.FillRectangle(Brushes.Black, q); }
        using var klein = Kleiner(b, new(r.X - ganz.L, r.Y - ganz.O, r.Width, r.Height), Kante);
        return geheim.Dazu(Wert.O(("programm", w.Name), ("titel", w.Titel), ("fenster", true), ("bild", Jpeg(klein))));
    }
    /// <summary>Überall dieselbe Farbe: Das Programm hat nichts hergegeben.</summary>
    private static bool Leer(Bitmap b)
    {
        var eins = b.GetPixel(b.Width / 2, b.Height / 2).ToArgb();
        for (var y = 0; y < 24; y++) for (var x = 0; x < 24; x++) if (b.GetPixel((2 * x + 1) * b.Width / 48, (2 * y + 1) * b.Height / 48).ToArgb() != eins) return false;
        return true;
    }
    private static Bitmap Kleiner(Bitmap b, Rectangle aus, int kante)
    {
        var m = Math.Min(1, (double)kante / Math.Max(aus.Width, aus.Height));
        var klein = new Bitmap(Math.Max(1, (int)Math.Round(aus.Width * m)), Math.Max(1, (int)Math.Round(aus.Height * m)), PixelFormat.Format24bppRgb);
        using var g = Graphics.FromImage(klein);
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.DrawImage(b, new Rectangle(Point.Empty, klein.Size), aus, GraphicsUnit.Pixel);
        return klein;
    }
    /// <summary>Der Bildschirm, den der Nutzer nennt: links, rechts, mitte, oben, unten, haupt, anderer oder eine Zahl von links.</summary>
    private static Screen Gewuenscht(string wunsch)
    {
        var l = Screen.AllScreens;
        var i = Schirmwahl.Finde(wunsch, [.. l.Select(s => (s.Bounds.X + s.Bounds.Width / 2.0, s.Bounds.Y + s.Bounds.Height / 2.0))], Math.Max(0, Array.FindIndex(l, s => s.Primary)), Math.Max(0, Array.IndexOf(l, Schirm(Fremdes.Vorn()?.F))));
        return i is { } n ? l[n] : throw LeoFehler.NichtDa(Schirmwahl.Fehlt(l.Length));
    }
    /// <summary>Was auf dem letzten Foto abgedeckt wurde.</summary>
    private IReadOnlyList<string> abgedeckt = [];
    public void Erbitte() => freigaben.Erbitte("bildschirm", "Darf ich Ihren Bildschirm sehen?", "Nur wenn Sie es sagen, sehe ich einmal hin. Solange leuchtet ein blauer Rahmen. Das Bild geht mit Ihrer Frage an den Dienst, der für mich denkt, und wird nicht gespeichert. Programme für Passwörter und Banking decke ich darauf ab.");

    private static Wert Vorne() { var v = Fremdes.Vorn(); return Wert.O(("programm", v?.Name ?? ""), ("titel", v?.Titel ?? "")); }
    /// <summary>Der Bildschirm, auf dem gearbeitet wird: der mit dem vorderen Fenster, sonst der mit dem Mauszeiger.</summary>
    public static Screen Schirm(IntPtr? f) => f is { } w && !Win32.IsIconic(w) ? Screen.FromHandle(w) : Screen.FromPoint(Cursor.Position);

    public const int Kante = 1568;
    private HashSet<IntPtr>? verborgen;
    private static IEnumerable<IntPtr> Eigene => Application.OpenForms.Cast<Form>().Where(f => f is { IsHandleCreated: true, Visible: true } and not Blatt).Select(f => f.Handle);
    private sealed class Danach(Action f) : IDisposable { public void Dispose() => f(); }
    /// <summary>Hält Leos eigene Fenster für einen ganzen Auftrag aus allen Fotos heraus. Dann muss er nicht vor jedem Bild darauf warten.</summary>
    public IDisposable Verbirg()
    {
        var l = verborgen = [.. Eigene];
        foreach (var f in l) Win32.SetWindowDisplayAffinity(f, 0x11);
        return new Danach(() => { if (verborgen == l) verborgen = null; foreach (var f in l) if (Win32.IsWindow(f)) Win32.SetWindowDisplayAffinity(f, 0); });
    }

    /// <summary>Ein Foto des Bildschirms, längste Seite höchstens 1568 Punkte. Leo selbst ist nie darauf; Programme für Passwörter und Geld sind abgedeckt.</summary>
    /// <param name="aus">nur dieses Stück davon, in Bildschirmpunkten</param>
    /// <param name="geheim">was darauf schwarz wird</param>
    public async Task<Bitmap> Foto(Screen s, int kante = Kante, Rectangle? aus = null, Geheim? geheim = null)
    {
        var fest = verborgen;
        IntPtr[] eigene = [.. Eigene.Where(f => fest?.Contains(f) != true)];
        foreach (var f in eigene) Win32.SetWindowDisplayAffinity(f, 0x11);
        try
        {
            // Erst mit dem nächsten Bild des Systems sind sie wirklich fort.
            if (eigene.Length > 0) { await Task.Delay(60); if (fest is not null && verborgen == fest) { fest.UnionWith(eigene); eigene = []; } }
            var r = aus ?? s.Bounds;
            using var ganz = new Bitmap(r.Width, r.Height, PixelFormat.Format32bppRgb);
            using (var g = Graphics.FromImage(ganz))
            {
                try { g.CopyFromScreen(r.Location, Point.Empty, r.Size); } catch (System.ComponentModel.Win32Exception) { throw LeoFehler.NichtDa("Der Bildschirm ist gerade gesperrt."); }
                if (geheim is not null) await Task.Run(geheim.Miss);
                var vorn = Win32.GetForegroundWindow();
                HashSet<IntPtr> fertig = [];
                void schwarz(IntPtr f, List<Rectangle> davor)
                {
                    if (!fertig.Add(f) || geheim?.Flecken.GetValueOrDefault(f) is not { Count: > 0 } l) return;
                    using var weg = new Region(Rectangle.Empty);
                    foreach (var x in l) weg.Union(Rand(x));
                    foreach (var d in davor) weg.Exclude(d);
                    weg.Translate(-r.X, -r.Y);
                    g.FillRegion(Brushes.Black, weg);
                }
                // Eine Abfrage steht nicht in der Liste der Fenster, liegt aber vorn.
                schwarz(vorn, []);
                var davor = new List<Rectangle>();
                List<string> namen = [];
                foreach (var w in Fremdes.Offene().Where(w => !Win32.IsIconic(w.F)))
                {
                    var lage = w.Rahmen;
                    if (lage.IntersectsWith(r) && await Grund(w) is not null)
                    {
                        if (!namen.Contains(w.Name)) namen.Add(w.Name);
                        using var weg = new Region(lage);
                        foreach (var d in davor) weg.Exclude(d);
                        weg.Translate(-r.X, -r.Y);
                        using var grau = new SolidBrush(Color.FromArgb(24, 28, 36));
                        g.FillRegion(grau, weg);
                    }
                    schwarz(w.F, davor);
                    davor.Add(lage);
                }
                foreach (var (f, _) in geheim?.Fenster ?? []) schwarz(f, []);
                abgedeckt = namen;
            }
            return Kleiner(ganz, new(Point.Empty, r.Size), kante);
        }
        finally { foreach (var f in eigene) Win32.SetWindowDisplayAffinity(f, 0); }
    }
    public static string Jpeg(Bitmap b, long guete = 74)
    {
        using var s = new MemoryStream();
        using var wie = new EncoderParameters(1);
        wie.Param[0] = new(System.Drawing.Imaging.Encoder.Quality, guete);
        b.Save(s, ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid), wie);
        return "data:image/jpeg;base64," + Convert.ToBase64String(s.GetBuffer(), 0, (int)s.Length);
    }
    public Fenster? Eigenes => fenster();
}

/// <summary>Rahmen um den Bildschirm, solange Leo hinsieht oder bedient, auf Wunsch mit einem Satz. Liegt über allem und nimmt keinen Klick an.</summary>
internal sealed class Leuchtrahmen : IDisposable
{
    private readonly List<Blatt> blaetter = [];
    private readonly Blatt? schild;
    private readonly double mass;
    private readonly DateTime seit = DateTime.UtcNow;
    private readonly System.Windows.Forms.Timer uhr = new() { Interval = 40 };
    private double hell;
    private DateTime? ende;
    private bool angehalten, ruht;
    private readonly Rectangle flaeche;
    /// <summary>Der Bildschirm, um den er liegt; null bei einem einzelnen Fenster.</summary>
    public Screen? Schirm { get; }

    public Leuchtrahmen(Screen s, string? satz) : this(s.Bounds, satz) => Schirm = s;
    /// <param name="satz">Was oben in der Mitte steht. Null: nur der Rahmen.</param>
    public Leuchtrahmen(Rectangle r, string? satz)
    {
        flaeche = r;
        mass = Blatt.Mass(new(r.X + r.Width / 2, r.Y + r.Height / 2));
        var d = (int)(30 * mass);
        foreach (var f in new Rectangle[] { new(0, 0, r.Width, d), new(0, r.Height - d, r.Width, d), new(0, d, d, r.Height - 2 * d), new(r.Width - d, d, d, r.Height - 2 * d) })
        {
            using var b = new Bitmap(f.Width, f.Height, PixelFormat.Format32bppPArgb);
            using (var g = Graphics.FromImage(b)) { g.SmoothingMode = SmoothingMode.AntiAlias; g.TranslateTransform(-f.X, -f.Y); Male(g, r.Size); }
            Neu(b, new(r.X + f.X, r.Y + f.Y));
        }
        if (satz is not null) schild = Schild(satz);
        uhr.Tick += (_, _) => Atme();
        uhr.Start();
    }
    private Blatt Neu(Bitmap b, Point wo)
    {
        var f = new Blatt();
        blaetter.Add(f);
        f.Lege(b, wo, 0);
        return f;
    }
    private void Male(Graphics g, Size s)
    {
        void kante(double innen, double dick, int deckung)
        {
            float i = (float)((innen + dick / 2) * mass), rund = (float)(Math.Max(2, 11 - innen / 2) * mass * 2);
            using var p = new GraphicsPath();
            float b = s.Width - 2 * i, h = s.Height - 2 * i;
            p.AddArc(i, i, rund, rund, 180, 90);
            p.AddArc(i + b - rund, i, rund, rund, 270, 90);
            p.AddArc(i + b - rund, i + h - rund, rund, rund, 0, 90);
            p.AddArc(i, i + h - rund, rund, rund, 90, 90);
            p.CloseFigure();
            using var stift = new Pen(Color.FromArgb(deckung, 115, 209, 255), (float)(dick * mass));
            g.DrawPath(stift, p);
        }
        for (var i = 26; i >= 3; i--) kante(i, 1.4, (int)(120 * Math.Pow(1 - (i - 3) / 24.0, 2.2)));
        kante(0, 3, 235);
    }
    private Blatt Schild(string satz)
    {
        using var schrift = new Font("Segoe UI Semibold", (float)(13 * mass), GraphicsUnit.Pixel);
        SizeF t;
        using (var probe = new Bitmap(1, 1)) using (var g = Graphics.FromImage(probe)) t = g.MeasureString(satz, schrift);
        int b = (int)(t.Width + 32 * mass), h = (int)(36 * mass);
        using var bild = new Bitmap(b, h, PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(bild))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.AntiAlias;
            using var p = new GraphicsPath();
            p.AddArc(1, 1, h - 2, h - 2, 90, 180);
            p.AddArc(b - h + 1, 1, h - 2, h - 2, 270, 180);
            p.CloseFigure();
            using (var grund = new SolidBrush(Color.FromArgb(236, 20, 21, 25))) g.FillPath(grund, p);
            using var weiss = new SolidBrush(Color.FromArgb(245, 245, 247));
            g.DrawString(satz, schrift, weiss, (b - t.Width) / 2, (h - t.Height) / 2);
        }
        var f = Schirm?.WorkingArea ?? flaeche;
        return Neu(bild, new(f.X + (f.Width - b) / 2, f.Y + (int)(12 * mass)));
    }

    private void Atme()
    {
        var jetzt = DateTime.UtcNow;
        double alter = (jetzt - seit).TotalSeconds, soll;
        if (ende is { } e && jetzt >= e)
        {
            soll = Math.Max(0, hell - 0.13);
            if (soll <= 0) { uhr.Dispose(); foreach (var b in blaetter) b.Dispose(); blaetter.Clear(); return; }
        }
        else soll = alter < 0.16 ? alter / 0.16 : Fenster.Ruhig ? 1 : 0.78 + 0.22 * Math.Cos((alter - 0.16) * Math.PI / 1.3);
        hell = soll;
        foreach (var b in blaetter) b.Hell(b == schild && ende is null ? Math.Min(1, alter / 0.16) : soll * (ruht && ende is null ? .3 : 1));
    }
    /// <summary>Solange der Nutzer selbst dran ist, leuchtet er nur schwach.</summary>
    public void Ruht(bool r) => ruht = r;
    /// <summary>Mindestens eine knappe Sekunde, damit man es auch bei einem einzelnen Klick wahrnimmt.</summary>
    public void Dispose()
    {
        if (ende is not null) return;
        ende = angehalten ? DateTime.UtcNow.AddSeconds(1.1) : seit.AddSeconds(0.9) is var frueh && frueh > DateTime.UtcNow ? frueh : DateTime.UtcNow;
    }
    public void Angehalten()
    {
        if (ende is not null) return;
        angehalten = true;
        if (schild is not null) { blaetter.Remove(schild); schild.Dispose(); Schild("L.E.O. hat angehalten."); }
        Dispose();
    }
}

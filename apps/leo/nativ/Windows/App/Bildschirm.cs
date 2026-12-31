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
        h.Biete("bildschirm.sehen", async _ =>
        {
            Erbitte();
            // Liegt ein Programm für Passwörter oder Geld vorn, sieht er gar nicht erst hin.
            if (Fremdes.Vorn() is { } p && Steuern.Unsichtbar(p.Kennung, p.Name) && Steuern.Gesperrt(p.Kennung, p.Name, p.Titel) is { } satz) return Wert.O(("programm", p.Name), ("gesperrt", satz));
            var s = Schirm(Fremdes.Vorn()?.F);
            using var rahmen = new Leuchtrahmen(s, null);
            using var b = await Foto(s);
            return Vorne().Mit("bild", Jpeg(b));
        });
        f.Nimm("bildschirm");
    }
    public void Erbitte() => freigaben.Erbitte("bildschirm", "Darf ich deinen Bildschirm sehen?", "Nur wenn du es sagst, sehe ich einmal hin. Solange leuchtet ein blauer Rahmen. Das Bild geht mit deiner Frage an den Dienst, der für mich denkt, und wird nicht gespeichert. Programme für Passwörter und Banking decke ich darauf ab.");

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
    public async Task<Bitmap> Foto(Screen s, int kante = Kante)
    {
        var fest = verborgen;
        IntPtr[] eigene = [.. Eigene.Where(f => fest?.Contains(f) != true)];
        foreach (var f in eigene) Win32.SetWindowDisplayAffinity(f, 0x11);
        try
        {
            // Erst mit dem nächsten Bild des Systems sind sie wirklich fort.
            if (eigene.Length > 0) { await Task.Delay(60); if (fest is not null && verborgen == fest) { fest.UnionWith(eigene); eigene = []; } }
            var r = s.Bounds;
            using var ganz = new Bitmap(r.Width, r.Height, PixelFormat.Format32bppRgb);
            using (var g = Graphics.FromImage(ganz))
            {
                try { g.CopyFromScreen(r.Location, Point.Empty, r.Size); } catch (System.ComponentModel.Win32Exception) { throw LeoFehler.NichtDa("Der Bildschirm ist gerade gesperrt."); }
                var davor = new List<Rectangle>();
                foreach (var w in Fremdes.Offene().Where(w => !Win32.IsIconic(w.F)))
                {
                    var lage = w.Rahmen;
                    if (Steuern.Unsichtbar(w.Kennung, w.Name))
                    {
                        using var weg = new Region(lage);
                        foreach (var d in davor) weg.Exclude(d);
                        weg.Translate(-r.X, -r.Y);
                        using var grau = new SolidBrush(Color.FromArgb(24, 28, 36));
                        g.FillRegion(grau, weg);
                    }
                    davor.Add(lage);
                }
            }
            var m = Math.Min(1, (double)kante / Math.Max(r.Width, r.Height));
            var klein = new Bitmap((int)Math.Round(r.Width * m), (int)Math.Round(r.Height * m), PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(klein)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.HighQuality; g.DrawImage(ganz, new Rectangle(Point.Empty, klein.Size)); }
            return klein;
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
    public Screen Schirm { get; }

    /// <param name="satz">Was oben in der Mitte steht. Null: nur der Rahmen.</param>
    public Leuchtrahmen(Screen s, string? satz)
    {
        Schirm = s;
        var r = s.Bounds;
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
        var f = Schirm.WorkingArea;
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

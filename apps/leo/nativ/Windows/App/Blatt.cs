using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;

namespace Leo;

/// <summary>Ein Stück Bild ohne Fenster darum, über allen Programmen. Es nimmt keinen Klick an, wird nie aktiv und steht auf keinem Foto des Bildschirms.</summary>
internal sealed class Blatt : Form
{
    private readonly bool klickbar;
    private double hell = 1;
    private bool weicht;
    public Blatt(bool klickbar = false)
    {
        this.klickbar = klickbar;
        Ausweiche.Dazu(this);
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        AutoScaleMode = AutoScaleMode.None;
        Text = "L.E.O.";
    }
    // geschichtet, immer oben, nicht in der Taskleiste, wird nie aktiv; durchlässig, wenn es kein Knopf ist
    protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= klickbar ? 0x08080088 : 0x080800A8; return p; } }
    protected override bool ShowWithoutActivation => true;
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Win32.SetWindowDisplayAffinity(Handle, 0x11); }

    /// <summary>Zeigt dieses Bild an dieser Stelle.</summary>
    public void Lege(Bitmap b, Point wo, double hell)
    {
        Bounds = new(wo, b.Size);
        this.hell = hell;
        Win32.Zeige(Handle, b, wo, Jetzt);
        if (Visible) return;
        Show();
        Win32.SetWindowPos(Handle, Win32.HWND_TOPMOST, 0, 0, 0, 0, Win32.SWP_NOSIZE | Win32.SWP_NOMOVE | Win32.SWP_NOACTIVATE);
    }
    public void Hell(double w) { hell = w; Win32.Deckkraft(Handle, Jetzt); }
    private byte Jetzt => weicht ? (byte)0 : Byte(hell);
    /// <summary>Durchsichtig, solange darunter eine Abfrage von Windows steht. Ganz durchsichtig nimmt es auch keinen Klick an.</summary>
    public void Weiche(bool an) { if (weicht == an || IsDisposed || !IsHandleCreated) return; weicht = an; Win32.Deckkraft(Handle, Jetzt); }
    public bool Weicht => weicht;
    protected override void Dispose(bool disposing) { Ausweiche.Weg(this); base.Dispose(disposing); }
    private static byte Byte(double w) => (byte)Math.Round(255 * Math.Clamp(w, 0, 1));
    public static double Mass(Point p) => Win32.GetDpiForMonitor(Win32.MonitorFromPoint(new() { X = p.X, Y = p.Y }, 2), 0, out var x, out _) == 0 ? x / 96.0 : 1;
}

/// <summary>
/// Fragt Windows selbst etwas, ein Kennwort, eine Freigabe, eine Anmeldung, dann liegt von Leo nichts darüber. Nachgesehen wird nur, solange ein <see cref="Blatt"/> zu sehen ist.
/// </summary>
internal static class Ausweiche
{
    private static readonly List<Blatt> alle = [];
    private static readonly Dictionary<int, string> kennungen = [];
    private static System.Windows.Forms.Timer? uhr;
    public static void Dazu(Blatt b)
    {
        alle.Add(b);
        if (uhr is not null) return;
        kennungen.Clear();
        uhr = new() { Interval = 200 };
        uhr.Tick += (_, _) => Sieh(Abfragen());
        uhr.Start();
    }
    public static void Weg(Blatt b) { if (alle.Remove(b) && alle.Count == 0) { uhr?.Dispose(); uhr = null; } }
    /// <summary>Nur was die Abfrage berührt, weicht. Der Rahmen am Rand bleibt: Er zeigt, dass Leo hinsieht.</summary>
    public static void Sieh(List<Rectangle> abfragen) { foreach (var b in alle.ToArray()) b.Weiche(abfragen.Exists(r => r.IntersectsWith(b.Bounds))); }
    private static List<Rectangle> Abfragen()
    {
        List<Rectangle> l = [];
        Win32.EnumWindows((f, p) =>
        {
            if (!Win32.IsWindowVisible(f) || Win32.IsIconic(f) || Win32.Verhuellt(f)) return 1;
            _ = Win32.GetWindowThreadProcessId(f, out var pid);
            if (!kennungen.TryGetValue(pid, out var k)) kennungen[pid] = k = Path.GetFileNameWithoutExtension(Win32.Datei(pid)).ToLowerInvariant();
            if ((k.Length > 0 ? Steuern.Systemfrage(k, "") : Win32.Klasse(f) is "Credential Dialog Xaml Host" or "$$$Secure UAP Dummy Window Class For Interim Dialog") && Win32.Rahmen(f)?.Rechteck is { Width: > 8, Height: > 8 } r) l.Add(r);
            return 1;
        }, 0);
        return l;
    }
}

/// <summary>Leos eigener Zeiger: ein Lichtpunkt. Er gleitet zum Ziel und leuchtet dort auf, erst dann wird geklickt. Der Mauszeiger des Nutzers springt nur für den Klick selbst.</summary>
internal sealed class Zeiger : IDisposable
{
    private const int halb = 38;
    private readonly Blatt blatt = new();
    private readonly Dictionary<int, Bitmap> bilder = [];
    private double mass = 1;
    private bool ruht, weg;
    public Point Ort { get; private set; }

    public Zeiger(Point wo) { Ort = wo; mass = Blatt.Mass(wo); Male(0); }

    /// <param name="ring">0: nur der Punkt; bis 8: der Ring, der beim Aufleuchten nach außen läuft</param>
    private Bitmap Bild(int ring)
    {
        if (bilder.TryGetValue(ring, out var fertig)) return fertig;
        int g = (int)Math.Ceiling(2 * halb * mass);
        var b = new Bitmap(g, g, PixelFormat.Format32bppPArgb);
        using var z = Graphics.FromImage(b);
        z.SmoothingMode = SmoothingMode.AntiAlias;
        float m = g / 2f;
        void schein(float r, Color innen)
        {
            using var p = new GraphicsPath();
            p.AddEllipse(m - r, m - r, 2 * r, 2 * r);
            using var v = new PathGradientBrush(p) { CenterColor = innen, SurroundColors = [Color.FromArgb(0, innen)], FocusScales = new(.12f, .12f) };
            z.FillPath(v, p);
        }
        schein((float)((ring == 0 ? 22 : 24 + ring) * mass), Color.FromArgb(ring == 0 ? 120 : 165, 114, 208, 255));
        if (ring > 0)
        {
            var r = (float)((7 + ring * 3.1) * mass);
            using var stift = new Pen(Color.FromArgb((int)(230 * (1 - ring / 9.0)), 190, 234, 255), (float)(2.4 * mass));
            z.DrawEllipse(stift, m - r, m - r, 2 * r, 2 * r);
        }
        // Ein dunkler Hauch darunter, damit man den Punkt auch auf weißen Seiten sieht.
        using (var dunkel = new SolidBrush(Color.FromArgb(90, 4, 14, 26))) { var r = (float)(8.6 * mass); z.FillEllipse(dunkel, m - r, m - r, 2 * r, 2 * r); }
        using (var kern = new SolidBrush(Color.FromArgb(255, 114, 208, 255))) { var r = (float)(6.6 * mass); z.FillEllipse(kern, m - r, m - r, 2 * r, 2 * r); }
        using (var licht = new SolidBrush(Color.FromArgb(255, 240, 250, 255))) { var r = (float)(3.4 * mass); z.FillEllipse(licht, m - r, m - r, 2 * r, 2 * r); }
        return bilder[ring] = b;
    }
    private void Male(int ring)
    {
        if (weg) return;
        if (Blatt.Mass(Ort) is var n && Math.Abs(n - mass) > .01) { mass = n; Leere(); }
        var b = Bild(ring);
        blatt.Lege(b, new(Ort.X - b.Width / 2, Ort.Y - b.Height / 2), ruht ? .4 : 1);
    }
    private void Leere() { foreach (var b in bilder.Values) b.Dispose(); bilder.Clear(); }

    /// <param name="weiter">wirft, wenn angehalten wurde</param>
    public async Task Gleite(Point nach, Tempo t, Action weiter)
    {
        var von = Ort;
        double dx = nach.X - von.X, dy = nach.Y - von.Y;
        var ms = Fenster.Ruhig ? 0 : t.Dauer(Math.Sqrt(dx * dx + dy * dy) / mass);
        var uhr = Stopwatch.StartNew();
        while (uhr.ElapsedMilliseconds is var jetzt && jetzt < ms)
        {
            weiter();
            var k = Tempo.Bahn(jetzt / (double)ms);
            Setze(new(von.X + (int)Math.Round(dx * k), von.Y + (int)Math.Round(dy * k)));
            await Task.Delay(8);
        }
        weiter();
        Setze(nach);
    }
    public void Setze(Point p) { Ort = p; Male(0); }
    public async Task Leuchte(int ms, Action weiter)
    {
        var uhr = Stopwatch.StartNew();
        ms = Math.Max(ms, 24);
        while (uhr.ElapsedMilliseconds is var jetzt && jetzt < ms) { weiter(); Male(1 + (int)(jetzt * 8 / ms)); await Task.Delay(8); }
        Male(0);
    }
    /// <summary>Solange der Nutzer selbst dran ist, steht der Punkt blass da.</summary>
    public void Ruht(bool r) { ruht = r; Male(0); }
    /// <summary>Für den Selbsttest: Nimmt das Fenster wirklich keinen Klick an?</summary>
    public IntPtr Fenstergriff => blatt.Handle;
    public void Dispose() { if (weg) return; weg = true; blatt.Dispose(); Leere(); }
}

/// <summary>Zeichnet, was <see cref="Zeigen"/> ausgerechnet hat: Ring, Pfeil und Notiz.</summary>
internal static class Zeichner
{
    private const float schrift = 14.5f;
    private const double innenX = 15, innenY = 10, breitest = 270;
    private static Font Schrift(double mass) => new("Segoe UI Semibold", (float)(schrift * mass), GraphicsUnit.Pixel);

    /// <summary>Wie groß die Notiz wird, samt Luft ringsum.</summary>
    public static (double B, double H) Miss(string notiz, double mass)
    {
        if (notiz.Length == 0) return (0, 0);
        using var f = Schrift(mass);
        using var probe = new Bitmap(1, 1);
        using var g = Graphics.FromImage(probe);
        g.TextRenderingHint = TextRenderingHint.AntiAlias;
        var t = g.MeasureString(notiz, f, (int)(breitest * mass));
        return (Math.Ceiling(t.Width + 2 * innenX * mass), Math.Ceiling(t.Height + 2 * innenY * mass));
    }
    private static GraphicsPath Rund(RectangleF r, float ecke)
    {
        var p = new GraphicsPath();
        var d = Math.Min(2 * ecke, Math.Min(r.Width, r.Height));
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }
    /// <summary>Erst breit und zart, dann schmal und hell: So leuchtet ein Strich.</summary>
    private static void Leuchte(Graphics g, GraphicsPath p, Color c, double mass)
    {
        foreach (var (dick, deckung) in new[] { (19.0, 10), (14, 16), (10, 26), (6.5, 60) }) Strich(g, p, Color.FromArgb(deckung, c), dick * mass);
        // Auf einer weißen Seite trägt dieser dunkle Saum den hellen Strich.
        Strich(g, p, Color.FromArgb(70, 4, 14, 26), 4.6 * mass);
        Strich(g, p, c, 3 * mass);
    }
    private static void Strich(Graphics g, GraphicsPath p, Color c, double dick)
    {
        using var stift = new Pen(c, (float)dick) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };
        g.DrawPath(stift, p);
    }
    public static Bitmap Male(Zeigen.Zeichnung z, string notiz, Color farbe, double mass)
    {
        var b = new Bitmap((int)Math.Max(1, z.Flaeche.B), (int)Math.Max(1, z.Flaeche.H), PixelFormat.Format32bppPArgb);
        using var g = Graphics.FromImage(b);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.AntiAlias;
        g.TranslateTransform((float)-z.Flaeche.X, (float)-z.Flaeche.Y);
        RectangleF r(Feld f) => new((float)f.X, (float)f.Y, (float)f.B, (float)f.H);
        PointF s(Zeigen.Stelle p) => new((float)p.X, (float)p.Y);
        using (var ring = new GraphicsPath())
        {
            if (z.Rund) ring.AddEllipse(r(z.Ring)); else { using var e = Rund(r(z.Ring), (float)(12 * mass)); ring.AddPath(e, false); }
            using (var hauch = new SolidBrush(Color.FromArgb(20, farbe))) g.FillPath(hauch, ring);
            Leuchte(g, ring, farbe, mass);
        }
        if (z.Pfeil)
        {
            using var pfeil = new GraphicsPath();
            PointF von = s(z.Von), bug = s(z.Bug), nach = s(z.Nach);
            pfeil.AddBezier(von, new(von.X + (bug.X - von.X) * 2 / 3, von.Y + (bug.Y - von.Y) * 2 / 3), new(nach.X + (bug.X - nach.X) * 2 / 3, nach.Y + (bug.Y - nach.Y) * 2 / 3), nach);
            double w = Math.Atan2(nach.Y - bug.Y, nach.X - bug.X), l = 13 * mass;
            PointF fluegel(double d) => new((float)(nach.X - Math.Cos(w + d) * l), (float)(nach.Y - Math.Sin(w + d) * l));
            pfeil.StartFigure();
            pfeil.AddLines([fluegel(.52), nach, fluegel(-.52)]);
            Leuchte(g, pfeil, farbe, mass);
        }
        if (z.Notiz.B > 0)
        {
            using (var schatten = Rund(new((float)z.Notiz.X, (float)(z.Notiz.Y + 4 * mass), (float)z.Notiz.B, (float)z.Notiz.H), (float)(16 * mass))) foreach (var (dick, deckung) in new[] { (14.0, 12), (8, 20) }) Strich(g, schatten, Color.FromArgb(deckung, 0, 3, 12), dick * mass);
            using (var glas = Rund(r(z.Notiz), (float)(16 * mass))) { using var grund = new SolidBrush(Color.FromArgb(238, 20, 21, 25)); g.FillPath(grund, glas); }
            using var f = Schrift(mass);
            using var weiss = new SolidBrush(Color.FromArgb(245, 245, 247));
            g.DrawString(notiz, f, weiss, new RectangleF((float)(z.Notiz.X + innenX * mass), (float)(z.Notiz.Y + innenY * mass), (float)(z.Notiz.B - 2 * innenX * mass + 2), (float)(z.Notiz.H - 2 * innenY * mass + 4 * mass)));
        }
        return b;
    }
    /// <summary>Das X, mit dem man eine Zeichnung wegnimmt.</summary>
    public static Bitmap Kreuz(double groesse, double mass)
    {
        var n = (int)Math.Ceiling(groesse);
        var b = new Bitmap(n, n, PixelFormat.Format32bppPArgb);
        using var g = Graphics.FromImage(b);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using (var grund = new SolidBrush(Color.FromArgb(250, 58, 60, 68))) g.FillEllipse(grund, .5f, .5f, n - 1, n - 1);
        using var stift = new Pen(Color.FromArgb(245, 245, 247), (float)(2 * mass)) { StartCap = LineCap.Round, EndCap = LineCap.Round };
        float a = n * .35f, c = n * .65f;
        g.DrawLine(stift, a, a, c, c);
        g.DrawLine(stift, c, a, a, c);
        return b;
    }
}

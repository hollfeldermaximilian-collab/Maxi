using System.Drawing.Drawing2D;

namespace Leo;

/// <summary>Symbole der App. Das im Infobereich zeigt, ob das Mikrofon an ist.</summary>
internal static class Zeichen
{
    public enum Lage { Stumm, Zu, Bereit, Hoert }
    public static Icon App { get; } = new(typeof(Zeichen).Assembly.GetManifestResourceStream("leo.ico")!);

    /// <summary>Das L.E.O.-Zeichen in klein: drei Bögen mit dem L. Hört er zu, stehen dort Ausschläge, stumm sind die Bögen durchgestrichen, ohne Mikrofon bleiben nur die Bögen.</summary>
    public static Icon Bild(Lage l, bool hell)
    {
        var g = SystemInformation.SmallIconSize.Width;
        using var b = new Bitmap(g, g);
        using (var z = Graphics.FromImage(b))
        {
            z.SmoothingMode = SmoothingMode.AntiAlias;
            z.ScaleTransform(g / 18f, g / 18f);
            var farbe = hell ? Color.FromArgb(24, 32, 44) : Color.White;
            using var stift = new Pen(farbe, 1.7f) { StartCap = LineCap.Round, EndCap = LineCap.Round };
            using var glatt = new Pen(farbe, 1.8f);
            foreach (var (a, e) in new[] { (-60f, 60f), (116f, 174f), (186f, 244f) }) z.DrawArc(glatt, 1.5f, 1.5f, 15f, 15f, a - 90, e - a);
            if (l == Lage.Hoert) foreach (var (x, lang) in new[] { (6.2f, 3f), (9f, 6.4f), (11.8f, 3f) }) z.DrawLine(stift, x, 9 - lang / 2, x, 9 + lang / 2);
            else if (l == Lage.Bereit) z.DrawLines(glatt, new PointF[] { new(7.5f, 5.4f), new(7.5f, 11.9f), new(11.7f, 11.9f) });
            if (l == Lage.Stumm)
            {
                z.CompositingMode = CompositingMode.SourceCopy;
                using (var weg = new Pen(Color.Transparent, 5f)) z.DrawLine(weg, 2, 2, 16, 16);
                z.CompositingMode = CompositingMode.SourceOver;
                z.DrawLine(stift, 3, 3, 15, 15);
            }
        }
        var h = b.GetHicon();
        try { using var i = Icon.FromHandle(h); return (Icon)i.Clone(); } finally { Win32.DestroyIcon(h); }
    }
}

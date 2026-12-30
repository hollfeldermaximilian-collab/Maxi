using System.Drawing.Drawing2D;

namespace Ion;

/// <summary>Symbole der App. Das im Infobereich zeigt, ob das Mikrofon an ist.</summary>
internal static class Zeichen
{
    public enum Lage { Stumm, Zu, Bereit, Hoert }
    public static Icon App { get; } = new(typeof(Zeichen).Assembly.GetManifestResourceStream("ion.ico")!);

    /// <summary>Ring mit Kern. Beim Zuhören gefüllt, stumm durchgestrichen, ohne Mikrofon nur der Ring.</summary>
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
            using var voll = new SolidBrush(farbe);
            z.DrawEllipse(stift, 2.25f, 2.25f, 13.5f, 13.5f);
            if (l != Lage.Zu) { var r = l == Lage.Hoert ? 4.6f : 2.6f; z.FillEllipse(voll, 9 - r, 9 - r, 2 * r, 2 * r); }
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

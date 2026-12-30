using System.Globalization;

namespace Ion;

/// <summary>Ein Rechteck. Gezählt wird wie unter Windows von oben links.</summary>
public readonly record struct Feld(double X, double Y, double B, double H)
{
    public double Rechts => X + B;
    public double Unten => Y + H;
    public double MitteX => X + B / 2;
    public double MitteY => Y + H / 2;
    public Feld Mal(double k) => new(Math.Round(X * k), Math.Round(Y * k), Math.Round(B * k), Math.Round(H * k));
    public bool Ungefaehr(Feld o, double ort = 24, double groesse = 40) => Math.Abs(X - o.X) < ort && Math.Abs(Y - o.Y) < ort && Math.Abs(B - o.B) < groesse && Math.Abs(H - o.H) < groesse;
}

/// <summary>Wo die kleine Form liegt: Abstand zur nächsten Ecke des nutzbaren Bereichs. So passt derselbe Platz auf jeden Bildschirm. Regeln wie in <c>Ecke.swift</c>.</summary>
public sealed record Platz(string Ecke = Platz.UntenRechts, double Dx = Platz.Rand, double Dy = Platz.Rand)
{
    public const double Rand = 18;
    public const string UntenRechts = "unten rechts", UntenLinks = "unten links", ObenRechts = "oben rechts", ObenLinks = "oben links";
    public static readonly string[] Ecken = [UntenRechts, UntenLinks, ObenRechts, ObenLinks];
    public bool IstRechts => Ecke.EndsWith("rechts", StringComparison.Ordinal);
    public bool IstUnten => Ecke.StartsWith("unten", StringComparison.Ordinal);

    /// <summary>Auch so, wie man es sagt: „rechts oben“, „links“, „nach unten links“.</summary>
    public static string? Gesagt(string t)
    {
        var w = Namenssuche.Woerter(t);
        bool l = w.Contains("links"), r = w.Contains("rechts"), o = w.Contains("oben"), u = w.Contains("unten");
        if (l == r && o == u || l && r || o && u) return null;
        return o ? l ? ObenLinks : ObenRechts : l ? UntenLinks : UntenRechts;
    }
    public static Platz? Gemerkt(string? t)
    {
        var f = (t ?? "").Split('|');
        return f.Length == 3 && Ecken.Contains(f[0]) && double.TryParse(f[1], CultureInfo.InvariantCulture, out var x) && double.TryParse(f[2], CultureInfo.InvariantCulture, out var y) && double.IsFinite(x) && double.IsFinite(y) ? new(f[0], x, y) : null;
    }
    public string Merken => string.Create(CultureInfo.InvariantCulture, $"{Ecke}|{Dx}|{Dy}");

    /// <summary>Der Platz, an dem etwas gerade liegt.</summary>
    public static Platz Von(Feld r, Feld f)
    {
        bool rechts = r.MitteX >= f.MitteX, unten = r.MitteY >= f.MitteY;
        return new(unten ? rechts ? UntenRechts : UntenLinks : rechts ? ObenRechts : ObenLinks, rechts ? f.Rechts - r.Rechts : r.X - f.X, unten ? f.Unten - r.Unten : r.Y - f.Y);
    }
    /// <summary>Der Rahmen auf diesem Bildschirm, immer ganz im nutzbaren Bereich.</summary>
    public Feld Rahmen(double b, double h, Feld f)
    {
        double x = IstRechts ? f.Rechts - Dx - b : f.X + Dx, y = IstUnten ? f.Unten - Dy - h : f.Y + Dy;
        return new(Math.Max(f.X, Math.Min(x, f.Rechts - b)), Math.Max(f.Y, Math.Min(y, f.Unten - h)), b, h);
    }
}

/// <summary>Das Fenster der kleinen Form: der Kern und, wenn etwas zu lesen ist, eine Sprechblase darunter. Der Kern rührt sich dabei nie. Ist unter ihm kein Platz, steht sie darüber.</summary>
public readonly record struct Kleinform
{
    public const double Kern = 132, BlaseB = 300, BlaseH = 118;
    public Feld Fenster { get; }
    /// <summary>Lage des Kerns im Fenster.</summary>
    public double KernX { get; }
    public double KernY { get; }
    public bool Rechts { get; }
    public bool Drunter { get; }

    public Kleinform(Feld k, bool blase, Feld f)
    {
        Rechts = k.MitteX >= f.MitteX;
        Drunter = k.Unten + BlaseH <= f.Unten + 0.5;
        if (!blase) { Fenster = k; return; }
        var b = Math.Max(BlaseB, k.B);
        var x = Math.Max(f.X, Math.Min(Rechts ? k.Rechts - b : k.X, f.Rechts - b));
        Fenster = new(x, Drunter ? k.Y : k.Y - BlaseH, b, k.H + BlaseH);
        KernX = k.X - x;
        KernY = Drunter ? 0 : BlaseH;
    }
    /// <summary>Wo der Kern steht, wenn er auf Zuruf kommt: an seinem Platz, unten mit Luft für die Sprechblase darunter.</summary>
    public static Feld Besuch(Platz p, Feld f) => (p.IstUnten ? p with { Dy = Math.Max(p.Dy, BlaseH + 6) } : p).Rahmen(Kern, Kern, f);
    /// <summary>Von hier gleitet er herein und dorthin wieder hinaus.</summary>
    public static Feld Daneben(Feld r, bool rechts) => r with { X = r.X + (rechts ? 46 : -46) };
}

/// <summary>Wann Ion nach einem Ruf wieder geht: sobald das Gespräch vorbei ist und die Antwort gelesen sein kann.</summary>
public sealed class Auftritt(DateTime jetzt)
{
    private bool wartet;
    private DateTime gerufen = jetzt, gemeldet = jetzt;
    private DateTime? ruhig;
    /// <summary>Der Mauszeiger liegt auf ihm.</summary>
    public bool Nah { get; set; }

    public void Ruf(DateTime jetzt) { gerufen = gemeldet = jetzt; ruhig = null; }
    /// <param name="z">Zustand der Seite: <c>ruhe</c>, <c>hoert</c>, <c>denkt</c>, <c>spricht</c>.</param>
    /// <param name="dabei">Das Gespräch läuft frei weiter oder Ion wartet auf eine Antwort.</param>
    /// <param name="wartet">Ein Knopf liegt bereit.</param>
    public void Lage(string z, bool dabei, bool wartet, DateTime jetzt)
    {
        this.wartet = wartet;
        gemeldet = jetzt;
        ruhig = z == "ruhe" && !dabei ? ruhig ?? jetzt : null;
    }
    /// <param name="spricht">Die Stimme klingt noch, gleich was die Seite sagt.</param>
    public bool SollGehen(DateTime jetzt, bool spricht = false)
    {
        if (Nah || spricht || (jetzt - gerufen).TotalSeconds < 4) return false;
        if (ruhig is { } r) return (jetzt - r).TotalSeconds >= (wartet ? 25 : 5);
        // Schweigt die Seite ganz, bleibt er nicht für immer stehen.
        return (jetzt - gemeldet).TotalSeconds > 180;
    }
}

/// <summary>Wohin ein Fenster eines anderen Programms auf Befehl kommt.</summary>
public static class Fensterplatz
{
    private static readonly string[] alle = ["links", "rechts", "oben", "unten", "gross", "mitte", "oben links", "oben rechts", "unten links", "unten rechts"];
    public static string? Gesagt(string t)
    {
        if (alle.Contains(t)) return t;
        var w = Namenssuche.Woerter(t).ToHashSet();
        if (w.Overlaps(["gross", "groesser", "grosser", "maximal", "maximieren", "ganz", "voll", "fullen", "ausfullen"])) return "gross";
        if (w.Overlaps(["mitte", "mittig", "zentriert"])) return "mitte";
        bool l = w.Overlaps(["links", "linke"]), r = w.Overlaps(["rechts", "rechte"]), o = w.Overlaps(["oben", "obere"]), u = w.Overlaps(["unten", "untere"]);
        if (l && r || o && u) return null;
        var s = $"{(o ? "oben" : u ? "unten" : "")} {(l ? "links" : r ? "rechts" : "")}".Trim();
        return s.Length == 0 ? null : s;
    }
    /// <summary>Rahmen im nutzbaren Bereich eines Bildschirms.</summary>
    public static Feld Rahmen(string p, Feld f)
    {
        double b = Math.Floor(f.B / 2), h = Math.Floor(f.H / 2);
        if (p == "gross") return f;
        if (p == "mitte") return new(f.X + Math.Round(f.B * .17), f.Y + Math.Round(f.H * .1), Math.Round(f.B * .66), Math.Round(f.H * .8));
        bool l = p.Contains("links"), r = p.Contains("rechts"), o = p.Contains("oben"), u = p.Contains("unten");
        return new(r ? f.Rechts - b : f.X, u ? f.Unten - h : f.Y, l || r ? b : f.B, o || u ? h : f.H);
    }
}

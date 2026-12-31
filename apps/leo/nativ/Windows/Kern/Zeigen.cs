namespace Leo;

/// <summary>
/// Wo die Zeichnung liegt, mit der Leo etwas auf dem Bildschirm zeigt: Ring um das Ziel, Pfeil, Notiz und das X zum Wegnehmen.
/// Reine Rechnung, gezählt von oben links, in den Punkten des Bildschirms. Dieselben Regeln stehen in <c>Zeigen.swift</c>.
/// </summary>
public static class Zeigen
{
    public readonly record struct Stelle(double X, double Y);
    /// <param name="Rund">Kreis statt Rahmen</param>
    /// <param name="Pfeil">Bei einem Ziel, das fast den ganzen Bildschirm füllt, steht die Notiz darin, ohne Pfeil.</param>
    /// <param name="Flaeche">Was das Fenster der Zeichnung umfasst.</param>
    public sealed record Zeichnung(bool Rund, Feld Ring, bool Pfeil, Stelle Von, Stelle Bug, Stelle Nach, Feld Notiz, Feld Kreuz, Feld Flaeche);

    public const double Luft = 7, Abstand = 54, Rand = 12, Schein = 18, Knopf = 26;

    /// <param name="b">Größe der Notiz; 0 heißt: keine</param>
    /// <param name="art"><c>kreis</c>, <c>rahmen</c> oder nichts, dann entscheidet die Form des Ziels.</param>
    public static Zeichnung Lege(Feld ziel, Feld schirm, double b, double h, double mass = 1, string? art = null)
    {
        double luft = Luft * mass, rand = Rand * mass, ab = Abstand * mass;
        var z = Schnitt(ziel, schirm);
        if (z.B <= 0 || z.H <= 0) z = new(Math.Clamp(ziel.MitteX, schirm.X, schirm.Rechts), Math.Clamp(ziel.MitteY, schirm.Y, schirm.Unten), 0, 0);
        double lang = Math.Max(z.B, z.H), kurz = Math.Min(z.B, z.H);
        var rund = art == "kreis" || art != "rahmen" && lang <= 84 * mass && lang <= 1.7 * Math.Max(kurz, 14 * mass);
        Feld ring;
        if (rund)
        {
            var d = Math.Max(44 * mass, Math.Sqrt(z.B * z.B + z.H * z.H) + 2 * luft);
            ring = new(z.MitteX - d / 2, z.MitteY - d / 2, d, d);
        }
        else ring = Schnitt(new(z.X - luft, z.Y - luft, z.B + 2 * luft, z.H + 2 * luft), Innen(schirm, 3 * mass));

        var notiz = new Feld(ring.MitteX, ring.MitteY, 0, 0);
        bool pfeil = false;
        Stelle von = default, bug = default, nach = default;
        if (b > 0 && h > 0)
        {
            var frei = Innen(schirm, rand);
            // Etwas versetzt, damit der Pfeil einen Bogen macht und nicht wie ein Strich wirkt.
            double quer = 30 * mass, y = Klemme(ring.MitteY - h / 2 + quer, frei.Y, frei.Unten - h), x = Klemme(ring.MitteX - b / 2 + quer, frei.X, frei.Rechts - b);
            Feld[] plaetze = [new(ring.Rechts + ab, y, b, h), new(ring.X - ab - b, y, b, h), new(x, ring.Unten + ab, b, h), new(x, ring.Y - ab - h, b, h)];
            var platz = Array.FindIndex(plaetze, p => p.X >= frei.X - .5 && p.Y >= frei.Y - .5 && p.Rechts <= frei.Rechts + .5 && p.Unten <= frei.Unten + .5);
            if (platz < 0) notiz = new(Klemme(ring.MitteX - b / 2, frei.X, frei.Rechts - b), Klemme(ring.Unten - h - rand, frei.Y, frei.Unten - h), b, h);
            else
            {
                notiz = plaetze[platz];
                pfeil = true;
                von = platz switch
                {
                    0 => new(notiz.X, Klemme(ring.MitteY, notiz.Y + h / 2, notiz.Unten - h / 4)),
                    1 => new(notiz.Rechts, Klemme(ring.MitteY, notiz.Y + h / 2, notiz.Unten - h / 4)),
                    2 => new(Klemme(ring.MitteX, notiz.X + b / 4, notiz.Rechts - b / 4), notiz.Y),
                    _ => new(Klemme(ring.MitteX, notiz.X + b / 4, notiz.Rechts - b / 4), notiz.Unten)
                };
                double spalt = 6 * mass;
                if (rund)
                {
                    double dx = von.X - ring.MitteX, dy = von.Y - ring.MitteY, l = Math.Max(1, Math.Sqrt(dx * dx + dy * dy)), r = ring.B / 2 + spalt;
                    nach = new(ring.MitteX + dx / l * r, ring.MitteY + dy / l * r);
                }
                else nach = platz switch
                {
                    0 => new(ring.Rechts + spalt, Klemme(von.Y, ring.Y + ring.H * .3, ring.Unten - ring.H * .3)),
                    1 => new(ring.X - spalt, Klemme(von.Y, ring.Y + ring.H * .3, ring.Unten - ring.H * .3)),
                    2 => new(Klemme(von.X, ring.X + ring.B * .2, ring.Rechts - ring.B * .2), ring.Unten + spalt),
                    _ => new(Klemme(von.X, ring.X + ring.B * .2, ring.Rechts - ring.B * .2), ring.Y - spalt)
                };
                double wx = nach.X - von.X, wy = nach.Y - von.Y;
                // Der Bogen wölbt sich nach oben, wenn die Notiz daneben steht, sonst zur Seite.
                double seite = platz is 0 or 2 ? 1 : -1;
                bug = new((von.X + nach.X) / 2 - wy * .24 * seite, (von.Y + nach.Y) / 2 + wx * .24 * seite);
            }
        }
        // Das X sitzt an der Notiz oben links. Auf dem Ziel selbst nähme es den Klick weg.
        double k = Knopf * mass;
        var ecke = b > 0 && h > 0 ? new Stelle(notiz.X, notiz.Y) : new Stelle(ring.X - k * .3, ring.Y - k * .3);
        var kreuz = new Feld(Klemme(ecke.X - k / 2, schirm.X, schirm.Rechts - k), Klemme(ecke.Y - k / 2, schirm.Y, schirm.Unten - k), k, k);
        if (Beruehrt(kreuz, z)) kreuz = kreuz with { X = Klemme(notiz.Rechts - k / 2, schirm.X, schirm.Rechts - k) };

        var alles = Um(ring, notiz.B > 0 ? notiz : ring);
        if (pfeil) foreach (var s in new[] { von, bug, nach }) alles = Um(alles, new(s.X, s.Y, 0, 0));
        alles = Um(alles, kreuz);
        var schein = Schein * mass;
        alles = Schnitt(new(alles.X - schein, alles.Y - schein, alles.B + 2 * schein, alles.H + 2 * schein), schirm);
        double l0 = Math.Floor(alles.X), o0 = Math.Floor(alles.Y);
        return new(rund, ring, pfeil, von, bug, nach, notiz, kreuz, new(l0, o0, Math.Ceiling(alles.Rechts) - l0, Math.Ceiling(alles.Unten) - o0));
    }

    /// <summary>Liegt der Mauszeiger auf der Zeichnung? Dann zeigt sich das X.</summary>
    public static bool Darauf(Zeichnung z, double x, double y, double mass = 1) => In(z.Ring, x, y, 6 * mass) || In(z.Notiz, x, y, 6 * mass) || In(z.Kreuz, x, y, 8 * mass);
    /// <summary>Hat dieser Klick das Ziel getroffen?</summary>
    public static bool Trifft(Zeichnung z, double x, double y, double mass = 1) => In(z.Ring, x, y, 3 * mass);

    public enum Folge { Bleibt, Nachziehen, Weg }
    /// <summary>Was mit der Zeichnung geschieht, wenn das Ziel inzwischen anders liegt. Fort oder stark verändert heißt: Sie zeigte auf das Falsche.</summary>
    /// <param name="jetzt">leer, wenn das Element nicht mehr zu sehen ist</param>
    public static Folge Danach(Feld vorher, Feld jetzt, double mass = 1)
    {
        if (jetzt.B < 2 || jetzt.H < 2) return Folge.Weg;
        if (Math.Abs(jetzt.B - vorher.B) > Math.Max(24 * mass, vorher.B * .4) || Math.Abs(jetzt.H - vorher.H) > Math.Max(24 * mass, vorher.H * .4)) return Folge.Weg;
        return Math.Abs(jetzt.X - vorher.X) < 1.5 && Math.Abs(jetzt.Y - vorher.Y) < 1.5 && Math.Abs(jetzt.B - vorher.B) < 1.5 && Math.Abs(jetzt.H - vorher.H) < 1.5 ? Folge.Bleibt : Folge.Nachziehen;
    }

    /// <summary>„#72d0ff“ oder nichts. Namen übersetzt die Seite.</summary>
    public static (byte R, byte G, byte B)? Farbe(string? t) => t is { Length: 7 } && t[0] == '#' && int.TryParse(t.AsSpan(1), System.Globalization.NumberStyles.HexNumber, null, out var n) ? ((byte)(n >> 16), (byte)(n >> 8), (byte)n) : null;

    private static bool In(Feld f, double x, double y, double mehr) => f.B > 0 && x >= f.X - mehr && x <= f.Rechts + mehr && y >= f.Y - mehr && y <= f.Unten + mehr;
    private static bool Beruehrt(Feld a, Feld b) => a.X < b.Rechts && b.X < a.Rechts && a.Y < b.Unten && b.Y < a.Unten;
    private static double Klemme(double v, double von, double bis) => bis < von ? (von + bis) / 2 : Math.Min(bis, Math.Max(von, v));
    private static Feld Innen(Feld f, double r) => new(f.X + r, f.Y + r, Math.Max(0, f.B - 2 * r), Math.Max(0, f.H - 2 * r));
    private static Feld Um(Feld a, Feld b) { double x = Math.Min(a.X, b.X), y = Math.Min(a.Y, b.Y); return new(x, y, Math.Max(a.Rechts, b.Rechts) - x, Math.Max(a.Unten, b.Unten) - y); }
    private static Feld Schnitt(Feld a, Feld b) { double x = Math.Max(a.X, b.X), y = Math.Max(a.Y, b.Y); return new(x, y, Math.Max(0, Math.Min(a.Rechts, b.Rechts) - x), Math.Max(0, Math.Min(a.Unten, b.Unten) - y)); }
}

/// <summary>Wie schnell Leos eigener Zeiger zum Ziel gleitet und wie lange er dort leuchtet, ehe er klickt. Nur Anschauung: Geprüft wird in jedem Tempo gleich.</summary>
public readonly record struct Tempo(string Name, int Gleiten, int Leuchten)
{
    public static readonly Tempo Bedaechtig = new("bedächtig", 900, 450), Ausgewogen = new("ausgewogen", 420, 160), Schnell = new("schnell", 160, 40);
    public static Tempo Gesagt(string? t) => t switch { "bedächtig" => Bedaechtig, "schnell" => Schnell, _ => Ausgewogen };
    /// <summary>Kurze Wege dauern kürzer, aber nie so kurz, dass man den Zeiger verliert.</summary>
    public int Dauer(double weit) => weit < 3 ? 0 : (int)Math.Round(Gleiten * Math.Clamp(.4 + weit / 1300, .4, 1.25));
    /// <summary>Weg des Zeigers: sanft los, sanft an. <paramref name="t"/> von 0 bis 1.</summary>
    public static double Bahn(double t) { t = Math.Clamp(t, 0, 1); return t * t * t * (t * (6 * t - 15) + 10); }
}

/// <summary>
/// Hält an, solange der Nutzer selbst Maus oder Tasten benutzt, und lässt weitermachen, sobald er anderthalb Sekunden still ist. Escape beendet immer sofort.
/// </summary>
/// <param name="beginn">Zeiten in Sekunden</param>
public sealed class Innehalten(double beginn)
{
    public const double Stille = 1.5, Hoechstens = 120;
    public enum Ruf { Nichts, Anhalten, Ende }
    private Eingriff eingriff = new(beginn);
    private double letzte, seit;
    public bool Haelt { get; private set; }

    public Ruf Maus(double dx, double dy, double jetzt)
    {
        if (!Haelt) return eingriff.Maus(dx, dy, jetzt) ? Halte(jetzt) : Ruf.Nichts;
        if (dx != 0 || dy != 0) letzte = jetzt;
        return Ruf.Nichts;
    }
    public Ruf Taste(bool esc, double jetzt)
    {
        if (esc) return Ruf.Ende;
        if (!Haelt) return eingriff.Taste(false, jetzt) ? Halte(jetzt) : Ruf.Nichts;
        letzte = jetzt;
        return Ruf.Nichts;
    }
    /// <summary>Eine Maustaste ist noch unten, oder Leos eigenes Fenster wird gerade benutzt: Das zählt nicht als still.</summary>
    public void Ruehrt(double jetzt) { if (Haelt) letzte = jetzt; }
    private Ruf Halte(double jetzt) { Haelt = true; letzte = seit = jetzt; return Ruf.Anhalten; }
    /// <summary>Genau einmal wahr, wenn wieder Ruhe ist. Danach zählt jeder neue Eingriff sofort.</summary>
    public bool Weiter(double jetzt)
    {
        if (!Haelt || jetzt - letzte < Stille) return false;
        Haelt = false;
        eingriff = new(jetzt - 10);
        return true;
    }
    /// <summary>Wer so lange selbst arbeitet, wartet nicht mehr auf Leo.</summary>
    public bool ZuLang(double jetzt) => Haelt && jetzt - seit > Hoechstens;
}

/// <summary>
/// Sagt, wann ein Fenster nach einer Handlung wieder steht. Verglichen werden winzige Graubilder. Tut sich nichts, wartet er eine knappe Drittelsekunde auf den Anfang; bewegt es sich, bis zwei Bilder gleich sind.
/// </summary>
public sealed class Ruhemesser(byte[] vorher)
{
    public const int Anlauf = 320, Hoechstens = 1200, Takt = 45;
    private byte[]? letztes;
    private bool bewegt;
    private int gleich;
    /// <param name="ms">seit der Handlung</param>
    public bool Steht(byte[] bild, int ms)
    {
        if (Anders(vorher, bild)) bewegt = true;
        gleich = Anders(letztes ?? vorher, bild) ? 0 : gleich + 1;
        letztes = bild;
        return ms >= Hoechstens || (bewegt ? gleich >= 2 : ms >= Anlauf);
    }
    /// <summary>Eine blinkende Schreibmarke ist keine Bewegung.</summary>
    public static bool Anders(byte[] a, byte[] b)
    {
        if (a.Length != b.Length) return true;
        var n = 0;
        for (var i = 0; i < a.Length; i++) if (Math.Abs(a[i] - b[i]) > 9 && ++n > 3) return true;
        return false;
    }
}

/// <summary>Die kleine Form, solange Leo bedient: eine flache Leiste oben in der Mitte, auf Wunsch in einer der beiden oberen Ecken. Höher als nötig verdeckte sie, woran er arbeitet.</summary>
public static class Arbeitsform
{
    public const double B = 460, H = 76, Rand = 10;
    public const string Mitte = "mitte", Links = "links", Rechts = "rechts";
    public static string Gemerkt(string? t) => t is Links or Rechts ? t : Mitte;
    /// <param name="f">nutzbarer Bereich des Bildschirms</param>
    public static Feld Lage(string wo, Feld f)
    {
        var b = Math.Min(B, Math.Max(0, f.B - 2 * Rand));
        return new(wo switch { Links => f.X + Rand, Rechts => f.Rechts - Rand - b, _ => f.X + (f.B - b) / 2 }, f.Y + Rand, b, H);
    }
    /// <summary>Losgelassen: Er rastet dort ein, wo er am nächsten liegt.</summary>
    public static string Naechste(Feld r, Feld f) => new[] { Mitte, Links, Rechts }.MinBy(w => Math.Abs(Lage(w, f).MitteX - r.MitteX))!;
    /// <summary>Von oben herein und nach oben hinaus.</summary>
    public static Feld Daneben(Feld r) => r with { Y = r.Y - 26 };
}

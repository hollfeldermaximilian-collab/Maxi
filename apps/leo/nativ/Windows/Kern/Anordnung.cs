namespace Leo;

/// <summary>Wo ein Fenster liegt, unabhängig von der Größe des Bildschirms: Anteile des nutzbaren Bereichs, 0 bis 1. Gegenstück: <c>Anordnung.swift</c>.</summary>
public static class Anordnung
{
    public static readonly string[] Arten = ["normal", "gross", "vollbild", "klein"];
    public static Feld Anteil(Feld f, Feld schirm)
    {
        static double r(double v) => Math.Round(v, 4);
        return new(r((f.X - schirm.X) / schirm.B), r((f.Y - schirm.Y) / schirm.H), r(f.B / schirm.B), r(f.H / schirm.H));
    }
    /// <summary>Zurück auf einen Bildschirm, der inzwischen kleiner sein kann: Das Fenster bleibt ganz darin und wird nie winzig.</summary>
    public static Feld Rahmen(Feld anteil, Feld schirm)
    {
        double b = Math.Clamp(anteil.B * schirm.B, Math.Min(200, schirm.B), schirm.B), h = Math.Clamp(anteil.H * schirm.H, Math.Min(120, schirm.H), schirm.H);
        return new(Math.Round(Math.Clamp(schirm.X + anteil.X * schirm.B, schirm.X, schirm.Rechts - b)), Math.Round(Math.Clamp(schirm.Y + anteil.Y * schirm.H, schirm.Y, schirm.Unten - h)), Math.Round(b), Math.Round(h));
    }
    /// <summary>Der Bildschirm, auf dem das meiste vom Fenster liegt, sonst der nächste.</summary>
    public static int Schirm(Feld f, IReadOnlyList<Feld> schirme)
    {
        double teil(Feld s) => Math.Max(0, Math.Min(f.Rechts, s.Rechts) - Math.Max(f.X, s.X)) * Math.Max(0, Math.Min(f.Unten, s.Unten) - Math.Max(f.Y, s.Y));
        double fern(Feld s) => Math.Pow(f.MitteX - s.MitteX, 2) + Math.Pow(f.MitteY - s.MitteY, 2);
        return Enumerable.Range(0, schirme.Count).OrderByDescending(i => teil(schirme[i])).ThenBy(i => fern(schirme[i])).First();
    }
    /// <summary>Fehlt der gemerkte Bildschirm, kommt das Fenster auf den letzten, den es noch gibt.</summary>
    public static int Gibt(int schirm, int zahl) => Math.Clamp(schirm, 0, zahl - 1);

    /// <summary>Was die Seite schickt, auf das Nötige gebracht. Unsinn wirft er, statt zu raten.</summary>
    public sealed record Eintrag(string Programm, int Nr, int Schirm, string Wie, Feld Anteil)
    {
        public static Eintrag Lies(Wert w)
        {
            double zahl(string n) => w[n].Zahl is { } z && double.IsFinite(z) && z is >= -1 and <= 2 ? z : throw LeoFehler.Fehler("Dieser Fensterplatz ist unlesbar.");
            var wie = w["wie"].Wort ?? "normal";
            if (!Arten.Contains(wie) || w["programm"].Wort is not { Length: <= 200 } p) throw LeoFehler.Fehler("Dieser Fensterplatz ist unlesbar.");
            return new(p, (int)Math.Clamp(w["nr"].Zahl ?? 0, 0, 40), (int)Math.Clamp(w["schirm"].Zahl ?? 0, 0, 15), wie, wie == "normal" ? new(zahl("x"), zahl("y"), zahl("b"), zahl("h")) : default);
        }
    }
}

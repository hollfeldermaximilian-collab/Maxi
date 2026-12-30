namespace Ion;

/// <summary>Ein Bildschirm in echten Bildpunkten. Links oder über dem Hauptbildschirm sind die Koordinaten negativ.</summary>
/// <param name="Ganz">die ganze Fläche</param><param name="Frei">ohne Taskleiste</param><param name="Mal">Vergrößerung, 1,5 bei 150 %</param>
public sealed record Bildflaeche(string Name, Feld Ganz, Feld Frei, bool Haupt, double Mal);

/// <summary>Ein Bildschirm mit seinem Platz in der Reihe.</summary>
public sealed record Wandplatz(int Nr, int Von, Bildflaeche Schirm)
{
    /// <summary>Sagt der Seite, dass sie Hintergrund ist und welcher.</summary>
    public string Frage => $"?hintergrund={Nr}&von={Von}&haupt={(Schirm.Haupt ? 1 : 0)}";
    public Wert Stand => Wert.O(("nr", Nr), ("name", $"Bildschirm {Nr + 1}"), ("breite", Schirm.Ganz.B), ("hoehe", Schirm.Ganz.H), ("haupt", Schirm.Haupt));
}

public enum Verdeckung { Frei, Arbeitsflaeche, Ganz }

/// <summary>Das Rechnen für den lebendigen Hintergrund, ohne Windows.</summary>
public static class Wand
{
    /// <summary>Von links nach rechts, bei gleichem Anfang von oben nach unten. Gespiegelte Bildschirme zählen einmal.</summary>
    public static List<Wandplatz> Ordne(IEnumerable<Bildflaeche> schirme)
    {
        var l = schirme.Where(s => s.Ganz is { B: > 0, H: > 0 }).DistinctBy(s => s.Ganz).OrderBy(s => s.Ganz.X).ThenBy(s => s.Ganz.Y).ToList();
        return [.. l.Select((s, i) => new Wandplatz(i, l.Count, s))];
    }

    /// <summary>Lage im Fenster, in dem der Hintergrund hängt. Dessen Ursprung liegt links oben über allen Bildschirmen, nicht beim Hauptbildschirm.</summary>
    public static Feld Darin(Feld schirm, Feld traeger) => schirm with { X = schirm.X - traeger.X, Y = schirm.Y - traeger.Y };

    /// <summary>Verdeckt ein einzelnes Fenster den Bildschirm? Ein maximiertes lässt die Taskleiste frei, ein Vollbild nicht.</summary>
    public static Verdeckung Verdeckt(Bildflaeche s, IEnumerable<Feld> fenster)
    {
        var v = Verdeckung.Frei;
        foreach (var f in fenster)
        {
            if (Deckt(f, s.Ganz)) return Verdeckung.Ganz;
            if (Deckt(f, s.Frei)) v = Verdeckung.Arbeitsflaeche;
        }
        return v;
    }
    private static bool Deckt(Feld f, Feld z) => f.X <= z.X + 2 && f.Y <= z.Y + 2 && f.Rechts >= z.Rechts - 2 && f.Unten >= z.Unten - 2;
}

/// <summary>Wann ein Hintergrundfenster ruht. Verdecken gilt erst nach einer knappen Sekunde, damit ein Wechsel zwischen zwei Fenstern nichts anhält; frei gilt sofort.</summary>
public sealed class Wandruhe
{
    public const double Bedenkzeit = 0.8;
    private DateTime? seit;
    private Verdeckung gilt;

    /// <param name="unsichtbar">gesperrt oder Bildschirm aus</param><param name="sparsam">Stromsparmodus</param>
    /// <returns><c>Ruhe</c>: Die Seite soll stillhalten. <c>Schlaf</c>: Es ist gar nichts zu sehen, sie darf ganz anhalten.</returns>
    public (bool Ruhe, bool Schlaf) Pruefe(Verdeckung v, bool unsichtbar, bool sparsam, DateTime jetzt)
    {
        if (v <= gilt) (gilt, seit) = (v, null);
        else if (seit is not { } s) seit = jetzt;
        else if ((jetzt - s).TotalSeconds >= Bedenkzeit) (gilt, seit) = (v, null);
        var schlaf = unsichtbar || gilt == Verdeckung.Ganz;
        return (schlaf || sparsam || gilt != Verdeckung.Frei, schlaf);
    }
}

/// <summary>Was ein Fenster beim Schlafen verpasst: je Art nur der letzte Stand. Zur selben Art gehören Nachrichten mit denselben Feldern und demselben <c>art</c>.</summary>
public sealed class Verpasst
{
    private readonly List<(string Art, Wert Daten)> liste = [];
    public void Merke(Wert d)
    {
        var art = string.Join(' ', d.Felder.Keys.Order(StringComparer.Ordinal)) + "|" + d["art"].Text;
        liste.RemoveAll(p => p.Art == art);
        liste.Add((art, d));
        if (liste.Count > 40) liste.RemoveAt(0);
    }
    public IReadOnlyList<Wert> Alle => [.. liste.Select(p => p.Daten)];
    public List<Wert> Nimm() { var l = Alle.ToList(); liste.Clear(); return l; }
}

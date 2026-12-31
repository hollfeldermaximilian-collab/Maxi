namespace Leo;

/// <summary>Die verbundenen Kalender: Adressen liegen beim Aufrufer sicher verwahrt, hinaus gehen nur Namen und Termine.</summary>
/// <param name="lies">holt die verwahrte Liste</param>
/// <param name="setze">verwahrt sie; <c>null</c> löscht</param>
public sealed class Kalendersammlung(Huelle huelle, Func<string?> lies, Action<string?> setze, HttpMessageHandler? transport = null)
{
    private readonly Kalenderblatt blatt = new(transport);
    private readonly HashSet<string> stumm = [];

    private List<(string Adresse, string Name)> Alle() => [.. (Wert.Versuche(lies() ?? "[]")?.Elemente ?? []).Select(w => (w["adresse"].Text ?? "", w["name"].Text ?? "Kalender")).Where(k => k.Item1.Length > 0)];
    private void Merke(List<(string Adresse, string Name)> l) => setze(l.Count == 0 ? null : Wert.Liste(l.Select(k => Wert.O(("adresse", k.Adresse), ("name", k.Name)))).Json());
    public Wert Stand() => Wert.O(("kalender", Wert.Liste(Alle().Select(k => Wert.O(("name", k.Name), ("fehlt", stumm.Contains(k.Adresse)))))));

    /// <summary>Gilt erst als verbunden, wenn der Kalender wirklich gelesen wurde.</summary>
    public async Task<Wert> Verbinde(string eingabe)
    {
        var u = Kalenderblatt.Adresse(eingabe);
        var l = Alle();
        if (l.Exists(k => k.Adresse == u.AbsoluteUri)) throw LeoFehler.Fehler("Dieser Kalender ist schon verbunden.");
        if (l.Count >= Kalenderblatt.Kalender) throw LeoFehler.Fehler($"Mehr als {Kalenderblatt.Kalender} Kalender lese ich nicht. Trenne zuerst einen.");
        var name = Kalenderblatt.Name(await blatt.Hole(u, true));
        for (var (stamm, i) = (name, 2); l.Exists(k => string.Equals(k.Name, name, StringComparison.OrdinalIgnoreCase)); i++) name = $"{stamm} {i}";
        Merke([.. l, (u.AbsoluteUri, name)]);
        huelle.Melde("kalender.neu");
        return Wert.O(("name", name), ("kalender", Stand()["kalender"]));
    }
    /// <summary>Ohne Namen alle.</summary>
    public Wert Trenne(string? name)
    {
        var l = Alle();
        var weg = name is null ? l : l.FindAll(k => string.Equals(k.Name, name, StringComparison.OrdinalIgnoreCase));
        if (weg.Count == 0) throw LeoFehler.NichtDa(l.Count == 0 ? "Es ist kein Kalender verbunden." : "So heißt keiner der verbundenen Kalender.");
        Merke([.. l.Except(weg)]);
        foreach (var k in weg) stumm.Remove(k.Adresse);
        blatt.Vergiss();
        huelle.Melde("kalender.neu");
        return Stand();
    }

    public async Task<Wert> Lies(Wert a)
    {
        var l = Alle();
        if (l.Count == 0) throw LeoFehler.NichtDa("Es ist kein Kalender verbunden.");
        var von = Zeit.Lies(a["von"]) ?? DateTimeOffset.Now.Date;
        var bis = Zeit.Lies(a["bis"]) ?? von.AddDays(7);
        if (bis <= von) return Wert.Liste([]);
        if (bis > von.AddDays(400)) bis = von.AddDays(400);
        LeoFehler? letzter = null;
        var teile = await Task.WhenAll(l.Select(async k =>
        {
            // Zerlegt wird neben dem Hauptfaden: Ein Kalender mit vielen Jahren darf das Hologramm nicht anhalten.
            try { var b = await blatt.Hole(new(k.Adresse), a["frisch"].Ja == true); var t = await Task.Run(() => { lock (b) return Kalenderblatt.Termine(b, von, bis, name: k.Name).ToList(); }); return (k.Adresse, Gut: true, T: t); }
            catch (LeoFehler e) { letzter = e; return (k.Adresse, Gut: false, T: []); }
        }));
        var neu = false;
        foreach (var t in teile) neu |= t.Gut ? stumm.Remove(t.Adresse) : stumm.Add(t.Adresse);
        if (neu) huelle.Melde("kalender.stand", Stand());
        if (!teile.Any(t => t.Gut)) throw letzter!;
        return Wert.Liste(teile.SelectMany(t => t.T).OrderBy(t => t["beginn"].Text, StringComparer.Ordinal).Take(Kalenderblatt.Hoechstens));
    }
}

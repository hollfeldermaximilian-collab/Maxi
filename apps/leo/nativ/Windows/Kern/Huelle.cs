namespace Leo;

/// <summary>Was die App der Seite anbietet. Was hier nicht angemeldet ist, steht nicht in <c>kann</c>, und die Seite bietet es nicht an.</summary>
public sealed class Huelle(string art)
{
    private readonly Dictionary<string, Func<Wert, Task<Wert>>> dienste = [];
    private readonly List<Action<string, Wert>> hoerer = [];
    public string Art { get; } = art;
    public IReadOnlyList<string> Kann => [.. dienste.Keys.Order(StringComparer.Ordinal)];
    /// <summary>Wohin Ereignisse gehen: in die Seite.</summary>
    public Action<string, Wert> Ziel { get; set; } = static (_, _) => { };
    /// <summary>Bringt einen Ruf auf den Hauptfaden. In Prüfungen gleich an Ort und Stelle.</summary>
    public Action<Action> Hauptfaden { get; set; } = static f => f();

    public void Biete(string name, Func<Wert, Task<Wert>> f) => dienste[name] = f;
    public void Biete(string name, Func<Wert, Wert> f) => dienste[name] = a => Task.FromResult(f(a));
    /// <summary>Für den Selbsttest: ersetzt, was hinausginge.</summary>
    public void Sperre(string name, Func<Wert, Task<Wert>> f) { if (dienste.ContainsKey(name)) dienste[name] = f; }

    public async Task<Wert> Tu(string name, Wert args)
    {
        if (!dienste.TryGetValue(name, out var f)) throw LeoFehler.NichtDa("Das kann dieses Gerät nicht.");
        try { return await f(args); }
        catch (Exception e) when (e is not LeoFehler) { if (e is not OperationCanceledException) Protokoll.Fehler(name, e); throw LeoFehler.Aus(e); }
    }
    public void Hoere(Action<string, Wert> f) => hoerer.Add(f);
    public void Melde(string name, Wert daten = default) { var d = daten.IstNichts ? Wert.Leer : daten; foreach (var f in hoerer.ToArray()) f(name, d); Ziel(name, d); }
    /// <summary>Von jedem Faden aus.</summary>
    public void MeldeSpaeter(string name, Wert daten) => Hauptfaden(() => Melde(name, daten));
}

/// <summary>Kleine Einstellungen der App selbst: Tastenkürzel, Platz, Zustand des Mikrofons. Eine Datei, sofort geschrieben.</summary>
public sealed class Merker
{
    private readonly string? datei;
    private readonly Lock sperre = new();
    private Wert alles = Wert.Leer;

    /// <param name="datei"><c>null</c> hält alles nur im Speicher (Prüfungen).</param>
    public Merker(string? datei)
    {
        this.datei = datei;
        if (datei is not null && File.Exists(datei)) try { alles = Wert.Versuche(File.ReadAllBytes(datei)) is { IstObjekt: true } w ? w : Wert.Leer; } catch (IOException) { }
    }
    public string? Text(string k) { lock (sperre) return alles[k].Text; }
    public double? Zahl(string k) { lock (sperre) return alles[k].Zahl; }
    public bool Ja(string k, bool sonst = false) { lock (sperre) return alles[k].Ja ?? sonst; }
    public void Setze(string k, Wert v)
    {
        lock (sperre)
        {
            if (alles[k] == v) return;
            alles = alles.Mit(k, v);
            if (datei is null) return;
            try { Dateien.Schreibe(datei, alles.Daten(true)); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Protokoll.Fehler("Merker", e); }
        }
    }
}

public static class Dateien
{
    /// <summary>Erst daneben schreiben, dann tauschen: Nach einem Absturz gibt es die alte oder die neue Fassung, nie eine halbe.</summary>
    public static void Schreibe(string pfad, ReadOnlySpan<byte> daten)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(pfad)!);
        var neben = pfad + ".neu";
        using (var s = new FileStream(neben, FileMode.Create, FileAccess.Write, FileShare.None)) { s.Write(daten); s.Flush(true); }
        File.Move(neben, pfad, true);
    }
    /// <summary>Kennzeichnet eine Datei als von außen gekommen, wie es Browser und Mailprogramme tun. Office öffnet sie dann in der geschützten Ansicht.</summary>
    public static void VonFremden(string pfad)
    {
        if (!OperatingSystem.IsWindows()) return;
        try { File.WriteAllText(pfad + ":Zone.Identifier", "[ZoneTransfer]\r\nZoneId=3\r\n"); }
        // Ein USB-Stick mit FAT kennt solche Vermerke nicht.
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or NotSupportedException or ArgumentException) { }
    }
}

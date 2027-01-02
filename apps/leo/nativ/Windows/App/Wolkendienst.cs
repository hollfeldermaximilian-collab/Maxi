namespace Leo;

/// <summary>
/// Das gemeinsame Gedächtnis von PC und Mac (<see cref="Wolke"/> im Kern). Den Ordner wählt der Nutzer im Fenster von Windows, die Seite kann keinen Pfad nennen.
/// Das Kennwort liegt nur verschlüsselt auf diesem Gerät und erscheint nur in Fenstern von Windows: nie in der Seite, nie im Chat, nie im Ordner.
/// </summary>
internal sealed class Wolkendienst : IDisposable
{
    private readonly Huelle h;
    private readonly Ablage ablage;
    private readonly System.Windows.Forms.Timer takt = new() { Interval = 60_000 }, bald = new();
    private Wolke? wolke;
    private Wolke.Lauf? lauf;
    private string fehler = "";
    private double zuletzt;
    private DateTime geschrieben = DateTime.MinValue;
    private bool gleicht, nochmal, amEnde;

    public Wolkendienst(Huelle h, Ablage ablage)
    {
        (this.h, this.ablage) = (h, ablage);
        h.Biete("wolke.stand", _ => Stand());
        h.Biete("wolke.waehlen", async _ => { await Waehle(); return Stand(); });
        h.Biete("wolke.jetzt", async _ => { Verlange(); await Gleiche(); return Stand(); });
        h.Biete("wolke.kennwort", _ => { Verlange(); Zeige(Schluesselbund.Text("wolke") ?? throw LeoFehler.NichtDa("Das Kennwort liegt nicht mehr auf diesem Gerät."), false); return Stand(); });
        h.Biete("wolke.aus", a => { Aus(a["loeschen"].Ja == true); return Stand(); });
        takt.Tick += async (_, _) => await Gleiche();
        bald.Tick += async (_, _) => { bald.Stop(); await Gleiche(); };
    }
    private void Verlange() { if (wolke is null) throw LeoFehler.NichtDa("Es ist noch kein gemeinsamer Ordner gewählt."); }

    /// <summary>Nach dem Start: an der Stelle weiter, an der es zuletzt aufgehört hat.</summary>
    public async void Starte()
    {
        try
        {
            if (Orte.Merker.Text("wolke.ordner") is not { Length: > 0 } ordner || Schluesselbund.Text("wolke") is not { } wort) return;
            var schloss = await Task.Run(() => new Wolkenschloss(wort));
            if (amEnde || wolke is not null) return;
            Richte(ordner, schloss);
            await Gleiche();
        }
        catch (LeoFehler e) { fehler = e.Satz; }
    }
    /// <summary>Eigene Änderungen gehen gesammelt hoch: zwanzig Sekunden nach der letzten, höchstens einmal in der Minute.</summary>
    public void Geaendert(string liste, bool fremd)
    {
        if (fremd || wolke is null || amEnde || Ablage.NurHier.Contains(liste)) return;
        bald.Stop();
        bald.Interval = (int)Math.Clamp((geschrieben.AddSeconds(60) - DateTime.UtcNow).TotalMilliseconds, 20_000, 60_000);
        bald.Start();
    }

    private Wert Stand() => wolke is not { } w ? Wert.O(("an", false), ("fehler", fehler)) : Wert.O(("an", true), ("ort", Ort(w.Ordner)),
        ("andere", Wert.Liste((lauf?.Geraete ?? []).Select(a => Wert.O(("name", a.Name), ("stand", a.Stand))))), ("zuletzt", zuletzt), ("wartet", lauf?.Wartet ?? 0), ("fremd", lauf?.Fremd ?? 0), ("fehler", fehler));
    /// <summary>„OneDrive“ statt eines Pfades: Der verriete der Seite den Namen des Nutzers.</summary>
    internal static string Ort(string p) =>
        new[] { ("iCloudDrive", "iCloud Drive"), ("iCloud Drive", "iCloud Drive"), ("OneDrive", "OneDrive"), ("Google Drive", "Google Drive"), ("GoogleDrive", "Google Drive"), ("Meine Ablage", "Google Drive"), ("Dropbox", "Dropbox"), ("Nextcloud", "Nextcloud") }
            .FirstOrDefault(x => p.Contains(x.Item1, StringComparison.OrdinalIgnoreCase)).Item2 ?? "ein Ordner auf diesem PC";

    private async Task Waehle()
    {
        var ordner = Wolke.Platz(Dialoge.Ordner($"Welchen Cloud-Ordner haben beide Geräte? Darin lege ich den Ordner „{Wolke.Ordnername}“ an."));
        try { Directory.CreateDirectory(ordner); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { throw LeoFehler.NichtErlaubt("In diesen Ordner darf ich nicht schreiben."); }
        // Liegt dort schon das Gedächtnis des anderen Geräts, gilt dessen Kennwort.
        var da = Wolke.Fremde(ordner, $"gedaechtnis-{Kennung()}.leo");
        var neu = da.Count == 0;
        var wort = neu ? Wolke.Kennwort() : Dialoge.Geheim("Kennwort des gemeinsamen Gedächtnisses", "In diesem Ordner liegt schon das Gedächtnis eines anderen Geräts. Dort zeigt L.E.O. das Kennwort, wenn Sie sagen: „Zeig mir das Kennwort vom gemeinsamen Gedächtnis.“", "xxxx-xxxx-xxxx-xxxx", 40) ?? throw LeoFehler.Abgebrochen;
        var schloss = await Task.Run(() => new Wolkenschloss(wort));
        // Geprüft wird, bevor etwas gilt.
        if (!neu)
        {
            var lesbar = await Task.Run(() => da.Select(p => { try { return (bool?)(schloss.Auf(File.ReadAllBytes(p), Path.GetFileName(p)) is not null); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; } }).OfType<bool>().ToList());
            if (lesbar.Count > 0 && !lesbar.Contains(true)) throw new LeoFehler("kennwort", "Dieses Kennwort öffnet das Gedächtnis dort nicht.");
        }
        Schluesselbund.Setze("wolke", wort);
        Orte.Merker.Setze("wolke.ordner", ordner);
        (fehler, lauf) = ("", null);
        Richte(ordner, schloss);
        await Gleiche();
        if (neu) Zeige(wort, true);
    }
    private static void Zeige(string wort, bool neu) => Dialoge.Hinweis(wort, (neu ? "Das ist das Kennwort für Ihr gemeinsames Gedächtnis. " : "") + "Auf dem anderen Gerät wählen Sie denselben Cloud-Ordner und geben dort dieses Kennwort einmal ein. Ohne das Kennwort kann niemand die Dateien im Ordner lesen.");

    private void Aus(bool loeschen)
    {
        takt.Stop();
        bald.Stop();
        if (loeschen && wolke is { } w && Path.Combine(w.Ordner, w.Eigene) is var pfad && File.Exists(pfad))
            Dateidienst.InDenPapierkorb(pfad);
        Schluesselbund.Setze("wolke", null);
        foreach (var k in (string[])["wolke.ordner", "wolke.fuer", "wolke.abdruck", "wolke.zeit", "wolke.zuletzt"]) Orte.Merker.Setze(k, Wert.Nichts);
        (wolke, lauf, fehler, zuletzt) = (null, null, "", 0);
    }
    private static string Kennung()
    {
        if (Orte.Merker.Text("wolke.kennung") is { } k && Wolke.IstDatei($"gedaechtnis-{k}.leo")) return k;
        var neu = Guid.NewGuid().ToString("N")[..10];
        Orte.Merker.Setze("wolke.kennung", neu);
        return neu;
    }

    private void Richte(string ordner, Wolkenschloss schloss)
    {
        var m = Orte.Merker;
        var alt = m.Text("wolke.fuer") == ordner;
        zuletzt = alt ? m.Zahl("wolke.zuletzt") ?? 0 : 0;
        var zettel = alt ? new Wolke.Merkzettel(m.Text("wolke.abdruck") ?? "", m.Zahl("wolke.zeit") ?? 0) : null;
        m.Setze("wolke.fuer", ordner);
        wolke = new(ordner, Kennung(), "PC", ablage, schloss, zettel);
        takt.Start();
    }
    /// <summary>Gelesen und geschrieben wird abseits vom Hauptfaden: Ein Cloud-Ordner kann sich Zeit lassen.</summary>
    private async Task Gleiche()
    {
        if (wolke is not { } w || amEnde) return;
        if (gleicht) { nochmal = true; return; }
        gleicht = true;
        var (vorher, satz) = (lauf, "");
        Wolke.Lauf? l = null;
        try { l = await Task.Run(w.Gleiche); }
        catch (LeoFehler e) { satz = e.Satz; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Protokoll.Fehler("Gemeinsames Gedächtnis", e); satz = "Der Abgleich ging gerade nicht."; }
        finally { gleicht = false; }
        if (amEnde || !ReferenceEquals(wolke, w)) return;
        var melden = satz != fehler;
        fehler = satz;
        if (l is not null)
        {
            (lauf, zuletzt) = (l, Zeit.Ms());
            if (l.Geschrieben) geschrieben = DateTime.UtcNow;
            Orte.Merker.Setze("wolke.zuletzt", zuletzt);
            Orte.Merker.Setze("wolke.abdruck", w.Zettel.Abdruck);
            Orte.Merker.Setze("wolke.zeit", w.Zettel.Zeit);
            melden |= l.Neu > 0 || l.Doppelt > 0 || vorher?.Geraete.Count != l.Geraete.Count || vorher?.Fremd != l.Fremd;
        }
        if (melden) h.Melde("wolke.neu", Stand());
        if (nochmal) { nochmal = false; Geaendert("", false); }
    }
    public void Dispose() { amEnde = true; takt.Dispose(); bald.Dispose(); }
}

using System.Collections.Concurrent;

namespace Leo;

/// <summary>Rechnet Text in Ton, auf dem Gerät. Nur von einem Faden zugleich gerufen.</summary>
public interface ISprecher
{
    Stimmwahl Wahl { get; }
    /// <param name="angleichen">Weicht das Stück im Tempo deutlich vom Mittel ab, wird es noch einmal gerechnet. Nur verlangen, wenn dafür Zeit ist.</param>
    float[] Rede(string text, int stimme, double tempo, double hoehe, string sprache, int? schritte = null, bool angleichen = false);
}
/// <summary>Eine Stimme des Systems: ohne Modell und für Sprachen, die es nicht kann.</summary>
public interface IErsatzstimme
{
    IReadOnlySet<string> Sprachen { get; }
    Task<float[]> Rede(string text, double tempo, double hoehe, string sprache);
}

/// <summary>Ein eigener Faden, der eins nach dem anderen rechnet.</summary>
public sealed class Rechner : IDisposable
{
    private readonly BlockingCollection<Action> reihe = [];
    public Rechner(string name) => new Thread(() => { foreach (var f in reihe.GetConsumingEnumerable()) f(); }) { Name = name, IsBackground = true, Priority = ThreadPriority.AboveNormal }.Start();
    public Task<T> Tu<T>(Func<T> f)
    {
        var w = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        reihe.Add(() => { try { w.SetResult(f()); } catch (Exception e) { w.SetException(e); } });
        return w.Task;
    }
    public void Dispose() => reihe.CompleteAdding();
}

/// <summary>Leo spricht. Aufträge hängen sich hintereinander, das erste Stück klingt, während das zweite noch gerechnet wird. Regeln wie in <c>Stimme.swift</c>.</summary>
public sealed class Stimme : IDisposable
{
    private sealed class Auftrag { public required string Id, Sprache; public required Wert Stimme; public required double Tempo, Hoehe; public required Queue<Saetze.Stueck> Stuecke; }
    private sealed record Fertig(string Id, Saetze.Stueck Stueck, float[] Ton, double Pause, bool Letztes);
    private sealed record Spur(string Id, Saetze.Stueck Stueck, long Von, long Bis, bool Letztes);

    private readonly Huelle huelle;
    private readonly Func<bool> laeuft;
    private readonly IErsatzstimme? ersatz;
    private readonly Rechner rechner = new("Leo Stimme");
    private readonly Task<ISprecher?> laden;
    private ISprecher? sprecher;
    private bool laedt;
    public Band Band { get; } = new();

    private readonly List<Auftrag> offen = [];
    /// <summary>Gerechnet, aber noch nicht auf dem Band: Rechnet der PC knapp, sammelt sich hier der Vorrat für einen Anfang ohne Haken.</summary>
    private readonly Queue<Fertig> bereit = new();
    private readonly List<Spur> spuren = [];
    private readonly HashSet<string> begonnen = [];
    private readonly List<(DateTime Zeit, string Text)> gesagt = [];
    /// <summary>Rechenzeit je Sekunde Ton, gemessen.</summary>
    private double je;
    private DateTime seit = DateTime.UtcNow;
    private double? letztePause;
    private DateTime? wartet;
    private int lauf, gleich, gemeldet = -1;
    private bool rechnet, tickt, haelt, spricht;

    /// <summary>Leo beginnt oder hört auf zu sprechen. Das Ohr richtet sich danach und öffnet den Lautsprecher.</summary>
    public Action<bool> BeiWechsel { get; set; } = static _ => { };
    public bool Spricht { get => spricht; private set { if (spricht == value) return; spricht = value; BeiWechsel(value); } }

    /// <param name="laeuft">Kommt gerade wirklich Ton heraus?</param>
    /// <param name="lade">Lädt das Sprachmodell; läuft auf dem Rechenfaden.</param>
    public Stimme(Huelle h, Func<bool> laeuft, Func<ISprecher>? lade, IErsatzstimme? ersatz)
    {
        (huelle, this.laeuft, this.ersatz) = (h, laeuft, ersatz);
        laedt = lade is not null;
        laden = Lade(lade);
        h.Biete("stimme.sprich", a =>
        {
            Sprich(a["id"].Text ?? "", a["text"].Text ?? "", a["tempo"].Zahl ?? 1, a["hoehe"].Zahl ?? 1, a["sprecher"], Sprachen.Kuerzel(a["sprache"].Wort ?? "de"));
            if (a["laut"].Zahl is { } l) Stelle(l);
            return Wert.O(("id", a["id"]));
        });
        h.Biete("stimme.stopp", _ => { Stopp(); return Wert.Leer; });
        h.Biete("stimme.leise", a => { gedaempft = a["an"].Ja ?? true; Stelle(a["laut"].Zahl ?? eigen); return Wert.Leer; });
        h.Biete("stimme.halt", _ => { if (Spricht) { haelt = true; Band.Halte(true); } return Wert.Leer; });
        h.Biete("stimme.weiter", _ => { Weiter(); return Wert.Leer; });
        h.Biete("stimme.liste", async _ =>
        {
            var s = await laden;
            var l = (ersatz?.Sprachen ?? new HashSet<string>()).Union(s is null ? [] : Sprachen.Eigene).Order(StringComparer.Ordinal);
            return Wert.O(("stimmen", Wert.Liste(s?.Wahl.Stimmen.Select(x => (Wert)x.Name) ?? [])), ("art", s is null ? "geraet" : "ion"), ("sprachen", Wert.Liste(l.Select(x => (Wert)x))));
        });
    }
    private async Task<ISprecher?> Lade(Func<ISprecher>? f)
    {
        if (f is null) return null;
        try
        {
            sprecher = await rechner.Tu(() =>
            {
                var s = f();
                // Einmal leer rechnen, dann ist beim ersten Satz alles warm.
                s.Rede("Ja.", 0, 1, 1, "de", 2);
                return s;
            });
        }
        catch (Exception e) { Protokoll.Fehler("Sprachmodell", e); }
        laedt = false;
        return sprecher;
    }
    /// <summary>Für den Selbsttest: rechnet einen Satz mit der eigenen Stimme, ohne ihn abzuspielen.</summary>
    public async Task<(float[] Ton, double Sekunden)?> Probe(string text)
    {
        if (await laden is not { } s) return null;
        var von = DateTime.UtcNow;
        var ton = await rechner.Tu(() => Saetze.Teile(text).SelectMany(x => Klang.Naht(s.Rede(x.Text, 0, 1, 1, "de"), Fluss.Pause(x.Pause, 1), Band.Rate).Ton).ToArray());
        return (ton, (DateTime.UtcNow - von).TotalSeconds);
    }

    private float eigen = 1;
    private bool gedaempft;
    /// <summary>So laut spricht Leo selbst, unabhängig vom Lautsprecher. Redet jemand dazwischen, wird es davon noch einmal deutlich leiser.</summary>
    private void Stelle(double laut) { eigen = (float)Math.Clamp(laut, 0.05, 1); Band.StelleStaerke(gedaempft ? 0.22f * eigen : eigen); }

    // ---- Befehle

    public void Sprich(string id, string text, double tempo = 1, double hoehe = 1, Wert stimme = default, string sprache = "de")
    {
        // Lieber sagen, dass es nicht geht, als Thailändisch mit einer deutschen Stimme vorzulesen.
        if (!(Sprachen.Eigene.Contains(sprache) && (sprecher is not null || laedt)) && ersatz?.Sprachen.Contains(sprache) != true) throw LeoFehler.NichtDa("Für diese Sprache hat dieser PC keine Stimme.");
        // Das allererste Stück kurz halten: Dann klingt es, bevor der Rest gerechnet ist.
        var s = Saetze.Teile(text, zuerst: offen.Count == 0 && bereit.Count == 0 && spuren.Count == 0 ? 110 : null);
        if (s.Count == 0) { huelle.Melde("stimme.beginnt", Wert.O(("id", id))); huelle.Melde("stimme.ende", Wert.O(("id", id))); return; }
        offen.Add(new() { Id = id, Stimme = stimme, Tempo = Math.Clamp(tempo, 0.6, 1.6), Hoehe = Math.Clamp(hoehe, 0.8, 1.25), Sprache = sprache, Stuecke = new(s) });
        Spricht = true;
        if (!laeuft()) { Stopp(); throw LeoFehler.NichtDa("Der Ton lässt sich gerade nicht öffnen."); }
        Rechne();
        Ticke();
    }
    public void Stopp()
    {
        lauf++;
        gleich++;
        offen.Clear();
        bereit.Clear();
        spuren.Clear();
        begonnen.Clear();
        letztePause = null;
        wartet = null;
        gemeldet = -1;
        haelt = rechnet = tickt = false;
        Band.Verwirf();
        gedaempft = false;
        Stelle(eigen);
        Spricht = false;
    }
    private void Weiter()
    {
        if (!haelt) return;
        haelt = false;
        if (spuren.FirstOrDefault(x => x.Bis > Band.Stelle) is { } s) Band.HoleAus(s.Von);
        Band.Halte(false);
        gedaempft = false;
        Stelle(eigen);
    }
    /// <summary>Was in den letzten fünfzehn Sekunden zu hören war, für den Vergleich mit dem Mikrofon.</summary>
    public string ZuletztGesagt => string.Join(' ', gesagt.Where(g => DateTime.UtcNow - g.Zeit < TimeSpan.FromSeconds(15)).Select(g => g.Text));

    // ---- Rechnen

    /// <summary>Rechnet Stück für Stück voraus, höchstens eine halbe Minute.</summary>
    private async void Rechne()
    {
        if (rechnet || offen.Count == 0) return;
        rechnet = true;
        var n = lauf;
        while (n == lauf && offen.Count > 0)
        {
            if (Band.Vorrat > 30) { await Task.Delay(300); continue; }
            var a = offen[0];
            var s = a.Stuecke.Dequeue();
            seit = DateTime.UtcNow;
            var ton = await Ton(s, a);
            if (n != lauf) return;
            if (a.Stuecke.Count == 0) offen.RemoveAt(0);
            seit = DateTime.UtcNow;
            bereit.Enqueue(new(a.Id, s, ton, Fluss.Pause(s.Pause, a.Tempo), a.Stuecke.Count == 0));
            GibFrei();
        }
        if (n == lauf) rechnet = false;
    }
    /// <summary>Bringt Gerechnetes auf das Band. Käme der PC sonst nicht nach, werden erst die Pausen zwischen den Sätzen etwas länger, dann beginnt die Rede später: lieber einmal warten als mittendrin abreißen.</summary>
    private void GibFrei()
    {
        gleich++;
        while (bereit.TryPeek(out var b))
        {
            var vorrat = Band.Vorrat;
            var steht = vorrat < 0.03;
            var atem = 0d;
            if (letztePause is not { } lp || Fluss.Satz(lp))
            {
                List<Fluss.Stueck> l = [.. bereit.Select(x => new Fluss.Stueck((double)x.Ton.Length / Band.Rate, x.Pause, true)), .. offen.SelectMany(a => a.Stuecke.Select(x => new Fluss.Stueck(Fluss.Dauer(x.Text, a.Tempo), Fluss.Pause(x.Pause, a.Tempo), false)))];
                var p = Fluss.Plan(l, je * 1.15, (DateTime.UtcNow - seit).TotalSeconds, steht ? 0 : vorrat, !steht && letztePause is not null);
                if (steht)
                {
                    wartet ??= DateTime.UtcNow;
                    if (p.Warte > 0.04 && (DateTime.UtcNow - wartet.Value).TotalSeconds < Fluss.Warten) { Spaeter(Math.Min(0.12, p.Warte)); return; }
                }
                else atem = p.Atem;
            }
            var (ton, pause) = Klang.Naht(b.Ton, b.Pause, Band.Rate);
            var davor = (int)(atem * Band.Rate);
            if (Band.Schreibe([.. new float[davor], .. ton]) is not { } von) { Spaeter(0.2); return; }
            spuren.Add(new(b.Id, b.Stueck, von + davor, von + davor + ton.Length - pause, b.Letztes));
            bereit.Dequeue();
            letztePause = b.Pause;
            wartet = null;
        }
    }
    private async void Spaeter(double s) { var (n, g) = (lauf, gleich); await Task.Delay(TimeSpan.FromSeconds(s)); if (n == lauf && g == gleich) GibFrei(); }

    private async Task<float[]> Ton(Saetze.Stueck s, Auftrag a)
    {
        // Beim Start höchstens vier Sekunden auf das Modell warten.
        for (var i = 0; i < 80 && laedt; i++) await Task.Delay(50);
        try
        {
            if (sprecher is not { } w || !Sprachen.Eigene.Contains(a.Sprache)) return ersatz is null ? [] : await ersatz.Rede(s.Text, a.Tempo, a.Hoehe, a.Sprache);
            // Liegt genug auf dem Band, um notfalls zweimal zu rechnen, bekommt jedes Stück dasselbe Tempo.
            var ruhe = je > 0 && Band.Vorrat > 0.5 + 2.5 * je * (Fluss.Dauer(s.Text, a.Tempo) + Fluss.Rand);
            var (ton, zeit) = await rechner.Tu(() => { var von = DateTime.UtcNow; var t = w.Rede(s.Text, w.Wahl.Nummer(a.Stimme), a.Tempo, a.Hoehe, a.Sprache, angleichen: ruhe); return (t, (DateTime.UtcNow - von).TotalSeconds); });
            // Ein langsames Stück zählt sofort, danach klingt die Vorsicht langsam ab. Doppelt Gerechnetes misst nichts Neues.
            if (!ruhe && ton.Length > 0) je = Math.Max(zeit / ((double)ton.Length / Band.Rate + Fluss.Rand), je * 0.9);
            return ton;
        }
        catch (Exception e) { Protokoll.Fehler("Stimme", e); return []; }
    }

    // ---- Melden

    /// <summary>Zwanzigmal in der Sekunde: Stelle im Text, Pegel, Anfang und Ende.</summary>
    private async void Ticke()
    {
        if (tickt) return;
        tickt = true;
        var n = lauf;
        var stille = false;
        var tot = 0;
        while (n == lauf)
        {
            // Bleibt der Lautsprecher drei Sekunden weg, wartet niemand vergeblich auf das Ende.
            tot = laeuft() ? 0 : tot + 1;
            if (tot > 60) { var ids = spuren.Select(s => s.Id).Concat(bereit.Select(b => b.Id)).Concat(offen.Select(a => a.Id)).Distinct().ToList(); Stopp(); foreach (var id in ids) huelle.Melde("stimme.ende", Wert.O(("id", id))); return; }
            var p = Band.Stelle;
            while (n == lauf && spuren.Count > 0 && p >= spuren[0].Von)
            {
                var s = spuren[0];
                if (begonnen.Add(s.Id)) { gemeldet = -1; huelle.Melde("stimme.beginnt", Wert.O(("id", s.Id))); }
                if (gesagt.Count == 0 || gesagt[^1].Text != s.Stueck.Text) { gesagt.Add((DateTime.UtcNow, s.Stueck.Text)); if (gesagt.Count > 40) gesagt.RemoveRange(0, 20); huelle.Melde("stimme.satz", Wert.O(("text", s.Stueck.Text))); } else gesagt[^1] = (DateTime.UtcNow, s.Stueck.Text);
                var anteil = s.Bis <= s.Von ? 1 : (double)(p - s.Von) / (s.Bis - s.Von);
                var z = Saetze.Stelle(s.Stueck, anteil);
                if (z != gemeldet) { gemeldet = z; huelle.Melde("stimme.stelle", Wert.O(("id", s.Id), ("zeichen", z))); }
                if (anteil < 1) break;
                spuren.RemoveAt(0);
                if (s.Letztes) { begonnen.Remove(s.Id); huelle.Melde("stimme.ende", Wert.O(("id", s.Id))); }
            }
            if (n != lauf) return;
            var l = haelt ? 0 : Math.Round(Band.Pegel, 2);
            if (l > 0.01 || !stille) { huelle.Melde("stimme.pegel", Wert.O(("wert", l))); stille = l <= 0.01; }
            if (spuren.Count == 0 && bereit.Count == 0 && offen.Count == 0 && !rechnet) { tickt = false; Spricht = false; return; }
            await Task.Delay(50);
        }
    }
    public void Dispose() { Stopp(); rechner.Dispose(); }
}

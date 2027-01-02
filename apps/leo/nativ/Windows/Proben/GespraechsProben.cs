namespace Leo.Proben;

/// <summary>Ein Tonwerk ohne Geräte: Was gesprochen würde, landet in einer Liste, Mikrofonton kommt aus der Prüfung.</summary>
internal sealed class Tonattrappe : ITonwerk
{
    public Aufnahme Aufnahme { get; } = new();
    public Tonlage Lage { get; private set; }
    public List<Tonlage> Lagen { get; } = [];
    public bool Laeuft => Lage is Tonlage.Stimme or Tonlage.Gespraech;
    public bool MikrofonOffen => Lage is Tonlage.Lauschen or Tonlage.Gespraech;
    public string Freigabe { get; set; } = "erlaubt";
    public Task Frage() { Freigabe = "erlaubt"; return Task.CompletedTask; }
    public void Stelle(Tonlage l) { if (l != Lage) Lagen.Add(Lage = l); }
    public Action<string?> BeiMikrofon { get; set; } = static _ => { };
}
/// <summary>Erkennung aus der Prüfung: <c>Sag</c> liefert den Text zum laufenden Satz.</summary>
internal sealed class Erkennungsattrappe(Action<int, string, bool> melde) : IErkenner
{
    public int Nr; public int Begonnen, Verworfen; public string Text = ""; private bool offen;
    public void Beginne(int nr, float[] vorlauf) { (Nr, offen, Text) = (nr, true, ""); Begonnen++; }
    public void Nimm(float[] ton) { }
    public void Ende() { if (offen) { offen = false; melde(Nr, Text, true); } }
    public void Verwirf() { if (offen) { offen = false; Verworfen++; } }
    public void Sag(string t) { Text = t; melde(Nr, t, false); }
}
internal sealed class Wachattrappe : IRufwache { public bool? Naechstes; public int Gefragt; public bool? Nimm(float[] ton) { Gefragt++; var n = Naechstes; Naechstes = null; return n; } public void Leere() { } }
internal sealed class Sprechattrappe : ISprecher
{
    public Stimmwahl Wahl { get; } = new(Wert.Lies("""{"stimmen":[{"name":"Leo","klang":{"0":1}}]}"""));
    public List<string> Texte { get; } = [];
    public float[] Rede(string text, int stimme, double tempo, double hoehe, string sprache, int? schritte = null, bool angleichen = false) { lock (Texte) Texte.Add(text); return [.. Enumerable.Repeat(0.3f, Band.Rate / 5)]; }
}

public class GespraechsProben : IDisposable
{
    private readonly Huelle h = new("windows");
    private readonly Tonattrappe w = new();
    private readonly Merker m = new(null);
    private readonly Wachattrappe wache = new();
    private readonly Sprechattrappe sprecher = new();
    private readonly Stimme stimme;
    private Erkennungsattrappe e = null!;
    private readonly Ohr ohr;
    private readonly List<(string Name, Wert Daten)> da = [];
    private readonly Einfaden faden = new();

    public GespraechsProben()
    {
        h.Hauptfaden = f => faden.Post(_ => f(), null);
        h.Hoere((n, d) => { lock (da) da.Add((n, d)); });
        stimme = new(h, () => w.Laeuft, () => sprecher, null);
        ohr = new(h, w, stimme, m, wache, s => Task.FromResult<Func<Action<int, string, bool>, IErkenner>?>(s.StartsWith("de") ? f => e = new(f) : null));
    }
    public void Dispose() { stimme.Dispose(); faden.Dispose(); GC.SuppressFinalize(this); }

    private T Auf<T>(Func<T> f) => faden.Tu(f);
    private void Auf(Action f) => faden.Tu(() => { f(); return true; });
    private Wert Tu(string n, Wert a) => faden.TuAsync(() => h.Tu(n, a)).GetAwaiter().GetResult();
    private List<Wert> Alle(string n) { lock (da) return [.. da.Where(x => x.Name == n).Select(x => x.Daten)]; }
    private bool Bald(Func<bool> f, int ms = 3000) { for (var i = 0; i < ms / 10; i++) { if (Auf(f)) return true; Thread.Sleep(10); } return false; }
    private void Ton(double sek, float s) { for (var i = 0; i < sek * 50; i++) w.Aufnahme.Nimm([.. Enumerable.Range(0, 320).Select(k => k % 2 == 0 ? s : -s)]); Auf(() => { }); }

    [Fact]
    public void NurDerRufWecktUndNichtsAnderesKommtHeraus()
    {
        Auf(ohr.Richte);
        Assert.True(Bald(() => e is not null));
        Assert.Equal((Tonlage.Lauschen, true), (w.Lage, w.Aufnahme.NurRuf));
        Ton(0.5, 0.0002f); Ton(2, 0.2f); Ton(1.5, 0.0002f);
        // Ohne Ruf geht kein Ton an die Spracherkennung.
        Assert.Equal(0, e.Begonnen);
        Assert.Empty(Alle("ohr.text"));
        wache.Naechstes = true;
        Ton(0.02, 0.2f);
        Assert.Equal(1, e.Begonnen);
        Assert.Single(Alle("ohr.ruf"));
        Auf(() => e.Sag("Hey Leo, wie spät"));
        // Bis die Seite ihr Ohr öffnet, wartet der Text hier.
        Assert.Empty(Alle("ohr.text"));
        Tu("ohr.auf", Wert.O(("sprache", "de-DE")));
        Assert.Equal("wie spät", Alle("ohr.text")[^1]["text"].Wort);
        Auf(() => e.Text = "Hey Leo, wie spät ist es?");
        Ton(0.1, 0.2f); Ton(1.4, 0.0002f);
        Assert.Equal((Wert)"wie spät ist es?", Alle("ohr.text")[^1]["text"]);
        Assert.Equal(true, Alle("ohr.text")[^1]["fertig"].Ja);
        Assert.True(Alle("ohr.stand")[^1]["alles"].Ja);
        Tu("ohr.zu", Wert.Leer);
        Assert.False(Alle("ohr.stand")[^1]["alles"].Ja);
        Assert.True(w.Aufnahme.NurRuf);
    }
    [Fact]
    public void StummIstWirklichZu()
    {
        Auf(ohr.Richte);
        Auf(ohr.SchalteStumm);
        Assert.Equal((Tonlage.Aus, "stumm"), (w.Lage, m.Text("ohr")));
        Assert.Equal((Wert)"stumm", Alle("ohr.stand")[^1]["grund"]);
        Assert.Throws<LeoFehler>(() => Tu("ohr.auf", Wert.Leer));
        // Auch beim Sprechen bleibt das Mikrofon zu.
        Tu("stimme.sprich", Wert.O(("id", "a"), ("text", "Guten Tag.")));
        Assert.Equal(Tonlage.Stimme, w.Lage);
        Auf(ohr.SchalteStumm);
        Assert.Equal(Tonlage.Gespraech, w.Lage);
        w.Freigabe = "abgelehnt"; Auf(ohr.Richte);
        Assert.Equal("nicht_erlaubt", Assert.Throws<LeoFehler>(() => Tu("ohr.auf", Wert.Leer)).Code);
    }
    [Fact]
    public void AndereSprachenWerdenNichtVorgetaeuscht()
    {
        Tu("ohr.auf", Wert.O(("sprache", "fr-FR")));
        Assert.True(Bald(() => Alle("ohr.stand")[^1]["grund"].Wort == "sprache"));
    }
    [Fact]
    public void SprichtDerReiheNachUndMeldetStellen()
    {
        using var laeuft = new Lautsprecher(stimme.Band);
        Tu("stimme.sprich", Wert.O(("id", "a"), ("text", "Guten Abend. Es ist acht Uhr.")));
        Tu("stimme.sprich", Wert.O(("id", "b"), ("text", "Noch etwas?")));
        Assert.True(Auf(() => stimme.Spricht));
        Assert.True(Bald(() => Alle("stimme.ende").Count == 2, 6000));
        Assert.Equal(["a", "b"], Alle("stimme.beginnt").Select(x => x["id"].Wort));
        Assert.Equal(["a", "b"], Alle("stimme.ende").Select(x => x["id"].Wort));
        Assert.Equal(["Ja.", "Guten Abend.", "Es ist acht Uhr.", "Noch etwas?"], sprecher.Texte);
        Assert.Equal(29, Alle("stimme.stelle").Where(x => x["id"].Wort == "a").Max(x => x["zeichen"].Zahl));
        Assert.True(Bald(() => !stimme.Spricht));
        Assert.Contains("Guten Abend.", Auf(() => stimme.ZuletztGesagt));
        // Der Pegel ist eine Stichprobe. Stockt der Rechner gerade, geht sie ins Leere; dann spricht er noch einmal.
        bool laut() => Alle("stimme.pegel").Any(x => x["wert"].Zahl > 0.3);
        for (var i = 0; i < 5 && !laut(); i++)
        {
            var id = "p" + i;
            Tu("stimme.sprich", Wert.O(("id", id), ("text", "Guten Abend.")));
            Assert.True(Bald(() => Alle("stimme.ende").Any(x => x["id"].Wort == id), 6000));
        }
        Assert.True(laut());
        // Was niemand sprechen kann, wird gesagt statt falsch vorgelesen.
        Assert.Equal("nicht_da", Assert.Throws<LeoFehler>(() => Tu("stimme.sprich", Wert.O(("id", "c"), ("text", "Sawasdee"), ("sprache", "th")))).Code);
    }
    [Fact]
    public void StoppVerstummtSofortOhneEnde()
    {
        using var laeuft = new Lautsprecher(stimme.Band);
        Tu("stimme.sprich", Wert.O(("id", "a"), ("text", string.Concat(Enumerable.Repeat("Das ist ein Satz. ", 20)))));
        // Geprüft wird das Verstummen, nicht das Tempo: Ein voller Prüfrechner darf für den Anfang länger brauchen.
        Assert.True(Bald(() => Alle("stimme.beginnt").Count == 1, 15000));
        Tu("stimme.halt", Wert.Leer);
        Thread.Sleep(120);
        var steht = stimme.Band.Stelle;
        Thread.Sleep(150);
        Assert.Equal(steht, stimme.Band.Stelle);
        Tu("stimme.weiter", Wert.Leer);
        Assert.True(Bald(() => stimme.Band.Stelle > steht + 2000, 15000));
        Tu("stimme.stopp", Wert.Leer);
        Assert.False(Auf(() => stimme.Spricht));
        Assert.Equal(0, stimme.Band.Vorrat);
        Assert.Empty(Alle("stimme.ende"));
        // Eigene Worte im Mikrofon sind kein Ruf.
        Assert.True(Echo.IstEigenes("das ist ein Satz", Auf(() => stimme.ZuletztGesagt)));
    }
}

/// <summary>Spielt das Band in Echtzeit ab, wie es sonst der Tonfaden von Windows tut. Kommt er zu spät dran, holt er wie ein echter Lautsprecher nichts in einem Schwung nach.</summary>
internal sealed class Lautsprecher : IDisposable
{
    private volatile bool zu;
    public Lautsprecher(Band b) => new Thread(() => { var s = new float[441]; var u = System.Diagnostics.Stopwatch.StartNew(); for (long dran = 0; !zu;) { var jetzt = u.ElapsedMilliseconds; if (dran <= jetzt) { b.Spiele(s); dran = Math.Max(dran + 10, jetzt - 20); } else Thread.Sleep(2); } }) { IsBackground = true }.Start();
    public void Dispose() => zu = true;
}
/// <summary>Ein Hauptfaden wie im Fenster: Alles nach einem <c>await</c> läuft wieder hier.</summary>
internal sealed class Einfaden : SynchronizationContext, IDisposable
{
    private readonly System.Collections.Concurrent.BlockingCollection<(SendOrPostCallback, object?)> reihe = [];
    public Einfaden() => new Thread(() => { SetSynchronizationContext(this); foreach (var (f, s) in reihe.GetConsumingEnumerable()) f(s); }) { IsBackground = true }.Start();
    public override void Post(SendOrPostCallback d, object? state) { try { reihe.Add((d, state)); } catch (InvalidOperationException) { } }
    public T Tu<T>(Func<T> f) => TuAsync(() => Task.FromResult(f())).GetAwaiter().GetResult();
    public Task<T> TuAsync<T>(Func<Task<T>> f)
    {
        var w = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        Post(async _ => { try { w.SetResult(await f()); } catch (Exception e) { w.SetException(e); } }, null);
        return w.Task;
    }
    public void Dispose() => reihe.CompleteAdding();
}

using System.Diagnostics;
using Xunit.Abstractions;

namespace Leo.Proben;

/// <summary>
/// Der ganze Weg mit den echten Modellen: Leo spricht einen Satz, das Gehör hört ihn. Läuft nur, wenn LEO_PROBE_MODELLE auf einen Ordner mit
/// <c>stimme/</c>, <c>gehoer/</c> und <c>ruf.bin</c> zeigt (<c>bau/Teile</c>, siehe <c>skripte/bausteine.sh</c>). Der Rufkern liegt unter Windows als <c>ruf.dll</c> darüber, sonst als <c>libruf.so</c> darin.
/// </summary>
public class ModellProben(ITestOutputHelper aus)
{
    private static readonly string? ordner = Environment.GetEnvironmentVariable("LEO_PROBE_MODELLE");
    private static readonly Lazy<Sprecher> sprecher = new(() => new(Modellordner.Stimme(ordner!), Path.Combine(Path.GetTempPath(), "ion-probe-stimme.bin")));
    private static readonly Lazy<Gehoer> gehoer = new(() => new(Modellordner.Gehoer(ordner!)));

    static ModellProben()
    {
        if (ordner is null) return;
        System.Runtime.InteropServices.NativeLibrary.SetDllImportResolver(typeof(Rufkern).Assembly, (n, _, _) => n != "ruf" ? 0 : System.Runtime.InteropServices.NativeLibrary.Load(OperatingSystem.IsWindows() ? Path.GetFullPath(Path.Combine(ordner, "..", "ruf.dll")) : Path.Combine(ordner, "libruf.so")));
    }
    private static float[] Sag(string t) => new Wandler(Band.Rate, Aufnahme.Rate).Nimm([.. new float[8000], .. Saetze.Teile(t).SelectMany(x => Klang.Naht(sprecher.Value.Rede(x.Text, 0, 1, 1, "de"), Fluss.Pause(x.Pause, 1), Band.Rate).Ton), .. new float[Band.Rate * 2]]);
    /// <summary>Etwas Rauschen darunter, wie es jedes Mikrofon hat.</summary>
    private static float[] Rausche(float[] t) { var z = new Random(7); return [.. t.Select(v => v * 0.6f + (float)(z.NextDouble() - 0.5) * 0.002f)]; }

    [Fact]
    public async Task StimmeZuTextUndZurueck()
    {
        if (ordner is null) return;
        string[] saetze = ["Wie wird das Wetter morgen in Hamburg?", "Bitte erinnere mich um halb acht an den Zahnarzt.", "Öffne den Kalender und lies mir die Termine vor."];
        var baue = await gehoer.Value.Waehle("de-DE");
        Assert.NotNull(baue);
        Assert.Null(await gehoer.Value.Waehle("fr-FR"));
        foreach (var satz in saetze)
        {
            var u = Stopwatch.StartNew();
            var ton = Sag(satz);
            var rechnen = u.Elapsed.TotalSeconds;
            var fertig = new TaskCompletionSource<string>();
            var zwischen = 0;
            var a = new Aufnahme { Erkenner = baue((_, t, f) => { if (f) fertig.TrySetResult(t); else zwischen++; }) };
            u.Restart();
            foreach (var s in Rausche(ton).Chunk(320)) { a.Nimm(s); if (a.Spricht) await Task.Delay(4); }
            var text = await fertig.Task.WaitAsync(TimeSpan.FromSeconds(60));
            aus.WriteLine($"{ton.Length / 16000.0:0.0} s Ton, gerechnet in {rechnen:0.00} s, gehört in {u.Elapsed.TotalSeconds:0.00} s, {zwischen} Zwischenstände: {text}");
            string[] worte(string t) => [.. new string([.. t.ToLowerInvariant().Where(c => char.IsLetter(c) || c == ' ')]).Split(' ', StringSplitOptions.RemoveEmptyEntries)];
            Assert.True(worte(satz).Count(worte(text).Contains) >= worte(satz).Length * 0.8, $"gehört: {text}");
            // Der Text wächst, während jemand spricht, nicht erst am Ende.
            Assert.True(zwischen > 2);
        }
    }
    [Fact]
    public async Task AufnahmeAbschreiben()
    {
        if (ordner is null) return;
        Huelle h = new("windows") { Hauptfaden = f => f() };
        gehoer.Value.Biete(h);
        const string gesagt = "Hallo, hier ist Tom. Ich komme heute zwanzig Minuten später, weil der Zug steht. Bestell mir bitte schon mal eine Pizza.";
        var ton = Rausche(Sag(gesagt));
        var d = new byte[ton.Length * 2];
        for (var i = 0; i < ton.Length; i++) System.Buffers.Binary.BinaryPrimitives.WriteInt16LittleEndian(d.AsSpan(i * 2), (short)(Math.Clamp(ton[i], -1, 1) * 32767));
        var u = Stopwatch.StartNew();
        var r = await h.Tu("ohr.abschrift", Wert.O(("ton", Convert.ToBase64String(d))));
        aus.WriteLine($"{ton.Length / 16000.0:0.0} s Ton in {u.Elapsed.TotalSeconds:0.00} s, sicher {r["sicher"].Zahl:0.00}: {r["text"].Text}");
        string[] worte(string t) => [.. new string([.. t.ToLowerInvariant().Where(c => char.IsLetter(c) || c == ' ')]).Split(' ', StringSplitOptions.RemoveEmptyEntries)];
        Assert.True(worte(gesagt).Count(worte(r["text"].Text!).Contains) >= worte(gesagt).Length * 0.8, r["text"].Text);
        Assert.Equal("nicht_da", (await Assert.ThrowsAsync<LeoFehler>(() => h.Tu("ohr.abschrift", Wert.O(("ton", Convert.ToBase64String(d)), ("sprache", "fr-FR"))))).Code);
        Assert.Equal("", (await h.Tu("ohr.abschrift", Wert.O(("ton", Convert.ToBase64String(new byte[64000])))))["text"].Text);
    }
    [Fact]
    public async Task HeyLeoWecktUndDerBefehlKommtAn()
    {
        if (ordner is null) return;
        using var kern = Rufkern.Lade(Modellordner.Ruf(ordner));
        Assert.NotNull(kern);
        using var faden = new Einfaden();
        Huelle h = new("windows") { Hauptfaden = f => faden.Post(_ => f(), null) };
        List<(string Name, Wert Daten)> da = [];
        h.Hoere((n, d) => { lock (da) da.Add((n, d)); });
        var w = new Tonattrappe();
        using var stimme = new Stimme(h, () => true, null, null);
        var ohr = new Ohr(h, w, stimme, new(null), kern, gehoer.Value.Waehle);
        await gehoer.Value.Waehle("de");
        faden.Tu(() => { ohr.Richte(); return true; });
        // Die Seite öffnet ihr Ohr, sobald der Ruf kommt.
        h.Hoere((n, _) => { if (n == "ohr.ruf") h.Tu("ohr.auf", Wert.O(("sprache", "de-DE"))).ContinueWith(static _ => { }); });
        async Task spiele(string t) { foreach (var s in Rausche(Sag(t)).Chunk(320)) { w.Aufnahme.Nimm(s); if (Random.Shared.Next(8) == 0) await Task.Delay(1); } }
        int zahl(string n) { lock (da) return da.Count(x => x.Name == n); }
        await spiele("Gestern waren wir mit den Kindern im Zoo, das war ein schöner Tag.");
        Assert.Equal((0, 0), (zahl("ohr.ruf"), zahl("ohr.text")));
        await spiele("Hey Leo, wie spät ist es?");
        for (var i = 0; i < 100 && !Fertig(); i++) await Task.Delay(50);
        bool Fertig() { lock (da) return da.Any(x => x.Name == "ohr.text" && x.Daten["fertig"].Ja == true); }
        lock (da) foreach (var (n, d) in da.Where(x => x.Name is "ohr.ruf" or "ohr.text")) aus.WriteLine(n + " " + d.Json());
        Assert.Equal(1, zahl("ohr.ruf"));
        lock (da) Assert.StartsWith("wie spät ist", da.Last(x => x.Name == "ohr.text").Daten["text"].Wort);
    }
    [Fact]
    public void DieStimmeBleibtImTempo()
    {
        if (ordner is null) return;
        var u = Stopwatch.StartNew();
        var ton = sprecher.Value.Rede("Morgen um halb zehn ist noch nichts eingetragen.", 0, 1, 1, "de", angleichen: true);
        aus.WriteLine($"{ton.Length / 44100.0:0.00} s Ton in {u.Elapsed.TotalSeconds:0.00} s");
        // Üblich sind 2,4 s. Bis zu vier Prozent daneben lässt der Sprecher gelten, ohne neu zu sprechen, und je nach Prozessor fällt der Ton etwas anders aus.
        Assert.InRange(ton.Length / 44100.0, 2.3, 4.2);
        Assert.InRange(ton.Max(Math.Abs), 0.2f, 0.95f);
    }
}

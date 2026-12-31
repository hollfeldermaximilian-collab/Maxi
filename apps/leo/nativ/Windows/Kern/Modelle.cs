using System.Collections;
using System.Runtime.InteropServices;
using SherpaOnnx;

namespace Leo;

/// <summary>Wo die Modelle liegen. Sie kommen erst beim Bauen dazu und stehen nicht im Repo.</summary>
public static class Modellordner
{
    public static string Stimme(string o) => Path.Combine(o, "stimme");
    public static string Gehoer(string o) => Path.Combine(o, "gehoer");
    public static string Ruf(string o) => Path.Combine(o, "ruf.bin");
    internal static string Datei(string ordner, string n) => Path.Combine(ordner, n) is var p && File.Exists(p) ? p : throw LeoFehler.NichtDa($"Vom Sprachmodell fehlt {n}.");
}

/// <summary>Leos eigene Stimme: Supertonic 3, gerechnet von sherpa-onnx. Dieselben Einstellungen wie in <c>Sprecher.swift</c>.</summary>
public sealed class Sprecher : ISprecher, IDisposable
{
    public Stimmwahl Wahl { get; }
    private readonly OfflineTts werk;
    private readonly double rate;

    /// <param name="ordner">Enthält die Dateien des Modells und <c>stimme.json</c>.</param>
    /// <param name="stile">Hier landet die eigene Stimmdatei mit den Mischungen.</param>
    public Sprecher(string ordner, string stile)
    {
        string d(string n) => Modellordner.Datei(ordner, n);
        Wahl = new(Wert.Lies(File.ReadAllBytes(d("stimme.json"))));
        var neu = Wahl.Datei(File.ReadAllBytes(d("voice.bin")));
        if (!File.Exists(stile) || !File.ReadAllBytes(stile).AsSpan().SequenceEqual(neu)) Dateien.Schreibe(stile, neu);
        var k = new OfflineTtsConfig();
        k.Model.Supertonic.DurationPredictor = d("duration_predictor.int8.onnx");
        k.Model.Supertonic.TextEncoder = d("text_encoder.int8.onnx");
        k.Model.Supertonic.VectorEstimator = d("vector_estimator.int8.onnx");
        k.Model.Supertonic.Vocoder = d("vocoder.int8.onnx");
        k.Model.Supertonic.TtsJson = d("tts.json");
        k.Model.Supertonic.UnicodeIndexer = d("unicode_indexer.bin");
        k.Model.Supertonic.VoiceStyle = stile;
        k.Model.NumThreads = Math.Clamp(Environment.ProcessorCount / 2, 2, 4);
        k.Model.Provider = "cpu";
        k.Model.Debug = 0;
        k.MaxNumSentences = 1;
        k.SilenceScale = 1;
        werk = new(k);
        rate = werk.SampleRate;
        if (werk.NumSpeakers != Wahl.Stimmen.Count || werk.SampleRate != Band.Rate) { werk.Dispose(); throw LeoFehler.Fehler("Das Sprachmodell passt nicht zu stimme.json."); }
    }
    public float[] Rede(string text, int stimme, double tempo, double hoehe, string sprache, int? schritte = null, bool angleichen = false)
    {
        var art = Wahl.Stimmen[stimme];
        var ton = hoehe * art.Hoehe;
        var (gelesen, luft) = sprache == "de" ? Satzzeichen.Lies(text, tempo) : (text, []);
        // Kurze Sätze bekommen etwas mehr Raum, und jedes Satzzeichen auch: So klingen sie deutlicher und natürlicher.
        var dauer = sprache == "de" ? Fluss.Soll(gelesen) : Math.Max(0.5, text.Length / 15.0);
        var mehr = sprache == "de" ? Fluss.Raum(dauer) + luft.Sum(x => Math.Min(0.2, x.Pause)) : 0.25 * Math.Clamp(2.4 - dauer, 0, 1);
        var g = new OfflineTtsGenerationConfig { SilenceScale = 1, Sid = stimme, NumSteps = schritte ?? Wahl.Schritte, Speed = (float)(Wahl.Tempo * tempo / ton * dauer / (dauer + mehr)), Extra = new Hashtable { ["lang"] = sprache } };
        float[] roh() { var a = werk.GenerateWithConfig(gelesen, g, null!); try { return a.NumSamples > 0 ? a.Samples : []; } finally { a.Dispose(); } }
        var x = roh();
        if (angleichen && sprache == "de" && Fluss.Takt(gelesen, x.Length / rate * g.Speed) is var f && Math.Abs(f - 1) > 0.04)
        {
            g.Speed /= (float)f;
            if (roh() is { Length: > 0 } neu) x = neu;
        }
        return Satzzeichen.Dehne(Klang.Schliff(x, rate, ton, art.Waerme), rate, luft, Satzzeichen.Buchstaben(gelesen));
    }
    public void Dispose() => werk.Dispose();
}

/// <summary>Versteht Deutsch auf dem Gerät. Rechnet auf einem eigenen Faden, und nur, solange jemand spricht.</summary>
public sealed class Gehoer : IDisposable
{
    /// <summary>Was sonst leicht verschrieben wird. Dieselbe Liste wie in <c>12-ohrwerk.js</c>.</summary>
    private static readonly string[] fest = "WhatsApp Spotify Instagram TikTok Timer Wecker Wetter Papa Mama Oma Opa Einkaufsliste E-Mail Kalender Zahnarzt Termin Erinnerung Playlist lauter leiser Stopp Halt Warte Nein Nee falsch weiter Danke".Split(' ');
    private readonly Rechner rechner = new("Leo Gehör");
    private readonly Task<Verstehen?> laden;

    public Gehoer(string ordner) => laden = Lade(ordner);
    private async Task<Verstehen?> Lade(string ordner)
    {
        try
        {
            return await rechner.Tu(() =>
            {
                var v = new Verstehen(ordner);
                using (var s = new Verstehen.Satz(v)) { s.Gib(new float[Aufnahme.Rate]); s.Rechne(true); }
                v.Woerter(Liste([]));
                return v;
            });
        }
        catch (Exception e) { Protokoll.Fehler("Gehör", e); return null; }
    }
    private static IEnumerable<(string, double)> Liste(IEnumerable<string> namen) => [("Hey Leo", 1.6), .. fest.Select(t => (t, 1.0)), .. namen.Take(300).SelectMany(n => n.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)).Where(t => t.Length > 2).Select(t => (t, 0.8))];
    /// <summary>Namen aus dem Adressbuch der App, damit die Erkennung sie kennt. Bleiben auf dem Gerät.</summary>
    public async void Namen(IEnumerable<string> namen) { List<string> l = [.. namen]; if (await laden is { } v) await rechner.Tu(() => { v.Woerter(Liste(l)); return true; }); }
    /// <summary>Bauer für diese Sprache, <c>null</c>, wenn das Gehör sie nicht versteht.</summary>
    public async Task<Func<Action<int, string, bool>, IErkenner>?> Waehle(string sprache) =>
        Sprachen.Kuerzel(sprache) == "de" && await laden is { } v ? melde => new Erkenner(v, rechner, melde) : null;
    public void Dispose() { _ = rechner.Tu(() => { if (laden.IsCompletedSuccessfully) laden.Result?.Dispose(); return true; }); rechner.Dispose(); }

    private sealed class Erkenner(Verstehen v, Rechner rechner, Action<int, string, bool> melde) : IErkenner
    {
        private sealed class Offen(int nr) { public readonly int Nr = nr; public readonly List<float> Ton = []; public Verstehen.Satz? Satz; public string Text = ""; public bool Ende, Weg; }
        private readonly Lock sperre = new();
        private Offen? offen;

        public void Beginne(int nr, float[] vorlauf) { Ende(); lock (sperre) (offen = new(nr)).Ton.AddRange(vorlauf); Stosse(); }
        public void Nimm(float[] ton) { lock (sperre) { if (offen is null) return; offen.Ton.AddRange(ton); } Stosse(); }
        public void Ende() { Offen? s; lock (sperre) { (s, offen) = (offen, null); if (s is null) return; s.Ende = true; } _ = rechner.Tu(() => Rechne(s)); }
        public void Verwirf() { Offen? s; lock (sperre) { (s, offen) = (offen, null); if (s is null) return; s.Weg = true; s.Ton.Clear(); } _ = rechner.Tu(() => { s.Satz?.Dispose(); s.Satz = null; return true; }); }
        private void Stosse() { Offen s; lock (sperre) { if (offen is null || offen.Ton.Count < Aufnahme.Rate * 22 / 100) return; s = offen; } _ = rechner.Tu(() => Rechne(s)); }

        /// <summary>Nimmt alles, was schon da ist, und rechnet einmal. Etwa viermal je Sekunde wächst so der Text.</summary>
        private bool Rechne(Offen s)
        {
            float[] ton;
            bool ende;
            lock (sperre) { if (s.Weg || !s.Ende && s.Ton.Count < Aufnahme.Rate / 5) return false; ton = [.. s.Ton]; s.Ton.Clear(); ende = s.Ende; if (ende) s.Weg = true; }
            try
            {
                s.Satz ??= new(v);
                s.Satz.Gib(ton);
                var (t, _) = s.Satz.Rechne(ende);
                if (ende || t != s.Text) melde(s.Nr, s.Text = t, ende);
            }
            catch (Exception e) { Protokoll.Fehler("Gehör", e); if (ende) melde(s.Nr, s.Text, true); }
            if (ende) { s.Satz?.Dispose(); s.Satz = null; }
            return true;
        }
    }
}

/// <summary>„Hey Leo“ sparsam erkennen. Der Rechenkern ist derselbe wie in Browser und Mac-App (<c>quelle/rufwort/ruf.c</c>).</summary>
public sealed unsafe partial class Rufkern : IRufwache, IDisposable
{
    [LibraryImport("ruf")] private static partial int ruf_platz();
    [LibraryImport("ruf")] private static partial int ruf_laden(void* platz, byte* gewichte, int laenge);
    [LibraryImport("ruf")] private static partial void ruf_leeren(void* platz);
    [LibraryImport("ruf")] private static partial int ruf_ton(void* platz, float* ton, int anzahl);
    [LibraryImport("ruf")] private static partial float ruf_wert(void* platz);
    [LibraryImport("ruf")] private static partial void ruf_zweite_stufe(void* platz, int an);
    private void* platz;

    private Rufkern(byte[] gewichte)
    {
        platz = NativeMemory.AlignedAlloc((nuint)ruf_platz(), 16);
        fixed (byte* g = gewichte) if (ruf_laden(platz, g, gewichte.Length) != 1) { Dispose(); throw LeoFehler.Fehler("Die Gewichte für „Hey Leo“ sind beschädigt."); }
        ruf_zweite_stufe(platz, 1);
    }
    /// <summary><c>null</c>, wenn Kern oder Gewichte fehlen: Dann sucht die Spracherkennung den Ruf im Text.</summary>
    public static Rufkern? Lade(string datei)
    {
        try { return File.Exists(datei) ? new(File.ReadAllBytes(datei)) : null; }
        catch (Exception e) when (e is DllNotFoundException or BadImageFormatException or EntryPointNotFoundException or IOException or LeoFehler) { Protokoll.Fehler("Rufwort", e); return null; }
    }
    public bool? Nimm(float[] ton)
    {
        if (platz is null) return null;
        fixed (float* t = ton) return ruf_ton(platz, t, ton.Length) switch { 1 => true, 2 => false, _ => null };
    }
    public void Leere() { if (platz is not null) ruf_leeren(platz); }
    public float Wert => platz is null ? 0 : ruf_wert(platz);
    public void Dispose() { if (platz is null) return; NativeMemory.AlignedFree(platz); platz = null; }
}

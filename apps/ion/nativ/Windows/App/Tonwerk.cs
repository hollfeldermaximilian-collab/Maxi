using System.Runtime.InteropServices;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;
using NAudio.Wave;
using Windows.Media.SpeechSynthesis;

namespace Ion;

/// <summary>
/// Mikrofon und Lautsprecher unter Windows. <c>Lauschen</c> nimmt einfach auf. <c>Gespraech</c> nimmt mit Echounterdrückung auf, damit man Ion ins Wort fallen kann.
/// Der Lautsprecher ist nur offen, solange Ion spricht oder ein Gespräch läuft.
/// </summary>
internal sealed class Tonwerk : ITonwerk, IMMNotificationClient, IDisposable
{
    public Aufnahme Aufnahme { get; } = new();
    public Tonlage Lage { get; private set; }
    public Action<string?> BeiMikrofon { get; set; } = static _ => { };
    /// <summary>Ist die Echounterdrückung zu haben? Sonst schweigt das Mikrofon über Lautsprecher, solange Ion spricht.</summary>
    public bool MitEcho { get; private set; } = true;

    private readonly Func<Band> band;
    private readonly Action<Action> hauptfaden;
    private readonly Func<string> freigabe;
    private readonly Func<Task> frage;
    private readonly MMDeviceEnumerator geraete = new();
    private IDisposable? mikrofon;
    private bool mikrofonFuerGespraech;
    private WasapiOut? lautsprecher;
    /// <summary>Zählt mit jeder neuen Aufnahme hoch: Was eine alte noch liefert, zählt nicht mehr.</summary>
    private int quelle;
    private volatile int gilt;
    private int umbau;
    private bool weg;

    public Tonwerk(Action<Action> hauptfaden, Func<Band> band, Func<string> freigabe, Func<Task> frage)
    {
        (this.hauptfaden, this.band, this.freigabe, this.frage) = (hauptfaden, band, freigabe, frage);
        geraete.RegisterEndpointNotificationCallback(this);
    }

    public bool Laeuft => lautsprecher is { PlaybackState: PlaybackState.Playing };
    public bool MikrofonOffen => mikrofon is not null;
    public string Freigabe => freigabe();
    public Task Frage() => frage();

    public void Stelle(Tonlage l)
    {
        if (weg) return;
        bool hoert = l is Tonlage.Lauschen or Tonlage.Gespraech, spricht = l is Tonlage.Stimme or Tonlage.Gespraech;
        // Erst der Lautsprecher: Die Echounterdrückung hört ihm zu.
        if (spricht && !Laeuft) Oeffne();
        else if (!spricht) SchliesseLautsprecher();
        if (!hoert) SchliesseMikrofon(null);
        else if (mikrofon is null || mikrofonFuerGespraech != (l == Tonlage.Gespraech)) Nimm(l == Tonlage.Gespraech);
        Lage = l;
    }

    // ---- Mikrofon

    /// <summary>Die neue Aufnahme läuft schon, bevor die alte aufhört: So fehlt beim Wechsel kein Wort.</summary>
    private void Nimm(bool gespraech)
    {
        var alt = mikrofon;
        var nr = ++quelle;
        void da(float[] t) { if (gilt == nr) Aufnahme.Nimm(t); }
        void aus(Exception? e) => hauptfaden(() => { if (gilt != nr) return; if (e is not null) Protokoll.Fehler("Mikrofon", e); SchliesseMikrofon("technik"); BaueBald(1500); });
        IDisposable? neu = null;
        if (gespraech)
        {
            // Mit Kopfhörern gibt es kein Echo. Dann ist die einfache Aufnahme besser, sie lässt auch die Stimme unberührt.
            if (Tongeraete.Kopfhoerer is null) try { neu = new Echoquelle(da, aus); MitEcho = true; } catch (Exception e) { Protokoll.Fehler("Echounterdrückung", e.GetBaseException()); MitEcho = false; }
            neu ??= new Einfachquelle(geraete, MitEcho ? da : t => { if (!Klingt()) da(t); }, aus);
        }
        else neu = new Einfachquelle(geraete, da, aus);
        (mikrofon, mikrofonFuerGespraech, gilt) = (neu, gespraech, nr);
        alt?.Dispose();
        if (alt is null) { Aufnahme.Leere(); BeiMikrofon(null); }
    }
    private DateTime zuletztLaut;
    /// <summary>Ohne Echounterdrückung: Solange Ion über Lautsprecher spricht und kurz danach, hört er nicht hin, statt sich selbst zu verstehen.</summary>
    private bool Klingt() { if (band().Pegel > 0.01) zuletztLaut = DateTime.UtcNow; return (DateTime.UtcNow - zuletztLaut).TotalSeconds < 0.35; }
    private void SchliesseMikrofon(string? grund)
    {
        if (mikrofon is not { } m) return;
        gilt = ++quelle;
        mikrofon = null;
        m.Dispose();
        Aufnahme.Leere();
        BeiMikrofon(grund);
    }

    // ---- Lautsprecher

    private void Oeffne()
    {
        SchliesseLautsprecher();
        MMDevice g;
        try { g = geraete.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia); } catch (COMException) { throw IonFehler.NichtDa("An diesem PC ist kein Lautsprecher angeschlossen."); }
        var l = new WasapiOut(g, AudioClientShareMode.Shared, true, 60);
        try
        {
            l.Init(new Bandquelle(band()));
            l.PlaybackStopped += (_, e) => hauptfaden(() => { if (lautsprecher != l) return; if (e.Exception is { } x) Protokoll.Fehler("Lautsprecher", x); lautsprecher = null; BaueBald(400); });
            l.Play();
        }
        catch { l.Dispose(); throw; }
        lautsprecher = l;
    }
    private void SchliesseLautsprecher() { var l = lautsprecher; lautsprecher = null; l?.Dispose(); }
    /// <summary>Ions Ton für beide Ohren gleich.</summary>
    private sealed class Bandquelle(Band b) : IWaveProvider
    {
        public WaveFormat WaveFormat { get; } = WaveFormat.CreateIeeeFloatWaveFormat(Band.Rate, 2);
        private float[] mono = new float[8192];
        public int Read(byte[] ziel, int ab, int n)
        {
            var aus = MemoryMarshal.Cast<byte, float>(ziel.AsSpan(ab, n));
            if (mono.Length < aus.Length / 2) mono = new float[aus.Length / 2];
            var m = mono.AsSpan(0, aus.Length / 2);
            b.Spiele(m);
            for (var i = 0; i < m.Length; i++) aus[2 * i] = aus[2 * i + 1] = m[i];
            return n;
        }
    }

    // ---- Geräte kommen und gehen

    /// <summary>Kopfhörer eingesteckt, Mikrofon abgezogen: Nach einem Augenblick alles auf dem neuen Gerät öffnen. Die Rede geht weiter, wo sie war.</summary>
    private void BaueBald(int ms)
    {
        var diese = ++umbau;
        _ = Task.Delay(ms).ContinueWith(_ => hauptfaden(() =>
        {
            if (umbau != diese || weg || Lage == Tonlage.Aus) return;
            var l = Lage;
            SchliesseLautsprecher();
            var alt = mikrofon;
            try { if (l is Tonlage.Lauschen or Tonlage.Gespraech) Nimm(l == Tonlage.Gespraech); if (l is Tonlage.Stimme or Tonlage.Gespraech) Oeffne(); }
            catch (Exception e)
            {
                Protokoll.Fehler("Ton neu öffnen", e);
                if (mikrofon == alt) SchliesseMikrofon("technik");
                // Ohne Gerät wartet er. Kommt eins dazu, meldet Windows das von selbst.
                Lage = Tonlage.Aus;
            }
            BeiGeraet();
        }), TaskScheduler.Default);
    }
    /// <summary>Nach einem Gerätewechsel stellt das Ohr alles auf das ein, was gelten soll.</summary>
    public Action BeiGeraet { get; set; } = static () => { };
    void IMMNotificationClient.OnDefaultDeviceChanged(DataFlow f, Role r, string id) { if (r == Role.Multimedia) hauptfaden(() => { if (Lage != Tonlage.Aus) BaueBald(400); else BeiGeraet(); }); }
    void IMMNotificationClient.OnDeviceStateChanged(string id, DeviceState s) { }
    void IMMNotificationClient.OnDeviceAdded(string id) { }
    void IMMNotificationClient.OnDeviceRemoved(string id) { }
    void IMMNotificationClient.OnPropertyValueChanged(string id, PropertyKey k) { }

    public void Dispose()
    {
        weg = true;
        SchliesseMikrofon(null);
        SchliesseLautsprecher();
        try { geraete.UnregisterEndpointNotificationCallback(this); } catch (COMException) { }
        geraete.Dispose();
    }

    /// <summary>Gewöhnliche Aufnahme vom Standardmikrofon, auf 16 kHz und einen Kanal gebracht.</summary>
    private sealed class Einfachquelle : IDisposable
    {
        private readonly WasapiCapture c;
        private volatile bool zu;
        public Einfachquelle(MMDeviceEnumerator g, Action<float[]> nimm, Action<Exception?> zuEnde)
        {
            MMDevice m;
            try { m = g.GetDefaultAudioEndpoint(DataFlow.Capture, Role.Multimedia); } catch (COMException) { throw IonFehler.NichtDa("An diesem PC ist kein Mikrofon angeschlossen."); }
            c = new(m, true, 40);
            var f = c.WaveFormat;
            int kanaele = f.Channels, breite = f.BitsPerSample / 8;
            var komma = breite == 4 && (f.Encoding == WaveFormatEncoding.IeeeFloat || f is WaveFormatExtensible { SubFormat: var s } && s == new Guid("00000003-0000-0010-8000-00aa00389b71"));
            var wandler = new Wandler(f.SampleRate, Aufnahme.Rate);
            c.DataAvailable += (_, a) =>
            {
                if (zu || a.BytesRecorded == 0) return;
                var d = a.Buffer.AsSpan(0, a.BytesRecorded);
                var t = new float[d.Length / (kanaele * breite)];
                // Die Kanäle mitteln: Bei manchen Mikrofonen ist nur einer belegt, dann wird es leiser, aber nie stumm.
                for (var i = 0; i < t.Length; i++)
                {
                    float v = 0;
                    for (var k = 0; k < kanaele; k++)
                    {
                        var p = d.Slice((i * kanaele + k) * breite, breite);
                        v += komma ? BitConverter.ToSingle(p) : breite switch { 2 => BitConverter.ToInt16(p) / 32768f, 3 => ((p[0] << 8 | p[1] << 16 | p[2] << 24) >> 8) / 8388608f, _ => BitConverter.ToInt32(p) / 2147483648f };
                    }
                    t[i] = v / kanaele;
                }
                nimm(wandler.Nimm(t));
            };
            c.RecordingStopped += (_, a) => { if (!zu) zuEnde(a.Exception); };
            try { c.StartRecording(); } catch { zu = true; c.Dispose(); throw; }
        }
        // Dispose wartet, bis der Tonfaden fertig ist.
        public void Dispose() { zu = true; c.Dispose(); }
    }
}

/// <summary>Eine Stimme von Windows: für Sprachen, die Ions eigene nicht kann, und falls das Sprachmodell fehlt. Rechnet auf dem Gerät.</summary>
internal sealed class Windowsstimme : IErsatzstimme
{
    private static readonly Lazy<IReadOnlyList<VoiceInformation>> alle = new(() => { try { return [.. SpeechSynthesizer.AllVoices]; } catch (Exception e) { Protokoll.Fehler("Windows-Stimmen", e); return []; } });
    public IReadOnlySet<string> Sprachen { get; } = alle.Value.Select(v => Ion.Sprachen.Kuerzel(v.Language)).ToHashSet();
    public async Task<float[]> Rede(string text, double tempo, double hoehe, string sprache)
    {
        if (alle.Value.Where(v => Ion.Sprachen.Kuerzel(v.Language) == sprache).MaxBy(v => (v.Gender == VoiceGender.Male ? 2 : 0) + (v.Language == "de-DE" ? 1 : 0)) is not { } stimme) return [];
        using var s = new SpeechSynthesizer { Voice = stimme };
        s.Options.SpeakingRate = Math.Clamp(tempo, 0.5, 3);
        s.Options.AudioPitch = Math.Clamp(hoehe, 0.5, 1.5);
        using var strom = await s.SynthesizeTextToStreamAsync(text);
        using var r = new WaveFileReader(strom.AsStreamForRead());
        var p = r.ToSampleProvider();
        List<float> t = [];
        var b = new float[8192 * r.WaveFormat.Channels];
        for (int n; (n = p.Read(b, 0, b.Length)) > 0;) for (var i = 0; i < n; i += r.WaveFormat.Channels) t.Add(b[i]);
        return Klang.Schliff(new Wandler(r.WaveFormat.SampleRate, Band.Rate).Nimm([.. t, .. new float[400]]), Band.Rate);
    }
}

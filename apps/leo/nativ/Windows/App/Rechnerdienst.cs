using System.Diagnostics;
using System.Net.NetworkInformation;
using Microsoft.Win32;

namespace Leo;

/// <summary>
/// Wie ausgelastet der PC ist: Prozessor, Arbeitsspeicher, Grafik, Netz, Laufwerke, Akku und die Programme, die am meisten rechnen. Nur Werte, die Windows selbst zählt und ohne Adminrechte hergibt;
/// was es nicht gibt, etwa Temperaturen, fehlt. Gemessen wird nur, solange jemand hinsieht oder fragt.
/// </summary>
internal sealed class Rechnerdienst : IDisposable
{
    private sealed record Blick(long Zeit, List<(long, long)>? Kerne, long? Rein, long? Raus, List<Vorgang>? Vorgaenge);

    private readonly Lock sperre = new();
    private readonly Dictionary<string, string> namen = new(StringComparer.OrdinalIgnoreCase);
    private readonly Zaehler zaehler = new();
    private CancellationTokenSource? halt;
    private Blick? alt;
    private List<Vorgang>? altV;
    private long altVZeit, netzSeit;
    private List<NetworkInterface> netze = [];
    private List<Verbrauch> hungrig = [], gross = [];
    private int zahl, faeden;
    private Wert letzte;
    private long letzteZeit;
    private static readonly Lazy<string> prozessor = new(static () => Auslastung.Name(Registry.GetValue(@"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\CentralProcessor\0", "ProcessorNameString", null) as string));

    /// <summary>Jeder neue Stand, von einem Nebenfaden aus.</summary>
    public Action<Wert> BeiStand { get; set; } = static _ => { };

    public Rechnerdienst(Huelle h) => h.Biete("rechner.stand", async _ => await Jetzt());

    /// <summary>Misst laufend: jede Sekunde, im Stromsparmodus alle fünf.</summary>
    public void Stelle(bool an)
    {
        lock (sperre)
        {
            if (an == halt is not null) return;
            halt?.Cancel();
            halt = null;
            if (an) _ = Laufe((halt = new()).Token);
        }
    }
    private async Task Laufe(CancellationToken t)
    {
        try
        {
            while (!t.IsCancellationRequested)
            {
                var u = Stopwatch.StartNew();
                var w = await Task.Run(Miss, t);
                if (t.IsCancellationRequested) return;
                if (!w.IstNichts) BeiStand(w);
                await Task.Delay((int)Math.Max(200, (Win32.Sparsam ? 5000 : 1000) - u.ElapsedMilliseconds), t);
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception e) { Protokoll.Fehler("Rechnerwerte", e); }
    }

    /// <summary>Der jetzige Stand für eine Frage. Läuft die Messung nicht, sind es zwei Blicke im Abstand einer knappen Sekunde.</summary>
    public async Task<Wert> Jetzt()
    {
        lock (sperre) if (halt is not null && !letzte.IstNichts && Environment.TickCount64 - letzteZeit < 6000) return letzte;
        await Task.Run(() => { lock (sperre) if (alt is null || Environment.TickCount64 - alt.Zeit > 3000) { alt = null; altV = null; } Miss(); });
        await Task.Delay(900);
        return await Task.Run(Miss);
    }
    public void Dispose() { Stelle(false); lock (sperre) zaehler.Dispose(); }

    private Wert Miss()
    {
        lock (sperre)
        {
            var jetzt = Environment.TickCount64;
            // Die Liste der Prozesse ist der teuerste Teil und ändert sich langsam.
            var v = altV is null || jetzt - altVZeit > 2700 ? Win32.Vorgaenge() : null;
            var (rein, raus) = Netz(jetzt);
            var neu = new Blick(jetzt, Win32.Kernzeiten(), rein, raus, v);
            var a = alt;
            alt = neu;
            var s = a is null ? 0 : (neu.Zeit - a.Zeit) / 1000.0;
            var kerne = Auslastung.Kerne(a?.Kerne, neu.Kerne);
            if (v is not null)
            {
                if (altV is not null) hungrig = Auslastung.Hungrige(altV, v, (jetzt - altVZeit) / 1000.0, neu.Kerne?.Count ?? Environment.ProcessorCount, 6);
                gross = Auslastung.Grosse(v, 6);
                (zahl, faeden) = (v.Count(p => p.Pid != 0), v.Sum(p => p.Pid == 0 ? 0 : p.Faeden));
                (altV, altVZeit) = (v, jetzt);
            }
            zaehler.Lies(jetzt);
            if (kerne is null) return default;
            var (voll, ganz) = Win32.Speicher();
            letzteZeit = jetzt;
            return letzte = Wert.O(("art", "rechner"), ("um", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()),
                ("cpu", Auslastung.Rund(kerne.Average())), ("kerne", Wert.Liste(kerne.Select(k => (Wert)Math.Round(k)))), ("takt", zaehler.Takt), ("name", prozessor.Value is { Length: > 0 } n ? n : default(Wert)),
                ("ram", ganz > 0 ? Wert.O(("voll", voll), ("ganz", ganz)) : default),
                ("gpu", zaehler.Grafik),
                ("netz", Auslastung.JeSekunde(a?.Rein, rein, s) is { } r && Auslastung.JeSekunde(a?.Raus, raus, s) is { } x ? Wert.O(("rein", Math.Round(r)), ("raus", Math.Round(x)), ("wie", wie), ("ganzRein", rein ?? 0), ("ganzRaus", raus ?? 0)) : default),
                ("platte", zaehler.Platte), ("laufwerke", Laufwerke()), ("akku", Akku()), ("laeuft", Environment.TickCount64 / 1000),
                ("prozesse", zahl > 0 ? Wert.O(("zahl", zahl), ("faeden", faeden)) : default), ("programme", Liste(hungrig)), ("grosse", Liste(gross)));
        }
    }
    private Wert Liste(List<Verbrauch> l) => l.Count > 0 ? Wert.Liste(l.Select(p => Wert.O(("name", Name(p)), ("cpu", Auslastung.Rund(p.Anteil)), ("ram", p.Speicher)))) : default;

    /// <summary>Nur Netze, über die es nach draußen geht. Sonst zählten die Brücken virtueller Rechner alles doppelt.</summary>
    private Wert wie;
    private (long?, long?) Netz(long jetzt)
    {
        try
        {
            if (netze.Count == 0 || jetzt - netzSeit > 15_000)
            {
                netzSeit = jetzt;
                netze = [.. NetworkInterface.GetAllNetworkInterfaces().Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType is not (NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) && n.GetIPProperties().GatewayAddresses.Any(g => !g.Address.Equals(System.Net.IPAddress.Any)))];
            }
            if (netze.Count == 0) return (null, null);
            wie = netze.Any(n => n.NetworkInterfaceType == NetworkInterfaceType.Wireless80211) ? "WLAN" : netze.Any(n => n.NetworkInterfaceType is NetworkInterfaceType.Wwanpp or NetworkInterfaceType.Wwanpp2) ? "Mobilfunk" : "Kabel";
            long rein = 0, raus = 0;
            foreach (var n in netze) { var s = n.GetIPStatistics(); rein += s.BytesReceived; raus += s.BytesSent; }
            return (rein, raus);
        }
        catch (NetworkInformationException) { netze = []; return (null, null); }
    }

    private Wert laufwerke;
    private long laufwerkeZeit;
    private Wert Laufwerke()
    {
        if (!laufwerke.IstNichts && Environment.TickCount64 - laufwerkeZeit < 30_000) return laufwerke;
        laufwerkeZeit = Environment.TickCount64;
        List<Wert> l = [];
        foreach (var d in DriveInfo.GetDrives()) try { if (d.DriveType == DriveType.Fixed && d.IsReady && d.TotalSize > 0) l.Add(Wert.O(("name", d.Name.TrimEnd('\\')), ("frei", d.AvailableFreeSpace), ("ganz", d.TotalSize))); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        return laufwerke = l.Count > 0 ? Wert.Liste(l.Take(4)) : default;
    }
    private static Wert Akku() => Win32.Akkustand() is { } a ? Wert.O(("prozent", a.Prozent), ("laedt", a.AmNetz), ("rest", a.Bleibt is { } r ? r : default(Wert))) : default;

    /// <summary>„Google Chrome“ statt „chrome.exe“, so wie das Programm sich selbst nennt.</summary>
    private string Name(Verbrauch p)
    {
        if (namen.TryGetValue(p.Name, out var n)) return n;
        n = "";
        try { if (Win32.Datei(p.Pid) is { Length: > 0 } d) n = FileVersionInfo.GetVersionInfo(d).FileDescription?.Trim() ?? ""; } catch (Exception e) when (e is FileNotFoundException or ArgumentException) { }
        if (n.Length is 0 or > 48) n = p.Name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? p.Name[..^4] : p.Name;
        if (namen.Count > 400) namen.Clear();
        return namen[p.Name] = n;
    }

    /// <summary>Zähler, die Windows über seine Leistungsanzeige hergibt: Grafik und Laufwerke. Fehlt einer, fehlt nur sein Wert.</summary>
    private sealed class Zaehler : IDisposable
    {
        private readonly Lazy<List<Win32.Grafikkarte>> karten = new(static () => { try { return Win32.Grafikkarten(); } catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException) { return []; } });
        private IntPtr platte, grafik, liest, schreibt, werke, belegt, tempo;
        private static readonly double grundtakt = Registry.GetValue(@"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\CentralProcessor\0", "~MHz", null) is int m ? m : 0;
        private bool offen;
        private long grafikZeit;
        private int blicke;
        public Wert Grafik { get; private set; }
        public Wert Platte { get; private set; }
        /// <summary>Wie schnell der Prozessor gerade wirklich taktet, in GHz. Windows nennt ihn im Verhältnis zum Grundtakt.</summary>
        public Wert Takt { get; private set; }

        private void Oeffne()
        {
            offen = true;
            if (Win32.PdhOpenQuery(null, 0, out platte) == 0)
            {
                if (Win32.PdhAddEnglishCounter(platte, @"\PhysicalDisk(_Total)\Disk Read Bytes/sec", 0, out liest) != 0) liest = 0;
                if (Win32.PdhAddEnglishCounter(platte, @"\PhysicalDisk(_Total)\Disk Write Bytes/sec", 0, out schreibt) != 0) schreibt = 0;
                if (Win32.PdhAddEnglishCounter(platte, @"\Processor Information(_Total)\% Processor Performance", 0, out tempo) != 0) tempo = 0;
            }
            if (karten.Value.Count == 0 || Win32.PdhOpenQuery(null, 0, out grafik) != 0) return;
            if (Win32.PdhAddEnglishCounter(grafik, @"\GPU Engine(*)\Utilization Percentage", 0, out werke) != 0) werke = 0;
            if (Win32.PdhAddEnglishCounter(grafik, @"\GPU Adapter Memory(*)\Dedicated Usage", 0, out belegt) != 0) belegt = 0;
        }
        public void Lies(long jetzt)
        {
            if (!offen) Oeffne();
            if (platte != 0 && Win32.PdhCollectQueryData(platte) == 0)
            {
                Platte = liest != 0 && schreibt != 0 && Win32.Zahl(liest) is { } l && Win32.Zahl(schreibt) is { } s ? Wert.O(("liest", Math.Round(l)), ("schreibt", Math.Round(s))) : default;
                Takt = tempo != 0 && grundtakt > 0 && Win32.Zahl(tempo) is > 0 and var t ? Auslastung.Rund(grundtakt * t / 1e5) : default(Wert);
            }
            // Hunderte Einträge, darum nur jede zweite Sekunde.
            if (werke == 0 || jetzt - grafikZeit < 1800) return;
            grafikZeit = jetzt;
            if (Win32.PdhCollectQueryData(grafik) != 0 || ++blicke < 2) return;
            var last = Auslastung.Grafik(Win32.Zahlen(werke));
            var speicher = belegt == 0 ? [] : Win32.Zahlen(belegt).Where(z => Auslastung.Kennung(z.Name) is not null).GroupBy(z => Auslastung.Kennung(z.Name)!.Value).ToDictionary(g => g.Key, g => g.Sum(z => z.Wert));
            // Hat der PC mehrere Karten, zählt die, die gerade am meisten tut.
            var k = karten.Value.OrderByDescending(k => Math.Round(last.GetValueOrDefault(k.Kennung))).ThenByDescending(k => k.Speicher).First();
            Grafik = last.TryGetValue(k.Kennung, out var p) ? Wert.O(("prozent", Auslastung.Rund(p)), ("name", k.Name), ("voll", speicher.TryGetValue(k.Kennung, out var b) && k.Speicher > 1L << 29 ? Math.Round(b) : default(Wert)), ("ganz", k.Speicher > 1L << 29 ? k.Speicher : default(Wert))) : default;
        }
        public void Dispose() { if (platte != 0) _ = Win32.PdhCloseQuery(platte); if (grafik != 0) _ = Win32.PdhCloseQuery(grafik); platte = grafik = liest = schreibt = werke = belegt = tempo = 0; }
    }
}

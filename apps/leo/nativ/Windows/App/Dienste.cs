using System.Globalization;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using NAudio.CoreAudioApi;
using NAudio.MediaFoundation;
using NAudio.Wave;
using Windows.Devices.Enumeration;
using Windows.Devices.Geolocation;
using Windows.Networking.Connectivity;

namespace Leo;

/// <summary>Gibt der Seite ihre Listen: dieselbe Schnittstelle wie auf dem Mac, nur auf diesem PC.</summary>
internal static class Ablagedienst
{
    public static void Biete(Huelle h, Ablage a)
    {
        h.Biete("ablage.alles", _ => Wert.O(("listen", new Dictionary<string, Wert>(a.Namen.Select(n => KeyValuePair.Create(n, Wert.Liste(a.Lies(n))))))));
        h.Biete("ablage.lies", w => Wert.Liste(a.Lies(w.Pflicht("liste", "die Liste"))));
        h.Biete("ablage.setze", w => { var id = w.Pflicht("id", "eine Kennung"); a.Setze(w.Pflicht("liste", "die Liste"), id, w["daten"]); return Wert.O(("id", id)); });
        h.Biete("ablage.loesche", w => { var id = w.Pflicht("id", "eine Kennung"); a.Loesche(w.Pflicht("liste", "die Liste"), id); return Wert.O(("id", id)); });
        h.Biete("ablage.uebernimm", w => { var (e, l) = a.Uebernimm(w["daten"]); return Wert.O(("eintraege", e), ("listen", l)); });
        h.Biete("datei.sichern", w =>
        {
            if (w["name"].Wort is not { } name || w["text"].Text is not { } t) throw LeoFehler.Fehler("Es gibt nichts zu sichern.");
            Dialoge.Sichere(Sauber(name), System.Text.Encoding.UTF8.GetBytes(t));
            return Wert.O(("name", Sauber(name)));
        });
        h.Biete("datei.binaer", w =>
        {
            if (w["name"].Wort is not { } name || w["daten"].Text is not { Length: > 0 } t) throw LeoFehler.Fehler("Es gibt nichts zu sichern.");
            var d = new byte[t.Length / 4 * 3 + 3];
            if (!Convert.TryFromBase64String(t, d, out var n) || n == 0) throw LeoFehler.Fehler("Die Datei kam beschädigt an.");
            Dialoge.Sichere(Sauber(name), d[..n]);
            return Wert.O(("name", Sauber(name)));
        });
        static string Sauber(string s) => string.Concat(s.Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '-' : c));
    }
}

/// <summary>Verbindet die Seite mit dem Verstand: erst das angemeldete Claude Code, dann der eigene Schlüssel.</summary>
internal sealed class Verstanddienst : IDisposable
{
    private readonly ClaudeCodeQuelle claude;
    private readonly Konnektoren konto;
    private readonly Schluesselquelle schluessel = new(() => Schluesselbund.Text("api"));
    private readonly OpenAIQuelle openai = new(new Kostenbuch(Path.Combine(Orte.Eigene, "kosten.json")), () => Schluesselbund.Text("openai"));
    private readonly Verstand verstand;
    private readonly Huelle huelle;

    public Verstanddienst(Huelle h)
    {
        huelle = h;
        claude = new(Path.Combine(Orte.Eigene, "Claude"));
        konto = new(claude);
        // Zwei Gehirne: Wen die Seite nicht ausdrücklich nennt, den bestimmt diese Reihenfolge.
        verstand = new([claude, schluessel, openai], h.MeldeSpaeter);
        h.Biete("verstand.stand", _ => verstand.StandAlle());
        h.Biete("verstand.senden", a => verstand.Senden(a.Pflicht("lauf", "eine Kennung"), a["anfrage"]));
        h.Biete("verstand.antwort", a => { verstand.Antwort(a.Pflicht("lauf", "eine Kennung"), a["id"].Text ?? "", a["inhalt"].Text ?? "", a["fehler"].Ja == true); return Wert.Leer; });
        h.Biete("verstand.halt", a => { verstand.Halt(a.Pflicht("lauf", "eine Kennung")); return Wert.Leer; });
        h.Biete("verstand.vorwaermen", async a => { await verstand.Vorwaermen(a); return Wert.Leer; });
        // Was OpenAI gekostet hat, geschätzt nach der Preisliste. Grenze und Modelle ändert nur ein Satz des Nutzers, nie das Modell.
        h.Biete("verstand.kosten", a =>
        {
            if (new[] { "grenze", "gespraech", "stark" }.Any(k => !a[k].IstNichts)) { openai.Buch.Stelle(a); huelle.Melde("verstand.neu"); }
            if (a["nochmal"].Ja == true) { openai.Nochmal(); huelle.Melde("verstand.neu"); }
            return openai.Buch.Wert;
        });
        h.Biete("verstand.einrichten", RichteEin);
        // Was im Claude-Konto verbunden ist: Gmail, Kalender, Spotify … Claude Code bringt es mit, die Seite ruft es wie im Artefakt.
        h.Biete("konto.stand", a => konto.Stand(a["frisch"].Ja == true));
        h.Biete("konto.ruf", konto.Ruf);
        h.Biete("konto.halt", async a => { await konto.Halt(a.Pflicht("lauf", "eine Kennung")); return Wert.Leer; });
    }
    private async Task<Wert> RichteEin(Wert a)
    {
        switch (a["art"].Wort)
        {
            case "claude-code": await claude.Anmelden(); break;
            case "schluessel":
                // Ein Schlüssel aus der Seite wird nicht angenommen: Er gehört nur in das verdeckte Feld dieses Fensters.
                var k = Dialoge.Geheim("API-Schlüssel von Claude", "Den Schlüssel erstellen Sie auf platform.claude.com. Er liegt danach verschlüsselt nur auf diesem PC und geht an niemanden außer Anthropic.") ?? throw LeoFehler.Abgebrochen;
                await schluessel.Pruefe(k);
                Schluesselbund.Setze("api", k);
                break;
            case "openai":
                var o = OpenAIQuelle.Sauber(Dialoge.Geheim("API-Schlüssel von OpenAI", $"Den Schlüssel erstellen Sie auf platform.openai.com. Er liegt danach verschlüsselt nur auf diesem PC und geht an niemanden außer OpenAI. Mehr als {openai.Buch.Grenze:0.##} Dollar am Tag gibt L.E.O. dort nicht aus.", "sk-proj-…") ?? throw LeoFehler.Abgebrochen);
                await openai.Pruefe(o);
                Schluesselbund.Setze("openai", o);
                break;
            case "openai-vergessen": Schluesselbund.Setze("openai", null); openai.Vergiss(); break;
            case "vergessen": Schluesselbund.Setze("api", null); break;
            default: throw LeoFehler.Fehler("Diese Quelle kenne ich nicht.");
        }
        verstand.Vergiss();
        await konto.Vergiss();
        huelle.Melde("verstand.neu");
        return Wert.O(("bereit", (await verstand.Stand()).Bereit));
    }
    public void Dispose() { konto.Dispose(); claude.Dispose(); }
}

/// <summary>Wetter vom PC aus: der genannte Ort, sonst der Standort, auf einen Kilometer gerundet. Dazu, wo der Nutzer gerade ist: auf Frage und von selbst, sobald er den Ort wechselt.</summary>
internal sealed class Wetterdienst
{
    private readonly Wetter wetter = new();
    private readonly Dictionary<string, (DateTime Zeit, Wert Wert)> zwischen = [];
    private readonly Huelle huelle;
    private Geolocator? folger;
    private (double B, double L)? gemeldet;
    public Wetterdienst(Huelle h, Freigaben f)
    {
        huelle = h;
        f.Nimm("standort", "location");
        h.Biete("wetter.lesen", async a =>
        {
            var name = a["ort"].Wort;
            var k = name?.ToLowerInvariant() ?? "";
            if (zwischen.TryGetValue(k, out var z) && DateTime.UtcNow - z.Zeit < TimeSpan.FromMinutes(15)) return z.Wert;
            var o = name is not null ? await wetter.Suche(name) : f.Stand("standort") == "erlaubt" ? await Hier() : null;
            var w = await wetter.Bericht(o ?? throw LeoFehler.NichtDa("Für das Wetter fehlt mir der Ort."));
            zwischen[k] = (DateTime.UtcNow, w);
            return w;
        });
        h.Biete("ort.lesen", async _ =>
        {
            if (f.Stand("standort") != "erlaubt") throw LeoFehler.NichtDa("Der Standort ist nicht freigegeben.");
            var o = await Hier() ?? throw LeoFehler.NichtDa("Der Standort ist gerade nicht zu bekommen.");
            Folge();
            return Angabe(o.Breite, o.Laenge);
        });
    }
    /// <summary>Breite und Länge auf zwei Stellen. Einen Ortsnamen nennt Windows nicht, den findet die Seite.</summary>
    private static Wert Angabe(double b, double l)
    {
        (b, l) = (Math.Round(b, 2), Math.Round(l, 2));
        var zahl = string.Create(CultureInfo.InvariantCulture, $"{b:0.00},{l:0.00}");
        return Wert.O(("ort", ""), ("breite", b), ("laenge", l), ("text", zahl + ", auf etwa einen Kilometer genau"), ("karte", "https://www.google.com/maps/search/?api=1&query=" + zahl));
    }
    /// <summary>Folgt dem Gerät sparsam: Windows meldet sich erst nach einem Kilometer.</summary>
    private void Folge()
    {
        if (folger is not null) return;
        try
        {
            folger = new Geolocator { DesiredAccuracyInMeters = 1000, MovementThreshold = 1000 };
            folger.PositionChanged += (_, e) =>
            {
                var p = e.Position.Coordinate.Point.Position;
                var neu = (Math.Round(p.Latitude, 2), Math.Round(p.Longitude, 2));
                huelle.Hauptfaden(() =>
                {
                    if (gemeldet == neu) return;
                    gemeldet = neu;
                    zwischen.Remove(""); // Das Wetter „hier“ gilt am neuen Ort nicht mehr.
                    huelle.Melde("ort.neu", Angabe(p.Latitude, p.Longitude));
                });
            };
        }
        catch (Exception e) when (e is COMException or UnauthorizedAccessException) { folger = null; }
    }
    private static async Task<Wetter.Ort?> Hier()
    {
        try
        {
            if (await Geolocator.RequestAccessAsync() != GeolocationAccessStatus.Allowed) return null;
            var p = (await new Geolocator { DesiredAccuracyInMeters = 1000 }.GetGeopositionAsync(TimeSpan.FromMinutes(10), TimeSpan.FromSeconds(8))).Coordinate.Point.Position;
            return new("", p.Latitude, p.Longitude);
        }
        catch (Exception e) when (e is COMException or UnauthorizedAccessException or TaskCanceledException) { return null; }
    }
}

/// <summary>Lautsprecher und Kopfhörer, die Windows gerade benutzt.</summary>
internal static class Tongeraete
{
    private static T? Mit<T>(Func<MMDevice, T> f)
    {
        try { using var l = new MMDeviceEnumerator(); using var g = l.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia); return f(g); } catch (Exception e) when (e is COMException or InvalidOperationException) { return default; }
    }
    public static int? Lautstaerke => Mit(g => (int?)Math.Round(g.AudioEndpointVolume.MasterVolumeLevelScalar * 100));
    public static bool Stumm => Mit(g => g.AudioEndpointVolume.Mute);
    public static int Setze(int w) => Mit(g =>
    {
        g.AudioEndpointVolume.MasterVolumeLevelScalar = Math.Clamp(w, 0, 100) / 100f;
        if (w > 0) g.AudioEndpointVolume.Mute = false;
        return (int?)Math.Round(g.AudioEndpointVolume.MasterVolumeLevelScalar * 100);
    }) ?? throw LeoFehler.NichtDa("Dieser Ausgang lässt sich nicht regeln.");
    /// <summary>Name des Kopfhörers, wenn der Ton gerade dorthin geht.</summary>
    public static string? Kopfhoerer => Mit(g => g.Properties[new PropertyKey(new Guid("1da5d803-d492-4edd-8c23-e0c0ffee7f0e"), 0)]?.Value is uint and (3 or 5) ? g.DeviceFriendlyName : null);
}

/// <summary>Akku, Kopfhörer, Lautstärke und Netz, soweit der PC sie hergibt.</summary>
internal sealed class Systemdienst : IDisposable
{
    private readonly System.Threading.Timer takt;
    private (DateTime Zeit, Wert Liste) hoerer;
    private Wert zuletzt;
    public Systemdienst(Huelle h)
    {
        h.Biete("system.stand", async _ => await Stand());
        h.Biete("system.helligkeit", Anzeige.Stelle);
        h.Biete("system.lautstaerke", a => Wert.O(("wert", a["wert"].Zahl is { } w ? Tongeraete.Setze((int)Math.Round(w)) : Tongeraete.Lautstaerke ?? throw LeoFehler.NichtDa("Es ist kein Lautsprecher angeschlossen."))));
        takt = new(async _ =>
        {
            try
            {
                var s = await Stand();
                var neu = Wert.O(("akku", s["akku"]), ("laedt", s["laedt"]), ("kopfhoerer", s["kopfhoerer"]));
                // Nur, wenn sich etwas geändert hat. Ob das der Rede wert ist, entscheidet die Seite.
                if (neu != zuletzt) { zuletzt = neu; h.MeldeSpaeter("system.akku", neu); }
            }
            catch (Exception e) { Protokoll.Fehler("Systemdaten", e); }
        }, null, TimeSpan.FromSeconds(240), TimeSpan.FromSeconds(240));
    }
    private async Task<Wert> Stand()
    {
        var p = SystemInformation.PowerStatus;
        var akku = (p.BatteryChargeStatus & BatteryChargeStatus.NoSystemBattery) == 0 && p.BatteryLifePercent is >= 0 and <= 1;
        if (DateTime.UtcNow - hoerer.Zeit > TimeSpan.FromSeconds(90)) hoerer = (DateTime.UtcNow, await Hoerer());
        return Wert.O(("akku", akku ? Math.Round(p.BatteryLifePercent * 100) : default(Wert)), ("laedt", akku ? p.PowerLineStatus == PowerLineStatus.Online : default(Wert)),
            ("kopfhoerer", hoerer.Liste), ("lautstaerke", Tongeraete.Lautstaerke is { } l ? Tongeraete.Stumm ? 0 : l : default(Wert)), ("netz", NetzArt()));
    }
    private static string NetzArt()
    {
        if (!NetworkInterface.GetIsNetworkAvailable()) return "aus";
        try { return NetworkInformation.GetInternetConnectionProfile() is not { } p ? "aus" : p.IsWlanConnectionProfile ? "wlan" : p.IsWwanConnectionProfile ? "mobil" : p.NetworkAdapter?.IanaInterfaceType == 6 ? "kabel" : "ja"; } catch (Exception e) when (e is COMException or InvalidCastException) { return "ja"; }
    }
    private const string ladung = "{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2";
    /// <summary>Den Akku nennt Windows nur bei manchen Bluetooth-Kopfhörern. Fehlt er, fehlt er auch hier.</summary>
    private static async Task<Wert> Hoerer()
    {
        if (Tongeraete.Kopfhoerer is not { } name) return Wert.Liste([]);
        int? akku = null;
        try
        {
            foreach (var d in await DeviceInformation.FindAllAsync("System.Devices.DevObjectType:=5 AND System.Devices.Connected:=System.StructuredQueryType.Boolean#True", [ladung], DeviceInformationKind.AssociationEndpoint))
                if (Namenssuche.Schlicht(name).Contains(Namenssuche.Schlicht(d.Name)) && d.Name.Length > 2 && d.Properties.TryGetValue(ladung, out var v) && v is byte b and > 0 and <= 100) akku = b;
        }
        catch (Exception e) when (e is COMException or ArgumentException) { }
        return Wert.L(Wert.O(("name", name), ("akku", akku is { } a ? a : default(Wert))));
    }
    public void Dispose() => takt.Dispose();
}

/// <summary>Merkt, wenn der PC angeht: <c>system.wach</c> jedes Mal, <c>tag.beginnt</c> einmal am Tag. Reden soll Leo dann nur, wenn es gerade passt.</summary>
internal sealed class Tagdienst : IDisposable
{
    private readonly Huelle huelle;
    private readonly Ablage ablage;
    private readonly Tagwaechter waechter = new();
    private DateTime zuletzt;
    private bool gesperrt;
    public Tagdienst(Huelle h, Ablage a)
    {
        (huelle, ablage) = (h, a);
        h.Biete("tag.gemeldet", w => { Erledige(w["tag"].Wort ?? Tagwaechter.Tag()); return Wert.O(("ok", true)); });
    }
    private bool Erledigt(string tag) => Orte.Merker.Text("tag") == tag || ablage.Lies(Tagwaechter.Liste).Any(e => e["id"].Text == tag) || ablage.Lies("mitteilungen").Any(e => e["id"].Text == "tagesbericht-" + tag);
    private void Erledige(string tag)
    {
        Orte.Merker.Setze("tag", tag);
        ablage.Setze(Tagwaechter.Liste, tag, Wert.O(("zeit", Zeit.Ms()), ("geraet", huelle.Art)));
        foreach (var e in ablage.Lies(Tagwaechter.Liste)) if (e["id"].Text is { } id && (e["zeit"].Zahl ?? 0) < Zeit.Ms() - 14 * 86_400_000d) ablage.Loesche(Tagwaechter.Liste, id);
    }
    /// <summary>Hört auf Aufwachen und Entsperren und meldet das erste Mal gleich selbst.</summary>
    public void Starte()
    {
        SystemEvents.PowerModeChanged += Strom;
        SystemEvents.SessionSwitch += Sitzung;
        Angegangen();
    }
    private void Strom(object s, PowerModeChangedEventArgs e) { if (e.Mode == PowerModes.Resume) huelle.Hauptfaden(Angegangen); }
    private void Sitzung(object s, SessionSwitchEventArgs e)
    {
        if (e.Reason is SessionSwitchReason.SessionLock or SessionSwitchReason.ConsoleDisconnect) gesperrt = true;
        else if (e.Reason is SessionSwitchReason.SessionUnlock or SessionSwitchReason.ConsoleConnect or SessionSwitchReason.SessionLogon) { gesperrt = false; huelle.Hauptfaden(Angegangen); }
    }
    private void Angegangen()
    {
        // Hinter der Sperre sieht und hört niemand zu. Dann zählt erst das Entsperren.
        if (gesperrt || (DateTime.UtcNow - zuletzt).TotalSeconds < 5) return;
        zuletzt = DateTime.UtcNow;
        huelle.Melde("system.wach");
        if (!waechter.Beginnt(DateTimeOffset.Now, Erledigt)) return;
        var g = Tagwaechter.Grund(Lagedienst.Zustand is { } s ? s is 2 or 3 or 4 : null, Tongeraete.Stumm || Tongeraete.Lautstaerke == 0, Freigaben.FremdesMikrofon(), null);
        huelle.Melde("tag.beginnt", Wert.O(("leise", g is not null), ("grund", g)));
    }
    public void Dispose() { SystemEvents.PowerModeChanged -= Strom; SystemEvents.SessionSwitch -= Sitzung; }
}

/// <summary>Das Lied zum Hochfahren, immer „Back in Black“. L.E.O. sucht die Datei selbst auf dem PC und behält davon den Anfang als eigene Kopie. Die gefundene Datei bleibt, wie sie ist. Ohne Lied läuft alles genauso, nur still.</summary>
internal static class Auftaktlied
{
    /// <summary>Der Auftakt spielt höchstens neunzehn Sekunden. Mehr aufzuheben kostet nur Speicher.</summary>
    private const double laenge = 20;
    public static string? Datei => new[] { Orte.Lied, Path.Combine(Orte.Teile, "Seite", "klang", "auftakt.mp3") }.FirstOrDefault(File.Exists);
    /// <summary><c>auftakt.lied {tun?: 'suchen'}</c> → <c>{da, eigenes, fest, neu}</c>. <c>fest</c>: Die Kopie stammt aus dieser Suche. <c>neu</c>: gerade eben gefunden.</summary>
    public static void Biete(Huelle h) => h.Biete("auftakt.lied", async a =>
    {
        var neu = false;
        if (a["tun"].Wort == "suchen" && (!Orte.Merker.Ja("lied.fest") || !File.Exists(Orte.Lied)) && await Task.Run(Suche)) { neu = true; Orte.Merker.Setze("lied.fest", true); }
        return Wert.O(("da", Datei is not null), ("eigenes", Datei == Orte.Lied), ("fest", Datei == Orte.Lied && Orte.Merker.Ja("lied.fest")), ("neu", neu));
    });
    private static bool Suche()
    {
        List<string> funde = [];
        var bis = DateTime.UtcNow.AddSeconds(8);
        var wie = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReparsePoint, MaxRecursionDepth = 7 };
        foreach (var o in new[] { "Music", "Downloads", "Desktop", "Documents", "Videos" }.Select(Orte.Bekannt).Append(Environment.GetEnvironmentVariable("OneDrive")).OfType<string>().Distinct(StringComparer.OrdinalIgnoreCase).Where(Directory.Exists))
            foreach (var p in Directory.EnumerateFiles(o, "*black*", wie)) { if (Liedwahl.Arten.Contains(Path.GetExtension(p))) funde.Add(p); if (DateTime.UtcNow > bis) break; }
        if (Liedwahl.Beste(funde) is not { } lied) return false;
        try { Uebernimm(lied); return true; } catch (LeoFehler) { return false; }
    }
    /// <summary>Nur die eigene Kopie, nie das Lied selbst. Braucht der Selbsttest.</summary>
    public static void Entferne() { File.Delete(Orte.Lied); Orte.Merker.Setze("lied.fest", false); }
    /// <summary>Erst daneben schreiben, dann tauschen: Misslingt es, bleibt das bisherige Lied.</summary>
    public static void Uebernimm(string u)
    {
        var neu = Orte.Lied + ".neu";
        try
        {
            Directory.CreateDirectory(Orte.Eigene);
            MediaFoundationApi.Startup();
            using (var q = new MediaFoundationReader(u, new() { RequestFloatOutput = false }))
            using (var z = new WaveFileWriter(neu, q.WaveFormat))
            {
                var rest = (long)(laenge * q.WaveFormat.SampleRate) * q.WaveFormat.BlockAlign;
                var b = new byte[q.WaveFormat.BlockAlign * 4096];
                int n;
                while (rest > 0 && (n = q.Read(b, 0, (int)Math.Min(rest, b.Length))) > 0) { z.Write(b, 0, n); rest -= n; }
                if (z.Length == 0) throw new InvalidDataException("leer");
            }
            File.Move(neu, Orte.Lied, true);
        }
        catch (Exception e)
        {
            Protokoll.Fehler("Auftaktlied", e);
            try { File.Delete(neu); } catch (IOException) { }
            throw LeoFehler.Fehler("Diese Datei kann ich nicht abspielen.");
        }
    }
}

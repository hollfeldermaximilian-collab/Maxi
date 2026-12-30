using System.Text.RegularExpressions;
using NAudio.CoreAudioApi;
using Windows.Media;
using Windows.Media.Control;

namespace Leo;

/// <summary>Musik über die Mediensteuerung von Windows: Spotify, Browser, Medienwiedergabe und alles andere, was sich dort meldet. Gesteuert wird, was gerade spielt, sonst was zuletzt lief.</summary>
internal sealed class Musikdienst : IDisposable
{
    private readonly Huelle huelle;
    private readonly HttpClient netz = new(Netz.Neu()) { Timeout = TimeSpan.FromSeconds(6), MaxResponseContentBufferSize = 400_000 };
    private GlobalSystemMediaTransportControlsSessionManager? leitung;
    private readonly HashSet<GlobalSystemMediaTransportControlsSession> gehoert = [];
    private CancellationTokenSource? schlaf;
    private Wert letztes;

    public Musikdienst(Huelle h)
    {
        huelle = h;
        h.Biete("musik.stand", async _ => await Stand());
        h.Biete("musik.tu", async a => { await Tu(a.Pflicht("aktion", "was ich tun soll"), a["suche"].Wort, a["wert"].Zahl); return Wert.Leer; });
        _ = Beginne();
    }
    public void Dispose() { schlaf?.Cancel(); netz.Dispose(); }

    private async Task<GlobalSystemMediaTransportControlsSessionManager> Leitung() => leitung ??= await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
    private async Task Beginne()
    {
        try
        {
            var l = await Leitung();
            // Die Spieler sagen von selbst Bescheid, wenn ein neuer Titel beginnt.
            void hoere() { lock (gehoert) foreach (var s in l.GetSessions()) if (Fremd(s) && gehoert.Add(s)) { s.MediaPropertiesChanged += (_, _) => Neues(); s.PlaybackInfoChanged += (_, _) => Neues(); } }
            l.SessionsChanged += (_, _) => { hoere(); Neues(); };
            hoere();
        }
        catch (Exception e) { Protokoll.Fehler("Mediensteuerung", e); }
    }
    private void Neues() => huelle.Hauptfaden(async () =>
    {
        try
        {
            var s = await Stand();
            var neu = Wert.O(("titel", s["titel"]), ("von", s["von"]), ("laeuft", s["laeuft"]));
            if (neu == letztes) return;
            letztes = neu;
            huelle.Melde("musik.neu", neu);
        }
        catch (Exception e) { Protokoll.Fehler("Musik", e); }
    });

    /// <summary>Was Leo selbst abspielt, etwa ein Radio, steuert die Seite.</summary>
    private static bool Fremd(GlobalSystemMediaTransportControlsSession s) => s.SourceAppUserModelId is { Length: > 0 } k && !k.StartsWith("Leo", StringComparison.OrdinalIgnoreCase) && !k.Contains("webview", StringComparison.OrdinalIgnoreCase);
    private static bool Laeuft(GlobalSystemMediaTransportControlsSession s) => s.GetPlaybackInfo()?.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
    private static bool Spotify(GlobalSystemMediaTransportControlsSession s) => s.SourceAppUserModelId.Contains("spotify", StringComparison.OrdinalIgnoreCase);
    /// <summary>Wer spielt, geht vor. Danach, was Windows für das Aktuelle hält.</summary>
    private async Task<GlobalSystemMediaTransportControlsSession?> Wer()
    {
        var l = await Leitung();
        var alle = l.GetSessions().Where(Fremd).ToList();
        return alle.Find(Laeuft) ?? (l.GetCurrentSession() is { } j && Fremd(j) ? j : alle.FirstOrDefault());
    }
    private static string Name(string kennung)
    {
        var k = kennung.ToLowerInvariant();
        foreach (var (teil, n) in new[] { ("spotify", "Spotify"), ("chrome", "Chrome"), ("msedge", "Edge"), ("firefox", "Firefox"), ("308046b0af4a39cb", "Firefox"), ("zunemusic", "Medienwiedergabe"), ("applemusic", "Apple Music"), ("itunes", "iTunes"), ("vlc", "VLC"), ("deezer", "Deezer"), ("tidal", "Tidal"), ("amazon", "Amazon Music"), ("foobar", "foobar2000") }) if (k.Contains(teil)) return n;
        var s = kennung.Split('!')[^1];
        return s.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? s[..^4] : s;
    }
    private static async Task<(string Titel, string Von)> Titel(GlobalSystemMediaTransportControlsSession s)
    {
        try { return await s.TryGetMediaPropertiesAsync() is { } m ? (m.Title ?? "", m.Artist ?? "") : ("", ""); } catch (Exception e) when (e is System.Runtime.InteropServices.COMException or InvalidOperationException or FileNotFoundException) { return ("", ""); }
    }
    private async Task<Wert> Stand()
    {
        if (await Wer() is not { } s) return Wert.O(("titel", ""), ("von", ""), ("laeuft", false));
        var (titel, von) = await Titel(s);
        return Wert.O(("titel", titel), ("von", von), ("laeuft", Laeuft(s)), ("lautstaerke", Laut(s, null) is { } l ? l : default(Wert)), ("wo", Name(s.SourceAppUserModelId)));
    }

    /// <summary>Lautstärke nur dieses Programms, wie im Lautstärkemixer.</summary>
    private static int? Laut(GlobalSystemMediaTransportControlsSession s, double? neu)
    {
        try
        {
            using var l = new MMDeviceEnumerator();
            using var g = l.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
            var alle = g.AudioSessionManager.Sessions;
            int? aus = null;
            for (var i = 0; i < alle.Count; i++)
            {
                using var a = alle[i];
                var datei = Path.GetFileNameWithoutExtension(Win32.Datei((int)a.GetProcessID));
                if (datei.Length < 3 || !s.SourceAppUserModelId.Contains(datei, StringComparison.OrdinalIgnoreCase)) continue;
                if (neu is { } n) { a.SimpleAudioVolume.Volume = (float)(Math.Clamp(n, 0, 100) / 100); if (n > 0) a.SimpleAudioVolume.Mute = false; }
                aus = (int)Math.Round(a.SimpleAudioVolume.Volume * 100);
            }
            return aus;
        }
        catch (System.Runtime.InteropServices.COMException) { return null; }
    }

    private async Task Tu(string aktion, string? suche, double? wert)
    {
        if (aktion is "schlaftimer" or "schlaftimer_aus")
        {
            schlaf?.Cancel();
            schlaf = null;
            if (aktion == "schlaftimer") { schlaf = new(); _ = Schlafe(Math.Clamp(wert ?? 30, 1, 600), schlaf.Token); }
            return;
        }
        if (aktion == "spielen" && suche is not null) { await Spiele(suche); return; }
        if (await Wer() is not { } s)
        {
            if (aktion == "pause") return;
            if (aktion is not ("spielen" or "weiter")) throw LeoFehler.NichtDa("Es ist gerade kein Programm offen, das Musik spielt.");
            s = await Wecke();
        }
        var name = Name(s.SourceAppUserModelId);
        var k = s.GetPlaybackInfo().Controls;
        LeoFehler nein() => LeoFehler.NichtDa($"Das lässt {name} von außen nicht zu.");
        switch (aktion)
        {
            case "spielen" or "weiter":
                if (!Laeuft(s) && !await s.TryPlayAsync()) throw nein();
                await Bis(() => Laeuft(s), $"{name} spielt noch nicht.");
                break;
            case "pause":
                if (!Laeuft(s)) return;
                if (!await s.TryPauseAsync() && !await s.TryStopAsync()) throw nein();
                await Bis(() => !Laeuft(s), $"{name} hat nicht angehalten.");
                break;
            case "naechstes": if (!k.IsNextEnabled || !await s.TrySkipNextAsync()) throw nein(); break;
            case "vorheriges": if (!k.IsPreviousEnabled || !await s.TrySkipPreviousAsync()) throw nein(); break;
            case "zufall_an" or "zufall_aus": if (!k.IsShuffleEnabled || !await s.TryChangeShuffleActiveAsync(aktion == "zufall_an")) throw nein(); break;
            case "lautstaerke":
                if (Laut(s, wert ?? throw LeoFehler.Fehler("Wie laut, fehlt noch.")) is null) throw LeoFehler.NichtDa($"{name} lässt sich nicht einzeln leiser oder lauter stellen.");
                break;
            case "spulen":
                // Null heißt von vorn, sonst Sekunden vor oder zurück.
                var t = s.GetTimelineProperties();
                var ort = wert is null or 0 ? t.StartTime : t.Position + (Laeuft(s) ? DateTimeOffset.UtcNow - t.LastUpdatedTime : TimeSpan.Zero) + TimeSpan.FromSeconds(wert.Value);
                if (!k.IsPlaybackPositionEnabled || !await s.TryChangePlaybackPositionAsync((ort < t.StartTime ? t.StartTime : ort > t.EndTime ? t.EndTime : ort).Ticks)) throw nein();
                break;
            default: throw nein();
        }
    }
    private async Task Schlafe(double minuten, CancellationToken halt)
    {
        try { await Task.Delay(TimeSpan.FromMinutes(minuten), halt); await Tu("pause", null, null); } catch (OperationCanceledException) { } catch (LeoFehler e) { Protokoll.Fehler("Schlaftimer", e); }
    }
    private static async Task Bis(Func<bool> ist, string sonst) { for (var i = 0; i < 20; i++) { if (ist()) return; await Task.Delay(150); } throw LeoFehler.Fehler(sonst); }

    /// <summary>Nichts offen: Dann beginnt Spotify, wo es aufgehört hat.</summary>
    private async Task<GlobalSystemMediaTransportControlsSession> Wecke()
    {
        await Kontaktwege.Oeffne("spotify:", "Es ist gerade kein Programm offen, das Musik spielt, und Spotify ist auf diesem PC nicht installiert.");
        for (var i = 0; i < 48; i++) { await Task.Delay(250); if ((await Leitung()).GetSessions().FirstOrDefault(Spotify) is { } s) { await Task.Delay(800); return s; } }
        throw LeoFehler.Fehler("Spotify ist offen, meldet aber noch nichts zum Abspielen.");
    }
    private async Task Spiele(string was)
    {
        const string fehlt = "Einen bestimmten Titel kann ich nur in Spotify suchen, und das ist auf diesem PC nicht installiert.";
        if (await Finde(was) is not { } u)
        {
            await Kontaktwege.Oeffne("spotify:search:" + Adressen.Kodiert(was), fehlt);
            throw LeoFehler.Fehler($"Spotify zeigt die Suche nach „{was}“. Von selbst starten kann ich nur Titel, deren Kennung ich finde.");
        }
        var vorher = (await Leitung()).GetSessions().FirstOrDefault(Spotify) is { } a ? await Titel(a) : default;
        // Manche Fassungen von Spotify öffnen den Titel nur. Mit dem Zusatz beginnen auch sie zu spielen.
        foreach (var adresse in new[] { u, u + ":play" })
        {
            await Kontaktwege.Oeffne(adresse, fehlt);
            for (var i = 0; i < 24; i++)
            {
                await Task.Delay(250);
                if ((await Leitung()).GetSessions().FirstOrDefault(Spotify) is { } s && Laeuft(s) && await Titel(s) is { Titel.Length: > 0 } t && t != vorher) return;
            }
        }
        throw LeoFehler.Fehler($"Spotify zeigt „{was}“, hat es aber nicht von selbst gestartet. Ein Klick auf Abspielen genügt.");
    }

    /// <summary>Findet zu einem gesprochenen Titel seine Kennung bei Spotify: über Apples offene Titelsuche und das Verzeichnis von Songlink, beide ohne Anmeldung. Hinaus geht nur, wonach gesucht wird.</summary>
    private async Task<string?> Finde(string was)
    {
        async Task<Wert> hole(string t) { try { using var a = await netz.GetAsync(t); return a.IsSuccessStatusCode ? Wert.Versuche(await a.Content.ReadAsByteArrayAsync()) ?? default : default; } catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { return default; } }
        var l = await hole("https://itunes.apple.com/search?media=music&entity=song&limit=1&country=DE&term=" + Adressen.Kodiert(was));
        if (l["results"].Elemente is not [var eins, ..] || eins["trackViewUrl"].Text is not { } u) return null;
        var k = (await hole("https://api.song.link/v1-alpha.1/links?userCountry=DE&songIfSingle=true&url=" + Adressen.Kodiert(u)))["linksByPlatform"]["spotify"]["nativeAppUriDesktop"].Text;
        return k is not null && Regex.IsMatch(k, "^spotify:track:[A-Za-z0-9]{22}$") ? k : null;
    }
}

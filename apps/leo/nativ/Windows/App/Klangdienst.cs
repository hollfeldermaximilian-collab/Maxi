using System.Runtime.InteropServices;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;

namespace Leo;

/// <summary>
/// Worüber der Ton läuft und wie laut jedes Programm ist: <c>ton.geraete</c>, <c>ton.waehle</c>, <c>ton.programme</c>, <c>ton.regle</c>.
/// Nach jeder Änderung liest er nach und meldet, was wirklich gilt.
/// </summary>
internal static class Klangdienst
{
    /// <param name="spielordner">wo das laufende Spiel liegt; daran erkennt er dessen Ton</param>
    public static void Biete(Huelle h, Func<string?> spielordner)
    {
        h.Biete("ton.geraete", _ => Task.Run(() => Wert.O(("geraete", Wert.Liste(Geraete())))));
        h.Biete("ton.waehle", a => { var id = a.Pflicht("id", "das Gerät"); return Task.Run(() => Waehle(id)); });
        h.Biete("ton.programme", _ => { var o = spielordner(); return Task.Run(() => Wert.O(("programme", Wert.Liste(MitSitzungen(l => l.Select(s => Beschreibe(s, o)).ToList()))))); });
        h.Biete("ton.regle", a =>
        {
            var id = a.Pflicht("id", "das Programm");
            if (a["wert"].Zahl is not { } w || !double.IsFinite(w)) throw LeoFehler.Fehler("Mir fehlt, wie laut es sein soll.");
            return Task.Run(() => Stelle(id, (int)Math.Round(Math.Clamp(w, 0, 100))));
        });
    }

    // ---- Geräte
    private static T Mit<T>(Func<MMDeviceEnumerator, T> f)
    {
        try { using var l = new MMDeviceEnumerator(); return f(l); }
        catch (Exception e) when (e is COMException or InvalidOperationException) { Protokoll.Fehler("Tongeräte", e); throw LeoFehler.Fehler("Windows gibt die Tongeräte gerade nicht her."); }
    }
    private static string? Standard(MMDeviceEnumerator l)
    {
        try { using var g = l.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia); return g.ID; } catch (COMException) { return null; }
    }
    private static List<Wert> Geraete() => Mit(l =>
    {
        var jetzt = Standard(l);
        List<Wert> r = [];
        foreach (var g in l.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active))
            using (g) r.Add(Wert.O(("id", g.ID), ("name", g.FriendlyName), ("an", g.ID == jetzt), ("art", Art(g))));
        return r;
    });
    private static string Art(MMDevice g) => (g.Properties[new PropertyKey(new Guid("1da5d803-d492-4edd-8c23-e0c0ffee7f0e"), 0)]?.Value as uint?) switch { 1 => "lautsprecher", 3 or 5 => "kopfhoerer", 9 => "bildschirm", _ => "sonst" };

    private static async Task<Wert> Waehle(string id)
    {
        // Nur, was gerade angeschlossen ist. So kommt kein fremder Text bis zu Windows.
        var ziel = Geraete().FirstOrDefault(g => g["id"].Text == id);
        if (ziel.IstNichts) throw LeoFehler.NichtDa("Dieses Tongerät ist gerade nicht angeschlossen.");
        try
        {
            var w = (IPolicyConfig)new PolicyConfig();
            // Alle drei Rollen, sonst liefe ein Gespräch weiter über das alte Gerät.
            foreach (var rolle in new[] { Role.Multimedia, Role.Console, Role.Communications }) Marshal.ThrowExceptionForHR(w.SetDefaultEndpoint(id, rolle));
        }
        catch (Exception e) when (e is COMException or InvalidCastException or UnauthorizedAccessException) { Protokoll.Fehler("Tongerät", e); throw LeoFehler.Fehler("Windows hat das Tongerät nicht gewechselt."); }
        for (var i = 0; i < 12 && Mit(Standard) != id; i++) await Task.Delay(80);
        return Wert.O(("id", id), ("name", ziel["name"]), ("an", Mit(Standard) == id));
    }

    // ---- Programme
    private sealed record Sitzung(string Id, string Name, string Datei, List<AudioSessionControl> Teile);
    /// <summary>Ein Programm hat oft mehrere Tonspuren und mehrere Prozesse. Zusammengefasst wird nach der Programmdatei.</summary>
    private static T MitSitzungen<T>(Func<List<Sitzung>, T> f) => Mit(l =>
    {
        MMDevice g;
        try { g = l.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia); } catch (COMException) { throw LeoFehler.NichtDa("Es ist kein Lautsprecher angeschlossen."); }
        using (g)
        {
            var alle = g.AudioSessionManager.Sessions;
            Dictionary<string, Sitzung> d = [];
            for (var i = 0; i < alle.Count; i++)
            {
                var s = alle[i];
                if (s.State == AudioSessionState.AudioSessionStateExpired || s.IsSystemSoundsSession || Programm((int)s.GetProcessID) is not { } p) continue;
                if (!d.TryGetValue(p.Id, out var alt)) d[p.Id] = alt = new(p.Id, p.Name, p.Datei, []);
                alt.Teile.Add(s);
            }
            return f([.. d.Values]);
        }
    });
    private static (string Id, string Name, string Datei)? Programm(int pid)
    {
        if (pid <= 0 || pid == Environment.ProcessId || Win32.Datei(pid) is not { Length: > 0 } datei) return null;
        var w = new Fremdfenster(0, pid, datei, "");
        // In diesem Baustein steckt die Oberfläche vieler Programme, auch die eigene. Einen Namen hat er nicht.
        return w.Kennung == "msedgewebview2" ? null : (w.Kennung, w.Name, datei);
    }
    private static int Laut(Sitzung s) => (int)Math.Round(s.Teile.Max(t => t.SimpleAudioVolume.Volume) * 100);
    private static Wert Beschreibe(Sitzung s, string? spiel) => Wert.O(("id", s.Id), ("name", s.Name), ("wert", Laut(s)), ("stumm", s.Teile.All(t => t.SimpleAudioVolume.Mute)), ("laeuft", s.Teile.Any(t => t.State == AudioSessionState.AudioSessionStateActive)), ("spiel", !string.IsNullOrEmpty(spiel) && Spielfund.Drin(spiel, s.Datei)));
    private static Wert Stelle(string id, int wert) => MitSitzungen(l =>
    {
        var s = l.FirstOrDefault(s => s.Id == id) ?? throw LeoFehler.NichtDa("Dieses Programm gibt gerade keinen Ton aus.");
        var vorher = s.Teile.All(t => t.SimpleAudioVolume.Mute) ? 0 : Laut(s);
        foreach (var t in s.Teile) { t.SimpleAudioVolume.Volume = wert / 100f; t.SimpleAudioVolume.Mute = wert == 0; }
        return Wert.O(("id", id), ("name", s.Name), ("wert", s.Teile.All(t => t.SimpleAudioVolume.Mute) ? 0 : Laut(s)), ("vorher", vorher));
    });

    // Diese Schnittstelle benutzt die Taskleiste selbst; eine öffentliche zum Umschalten gibt es nicht. Genutzt wird nur SetDefaultEndpoint, die Plätze davor halten die Reihenfolge.
    [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] private class PolicyConfig;
    [ComImport, Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPolicyConfig
    {
        void P1(); void P2(); void P3(); void P4(); void P5(); void P6(); void P7(); void P8(); void P9(); void P10();
        [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string geraet, Role rolle);
    }
}

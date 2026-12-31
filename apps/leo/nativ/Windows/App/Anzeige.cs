using System.Runtime.InteropServices;
using Microsoft.CSharp.RuntimeBinder;

namespace Leo;

/// <summary>
/// Wie hell die Bildschirme sind. Bildschirme am Kabel hören auf DDC/CI, den eingebauten eines Notebooks stellt Windows selbst.
/// Nicht jeder macht mit; wer es nicht tut, fehlt hier, statt dass etwas behauptet wird.
/// </summary>
internal static unsafe partial class Anzeige
{
    [StructLayout(LayoutKind.Sequential, Pack = 1)] private struct Geraet { public nint Griff; public fixed char Name[128]; }
    [LibraryImport("dxva2.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool GetNumberOfPhysicalMonitorsFromHMONITOR(nint m, out uint zahl);
    [LibraryImport("dxva2.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool GetPhysicalMonitorsFromHMONITOR(nint m, uint zahl, Geraet* l);
    [LibraryImport("dxva2.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool DestroyPhysicalMonitor(nint g);
    [LibraryImport("dxva2.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool GetMonitorBrightness(nint g, out uint min, out uint jetzt, out uint max);
    [LibraryImport("dxva2.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool SetMonitorBrightness(nint g, uint wert);

    /// <summary>Unter fünf Prozent wird mancher Bildschirm ganz schwarz, und dann findet man nicht mehr zurück.</summary>
    private static int Grenze(double w) => (int)Math.Round(Math.Clamp(w, 5, 100));

    /// <summary>Geht jeden Bildschirm durch. <paramref name="neu"/> bekommt Nummer und jetzigen Wert und nennt den neuen, oder nichts, wenn er bleiben soll.</summary>
    private static List<(int Vorher, int Jetzt)> Durch(Func<int, int, int?> neu)
    {
        var l = new List<(int, int)>();
        var g = stackalloc Geraet[16];
        foreach (var s in Screen.AllScreens)
        {
            var m = Win32.MonitorFromPoint(new() { X = s.Bounds.X + s.Bounds.Width / 2, Y = s.Bounds.Y + s.Bounds.Height / 2 }, 2);
            if (!GetNumberOfPhysicalMonitorsFromHMONITOR(m, out var zahl) || zahl is 0 or > 16) continue;
            if (!GetPhysicalMonitorsFromHMONITOR(m, zahl, g)) continue;
            for (var i = 0; i < zahl; i++)
                try
                {
                    if (!GetMonitorBrightness(g[i].Griff, out var min, out var ist, out var max) || max <= min) continue;
                    var vorher = Prozent(ist, min, max);
                    if (neu(l.Count, vorher) is not { } w) { l.Add((vorher, vorher)); continue; }
                    if (!SetMonitorBrightness(g[i].Griff, (uint)Math.Round(min + (max - min) * (Grenze(w) / 100.0)))) continue;
                    // Manche nehmen den Befehl an und tun nichts. Gemeldet wird, was der Bildschirm danach selbst sagt.
                    Thread.Sleep(120);
                    l.Add((vorher, GetMonitorBrightness(g[i].Griff, out min, out ist, out max) && max > min ? Prozent(ist, min, max) : Grenze(w)));
                }
                finally { DestroyPhysicalMonitor(g[i].Griff); }
        }
        // Der eingebaute Bildschirm eines Notebooks. Rechner ohne einen kennen diese Klasse nicht und werfen beim ersten Zugriff.
        try
        {
            dynamic wmi = ((dynamic)Activator.CreateInstance(Type.GetTypeFromProgID("WbemScripting.SWbemLocator", true)!)!).ConnectServer(".", @"root\wmi");
            foreach (var o in wmi.ExecQuery("SELECT * FROM WmiMonitorBrightness WHERE Active = TRUE"))
            {
                int vorher = Convert.ToInt32(o.CurrentBrightness);
                if (neu(l.Count, vorher) is not { } w) { l.Add((vorher, vorher)); continue; }
                foreach (var b in wmi.ExecQuery("SELECT * FROM WmiMonitorBrightnessMethods"))
                    if ((string)b.InstanceName == (string)o.InstanceName) { b.WmiSetBrightness(1, (byte)Grenze(w)); l.Add((vorher, Grenze(w))); }
            }
        }
        catch (Exception e) when (e is COMException or RuntimeBinderException or UnauthorizedAccessException) { }
        return l;
    }
    private static int Prozent(uint w, uint min, uint max) => (int)Math.Round((Math.Clamp(w, min, max) - min) * 100.0 / (max - min));

    /// <summary>{wert} für alle gleich, {plus} je Bildschirm vom jetzigen aus, {werte} einzeln der Reihe nach (zum Zurücknehmen), nichts davon liest nur.</summary>
    public static Task<Wert> Stelle(Wert a) => Nebenbei.Tu(() =>
    {
        var (fest, plus, einzeln) = (a["wert"].Zahl, a["plus"].Zahl, a["werte"].Elemente);
        var l = Durch((i, ist) => fest is { } w ? Grenze(w) : plus is { } p ? Grenze(ist + p) : i < einzeln.Count && einzeln[i].Zahl is { } e ? Grenze(e) : null);
        if (l.Count == 0) throw LeoFehler.NichtDa("Deine Bildschirme lassen sich von hier aus nicht heller oder dunkler stellen. Bei vielen geht es, sobald im Menü am Gerät „DDC/CI“ eingeschaltet ist.");
        return Wert.O(("werte", Wert.Liste(l.Select(x => (Wert)x.Jetzt))), ("vorher", Wert.Liste(l.Select(x => (Wert)x.Vorher))));
    });
}

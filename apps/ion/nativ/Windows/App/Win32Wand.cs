using System.Runtime.InteropServices;

namespace Ion;

/// <summary>Aufrufe für den Hintergrund: Bildschirme, Schreibtischfenster, Strom und Sperre.</summary>
internal static unsafe partial class Win32
{
    [LibraryImport("user32.dll", EntryPoint = "FindWindowExW", StringMarshalling = StringMarshalling.Utf16)] public static partial IntPtr FindWindowEx(IntPtr in_, IntPtr nach, string? klasse, string? titel);
    [LibraryImport("user32.dll", EntryPoint = "RegisterWindowMessageW", StringMarshalling = StringMarshalling.Utf16)] public static partial uint RegisterWindowMessage(string name);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool SetLayeredWindowAttributes(IntPtr f, uint farbe, byte deckkraft, uint wie);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool RedrawWindow(IntPtr f, IntPtr r, IntPtr b, uint wie);
    [LibraryImport("wtsapi32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool WTSRegisterSessionNotification(IntPtr f, uint wie);
    [LibraryImport("wtsapi32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool WTSUnRegisterSessionNotification(IntPtr f);
    [LibraryImport("user32.dll")] public static partial IntPtr RegisterPowerSettingNotification(IntPtr f, in Guid was, uint wie);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool UnregisterPowerSettingNotification(IntPtr h);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool UnhookWinEvent(IntPtr h);

    [StructLayout(LayoutKind.Sequential)] public struct Stromlage { public Guid Was; public uint Laenge; public byte Wert; }
    [StructLayout(LayoutKind.Sequential)] private struct Akku { public byte Netz, Lage, Prozent, Sparsam; public int Rest, Voll; }
    [LibraryImport("kernel32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool GetSystemPowerStatus(out Akku a);
    /// <summary>Läuft der Stromsparmodus?</summary>
    public static bool Sparsam => GetSystemPowerStatus(out var a) && a.Sparsam == 1;

    [StructLayout(LayoutKind.Sequential)] private struct Monitor { public int Laenge; public Kante Ganz, Frei; public uint Wie; public fixed char Name[32]; }
    private delegate int MonitorRuf(IntPtr m, IntPtr d, IntPtr r, IntPtr p);
    [LibraryImport("user32.dll")] private static partial int EnumDisplayMonitors(IntPtr d, IntPtr r, MonitorRuf f, IntPtr p);
    [LibraryImport("user32.dll", EntryPoint = "GetMonitorInfoW")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool GetMonitorInfo(IntPtr m, Monitor* i);
    /// <summary>Alle Bildschirme in echten Bildpunkten, frisch von Windows.</summary>
    public static List<Bildflaeche> Bildschirme()
    {
        List<Bildflaeche> l = [];
        _ = EnumDisplayMonitors(0, 0, (m, _, _, _) =>
        {
            var i = new Monitor { Laenge = sizeof(Monitor) };
            if (GetMonitorInfo(m, &i)) l.Add(new(new(i.Name), Als(i.Ganz), Als(i.Frei), (i.Wie & 1) != 0, GetDpiForMonitor(m, 0, out var x, out _) == 0 && x > 0 ? x / 96.0 : 1));
            return 1;
        }, 0);
        return l;
    }
    public static Feld Als(Kante k) => new(k.L, k.O, k.R - k.L, k.U - k.O);
}

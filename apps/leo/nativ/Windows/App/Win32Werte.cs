using System.Runtime.InteropServices;

namespace Leo;

/// <summary>Aufrufe für die Werte des Rechners und für die Maus über dem Schreibtisch.</summary>
internal static unsafe partial class Win32
{
    [LibraryImport("ntdll.dll")] private static partial int NtQuerySystemInformation(int was, void* ziel, int groesse, out int gebraucht);
    [StructLayout(LayoutKind.Sequential)] private struct Kernzeit { public long Leer, System, Nutzer, Dpc, Unterbrechung; public uint Zahl, Luecke; }
    /// <summary>Je Kern: Zeit im Leerlauf und Zeit überhaupt. Windows zählt den Leerlauf zur Systemzeit.</summary>
    public static List<(long Leer, long Alles)>? Kernzeiten()
    {
        const int hoechstens = 256;
        var k = stackalloc Kernzeit[hoechstens];
        if (NtQuerySystemInformation(8, k, sizeof(Kernzeit) * Math.Min(hoechstens, Math.Max(1, GetActiveProcessorCount(0))), out var n) != 0) return null;
        List<(long, long)> l = [];
        for (var i = 0; i < n / sizeof(Kernzeit); i++) l.Add((k[i].Leer, k[i].System + k[i].Nutzer));
        return l.Count > 0 ? l : null;
    }
    [LibraryImport("kernel32.dll")] private static partial int GetActiveProcessorCount(ushort gruppe);

    /// <summary>So steht ein Prozess in der Liste von Windows (64 Bit). Darauf folgen seine Fäden, der nächste beginnt bei <c>Weiter</c>.</summary>
    [StructLayout(LayoutKind.Explicit)]
    private struct Prozess
    {
        [FieldOffset(0)] public uint Weiter;
        [FieldOffset(4)] public uint Faeden;
        [FieldOffset(8)] public long Eigen;
        [FieldOffset(40)] public long Nutzer;
        [FieldOffset(48)] public long System;
        [FieldOffset(56)] public ushort Laenge;
        [FieldOffset(64)] public char* Name;
        [FieldOffset(80)] public long Nr;
    }
    private static int platz = 1 << 19;
    /// <summary>Alle Prozesse in einem einzigen Ruf, ohne einen davon zu öffnen.</summary>
    public static List<Vorgang>? Vorgaenge()
    {
        for (var v = 0; v < 4; v++)
        {
            var p = (byte*)NativeMemory.Alloc((nuint)platz);
            try
            {
                var r = NtQuerySystemInformation(5, p, platz, out var n);
                if (r == unchecked((int)0xC0000004)) { platz = Math.Max(platz, n) + (1 << 16); continue; }
                if (r != 0) return null;
                List<Vorgang> l = [];
                for (var q = p; ;)
                {
                    var e = (Prozess*)q;
                    l.Add(new((int)e->Nr, e->Name == null ? "" : new(e->Name, 0, e->Laenge / 2), e->Nutzer + e->System, e->Eigen, (int)e->Faeden));
                    if (e->Weiter == 0) return l;
                    q += e->Weiter;
                }
            }
            finally { NativeMemory.Free(p); }
        }
        return null;
    }

    [StructLayout(LayoutKind.Sequential)] private struct Speicherlage { public uint Laenge, Last; public ulong Ganz, Frei, AuslagernGanz, AuslagernFrei, EigenGanz, EigenFrei, Mehr; }
    [LibraryImport("kernel32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool GlobalMemoryStatusEx(ref Speicherlage s);
    /// <summary>Belegter und ganzer Arbeitsspeicher in Byte.</summary>
    public static (long Voll, long Ganz) Speicher()
    {
        var s = new Speicherlage { Laenge = (uint)sizeof(Speicherlage) };
        return GlobalMemoryStatusEx(ref s) ? ((long)(s.Ganz - s.Frei), (long)s.Ganz) : (0, 0);
    }
    /// <summary>Stand des Akkus, <c>null</c> ohne Akku. Der Rest in Sekunden, sobald Windows ihn kennt.</summary>
    public static (int Prozent, bool AmNetz, int? Bleibt)? Akkustand() => GetSystemPowerStatus(out var a) && (a.Lage & 128) == 0 && a.Prozent <= 100 ? (a.Prozent, a.Netz == 1, a.Rest > 0 ? a.Rest : null) : null;

    // Leistungsanzeige
    [LibraryImport("pdh.dll", EntryPoint = "PdhOpenQueryW", StringMarshalling = StringMarshalling.Utf16)] public static partial int PdhOpenQuery(string? quelle, IntPtr marke, out IntPtr abfrage);
    [LibraryImport("pdh.dll", EntryPoint = "PdhAddEnglishCounterW", StringMarshalling = StringMarshalling.Utf16)] public static partial int PdhAddEnglishCounter(IntPtr abfrage, string pfad, IntPtr marke, out IntPtr zaehler);
    [LibraryImport("pdh.dll")] public static partial int PdhCollectQueryData(IntPtr abfrage);
    [LibraryImport("pdh.dll")] public static partial int PdhCloseQuery(IntPtr abfrage);
    [StructLayout(LayoutKind.Sequential)] private struct Zaehlwert { public uint Lage, Luecke; public double Zahl; }
    [StructLayout(LayoutKind.Sequential)] private struct Zaehlzeile { public char* Name; public Zaehlwert Wert; }
    [LibraryImport("pdh.dll")] private static partial int PdhGetFormattedCounterValue(IntPtr zaehler, uint art, uint* typ, Zaehlwert* wert);
    [LibraryImport("pdh.dll", EntryPoint = "PdhGetFormattedCounterArrayW")] private static partial int PdhGetFormattedCounterArray(IntPtr zaehler, uint art, ref uint groesse, out uint zahl, void* zeilen);
    private const uint alsZahl = 0x200 | 0x8000;
    public static double? Zahl(IntPtr zaehler) { Zaehlwert w; return PdhGetFormattedCounterValue(zaehler, alsZahl, null, &w) == 0 && w.Lage <= 1 && double.IsFinite(w.Zahl) ? Math.Max(0, w.Zahl) : null; }
    public static List<(string Name, double Wert)> Zahlen(IntPtr zaehler)
    {
        List<(string, double)> l = [];
        uint g = 0;
        if (PdhGetFormattedCounterArray(zaehler, alsZahl, ref g, out _, null) != unchecked((int)0x800007D2) || g == 0) return l;
        var p = (byte*)NativeMemory.Alloc(g);
        try
        {
            if (PdhGetFormattedCounterArray(zaehler, alsZahl, ref g, out var n, p) != 0) return l;
            var z = (Zaehlzeile*)p;
            for (var i = 0; i < n; i++) if (z[i].Wert.Lage <= 1) l.Add((new(z[i].Name), z[i].Wert.Zahl));
        }
        finally { NativeMemory.Free(p); }
        return l;
    }

    // Grafikkarten
    internal sealed record Grafikkarte(ulong Kennung, string Name, long Speicher);
    [StructLayout(LayoutKind.Sequential)] private struct Karte { public fixed char Name[128]; public uint Hersteller, Geraet, Bau, Stand; public nuint Eigen, System, Geteilt; public uint Unten; public int Oben; public uint Wie; }
    [LibraryImport("dxgi.dll")] private static partial int CreateDXGIFactory1(in Guid was, out IntPtr f);
    /// <summary>Echte Grafikkarten mit Namen und eigenem Speicher. Was Windows nur nachahmt, zählt nicht.</summary>
    public static List<Grafikkarte> Grafikkarten()
    {
        List<Grafikkarte> l = [];
        if (CreateDXGIFactory1(new Guid("770aae78-f26f-4dba-a829-253c83d1b387"), out var f) != 0) return l;
        try
        {
            for (uint i = 0; i < 16; i++)
            {
                IntPtr a;
                // Plätze in der Tafel der Schnittstelle: 12 EnumAdapters1, 10 GetDesc1, 2 Release
                if (((delegate* unmanaged<IntPtr, uint, IntPtr*, int>)(*(void***)f)[12])(f, i, &a) != 0) break;
                Karte k;
                if (((delegate* unmanaged<IntPtr, Karte*, int>)(*(void***)a)[10])(a, &k) == 0 && (k.Wie & 2) == 0) l.Add(new((ulong)(uint)k.Oben << 32 | k.Unten, Auslastung.Name(new(k.Name)), (long)k.Eigen));
                _ = ((delegate* unmanaged<IntPtr, uint>)(*(void***)a)[2])(a);
            }
        }
        finally { _ = ((delegate* unmanaged<IntPtr, uint>)(*(void***)f)[2])(f); }
        return l;
    }

    // Maus über dem Schreibtisch
    [StructLayout(LayoutKind.Sequential)] private struct Rohgeraet { public ushort Seite, Art; public uint Wie; public IntPtr Fenster; }
    [LibraryImport("user32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool RegisterRawInputDevices(Rohgeraet* g, uint n, uint groesse);
    [LibraryImport("user32.dll")] private static partial int GetRawInputData(IntPtr h, uint was, void* ziel, ref uint groesse, uint kopf);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool GetCursorPos(out Punkt p);
    /// <summary>Meldet diesem Fenster Bewegung und Tasten der Maus, auch wenn ein anderes vorn ist. Niemand verliert dadurch etwas: Der Klick geht trotzdem dorthin, wo er hingehört.</summary>
    public static bool HoereMaus(IntPtr f, bool an) { var g = new Rohgeraet { Seite = 1, Art = 2, Wie = an ? 0x100u : 1u, Fenster = an ? f : 0 }; return RegisterRawInputDevices(&g, 1, (uint)sizeof(Rohgeraet)); }
    /// <summary>Was an der Maus geschah: gedrückt, losgelassen oder nur bewegt. Es zählt die Haupttaste, auch wenn der Nutzer die Tasten vertauscht hat.</summary>
    public static (bool Runter, bool Hoch) Mausereignis(IntPtr h)
    {
        var p = stackalloc byte[64];
        uint n = 64;
        if (GetRawInputData(h, 0x10000003, p, ref n, 24) < 32 || *(uint*)p != 0) return default;
        var t = *(ushort*)(p + 28);
        var links = GetSystemMetrics(23) == 0;
        return ((t & (links ? 1 : 4)) != 0, (t & (links ? 2 : 8)) != 0);
    }
}

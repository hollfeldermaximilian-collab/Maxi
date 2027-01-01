using System.Runtime.InteropServices;

namespace Leo;

/// <summary>Aufrufe für fremde Fenster, Eingaben und Papierkorb.</summary>
internal static unsafe partial class Win32
{
    public delegate int FensterRuf(IntPtr f, IntPtr p);
    public delegate void EreignisRuf(IntPtr haken, uint was, IntPtr f, int objekt, int kind, uint faden, uint zeit);
    public delegate IntPtr HakenRuf(int nr, IntPtr w, IntPtr l);

    // Fenster
    [LibraryImport("user32.dll")] public static partial int EnumWindows(FensterRuf f, IntPtr p);
    [LibraryImport("user32.dll")] public static partial int EnumChildWindows(IntPtr f, FensterRuf r, IntPtr p);
    [LibraryImport("user32.dll")] public static partial IntPtr GetWindow(IntPtr f, uint was);
    [LibraryImport("user32.dll")] public static partial IntPtr GetAncestor(IntPtr f, uint was);
    [LibraryImport("user32.dll")] public static partial uint GetWindowThreadProcessId(IntPtr f, out int pid);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool IsWindow(IntPtr f);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool IsWindowVisible(IntPtr f);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool IsIconic(IntPtr f);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool IsHungAppWindow(IntPtr f);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool ShowWindowAsync(IntPtr f, int wie);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool ShowWindow(IntPtr f, int wie);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool GetWindowRect(IntPtr f, out Kante r);
    [LibraryImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static partial IntPtr GetWindowLongPtr(IntPtr f, int was);
    [LibraryImport("user32.dll", EntryPoint = "GetWindowTextW")] private static partial int GetWindowText(IntPtr f, char* t, int n);
    [LibraryImport("user32.dll", EntryPoint = "GetClassNameW")] private static partial int GetClassName(IntPtr f, char* t, int n);
    [LibraryImport("user32.dll")] public static partial IntPtr WindowFromPoint(Punkt p);
    [LibraryImport("user32.dll")] public static partial IntPtr SetWinEventHook(uint von, uint bis, IntPtr m, EreignisRuf r, uint pid, uint faden, uint wie);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool SetWindowDisplayAffinity(IntPtr f, uint wie);
    [LibraryImport("user32.dll", EntryPoint = "SendMessageTimeoutW")] public static partial IntPtr SendMessageTimeout(IntPtr f, uint m, IntPtr w, IntPtr l, uint wie, uint ms, out IntPtr r);
    [LibraryImport("user32.dll")] public static partial IntPtr GetShellWindow();
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool PrintWindow(IntPtr f, IntPtr dc, uint wie);
    [LibraryImport("user32.dll")] public static partial IntPtr GetDlgItem(IntPtr f, int nr);
    [LibraryImport("dwmapi.dll")] public static partial int DwmGetWindowAttribute(IntPtr f, int was, void* wert, int n);
    [StructLayout(LayoutKind.Sequential)] public struct Lage { public int Laenge, Wie, Zeige; public Punkt Klein, Gross; public Kante Platz; }
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool GetWindowPlacement(IntPtr f, ref Lage l);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool SetWindowPlacement(IntPtr f, in Lage l);

    public const int SW_HIDE = 0, SW_MAXIMIZE = 3, SW_SHOWNOACTIVATE = 4, SW_MINIMIZE = 6, SW_RESTORE = 9;
    public const uint WM_CLOSE = 0x10, GW_OWNER = 4, GA_ROOT = 2, GA_ROOTOWNER = 3, SWP_ASYNC = 0x4000;

    public static string Titel(IntPtr f) { var t = stackalloc char[512]; return new(t, 0, GetWindowText(f, t, 512)); }
    public static string Klasse(IntPtr f) { var t = stackalloc char[256]; return new(t, 0, GetClassName(f, t, 256)); }
    /// <summary>Auf einem anderen virtuellen Schreibtisch oder als leere Hülle einer App: da, aber nicht zu sehen.</summary>
    public static bool Verhuellt(IntPtr f) { var w = 0; return DwmGetWindowAttribute(f, 14, &w, 4) == 0 && w != 0; }
    /// <summary>Der sichtbare Rahmen, ohne den durchsichtigen Rand zum Anfassen.</summary>
    public static Kante? Rahmen(IntPtr f) { Kante k; return DwmGetWindowAttribute(f, 9, &k, sizeof(Kante)) == 0 || GetWindowRect(f, out k) ? k : null; }

    // Prozesse
    [LibraryImport("kernel32.dll")] private static partial IntPtr OpenProcess(uint was, [MarshalAs(UnmanagedType.Bool)] bool erbt, int pid);
    [LibraryImport("kernel32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool CloseHandle(IntPtr h);
    [LibraryImport("kernel32.dll", EntryPoint = "QueryFullProcessImageNameW")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool QueryFullProcessImageName(IntPtr p, uint wie, char* t, ref int n);
    [LibraryImport("advapi32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool OpenProcessToken(IntPtr p, uint was, out IntPtr t);
    [LibraryImport("advapi32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool GetTokenInformation(IntPtr t, int was, void* d, int n, out int l);
    public static string Datei(int pid)
    {
        var p = OpenProcess(0x1000, false, pid);
        if (p == 0) return "";
        try { var t = stackalloc char[1024]; var n = 1024; return QueryFullProcessImageName(p, 0, t, ref n) ? new(t, 0, n) : ""; } finally { CloseHandle(p); }
    }
    /// <summary>Läuft mit Administratorrechten? Solche Programme nehmen von Leo keine Eingaben an, und das ist gut so.</summary>
    public static bool Erhoeht(int pid)
    {
        var p = OpenProcess(0x1000, false, pid);
        if (p == 0) return true;
        try
        {
            if (!OpenProcessToken(p, 8, out var t)) return true;
            try { var e = 0; return !GetTokenInformation(t, 20, &e, 4, out _) || e != 0; } finally { CloseHandle(t); }
        }
        finally { CloseHandle(p); }
    }

    // Eingaben. Maus und Taste teilen sich denselben Speicher.
    [StructLayout(LayoutKind.Explicit, Size = 40)]
    public struct Eingabe
    {
        [FieldOffset(0)] public uint Art;
        [FieldOffset(8)] public int X;
        [FieldOffset(12)] public int Y;
        [FieldOffset(16)] public int Rad;
        [FieldOffset(20)] public uint MausWie;
        [FieldOffset(32)] public IntPtr MausMarke;
        [FieldOffset(8)] public ushort Taste;
        [FieldOffset(10)] public ushort Zeichen;
        [FieldOffset(12)] public uint TasteWie;
        [FieldOffset(24)] public IntPtr TasteMarke;
    }
    [LibraryImport("user32.dll", SetLastError = true)] public static partial uint SendInput(uint n, Eingabe* e, int groesse);
    [LibraryImport("user32.dll")] public static partial int GetSystemMetrics(int was);
    [LibraryImport("user32.dll")] public static partial IntPtr GetKeyboardLayout(uint faden);
    [LibraryImport("user32.dll", EntryPoint = "VkKeyScanExW")] public static partial short VkKeyScanEx(ushort c, IntPtr l);
    [LibraryImport("user32.dll", EntryPoint = "MapVirtualKeyExW")] public static partial uint MapVirtualKeyEx(uint k, uint wie, IntPtr l);
    [LibraryImport("user32.dll", EntryPoint = "SetWindowsHookExW", SetLastError = true)] public static partial IntPtr SetWindowsHookEx(int art, HakenRuf r, IntPtr m, uint faden);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool UnhookWindowsHookEx(IntPtr h);
    [LibraryImport("user32.dll")] public static partial IntPtr CallNextHookEx(IntPtr h, int nr, IntPtr w, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] public struct Maushaken { public Punkt Ort; public uint Daten, Wie, Zeit; public IntPtr Marke; }
    [StructLayout(LayoutKind.Sequential)] public struct Tastenhaken { public uint Taste, Scan, Wie, Zeit; public IntPtr Marke; }

    // Fenster aus einem Bild
    [StructLayout(LayoutKind.Sequential)] private struct Groesse { public int B, H; }
    [StructLayout(LayoutKind.Sequential, Pack = 1)] private struct Mischung { public byte Art, Wie, Deckkraft, Format; }
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool UpdateLayeredWindow(IntPtr f, IntPtr ziel, Punkt* wo, Groesse* g, IntPtr quelle, Punkt* ab, uint farbe, in Mischung m, uint wie);
    [LibraryImport("gdi32.dll")] private static partial IntPtr CreateCompatibleDC(IntPtr d);
    [LibraryImport("gdi32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool DeleteDC(IntPtr d);
    [LibraryImport("gdi32.dll")] private static partial IntPtr SelectObject(IntPtr d, IntPtr o);
    public static void Zeige(IntPtr f, Bitmap b, Point wo, byte deckkraft)
    {
        IntPtr d = CreateCompatibleDC(0), h = b.GetHbitmap(Color.FromArgb(0)), alt = SelectObject(d, h);
        Punkt p = new() { X = wo.X, Y = wo.Y }, null2 = default;
        Groesse g = new() { B = b.Width, H = b.Height };
        UpdateLayeredWindow(f, 0, &p, &g, d, &null2, 0, new Mischung { Deckkraft = deckkraft, Format = 1 }, 2);
        SelectObject(d, alt);
        DeleteObject(h);
        DeleteDC(d);
    }
    [LibraryImport("user32.dll")] private static partial IntPtr GetDC(IntPtr f);
    [LibraryImport("user32.dll")] private static partial int ReleaseDC(IntPtr f, IntPtr d);
    [LibraryImport("gdi32.dll")] private static partial int SetStretchBltMode(IntPtr d, int wie);
    [LibraryImport("gdi32.dll")] [return: MarshalAs(UnmanagedType.Bool)] private static partial bool StretchBlt(IntPtr d, int x, int y, int b, int h, IntPtr q, int qx, int qy, int qb, int qh, uint wie);
    [LibraryImport("user32.dll")] public static partial short GetAsyncKeyState(int taste);
    /// <summary>Ein winziges Graubild einer Stelle des Bildschirms, um Bewegung zu merken. Es bleibt im Speicher und verlässt das Gerät nie.</summary>
    public static byte[] Graubild(Rectangle r, int b = 48, int h = 30)
    {
        using var klein = new Bitmap(b, h, System.Drawing.Imaging.PixelFormat.Format32bppRgb);
        using (var g = Graphics.FromImage(klein))
        {
            IntPtr d = g.GetHdc(), q = GetDC(0);
            _ = SetStretchBltMode(d, 4);
            StretchBlt(d, 0, 0, b, h, q, r.X, r.Y, r.Width, r.Height, 0x00CC0020);
            _ = ReleaseDC(0, q);
            g.ReleaseHdc(d);
        }
        var aus = new byte[b * h];
        var l = klein.LockBits(new(0, 0, b, h), System.Drawing.Imaging.ImageLockMode.ReadOnly, klein.PixelFormat);
        for (var y = 0; y < h; y++)
        {
            var z = (byte*)l.Scan0 + y * l.Stride;
            for (var x = 0; x < b; x++) aus[y * b + x] = (byte)((z[4 * x] + 2 * z[4 * x + 1] + z[4 * x + 2]) / 4);
        }
        klein.UnlockBits(l);
        return aus;
    }
    /// <summary>Sagt allen Fenstern, dass sich eine Einstellung geändert hat.</summary>
    public static void Umgestellt(string was) { fixed (char* p = was) SendMessageTimeout(0xFFFF, 0x1A, 0, (IntPtr)p, 2, 300, out _); }
    public static void Deckkraft(IntPtr f, byte w) => UpdateLayeredWindow(f, 0, null, null, 0, null, 0, new Mischung { Deckkraft = w, Format = 1 }, 2);

    // Zuständige Programme und Papierkorb
    [LibraryImport("shlwapi.dll", EntryPoint = "AssocQueryStringW", StringMarshalling = StringMarshalling.Utf16)] private static partial int AssocQueryString(uint wie, int was, string art, string? dazu, char* t, ref uint n);
    /// <summary>Name des Programms, das solche Adressen öffnet. Null, wenn keins da ist.</summary>
    public static string? Zustaendig(string schema)
    {
        var t = stackalloc char[512];
        uint n = 512;
        return AssocQueryString(0x1000, 4, schema, null, t, ref n) == 0 && n > 1 ? new string(t, 0, (int)n - 1) : null;
    }
    [StructLayout(LayoutKind.Sequential)] private struct Dateitat { public IntPtr Fenster; public uint Was; public char* Von, Nach; public ushort Wie; public int Abgebrochen; public IntPtr Zuordnung; public char* Titel; }
    [LibraryImport("shell32.dll", EntryPoint = "SHFileOperationW")] private static partial int SHFileOperation(ref Dateitat t);
    /// <summary>In den Papierkorb, ohne Rückfrage. Würde Windows die Datei stattdessen ganz löschen, fragt es doch.</summary>
    public static bool InDenKorb(string pfad)
    {
        fixed (char* p = pfad + "\0\0")
        {
            var t = new Dateitat { Was = 3, Von = p, Wie = 0x0004 | 0x0010 | 0x0040 | 0x0400 | 0x4000 };
            return SHFileOperation(ref t) == 0 && t.Abgebrochen == 0;
        }
    }
}

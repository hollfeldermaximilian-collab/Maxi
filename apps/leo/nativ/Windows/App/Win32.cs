using System.Runtime.InteropServices;

namespace Leo;

/// <summary>Aufrufe an Windows, die .NET nicht selbst mitbringt.</summary>
internal static partial class Win32
{
    [StructLayout(LayoutKind.Sequential)] public struct Punkt { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct Kante { public int L, O, R, U; public readonly Rectangle Rechteck => Rectangle.FromLTRB(L, O, R, U); }

    [LibraryImport("user32.dll")] public static partial IntPtr GetForegroundWindow();
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool SetForegroundWindow(IntPtr f);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool AllowSetForegroundWindow(int pid);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool ReleaseCapture();
    [LibraryImport("user32.dll", EntryPoint = "PostMessageW")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool PostMessage(IntPtr f, uint m, IntPtr w, IntPtr l);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool SetWindowPos(IntPtr f, IntPtr nach, int x, int y, int b, int h, uint wie);
    [LibraryImport("user32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool RegisterHotKey(IntPtr f, int nr, uint dazu, uint taste);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool UnregisterHotKey(IntPtr f, int nr);
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool DestroyIcon(IntPtr i);
    [LibraryImport("user32.dll")] public static partial IntPtr MonitorFromPoint(Punkt p, uint sonst);
    [LibraryImport("shcore.dll")] public static partial int GetDpiForMonitor(IntPtr m, int art, out uint x, out uint y);
    [LibraryImport("dwmapi.dll")] public static partial int DwmSetWindowAttribute(IntPtr f, int was, in int wert, int laenge);
    [LibraryImport("uxtheme.dll")] private static partial int SetWindowThemeAttribute(IntPtr f, int art, in long wert, int laenge);
    /// <summary>Das Symbol gehört in die Taskleiste. Im Titel des Fensters steht nur der Name.</summary>
    public static void TitelOhneSymbol(IntPtr f) => SetWindowThemeAttribute(f, 1, 2L | 2L << 32, 8);
    [LibraryImport("gdi32.dll")] public static partial IntPtr CreateRectRgn(int l, int o, int r, int u);
    [LibraryImport("gdi32.dll")] [return: MarshalAs(UnmanagedType.Bool)] public static partial bool DeleteObject(IntPtr o);

    [StructLayout(LayoutKind.Sequential)] private struct Unschaerfe { public uint Was; public int An; public IntPtr Bereich; public int Uebergang; }
    [LibraryImport("dwmapi.dll")] private static partial int DwmEnableBlurBehindWindow(IntPtr f, in Unschaerfe u);

    /// <summary>Macht den Hintergrund eines Fensters wirklich durchsichtig: Wo nichts gezeichnet ist, sieht man den Schreibtisch. Der leere Bereich verhindert die Unschärfe, die der Name verspricht.</summary>
    public static void Durchsichtig(IntPtr f)
    {
        var r = CreateRectRgn(0, 0, -1, -1);
        DwmEnableBlurBehindWindow(f, new Unschaerfe { Was = 3, An = 1, Bereich = r });
        DeleteObject(r);
    }

    /// <summary>Titelleiste in der Farbe der Seite. Windows 10 kennt nur hell und dunkel, die beiden Farben gelten ab Windows 11.</summary>
    public static void Titelfarbe(IntPtr f, Color c)
    {
        var dunkel = c.GetBrightness() < .5f;
        DwmSetWindowAttribute(f, 20, dunkel ? 1 : 0, 4);
        DwmSetWindowAttribute(f, 35, c.R | c.G << 8 | c.B << 16, 4);
        DwmSetWindowAttribute(f, 36, dunkel ? 0xF5ECE4 : 0x2A1C10, 4);
    }

    public const int WM_NCLBUTTONDOWN = 0xA1, WM_HOTKEY = 0x312, WM_EXITSIZEMOVE = 0x232, WM_DPICHANGED = 0x2E0, HTCAPTION = 2;
    public const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOZORDER = 4, SWP_NOACTIVATE = 16, SWP_SHOWWINDOW = 64;
    public static readonly IntPtr HWND_TOPMOST = -1;
}

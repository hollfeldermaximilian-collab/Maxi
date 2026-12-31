using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Web.WebView2.Core;

static class Labor
{
    delegate int Ruf(IntPtr f, IntPtr p);
    delegate IntPtr Proz(IntPtr f, uint m, IntPtr w, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] struct R { public int L, O, Re, U; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Klasse { public uint stil; public Proz proz; public int a, b; public IntPtr inst, symbol, zeiger, pinsel; public string menue, name; }
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowExW(IntPtr p, IntPtr n, string k, string t);
    [DllImport("user32")] static extern IntPtr SendMessageTimeoutW(IntPtr f, uint m, IntPtr w, IntPtr l, uint wie, uint ms, out IntPtr r);
    [DllImport("user32")] static extern IntPtr GetWindowLongPtrW(IntPtr f, int was);
    [DllImport("user32")] static extern IntPtr SetWindowLongPtrW(IntPtr f, int was, IntPtr wert);
    [DllImport("user32", SetLastError = true)] static extern IntPtr SetParent(IntPtr f, IntPtr p);
    [DllImport("user32", SetLastError = true)] static extern bool SetWindowPos(IntPtr f, IntPtr n, int x, int y, int b, int h, uint wie);
    [DllImport("user32", SetLastError = true)] static extern bool SetLayeredWindowAttributes(IntPtr f, uint c, byte a, uint w);
    [DllImport("user32")] static extern bool GetWindowRect(IntPtr f, out R r);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr f);
    [DllImport("user32")] static extern IntPtr GetWindow(IntPtr f, uint was);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr f, StringBuilder s, int n);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern ushort RegisterClassW(ref Klasse k);
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateWindowExW(uint ex, string k, string t, uint stil, int x, int y, int b, int h, IntPtr p, IntPtr m, IntPtr i, IntPtr l);
    [DllImport("user32")] static extern IntPtr DefWindowProcW(IntPtr f, uint m, IntPtr w, IntPtr l);
    [DllImport("user32")] static extern bool DestroyWindow(IntPtr f);
    [DllImport("user32")] static extern bool RedrawWindow(IntPtr f, IntPtr r, IntPtr g, uint wie);
    [DllImport("user32")] static extern IntPtr GetForegroundWindow();
    [DllImport("gdi32")] static extern IntPtr CreateSolidBrush(uint c);
    static readonly Proz proz = DefWindowProcW;
    static string K(IntPtr f) { var s = new StringBuilder(200); GetClassNameW(f, s, 200); return s.ToString(); }
    static void Baum(IntPtr f, int t)
    {
        GetWindowRect(f, out var r);
        Console.WriteLine($"{new string(' ', t * 2)}{f:X} {K(f)} stil {GetWindowLongPtrW(f, -16):X} ex {GetWindowLongPtrW(f, -20):X} {(IsWindowVisible(f) ? "da" : "weg")} {r.L},{r.O} {r.Re - r.L}x{r.U - r.O}");
        if (t < 5) for (var k = GetWindow(f, 5); k != 0; k = GetWindow(k, 2)) Baum(k, t + 1);
    }
    static double Anteil(Color c, string name)
    {
        var s = Screen.PrimaryScreen.Bounds;
        using var b = new Bitmap(s.Width, s.Height);
        using (var g = Graphics.FromImage(b)) g.CopyFromScreen(0, 0, 0, 0, s.Size);
        int n = 0, da = 0;
        for (var y = 4; y < s.Height; y += 9) for (var x = 4; x < s.Width; x += 9) { n++; var p = b.GetPixel(x, y); if (Math.Abs(p.R - c.R) + Math.Abs(p.G - c.G) + Math.Abs(p.B - c.B) < 40) da++; }
        if (name is not null)
        {
            using var k = new Bitmap(b, s.Width / 3, s.Height / 3); using var m = new MemoryStream(); k.Save(m, ImageFormat.Jpeg);
            Console.WriteLine($"BILD {name} {Convert.ToBase64String(m.ToArray())}");
        }
        return 100.0 * da / n;
    }
    static IntPtr tisch, symbole, hinten;
    static void Suche() { tisch = FindWindowExW(0, 0, "Progman", null); symbole = FindWindowExW(tisch, 0, "SHELLDLL_DefView", null); hinten = FindWindowExW(tisch, 0, "WorkerW", null); }
    static CoreWebView2Environment u;
    static int nr;
    const uint KIND = 0x40000000, STAPEL = 0x80000, RUHIG = 0x10;
    static async Task Probe(string name, bool web, bool stapel, bool umzug, IntPtr eltern, Func<IntPtr, Task> danach = null, uint exmehr = 0)
    {
        nr++;
        var c = Color.FromArgb(200 - nr * 9, 20 + nr * 12, 160);
        var s = Screen.PrimaryScreen.Bounds;
        var kl = new Klasse { proz = proz, name = "Labor" + nr, pinsel = CreateSolidBrush((uint)(c.R | c.G << 8 | c.B << 16)) };
        RegisterClassW(ref kl);
        var f = CreateWindowExW((stapel ? STAPEL : 0) | 0x08000000 | exmehr, kl.name, "", (umzug ? 0x80000000 : KIND) | 0x06000000, 0, 0, s.Width, s.Height, umzug ? 0 : eltern, 0, 0, 0);
        var fehl = Marshal.GetLastWin32Error();
        if (f == 0) { Console.WriteLine($"## {nr} {name}: Fenster entsteht nicht, Fehler {fehl}"); return; }
        if (stapel) Console.WriteLine($"   Deckkraft gesetzt: {SetLayeredWindowAttributes(f, 0, 255, 2)}");
        CoreWebView2Controller r = null;
        if (web)
        {
            r = await u.CreateCoreWebView2ControllerAsync(f);
            r.DefaultBackgroundColor = Color.FromArgb(4, 7, 13);
            r.Bounds = new(0, 0, s.Width, s.Height);
            var fertig = new TaskCompletionSource(); r.CoreWebView2.NavigationCompleted += (_, _) => fertig.TrySetResult();
            r.CoreWebView2.NavigateToString($"<body style='margin:0;background:rgb({c.R},{c.G},{c.B})'>");
            await Task.WhenAny(fertig.Task, Task.Delay(9000));
        }
        if (umzug)
        {
            SetWindowLongPtrW(f, -16, (IntPtr)(uint)(KIND | 0x06000000));
            SetParent(f, eltern);
        }
        SetWindowPos(f, eltern == tisch ? symbole : 0, 0, 0, s.Width, s.Height, RUHIG | 0x40);
        if (danach is not null) await danach(f);
        await Task.Delay(1500);
        var a = Anteil(c, nr is 1 or 2 or 4 ? "labor-" + nr : null);
        Console.WriteLine($"## {nr} {name}: {a:0} % zu sehen");
        if (nr is 1 or 4 or 5 || a > 20) Baum(tisch, 1);
        r?.Close(); DestroyWindow(f); RedrawWindow(tisch, 0, 0, 0x85);
        await Task.Delay(500);
    }
    static async Task Alles()
    {
        Console.WriteLine($"Windows {Environment.OSVersion.Version}, Kern {CoreWebView2Environment.GetAvailableBrowserVersionString()}, vorn {K(GetForegroundWindow())}");
        Suche(); Console.WriteLine("Vorher:"); Baum(tisch, 1);
        SendMessageTimeoutW(tisch, 0x52C, 0xD, 1, 2, 1000, out _); await Task.Delay(500);
        Suche(); Console.WriteLine($"Danach: tisch {tisch:X} symbole {symbole:X} hinten {hinten:X}"); Baum(tisch, 1);
        u = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Path.GetTempPath(), "labor-wv"));
        await Probe("Seite, gestapelt, gleich als Kind (wie jetzt)", true, true, false, tisch);
        await Probe("nur Farbe, gestapelt, gleich als Kind", false, true, false, tisch);
        await Probe("nur Farbe, ungestapelt, Kind", false, false, false, tisch);
        await Probe("Seite, gestapelt, erst frei, dann umgezogen", true, true, true, tisch);
        await Probe("Seite, ungestapelt, Kind", true, false, false, tisch);
        await Probe("Seite, ungestapelt, umgezogen", true, false, true, tisch);
        await Probe("Seite, gestapelt, Kind, WorkerW ganz nach hinten", true, true, false, tisch, async f => { SetWindowPos(hinten, 1, 0, 0, 0, 0, 0x13); await Task.CompletedTask; });
        await Probe("Seite, gestapelt, Kind, ganz vorn", true, true, false, tisch, async f => { SetWindowPos(f, 0, 0, 0, 0, 0, 0x13); await Task.CompletedTask; });
        await Probe("Seite, gestapelt, umgezogen, ganz vorn", true, true, true, tisch, async f => { SetWindowPos(f, 0, 0, 0, 0, 0, 0x13); await Task.CompletedTask; });
        await Probe("nur Farbe, gestapelt, umgezogen", false, true, true, tisch);
        if (hinten != 0)
        {
            await Probe("Seite, Kind von WorkerW", true, false, false, hinten);
            await Probe("Seite, gestapelt, Kind von WorkerW", true, true, false, hinten);
            await Probe("nur Farbe, Kind von WorkerW", false, false, false, hinten);
        }
        await Probe("Seite, gestapelt, Kind, eigene Fläche (NOREDIRECTIONBITMAP)", true, true, false, tisch, null, 0x200000);
        await Probe("Seite, Kind, eigene Fläche ohne Stapel", true, false, false, tisch, null, 0x200000);
    }
    [STAThread]
    static void Main()
    {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
        SynchronizationContext.Current.Post(async _ => { try { await Alles(); } catch (Exception e) { Console.WriteLine(e); } Application.ExitThread(); }, null);
        Application.Run();
    }
}

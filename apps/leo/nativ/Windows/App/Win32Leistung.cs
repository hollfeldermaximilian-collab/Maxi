using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace Leo;

/// <summary>Aufrufe für Energieplan, Papierkorb und die großen Zeichen der Programme.</summary>
internal static unsafe partial class Win32
{
    // Energieplan. Den aktiven wechseln darf jeder Nutzer, einen Plan verändern nicht; das tut Leo auch nie.
    [LibraryImport("powrprof.dll")] private static partial uint PowerGetActiveScheme(IntPtr wurzel, out Guid* plan);
    [LibraryImport("powrprof.dll")] private static partial uint PowerSetActiveScheme(IntPtr wurzel, in Guid plan);
    [LibraryImport("powrprof.dll")] private static partial uint PowerEnumerate(IntPtr wurzel, IntPtr plan, IntPtr gruppe, uint was, uint nr, void* ziel, ref uint groesse);
    [LibraryImport("powrprof.dll")] private static partial uint PowerReadFriendlyName(IntPtr wurzel, in Guid plan, IntPtr gruppe, IntPtr wert, void* ziel, ref uint groesse);

    /// <summary>Die Energiepläne von Windows.</summary>
    public sealed class Energie : IEnergie
    {
        public Guid? Aktiv { get { if (PowerGetActiveScheme(0, out var p) != 0 || p == null) return null; var g = *p; Marshal.FreeHGlobal((IntPtr)p); return g; } }
        public IReadOnlyList<(Guid Id, string Name)> Alle
        {
            get
            {
                List<(Guid, string)> l = [];
                for (uint i = 0; i < 64; i++) { Guid g; var n = (uint)sizeof(Guid); if (PowerEnumerate(0, 0, 0, 16, i, &g, ref n) != 0) break; l.Add((g, Name(g))); }
                return l;
            }
        }
        public bool Setze(Guid plan) => PowerSetActiveScheme(0, plan) == 0;
        private static string Name(Guid g) { var t = stackalloc char[256]; uint n = 510; return PowerReadFriendlyName(0, g, 0, 0, t, ref n) == 0 ? new(t) : ""; }
    }

    // Papierkorb
    [StructLayout(LayoutKind.Sequential)] private struct Korbstand { public uint Laenge; public long Groesse, Zahl; }
    [LibraryImport("shell32.dll", EntryPoint = "SHQueryRecycleBinW")] private static partial int SHQueryRecycleBin(char* wurzel, ref Korbstand s);
    [LibraryImport("shell32.dll", EntryPoint = "SHEmptyRecycleBinW")] private static partial int SHEmptyRecycleBin(IntPtr f, char* wurzel, uint wie);
    /// <summary>Was in den Papierkörben aller Laufwerke liegt.</summary>
    public static (long Groesse, long Zahl) Korb() { var s = new Korbstand { Laenge = (uint)sizeof(Korbstand) }; return SHQueryRecycleBin(null, ref s) == 0 ? (s.Groesse, s.Zahl) : (0, 0); }
    /// <summary>Leert sie endgültig, ohne Fenster und Klang.</summary>
    public static bool LeereKorb() => SHEmptyRecycleBin(0, null, 7) == 0;

    // Zeichen
    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IBildgeber { [PreserveSig] int GetImage(Size groesse, int wie, out IntPtr bild); }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] private static extern int SHCreateItemFromParsingName(string name, IntPtr kontext, in Guid art, [MarshalAs(UnmanagedType.Interface)] out IBildgeber? b);
    /// <summary>Das große Zeichen eines Programms als PNG, wie es auch der Explorer zeigt.</summary>
    /// <param name="ort">Programmdatei oder <c>shell:AppsFolder\…</c></param>
    public static byte[]? Zeichen(string ort)
    {
        if (SHCreateItemFromParsingName(ort, 0, typeof(IBildgeber).GUID, out var b) != 0 || b is null) return null;
        var h = IntPtr.Zero;
        try
        {
            // 5: nur das Zeichen, darf größer sein als vorhanden.
            if (b.GetImage(new(256, 256), 5, out h) != 0 || h == 0) return null;
            using var roh = Image.FromHbitmap(h);
            var alles = new Rectangle(0, 0, roh.Width, roh.Height);
            // GDI+ vergisst die Durchsicht. Die Bildpunkte haben sie noch.
            var d = roh.LockBits(alles, ImageLockMode.ReadOnly, roh.PixelFormat);
            try
            {
                using var s = new MemoryStream();
                if (Image.GetPixelFormatSize(roh.PixelFormat) == 32) { using var klar = new Bitmap(d.Width, d.Height, d.Stride, PixelFormat.Format32bppPArgb, d.Scan0); klar.Save(s, ImageFormat.Png); }
                else { using var klar = new Bitmap(d.Width, d.Height, d.Stride, roh.PixelFormat, d.Scan0); klar.Save(s, ImageFormat.Png); }
                return s.ToArray();
            }
            finally { roh.UnlockBits(d); }
        }
        finally { if (h != 0) DeleteObject(h); Marshal.ReleaseComObject(b); }
    }
}

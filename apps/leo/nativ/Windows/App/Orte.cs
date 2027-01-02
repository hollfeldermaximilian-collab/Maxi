using System.Runtime.InteropServices;

namespace Leo;

/// <summary>Wo Leo etwas ablegt. Alles liegt beim angemeldeten Nutzer, nichts im Programmordner und nichts für alle.</summary>
internal static partial class Orte
{
    /// <summary>In der Prüfung ein eigener Ordner, damit nichts Echtes berührt wird.</summary>
    public static string Eigene { get; set; } = Path.Combine(Lokal, "Leo");
    /// <summary>Einstellungen der App selbst.</summary>
    public static Merker Merker { get; set; } = new(null);
    public static string Lokal => Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    public static string Zuhause => Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    /// <summary>Was mitgeliefert wird: Seite, Stimme, Gehör, Rufwort.</summary>
    public static string Teile { get; } = Path.Combine(AppContext.BaseDirectory, "Teile");
    public static string Lied => Path.Combine(Eigene, "auftakt.wav");
    public static string Programm => Environment.ProcessPath ?? Path.Combine(AppContext.BaseDirectory, "Leo.exe");

    /// <summary>Der wirkliche Ort, auch wenn der Nutzer oder OneDrive den Ordner verlegt hat.</summary>
    public static string? Bekannt(string name)
    {
        var id = name switch { "Downloads" => new Guid("374DE290-123F-4565-9164-39C4925E467B"), "Desktop" => new Guid("B4BFCC3A-DB2C-424C-B029-7FE99A87C641"), "Documents" => new Guid("FDD39AD0-238F-46AF-ADB4-6C85480369C7"), "SavedGames" => new Guid("4C5C32FF-BB9D-43b0-B5B4-2D72E54EAAA4"), "Pictures" => new Guid("33E28130-4E1E-4676-835A-98395C3BC3BB"), "Music" => new Guid("4BD8D571-6D19-48D3-BE97-422220080E43"), "Videos" => new Guid("18989B1D-99B5-455B-841C-AB7C74E4DDFC"), _ => Guid.Empty };
        if (id == Guid.Empty || SHGetKnownFolderPath(id, 0, 0, out var p) != 0) return null;
        try { return Marshal.PtrToStringUni(p); } finally { Marshal.FreeCoTaskMem(p); }
    }
    [LibraryImport("shell32.dll")] private static partial int SHGetKnownFolderPath(in Guid id, uint wie, IntPtr wer, out IntPtr pfad);
}

/// <summary>Ein kleines Protokoll für die Fehlersuche: was geschah und welcher Fehler, nie was gesagt oder geschrieben wurde.</summary>
internal static class Tagebuch
{
    private static readonly Lock sperre = new();
    public static void Beginne() => Protokoll.Schreibe = t =>
    {
        lock (sperre) try
        {
            var d = Path.Combine(Orte.Eigene, "protokoll.txt");
            Directory.CreateDirectory(Orte.Eigene);
            if (File.Exists(d) && new FileInfo(d).Length > 300_000) File.Move(d, d + ".alt", true);
            File.AppendAllText(d, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss}  {t}\r\n");
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    };
}

/// <summary>Ein Bildschirm in den Maßen der Seite: Ein Punkt ist überall gleich groß, gleich wie fein der Bildschirm auflöst.</summary>
internal sealed record Schirm(string Name, Feld Nutzbar, double Mal)
{
    private static Schirm Von(Screen s)
    {
        var m = Win32.MonitorFromPoint(new() { X = s.Bounds.X + s.Bounds.Width / 2, Y = s.Bounds.Y + s.Bounds.Height / 2 }, 2);
        var k = Win32.GetDpiForMonitor(m, 0, out var x, out _) == 0 && x > 0 ? x / 96.0 : 1;
        var a = s.WorkingArea;
        return new(s.DeviceName, new(a.X / k, a.Y / k, a.Width / k, a.Height / k), k);
    }
    /// <summary>Der linke. Nur dort zeigt sich L.E.O. von selbst.</summary>
    public static Schirm Links() => Von(Screen.AllScreens.OrderBy(s => s.Bounds.X).ThenBy(s => s.Bounds.Y).First());
    public static Schirm Bei(Rectangle r) => Von(Screen.FromRectangle(r));
    public static Schirm Genannt(string? name) => Screen.AllScreens.FirstOrDefault(s => s.DeviceName == name) is { } s ? Von(s) : Links();
    /// <summary>Die Mitte liegt auf diesem Bildschirm.</summary>
    public bool Hat(Rectangle r) => Echt(Nutzbar).Contains(r.X + r.Width / 2, r.Y + r.Height / 2);
    public Rectangle Echt(Feld f) { var r = f.Mal(Mal); return new((int)r.X, (int)r.Y, (int)r.B, (int)r.H); }
    public Feld Gedacht(Rectangle r) => new(r.X / Mal, r.Y / Mal, r.Width / Mal, r.Height / Mal);
}

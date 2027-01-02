using System.Runtime.InteropServices;
using Accessibility;

namespace Leo;

/// <summary>
/// Macht die Knöpfe auf dem Hintergrund bedienbar. Er liegt hinter den Symbolen, deshalb gibt Windows ihm keine Klicks; alle gehen an den Schreibtisch, und dort bleiben sie auch.
/// Leo hört nur mit, wo die Maus steht und ob die Haupttaste gedrückt wurde, und wertet es nur, wenn an dieser Stelle der freie Schreibtisch liegt: kein Fenster davor, kein Symbol darunter.
/// Symbole, Doppelklick, Auswahlrahmen und Rechtsklick gehen damit genau wie immer. Tasten der Tastatur hört er nicht. Läuft nur, solange Knöpfe zu sehen sind.
/// </summary>
internal sealed class Wandmaus : IDisposable
{
    private readonly IntPtr fenster;
    private readonly Func<int, int, Hintergrund.Tafel?> wer;
    private readonly System.Windows.Forms.Timer bald = new() { Interval = 45 };
    private readonly Wandklick klick = new();
    private Hintergrund.Tafel? darauf;
    private bool an;

    /// <param name="fenster">bekommt die Meldungen der Maus</param><param name="wer">der Hintergrund an dieser Stelle</param>
    public Wandmaus(IntPtr fenster, Func<int, int, Hintergrund.Tafel?> wer)
    {
        (this.fenster, this.wer) = (fenster, wer);
        bald.Tick += (_, _) => { bald.Stop(); Schwebe(); };
    }
    public void Stelle(bool soll)
    {
        if (soll == an) return;
        if (!Win32.HoereMaus(fenster, soll)) Protokoll.Notiz("Maus über dem Hintergrund: Fehler " + Marshal.GetLastPInvokeError());
        an = soll;
        if (!an) { bald.Stop(); Weg(); }
    }
    /// <summary>Eine Meldung der Maus. Bewegungen werden gebündelt, sonst wären es bis zu tausend in der Sekunde.</summary>
    public void Nimm(IntPtr was)
    {
        if (!an) return;
        var (runter, hoch) = Win32.Mausereignis(was);
        if (!runter && !hoch) { if (!bald.Enabled) bald.Start(); return; }
        if (!Win32.GetCursorPos(out var p)) return;
        var f = Frei(p, out var liste);
        if (runter) { klick.Runter(p.X, p.Y, f, DateTime.UtcNow); return; }
        if (!klick.Hoch(p.X, p.Y, f, DateTime.UtcNow) || wer(p.X, p.Y) is not { } t || Symbol(liste, p.X, p.Y)) return;
        var (x, y) = t.Platz.Dort(p.X, p.Y);
        t.Melde("hintergrund.klick", Wert.O(("x", x), ("y", y)));
    }
    private void Schwebe()
    {
        if (!Win32.GetCursorPos(out var p) || !Frei(p, out _) || wer(p.X, p.Y) is not { } t) { Weg(); return; }
        if (darauf != t) Weg();
        darauf = t;
        var (x, y) = t.Platz.Dort(p.X, p.Y);
        t.Melde("hintergrund.maus", Wert.O(("x", x), ("y", y)));
    }
    private void Weg() { darauf?.Melde("hintergrund.maus", Wert.Leer); darauf = null; }
    public void Dispose() { Stelle(false); bald.Dispose(); }

    /// <summary>Liegt hier der Schreibtisch offen?</summary>
    private static bool Frei(Win32.Punkt p, out IntPtr darunter) => (darunter = Win32.WindowFromPoint(p)) != 0 && Win32.Klasse(Win32.GetAncestor(darunter, Win32.GA_ROOT)) is "Progman" or "WorkerW";

    // Die Symbole sind eine Liste des Explorers. Gefragt wird sie über die Schnittstelle für Bedienungshilfen, ohne in seinen Speicher zu greifen.
    [DllImport("oleacc.dll")] private static extern int AccessibleObjectFromWindow(IntPtr f, uint was, in Guid art, [MarshalAs(UnmanagedType.Interface)] out IAccessible? o);
    private static IAccessible? Hilfe(IntPtr liste) => liste != 0 && AccessibleObjectFromWindow(liste, 0xFFFFFFFC, new("618736e0-3c3d-11cf-810c-00aa00389b71"), out var o) == 0 ? o : null;
    private static bool Symbol(IntPtr liste, int x, int y)
    {
        if (Win32.Klasse(liste) != "SysListView32") return false;
        try { return Hilfe(liste)?.accHitTest(x, y) is not (null or 0); } catch (Exception e) when (e is COMException or ArgumentException or InvalidCastException or NotImplementedException) { return false; }
    }
    /// <summary>Wo die Symbole gerade liegen, in echten Bildpunkten. Leer, wenn sie ausgeblendet sind.</summary>
    public static List<Feld> Symbole()
    {
        List<Feld> l = [];
        IntPtr liste = 0;
        _ = Win32.EnumWindows((f, _) =>
        {
            if (Win32.Klasse(f) is not ("Progman" or "WorkerW") || Win32.FindWindowEx(f, 0, "SHELLDLL_DefView", null) is not (not 0 and var innen)) return 1;
            liste = Win32.FindWindowEx(innen, 0, "SysListView32", null);
            return liste == 0 ? 1 : 0;
        }, 0);
        if (liste == 0 || !Win32.IsWindowVisible(liste)) return l;
        try
        {
            if (Hilfe(liste) is not { } o) return l;
            for (var i = 1; i <= Math.Min(o.accChildCount, 300); i++) { o.accLocation(out var x, out var y, out var b, out var h, i); if (b > 0 && h > 0) l.Add(new(x, y, b, h)); }
        }
        catch (Exception e) when (e is COMException or ArgumentException or InvalidCastException or NotImplementedException) { }
        return l;
    }
}

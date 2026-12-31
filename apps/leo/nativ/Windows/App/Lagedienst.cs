using System.Runtime.InteropServices;

namespace Leo;

/// <summary>Sagt der Seite, ob gerade etwas im Vollbild läuft, ein fremdes Programm Mikrofon oder Kamera benutzt oder der Rechner Strom sparen soll: <c>lage.stand</c>, bei jeder Änderung <c>lage.neu</c>. Welches Programm es ist, sagt er nicht.</summary>
internal sealed partial class Lagedienst : IDisposable
{
    private readonly System.Threading.Timer takt;
    private Lage? zuletzt;
    public Lagedienst(Huelle h)
    {
        h.Biete("lage.stand", _ => Jetzt().Wert);
        takt = new(_ =>
        {
            try
            {
                var n = Jetzt();
                if (n == zuletzt) return;
                zuletzt = n;
                h.MeldeSpaeter("lage.neu", n.Wert);
            }
            catch (Exception e) { Protokoll.Fehler("Lage", e); }
        }, null, TimeSpan.FromSeconds(4), TimeSpan.FromSeconds(4));
    }
    private static Lage Jetzt() => Lage.Aus(Zustand, Fremdes.Meins(Win32.GetForegroundWindow()), Freigaben.FremdesMikrofon(), Freigaben.FremdeKamera()) with { Akku = Win32.Akkustand() is { AmNetz: false }, Sparsam = Win32.Sparsam };
    /// <summary>2 bis 4: ein Programm im Vollbild, ein Spiel oder eine Vorführung. <c>null</c>, wenn Windows es nicht sagt.</summary>
    public static int? Zustand => SHQueryUserNotificationState(out var s) == 0 ? s : null;
    [LibraryImport("shell32.dll")] private static partial int SHQueryUserNotificationState(out int s);
    public void Dispose() => takt.Dispose();
}

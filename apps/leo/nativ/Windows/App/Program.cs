using System.Globalization;

namespace Leo;

internal static class Program
{
    /// <summary>
    /// <c>--leise</c>: mit dem PC gestartet. <c>--zeige</c>: aus einer Mitteilung. <c>--nach-umzug</c>: wartet, bis die alte Fassung zu ist. <c>--entfernen</c>: aus „Installierte Apps“.
    /// </summary>
    [STAThread]
    private static int Main(string[] a)
    {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        CultureInfo.CurrentUICulture = CultureInfo.DefaultThreadCurrentUICulture = new("de-DE");
        // Ein Fehler in einem Knopf darf Leo nicht umwerfen. Er steht im Protokoll, ohne Inhalte.
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Protokoll.Fehler("Fenster", e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => { if (e.ExceptionObject is Exception x) Protokoll.Fehler("Absturz", x); };
        TaskScheduler.UnobservedTaskException += (_, e) => { Protokoll.Fehler("Hintergrund", e.Exception.GetBaseException()); e.SetObserved(); };
#if PRUEFUNG
        if (!Selbsttest.Bereite(a)) return 2;
#endif
        Orte.Merker = new(Path.Combine(Orte.Eigene, "app.json"));
        Tagebuch.Beginne();

        using var einzeln = new Einzelinstanz();
        if (a.Contains("--entfernen")) { einzeln.Schliesse(); Wohnort.Entferne(); return 0; }
#if !PRUEFUNG
        if (!a.Contains("--nach-umzug") && Wohnort.Beziehe(einzeln.Schliesse)) return 0;
#endif
        if (!einzeln.Nimm(a.Contains("--nach-umzug") ? 12 : 0)) { if (!a.Contains("--leise")) einzeln.Rufe(); return 0; }
        // Nach einem Absturz kommt er still zurück. Hochfahren soll er nur, wenn der PC angeht. Der Selbsttest ruft das Startbild selbst auf.
        using var l = new Leitung(a.Contains("--leise")
#if !PRUEFUNG
            , a.Contains("--leise") && !a.Contains("--nach-umzug")
#endif
            );
        einzeln.Hoere(() => l.Hauptfaden(l.Zeige), () => l.Hauptfaden(l.Ende));
        Application.Run(l);
        return 0;
    }
}

/// <summary>Zwei Leos auf einem Schreibtisch redeten durcheinander. Ein zweiter Start holt nur das Fenster des ersten nach vorn.</summary>
internal sealed class Einzelinstanz : IDisposable
{
#if PRUEFUNG
    private const string name = @"Local\Leo.PC.Pruefung.";
#else
    private const string name = @"Local\Leo.PC.";
#endif
    private readonly Mutex platz = new(false, name + "Platz");
    private readonly EventWaitHandle zeige = new(false, EventResetMode.AutoReset, name + "Zeige"), ende = new(false, EventResetMode.AutoReset, name + "Ende");
    private bool meins;

    public bool Nimm(double sekunden)
    {
        if (meins) return true;
        try { return meins = platz.WaitOne(TimeSpan.FromSeconds(sekunden)); }
        // Die vorige Fassung ist abgestürzt. Der Platz ist frei.
        catch (AbandonedMutexException) { return meins = true; }
    }
    public void Rufe() { Win32.AllowSetForegroundWindow(-1); zeige.Set(); }
    /// <summary>Bittet eine laufende Fassung, sich zu beenden, und wartet darauf. Gibt den Platz gleich wieder frei.</summary>
    public void Schliesse()
    {
        if (!Nimm(0)) { ende.Set(); if (!Nimm(10)) return; }
        platz.ReleaseMutex();
        meins = false;
    }
    public void Hoere(Action beiZeige, Action beiEnde)
    {
        zeige.Reset();
        ende.Reset();
        ThreadPool.RegisterWaitForSingleObject(zeige, (_, _) => beiZeige(), null, Timeout.Infinite, false);
        ThreadPool.RegisterWaitForSingleObject(ende, (_, _) => beiEnde(), null, Timeout.Infinite, true);
    }
    public void Dispose() { if (meins) platz.ReleaseMutex(); platz.Dispose(); }
}

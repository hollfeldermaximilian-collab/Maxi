using Microsoft.Web.WebView2.Core;

namespace Leo;

/// <summary>
/// Die Oberfläche: <c>index.html</c> in WebView2, dem Browserkern, den Windows mitbringt. Sie führt nur eigene Skripte aus, holt aus dem Netz nur https
/// und spricht mit dem PC allein über <see cref="Huelle"/>. Eine Seite, zwei Fenster: Sie zieht um, statt doppelt zu laufen.
/// </summary>
internal sealed class Seite
{
    private readonly CoreWebView2Controller regler;
    private readonly CoreWebView2 kern;
    private readonly Bruecke bruecke;
    private Form? wo;
    /// <summary>Öffnet eine Adresse außerhalb der App.</summary>
    public Action<Uri> Oeffne { get; set; } = static _ => { };
    /// <summary>Kleine Zeichen aus dem Zusatz der App, etwa dass eine Sprechblase zu sehen ist.</summary>
    public Action<string> BeiZeichen { get; set; } = static _ => { };
    public Action BeiLeben { set => bruecke.BeiLeben = value; }
    /// <summary>Der Browserkern ist ganz weg. Dann hilft nur ein Neustart der App.</summary>
    public Action BeiAbsturz { get; set; } = static () => { };

    /// <summary>Der Browserkern mit seinen Daten. Hauptseite und Hintergrund nutzen denselben Ordner und müssen ihn deshalb gleich öffnen; so teilen sie auch, was die Seite sich merkt.</summary>
    public static async Task<CoreWebView2Environment> Umgebung()
    {
        // Leo spricht ohne Klick, und seine Uhren gehen weiter, wenn kein Fenster zu sehen ist.
        // Er lebt von Bewegung und fährt bei jedem Öffnen hoch, auch wenn Windows seine eigenen Effekte abgeschaltet hat, wie auf vielen Spielerechnern. Wer es ruhig mag, schaltet den Auftakt in den Einstellungen aus.
        var o = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --force-prefers-no-reduced-motion --disable-features=IntensiveWakeUpThrottling,CalculateNativeWinOcclusion", "de-DE") { AreBrowserExtensionsEnabled = false };
        try { return await CoreWebView2Environment.CreateAsync(null, Path.Combine(Orte.Eigene, "Browser"), o); }
        catch (WebView2RuntimeNotFoundException) { throw LeoFehler.NichtDa("Windows fehlt hier ein Baustein: die „WebView2-Runtime“ von Microsoft. Sie ist kostenlos und auf neueren Rechnern schon dabei."); }
    }
    public static async Task<Seite> Baue(Huelle h, Form erst, string zusatz, Func<string?> lied)
    {
        // Vor der Brücke: Sie sagt der Seite, was es hier gibt.
        foreach (var was in new[] { "auge", "haende" }) if (Seitenlader.Liegt(Path.Combine(Orte.Teile, "Seite"), was)) h.Biete(was, static _ => Wert.O(("da", true)));
        h.Biete("kamera", static _ => { kameraBis = DateTime.UtcNow.AddSeconds(10); return Wert.Leer; });
        var u = await Umgebung();
        var s = new Seite(h, erst, u, await u.CreateCoreWebView2ControllerAsync(erst.Handle), lied);
        await s.kern.AddScriptToExecuteOnDocumentCreatedAsync(s.bruecke.Skript() + zusatz);
        return s;
    }

    /// <summary>Die Kamera bekommt die Seite nur, wenn sie eben auf Zuruf darum gebeten hat, und nur für dieses eine Mal.</summary>
    private static DateTime kameraBis = DateTime.MinValue;
    private static bool KameraDarf() { var ja = DateTime.UtcNow < kameraBis; kameraBis = DateTime.MinValue; return ja; }

    private Seite(Huelle h, Form erst, CoreWebView2Environment u, CoreWebView2Controller r, Func<string?> lied)
    {
        (regler, kern) = (r, r.CoreWebView2);
        bruecke = new Bruecke(h, kern.PostWebMessageAsJson);
        r.DefaultBackgroundColor = Color.Transparent;
        Sichere(u, kern, new(Path.Combine(Orte.Teile, "Seite"), lied), Fremd);
        kern.WebMessageReceived += (_, a) =>
        {
            if (!Eigen(a.Source)) return;
            var t = a.TryGetWebMessageAsString();
            // Einen Takt später: Ein Fenster zum Auswählen darf nie offen sein, solange der Browserkern auf uns wartet.
            erst.BeginInvoke(() => { if (t is "blase" or "keine-blase") BeiZeichen(t); else bruecke.Nimm(t); });
        };
        kern.ContextMenuRequested += (_, a) => { foreach (var p in a.MenuItems.Where(p => p.Name is not ("undo" or "redo" or "cut" or "copy" or "paste" or "pasteAndMatchStyle" or "selectAll")).ToList()) a.MenuItems.Remove(p); };
        kern.ProcessFailed += (_, a) =>
        {
            Protokoll.Notiz("Seite: " + a.ProcessFailedKind);
            if (a.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) BeiAbsturz();
            else if (a.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) Lade();
        };
    }

    /// <summary>Gilt für jedes Fenster mit der Seite: Sie kommt nur aus der App, geht nirgendwohin, lädt nichts herunter und bekommt keine Freigaben außer der Kamera auf Zuruf.</summary>
    /// <param name="fremd">bekommt Adressen, die ein Klick des Nutzers öffnen will, nie die eines Skripts</param>
    public static void Sichere(CoreWebView2Environment u, CoreWebView2 kern, Seitenlader lader, Action<string> fremd)
    {
        var e = kern.Settings;
        e.AreDevToolsEnabled = e.IsStatusBarEnabled = e.IsZoomControlEnabled = e.IsPinchZoomEnabled = e.IsSwipeNavigationEnabled = e.AreBrowserAcceleratorKeysEnabled = e.AreHostObjectsAllowed =
            e.IsGeneralAutofillEnabled = e.IsPasswordAutosaveEnabled = e.IsBuiltInErrorPageEnabled = e.IsReputationCheckingRequired = false;

        kern.AddWebResourceRequestedFilter(Seitenlader.Herkunft + "/*", CoreWebView2WebResourceContext.All);
        kern.WebResourceRequested += (_, a) =>
        {
            var w = lader.Liefere(a.Request.Uri, a.Request.Headers.Contains("Range") ? a.Request.Headers.GetHeader("Range") : null);
            a.Response = u.CreateWebResourceResponse(new MemoryStream(w.Inhalt), w.Status, w.Grund, w.Kopfzeilen);
        };
        // Nur ein Klick des Nutzers öffnet etwas, nie ein Skript von selbst.
        kern.NavigationStarting += (_, a) => { if (Eigen(a.Uri)) return; a.Cancel = true; if (a.IsUserInitiated) fremd(a.Uri); };
        kern.FrameNavigationStarting += (_, a) => a.Cancel = !(a.Uri.StartsWith("about:", StringComparison.Ordinal) || a.Uri.StartsWith("blob:", StringComparison.Ordinal));
        kern.NewWindowRequested += (_, a) => { a.Handled = true; if (a.IsUserInitiated) fremd(a.Uri); };
        kern.LaunchingExternalUriScheme += (_, a) => { a.Cancel = true; if (a.IsUserInitiated) fremd(a.Uri); };
        kern.DownloadStarting += (_, a) => a.Cancel = true;
        // Das Mikrofon läuft nicht über die Seite; die Kamera nur auf Zuruf, sonst bekommt sie nichts.
        kern.PermissionRequested += (_, a) => { a.State = a.PermissionKind == CoreWebView2PermissionKind.Camera && Eigen(a.Uri) && KameraDarf() ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny; a.SavesInProfile = false; a.Handled = true; };
    }
    public static bool Eigen(string u) => u.StartsWith(Seitenlader.Herkunft + "/", StringComparison.Ordinal);
    private void Fremd(string u) { try { Oeffne(Adressen.AusKlick(u)); } catch (LeoFehler) { } }

    public void Lade() { bruecke.Neu(); kern.Navigate(Seitenlader.Start); }

    /// <summary>Zieht in dieses Fenster um.</summary>
    public void Zieh(Form f)
    {
        if (wo == f) return;
        if (wo is { } alt) { alt.ClientSizeChanged -= Passe; alt.Move -= Bewegt; alt.Activated -= Vorn; }
        wo = f;
        regler.ParentWindow = f.Handle;
        f.ClientSizeChanged += Passe;
        f.Move += Bewegt;
        f.Activated += Vorn;
        Passe(null, EventArgs.Empty);
    }
    private void Passe(object? s, EventArgs e) { if (wo is { WindowState: not FormWindowState.Minimized }) regler.Bounds = wo.ClientRectangle; }
    private void Bewegt(object? s, EventArgs e) => regler.NotifyParentWindowPositionChanged();
    private void Vorn(object? s, EventArgs e) => regler.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);

    /// <summary>Unsichtbar zeichnet sie nicht und schont den Rechner. Zuhören, Reden und Uhren laufen weiter.</summary>
    public bool Sichtbar
    {
        get => regler.IsVisible;
        set
        {
            if (regler.IsVisible == value) return;
            regler.IsVisible = value;
            kern.MemoryUsageTargetLevel = value ? CoreWebView2MemoryUsageTargetLevel.Normal : CoreWebView2MemoryUsageTargetLevel.Low;
        }
    }

    /// <summary>Führt etwas in der Seite aus, ohne auf ein Ergebnis zu warten.</summary>
    public async void Rufe(string js) { try { await kern.ExecuteScriptAsync(js); } catch (Exception e) when (e is InvalidOperationException or System.Runtime.InteropServices.COMException) { } }
    /// <summary>Führt JavaScript aus und wartet auf sein Versprechen (Selbsttest).</summary>
    public Task<Wert> FuehreAus(string js) => FuehreAus(kern, js);
    public static async Task<Wert> FuehreAus(CoreWebView2 kern, string js)
    {
        var r = Wert.Versuche(await kern.CallDevToolsProtocolMethodAsync("Runtime.evaluate", Wert.O(("expression", $"(async()=>{{{js}}})()"), ("awaitPromise", true), ("returnByValue", true)).Json())) ?? default;
        return r["exceptionDetails"].IstNichts ? r["result"]["value"] : "Fehler: " + (r["exceptionDetails"]["exception"]["description"].Text ?? r["exceptionDetails"]["text"].Text);
    }
    /// <summary>Bild der Seite, wie sie gerade aussieht. Zeichnet sie nicht, antwortet der Browserkern nie; darum wartet hier niemand länger als <paramref name="ms"/>.</summary>
    public async Task<Bitmap?> Bild(int ms = 10000)
    {
        try
        {
            var m = new MemoryStream();
            var t = kern.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, m);
            if (await Task.WhenAny(t, Task.Delay(ms)) != t) { _ = t.ContinueWith(static x => _ = x.Exception, TaskScheduler.Default); return null; }
            await t;
            m.Position = 0;
            using var b = new Bitmap(m);
            return new Bitmap(b);
        }
        catch (Exception e) when (e is System.Runtime.InteropServices.COMException or ArgumentException or InvalidOperationException) { return null; }
    }
    public void Schliesse() => regler.Close();
}

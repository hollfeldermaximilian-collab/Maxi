using Microsoft.Web.WebView2.Core;

namespace Leo;

/// <summary>
/// Drucken: Er zeigt das Blatt in einem eigenen Fenster und öffnet darüber den Druckdialog mit Vorschau. Drucker, Seiten und das Ja wählt dort der Nutzer, von selbst druckt er nie.
/// Das Fenster zeigt nur diese eine Datei: kein Netz, kein Weiterblättern woandershin, keine Freigaben.
/// </summary>
internal sealed class Druckdienst : Form
{
    private static readonly string[] arten = [".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".txt", ".md", ".csv", ".log"];
    private readonly string ordner = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "L.E.O. Druck", Guid.NewGuid().ToString("N")[..8])).FullName;
    private CoreWebView2Controller? regler;

    public static void Biete(Huelle h) => h.Biete("datei.drucken", async a =>
    {
        var name = Anhang.Name(a["name"].Text, 1);
        byte[] d;
        try { d = Convert.FromBase64String(a["daten"].Text ?? ""); } catch (FormatException) { d = []; }
        await Zeige(name, d, true);
        return Wert.O(("name", name), ("stand", "offen"));
    });

    /// <param name="dialog">Der Selbsttest sieht sich nur das Blatt an.</param>
    public static async Task<Form> Zeige(string name, byte[] daten, bool dialog)
    {
        if (daten.Length == 0) throw LeoFehler.Fehler("Es gibt nichts zu drucken.");
        if (!arten.Contains(Path.GetExtension(name), StringComparer.OrdinalIgnoreCase)) throw LeoFehler.NichtErlaubt($"„{name}“ kann ich nicht selbst drucken. Es gehen PDF, Bilder und Text.");
        var f = new Druckdienst { Text = $"Drucken: {name}" };
        try { await f.Lade(name, daten); }
        catch { f.Close(); throw; }
        if (dialog) f.regler!.CoreWebView2.ShowPrintUI(CoreWebView2PrintDialogKind.Browser);
        return f;
    }

    private Druckdienst()
    {
        Icon = Zeichen.App;
        HandleCreated += (_, _) => Win32.TitelOhneSymbol(Handle);
        BackColor = Color.FromArgb(32, 32, 34);
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new(LogicalToDeviceUnits(1000), LogicalToDeviceUnits(760));
        ClientSizeChanged += (_, _) => { if (regler is not null) regler.Bounds = ClientRectangle; };
    }

    private async Task Lade(string name, byte[] daten)
    {
        var pfad = Path.Combine(ordner, name);
        await File.WriteAllBytesAsync(pfad, daten);
        Show();
        Activate();
        var u = await Seite.Umgebung();
        regler = await u.CreateCoreWebView2ControllerAsync(Handle);
        regler.Bounds = ClientRectangle;
        var (kern, ziel, fertig) = (regler.CoreWebView2, new Uri(pfad).AbsoluteUri, new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously));
        var e = kern.Settings;
        e.AreDevToolsEnabled = e.IsStatusBarEnabled = e.AreHostObjectsAllowed = e.IsWebMessageEnabled = e.IsGeneralAutofillEnabled = e.IsPasswordAutosaveEnabled = e.IsBuiltInErrorPageEnabled = false;
        kern.NavigationStarting += (_, a) => a.Cancel = !string.Equals(a.Uri, ziel, StringComparison.OrdinalIgnoreCase);
        kern.NewWindowRequested += (_, a) => a.Handled = true;
        kern.LaunchingExternalUriScheme += (_, a) => a.Cancel = true;
        kern.DownloadStarting += (_, a) => { a.Cancel = true; fertig.TrySetResult(false); };
        kern.PermissionRequested += (_, a) => a.State = CoreWebView2PermissionState.Deny;
        kern.NavigationCompleted += (_, a) => fertig.TrySetResult(a.IsSuccess);
        kern.Navigate(ziel);
        if (await Task.WhenAny(fertig.Task, Task.Delay(15_000)) != fertig.Task || !await fertig.Task) throw LeoFehler.Fehler($"„{name}“ ließ sich nicht anzeigen.");
        // Der Betrachter für PDF baut sich nach dem Laden noch auf.
        await Task.Delay(600);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        base.OnFormClosed(e);
        regler?.Close();
        // Der Browserkern lässt die Datei erst einen Augenblick später los.
        _ = Task.Run(async () => { for (var i = 0; i < 20; i++) { try { Directory.Delete(ordner, true); return; } catch (IOException) { await Task.Delay(500); } catch (UnauthorizedAccessException) { await Task.Delay(500); } } });
    }
}

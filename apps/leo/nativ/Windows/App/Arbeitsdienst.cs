using Windows.Security.Credentials.UI;

namespace Leo;

/// <summary>Was gerade offen ist, für „Wo war ich?“, und die Frage von Windows, ob wirklich der Besitzer am PC sitzt.
/// Gemerkt wird hier nichts: Die Seite fragt in Abständen, wenn der Nutzer das eingeschaltet hat. Was heikel ist, kommt gar nicht erst bis zu ihr.</summary>
internal static class Arbeitsdienst
{
    public static void Biete(Huelle h, Func<IntPtr> fenster)
    {
        h.Biete("arbeit.lesen", async _ =>
        {
            var offen = Fremdes.Offene();
            var vorn = Fremdes.Vorn()?.F ?? 0;
            var (ordner, zuletzt) = await Nebenbei.Tu(() => (Ordner(), Zuletzt()));
            List<Wert> l = [];
            foreach (var w in offen)
            {
                if (w.Kennung == "explorer" && !ordner.ContainsKey(w.F)) continue;
                var datei = ordner.GetValueOrDefault(w.F) ?? (Arbeitsstand.DateiZum(w.Titel, zuletzt.Keys) is { } n ? Ziel(zuletzt[n]) : null) ?? "";
                // Die Tabs eines Browsers nennt Windows nicht, und am Titel ist ein privates Fenster nicht sicher zu erkennen.
                if (Arbeitsstand.Aus(w.Kennung, w.Name, w.Titel, datei) is { } e) l.Add(Wert.O(("programm", e.Programm), ("titel", e.Titel), ("datei", e.Datei), ("adresse", e.Adresse), ("vorn", w.F == vorn)));
            }
            return Wert.O(("eintraege", Wert.Liste(l)), ("tabs", false), ("titel", true));
        });
        h.Biete("besitzer.stand", async _ => { var da = await Da(); return Wert.O(("da", da), ("art", "Windows Hello")); });
        h.Biete("besitzer.pruefen", async a =>
        {
            if (!await Da()) throw LeoFehler.NichtDa("Windows Hello ist auf diesem PC nicht eingerichtet.");
            var r = await UserConsentVerifierInterop.RequestVerificationForWindowAsync(fenster(), a["grund"].Wort ?? "Sind Sie es wirklich?");
            return Wert.O(("ok", r == UserConsentVerificationResult.Verified), ("art", "Windows Hello"));
        });
    }

    private static async Task<bool> Da()
    {
        try { return await UserConsentVerifier.CheckAvailabilityAsync() == UserConsentVerifierAvailability.Available; }
        catch (System.Runtime.InteropServices.COMException) { return false; }
    }

    /// <summary>Welcher Ordner in welchem Fenster des Explorers offen ist.</summary>
    private static Dictionary<IntPtr, string> Ordner()
    {
        Dictionary<IntPtr, string> l = [];
        try
        {
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application")!)!;
            foreach (var f in shell.Windows())
                if (Uri.TryCreate((string?)f.LocationURL, UriKind.Absolute, out var u) && u.IsFile && !u.IsUnc) l[(IntPtr)(long)f.HWND] = u.LocalPath;
        }
        catch (Exception e) when (e is System.Runtime.InteropServices.COMException or Microsoft.CSharp.RuntimeBinder.RuntimeBinderException or ArgumentNullException) { }
        return l;
    }
    /// <summary>Die zuletzt benutzten Dateien, wie Windows sie selbst führt: Name und Verweis darauf.</summary>
    private static Dictionary<string, string> Zuletzt()
    {
        try
        {
            return new DirectoryInfo(Environment.GetFolderPath(Environment.SpecialFolder.Recent)).EnumerateFiles("*.lnk").OrderByDescending(f => f.LastWriteTimeUtc).Take(80)
                .GroupBy(f => Path.GetFileNameWithoutExtension(f.Name), StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First().FullName, StringComparer.OrdinalIgnoreCase);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException) { return []; }
    }
    private static string? Ziel(string verweis)
    {
        try
        {
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")!)!;
            string p = shell.CreateShortcut(verweis).TargetPath;
            return File.Exists(p) ? p : null;
        }
        catch (Exception e) when (e is System.Runtime.InteropServices.COMException or Microsoft.CSharp.RuntimeBinder.RuntimeBinderException or ArgumentNullException) { return null; }
    }
}

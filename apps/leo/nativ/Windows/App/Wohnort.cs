using System.Diagnostics;
using Microsoft.Win32;

namespace Leo;

/// <summary>
/// Ein fester Platz für Leo: <c>%LOCALAPPDATA%\Programs\Leo</c>, nur für diesen Nutzer und ohne Administratorrechte.
/// Dazu ein Eintrag im Startmenü und einer unter „Installierte Apps“, damit man Leo dort auch wieder loswird.
/// </summary>
internal static class Wohnort
{
    public static readonly string Platz = Path.Combine(Orte.Lokal, "Programs", "Leo");
    private static string Ziel => Path.Combine(Platz, "Leo.exe");
    private static string Verknuepfung => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "L.E.O..lnk");
    private const string eintrag = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Leo", rufname = @"Software\Classes\leo-pc";
    public static bool AmPlatz => string.Equals(Path.GetDirectoryName(Orte.Programm), Platz, StringComparison.OrdinalIgnoreCase);

    /// <summary>Fragt einmal, ob Leo hier wohnen darf, und zieht dann um. Wahr: Die neue Fassung läuft schon, diese hier ist fertig.</summary>
    /// <param name="schliesse">Beendet eine Fassung, die noch läuft. Ihre Dateien wären sonst gesperrt.</param>
    public static bool Beziehe(Action schliesse)
    {
        if (AmPlatz) { Trage(); return false; }
        var neu = File.Exists(Ziel);
        if (!Dialoge.Frage(neu ? "L.E.O. aktualisieren" : "L.E.O. einrichten", neu
                ? "Ich ersetze die bisherige Fassung durch diese. Deine Einstellungen und alles, was ich mir gemerkt habe, bleiben."
                : "Darf ich mich in deinem Benutzerordner einrichten? Dann stehe ich im Startmenü und kann mit dem PC starten. Administratorrechte brauche ich dafür nicht, und du kannst mich jederzeit unter „Installierte Apps“ entfernen.",
                neu ? "Aktualisieren" : "Einrichten", "Nur öffnen")) return false;
        try
        {
            Kopiere(AppContext.BaseDirectory, Platz + ".neu");
            schliesse();
            if (Directory.Exists(Platz + ".alt")) Directory.Delete(Platz + ".alt", true);
            if (Directory.Exists(Platz)) Directory.Move(Platz, Platz + ".alt");
            Directory.Move(Platz + ".neu", Platz);
            if (Directory.Exists(Platz + ".alt")) try { Directory.Delete(Platz + ".alt", true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            Process.Start(new ProcessStartInfo(Ziel, "--nach-umzug") { UseShellExecute = false, WorkingDirectory = Platz })?.Dispose();
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.ComponentModel.Win32Exception)
        {
            Protokoll.Fehler("Umzug", e);
            if (!Directory.Exists(Platz) && Directory.Exists(Platz + ".alt")) Directory.Move(Platz + ".alt", Platz);
            Dialoge.Hinweis("Das hat nicht geklappt", "Ich konnte mich nicht einrichten. Vielleicht läuft noch eine ältere Fassung oder die Festplatte ist voll. Ich öffne mich jetzt von hier aus.");
            return false;
        }
    }
    private static void Kopiere(string von, string nach)
    {
        if (Directory.Exists(nach)) Directory.Delete(nach, true);
        foreach (var d in Directory.EnumerateFiles(von, "*", SearchOption.AllDirectories))
        {
            var z = Path.Combine(nach, Path.GetRelativePath(von, d));
            Directory.CreateDirectory(Path.GetDirectoryName(z)!);
            using Stream a = File.OpenRead(d), b = File.Create(z);
            a.CopyTo(b);
        }
    }

    /// <summary>Startmenü, „Installierte Apps“ und der Weg zurück aus einer Mitteilung.</summary>
    private static void Trage()
    {
        try
        {
            using (var k = Registry.CurrentUser.CreateSubKey(eintrag))
            {
                foreach (var (n, w) in new[] { ("DisplayName", "L.E.O."), ("DisplayIcon", Ziel), ("InstallLocation", Platz), ("UninstallString", $"\"{Ziel}\" --entfernen"), ("DisplayVersion", typeof(Wohnort).Assembly.GetName().Version?.ToString(3) ?? "1.0.0"), ("Publisher", "L.E.O.") }) k.SetValue(n, w);
                k.SetValue("NoModify", 1);
                k.SetValue("NoRepair", 1);
            }
            // Öffnet nur das Fenster. Was hinter dem Doppelpunkt steht, wird nicht gelesen.
            using (var k = Registry.CurrentUser.CreateSubKey(rufname)) { k.SetValue("", "URL:L.E.O."); k.SetValue("URL Protocol", ""); using var b = k.CreateSubKey(@"shell\open\command"); b.SetValue("", $"\"{Ziel}\" --zeige"); }
            if (File.Exists(Verknuepfung)) return;
            dynamic s = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")!)!;
            var l = s.CreateShortcut(Verknuepfung);
            l.TargetPath = Ziel;
            l.WorkingDirectory = Platz;
            l.Description = "L.E.O. öffnen";
            l.Save();
        }
        catch (Exception e) { Protokoll.Fehler("Eintragen", e); }
    }

    /// <summary>Aus „Installierte Apps“ aufgerufen. Entfernt alles, was Leo angelegt hat; die eigenen Daten nur auf ausdrücklichen Wunsch.</summary>
    public static void Entferne()
    {
        if (!Dialoge.Frage("L.E.O. entfernen", "Ich entferne mich von diesem PC, auch aus dem Startmenü und dem Autostart.", "Entfernen", "Abbrechen")) return;
        var alles = Dialoge.Frage("Und was ich mir gemerkt habe?", "Aufgaben, Termine, Gespräche, Einstellungen und ein hinterlegter API-Schlüssel liegen nur auf diesem PC. Soll ich sie auch löschen? Das lässt sich nicht zurücknehmen.", "Auch löschen", "Behalten");
        void versuche(Action f) { try { f(); } catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { } }
        versuche(() => { using var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true); k?.DeleteValue("Leo", false); });
        foreach (var p in new[] { eintrag, rufname, @"Software\Classes\AppUserModelId\" + Mitteiler.Kennung }) versuche(() => Registry.CurrentUser.DeleteSubKeyTree(p, false));
        versuche(() => File.Delete(Verknuepfung));
        if (alles) versuche(() => { if (Directory.Exists(Orte.Eigene)) Directory.Delete(Orte.Eigene, true); });
        // Ein laufendes Programm kann seinen eigenen Ordner nicht löschen. Das erledigt Windows, sobald es zu ist.
        if (AmPlatz) Process.Start(new ProcessStartInfo("cmd.exe", $"/d /c ping -n 4 127.0.0.1 >nul & rmdir /s /q \"{Platz}\"") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() })?.Dispose();
    }
}

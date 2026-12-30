using Microsoft.Win32;

namespace Leo;

/// <summary>Leo geht mit dem PC an. Vorgabe an, jederzeit abschaltbar: in der Einrichtung, im Infobereich und im Task-Manager unter „Autostart“.</summary>
internal static class Anmeldung
{
    private const string laeuft = @"Software\Microsoft\Windows\CurrentVersion\Run", darf = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    /// <summary>Ist der Schalter an, und hat ihn niemand im Task-Manager ausgeschaltet?</summary>
    public static bool An
    {
        get
        {
            using var k = Registry.CurrentUser.OpenSubKey(laeuft);
            if (k?.GetValue("Leo") is not string) return false;
            using var d = Registry.CurrentUser.OpenSubKey(darf);
            return d?.GetValue("Leo") is not byte[] { Length: > 0 } b || (b[0] & 1) == 0;
        }
    }
    public static void Biete(Huelle h)
    {
        // Nur vom festen Platz aus. Eine Fassung aus dem Ladeordner soll nicht bei jedem Anmelden mitstarten.
        if (Orte.Merker.Text("anmeldung") is null && Wohnort.AmPlatz) try { Stelle(true); } catch (LeoFehler) { }
        h.Biete("anmeldung.start", a => { if (a["an"].Ja is { } an) Stelle(an); return Wert.O(("an", An)); });
    }
    public static void Stelle(bool an)
    {
        if (an && !Wohnort.AmPlatz) throw LeoFehler.NichtErlaubt("Damit ich mit dem PC starten kann, brauche ich zuerst einen festen Platz. Den biete ich beim nächsten Öffnen an.");
        try
        {
            using var k = Registry.CurrentUser.CreateSubKey(laeuft);
            using var d = Registry.CurrentUser.CreateSubKey(darf);
            if (an) k.SetValue("Leo", $"\"{Orte.Programm}\" --leise"); else k.DeleteValue("Leo", false);
            d.DeleteValue("Leo", false);
            Orte.Merker.Setze("anmeldung", an ? "an" : "aus");
        }
        catch (Exception e) when (e is UnauthorizedAccessException or System.Security.SecurityException or IOException) { Protokoll.Fehler("Anmeldung", e); throw LeoFehler.NichtErlaubt("Windows lässt mich den Autostart hier nicht ändern."); }
    }
}

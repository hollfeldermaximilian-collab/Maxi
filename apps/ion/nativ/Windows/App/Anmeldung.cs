using Microsoft.Win32;

namespace Ion;

/// <summary>Ion geht mit dem PC an. Vorgabe an, jederzeit abschaltbar: in der Einrichtung, im Infobereich und im Task-Manager unter „Autostart“.</summary>
internal static class Anmeldung
{
    private const string laeuft = @"Software\Microsoft\Windows\CurrentVersion\Run", darf = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    /// <summary>Ist der Schalter an, und hat ihn niemand im Task-Manager ausgeschaltet?</summary>
    public static bool An
    {
        get
        {
            using var k = Registry.CurrentUser.OpenSubKey(laeuft);
            if (k?.GetValue("Ion") is not string) return false;
            using var d = Registry.CurrentUser.OpenSubKey(darf);
            return d?.GetValue("Ion") is not byte[] { Length: > 0 } b || (b[0] & 1) == 0;
        }
    }
    public static void Biete(Huelle h)
    {
        // Nur vom festen Platz aus. Eine Fassung aus dem Ladeordner soll nicht bei jedem Anmelden mitstarten.
        if (Orte.Merker.Text("anmeldung") is null && Wohnort.AmPlatz) try { Stelle(true); } catch (IonFehler) { }
        h.Biete("anmeldung.start", a => { if (a["an"].Ja is { } an) Stelle(an); return Wert.O(("an", An)); });
    }
    public static void Stelle(bool an)
    {
        if (an && !Wohnort.AmPlatz) throw IonFehler.NichtErlaubt("Damit ich mit dem PC starten kann, brauche ich zuerst einen festen Platz. Den biete ich beim nächsten Öffnen an.");
        try
        {
            using var k = Registry.CurrentUser.CreateSubKey(laeuft);
            using var d = Registry.CurrentUser.CreateSubKey(darf);
            if (an) k.SetValue("Ion", $"\"{Orte.Programm}\" --leise"); else k.DeleteValue("Ion", false);
            d.DeleteValue("Ion", false);
            Orte.Merker.Setze("anmeldung", an ? "an" : "aus");
        }
        catch (Exception e) when (e is UnauthorizedAccessException or System.Security.SecurityException or IOException) { Protokoll.Fehler("Anmeldung", e); throw IonFehler.NichtErlaubt("Windows lässt mich den Autostart hier nicht ändern."); }
    }
}

using System.Security.Cryptography;
using System.Text;

namespace Ion;

/// <summary>
/// Sicherer Speicher für Geheimnisse. Windows verschlüsselt sie mit dem Konto des Nutzers (DPAPI): Auf einem anderen Rechner oder unter einem anderen Konto ist die Datei wertlos.
/// Klartext gibt es nur im Arbeitsspeicher, nie im Protokoll und nie in der Seite.
/// </summary>
internal static class Schluesselbund
{
    private static readonly byte[] dazu = "Ion.Schluesselbund.1"u8.ToArray();
    private static string Datei(string name) => Path.Combine(Orte.Eigene, name + ".geheim");

    public static string? Text(string name)
    {
        try { return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(Datei(name)), dazu, DataProtectionScope.CurrentUser)); }
        catch (Exception e) when (e is IOException or CryptographicException or UnauthorizedAccessException) { return null; }
    }
    /// <param name="wert"><c>null</c> löscht den Eintrag.</param>
    public static void Setze(string name, string? wert)
    {
        if (wert is null) { File.Delete(Datei(name)); return; }
        try { Dateien.Schreibe(Datei(name), ProtectedData.Protect(Encoding.UTF8.GetBytes(wert), dazu, DataProtectionScope.CurrentUser)); }
        catch (CryptographicException e) { Protokoll.Fehler("Schlüsselbund", e); throw IonFehler.Fehler("Windows konnte das nicht sicher ablegen. Deshalb habe ich es nicht gespeichert."); }
    }
}

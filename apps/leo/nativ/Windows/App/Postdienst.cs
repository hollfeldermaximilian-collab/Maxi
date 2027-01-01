using System.Diagnostics;

namespace Leo;

/// <summary>
/// Das Postfach auf dem PC, direkt über den Mailanbieter. Adresse und Kennwort gehören allein in das Fenster dieser App: Sie liegen verschlüsselt auf diesem PC, die Seite erfährt nur die Adresse.
/// Angenommen werden sie erst, wenn die Anmeldung an beiden Servern wirklich ging.
/// </summary>
internal static class Postdienst
{
    private const string anleitung =
        "L.E.O. liest Ihre Mails samt Anhängen, legt Entwürfe ab und sendet, wenn Sie Ja sagen.\n\n" +
        "Gmail: Hier gilt nicht Ihr gewöhnliches Kennwort. Schalten Sie im Google-Konto die Bestätigung in zwei Schritten ein und erstellen Sie unter myaccount.google.com/apppasswords ein App-Passwort.\n\n" +
        "iCloud: ebenso ein App-Passwort, von account.apple.com.\n\n" +
        "GMX und WEB.DE: zuerst im Browser unter E-Mail, Einstellungen, „POP3/IMAP Abruf“ den Zugriff erlauben.\n\n" +
        "Das Kennwort liegt verschlüsselt und nur auf diesem PC. Es geht allein an Ihren Mailanbieter.";

    public static void Biete(Huelle h)
    {
        var (z, gelesen, adresse, server) = ((Postzugang?)null, false, "", "");
        Postzugang? zugang() { if (!gelesen) { z = Postzugang.Aus(Schluesselbund.Text("post")); gelesen = true; } return z; }
        void setze(Postzugang? neu) { Schluesselbund.Setze("post", neu?.Verwahrt.Json()); (z, gelesen) = (neu, true); h.Melde("mail.neu", stand()); }
        Wert stand() => Wert.O(("adresse", zugang()?.Adresse));
        var p = new Postfach(zugang);
        h.Biete("mail.stand", _ => stand());
        h.Biete("mail.verbinden", async _ =>
        {
            var e = Dialoge.Zugang("Postfach verbinden", anleitung, adresse, server) ?? throw LeoFehler.Abgebrochen;
            // Für den zweiten Versuch bleibt stehen, was kein Geheimnis ist.
            (adresse, server) = (e.Adresse, e.Server);
            var neu = Postzugang.Baue(e.Adresse, e.Kennwort, e.Server);
            await p.Pruefe(neu);
            setze(neu);
            return stand();
        });
        h.Biete("mail.trennen", _ => { setze(null); return Wert.Leer; });
        h.Biete("mail.lesen", p.Lies);
        h.Biete("mail.gesendet", p.Gesendet);
        h.Biete("mail.entwurf", p.Entwurf);
        h.Biete("mail.archivieren", p.Archiviere);
        h.Biete("mail.senden", p.Sende);
        h.Biete("mail.anhang", async a =>
        {
            var (name, daten) = await p.Hole(a);
            var tun = a["tun"].Wort;
            if (tun is not null && Dateifrage.FuehrtAus(name)) throw LeoFehler.NichtErlaubt($"„{name}“ ist ein Programm oder kann eines starten. So etwas sichere und öffne ich nicht aus einer Mail.");
            switch (tun)
            {
                case null: return Wert.O(("name", name), ("groesse", daten.Length), ("daten", Convert.ToBase64String(daten)));
                case "sichern": Dialoge.Sichere(name, daten, true); break;
                case "oeffnen":
                    if (!Anhang.Oeffenbar(name)) throw LeoFehler.NichtErlaubt($"„{name}“ öffne ich nicht direkt aus einer Mail. Sichern kann ich sie Ihnen.");
                    Oeffne(name, daten);
                    break;
                default: throw LeoFehler.Fehler("Das kann ich mit einem Anhang nicht tun.");
            }
            return Wert.O(("name", name));
        });
    }

    private static readonly string anhaenge = Path.Combine(Path.GetTempPath(), "L.E.O. Anhänge");
    /// <summary>Zum Ansehen genügt eine Kopie. Die vom letzten Mal räumt L.E.O. dabei weg, soweit sie niemand mehr offen hat.</summary>
    private static void Oeffne(string name, byte[] daten)
    {
        try { if (Directory.Exists(anhaenge)) foreach (var d in Directory.GetDirectories(anhaenge)) Directory.Delete(d, true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        var o = Directory.CreateDirectory(Path.Combine(anhaenge, Guid.NewGuid().ToString("N")[..8])).FullName;
        var pfad = Path.Combine(o, name);
        File.WriteAllBytes(pfad, daten);
        Dateien.VonFremden(pfad);
        try { Process.Start(new ProcessStartInfo(pfad) { UseShellExecute = true })?.Dispose(); }
        catch (System.ComponentModel.Win32Exception) { throw LeoFehler.NichtDa("Dafür ist kein passendes Programm da."); }
    }
}

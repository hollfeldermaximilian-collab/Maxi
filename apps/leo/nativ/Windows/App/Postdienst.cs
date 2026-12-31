namespace Leo;

/// <summary>
/// Das Postfach auf dem PC, direkt über den Mailanbieter. Adresse und Kennwort gehören allein in das Fenster dieser App: Sie liegen verschlüsselt auf diesem PC, die Seite erfährt nur die Adresse.
/// Angenommen werden sie erst, wenn die Anmeldung an beiden Servern wirklich ging.
/// </summary>
internal static class Postdienst
{
    private const string anleitung =
        "L.E.O. liest deine Mails, legt Entwürfe ab und sendet, wenn du Ja sagst.\n\n" +
        "Gmail: Hier gilt nicht dein gewöhnliches Kennwort. Schalte im Google-Konto die Bestätigung in zwei Schritten ein und erstelle unter myaccount.google.com/apppasswords ein App-Passwort.\n\n" +
        "iCloud: ebenso ein App-Passwort, von account.apple.com.\n\n" +
        "GMX und WEB.DE: zuerst im Browser unter E-Mail, Einstellungen, „POP3/IMAP Abruf“ den Zugriff erlauben.\n\n" +
        "Das Kennwort liegt verschlüsselt und nur auf diesem PC. Es geht allein an deinen Mailanbieter.";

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
    }
}

namespace Leo;

/// <summary>
/// Der Kalender auf dem PC. Windows gibt Programmen keinen Kalender heraus, darum liest Leo ihn über die private Adresse, die Google, Outlook und Apple dafür anbieten. Nur lesen.
/// Eingetragen wird die Adresse allein in das verdeckte Feld dieses Fensters. Sie liegt verschlüsselt auf diesem PC, die Seite erfährt nur den Namen des Kalenders.
/// </summary>
internal static class Kalenderdienst
{
    private const string anleitung =
        "L.E.O. liest deinen Kalender über seine private Adresse. Ändern kann er darin nichts.\n\n" +
        "Google: den Kalender im Browser öffnen, Einstellungen, links deinen Kalender wählen, „Kalender integrieren“. Dort die geheime (private) Adresse im iCal-Format kopieren, nicht die öffentliche.\n\n" +
        "Outlook: im Browser Einstellungen, Kalender, „Freigegebene Kalender“. Dort den Kalender veröffentlichen und den ICS-Link kopieren.\n\n" +
        "Wer diese Adresse kennt, kann den Kalender lesen. Hier liegt sie verschlüsselt und nur auf diesem PC.";

    public static void Biete(Huelle h)
    {
        var k = new Kalendersammlung(h, () => Schluesselbund.Text("kalender"), w => Schluesselbund.Setze("kalender", w));
        h.Biete("kalender.stand", _ => k.Stand());
        // Eine Adresse aus der Seite wird nicht angenommen: Sie ist der Schlüssel zum Kalender und gehört nur in dieses Fenster.
        h.Biete("kalender.verbinden", _ => k.Verbinde(Dialoge.Geheim("Kalender verbinden", anleitung, "https://…", 2000) ?? throw LeoFehler.Abgebrochen));
        h.Biete("kalender.trennen", a => k.Trenne(a["name"].Wort));
        h.Biete("kalender.lesen", k.Lies);
    }
}

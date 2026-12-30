namespace Ion;

/// <summary>Ein Fehler, wie ihn die Seite versteht: Kennung für den Ablauf, Satz für den Nutzer.</summary>
public sealed class IonFehler(string code, string satz) : Exception(satz)
{
    public string Code { get; } = code;
    public string Satz { get; } = satz;
    /// <summary><c>code|Satz</c>, so liest <c>00-huelle.js</c> ihn.</summary>
    public string Meldung => $"{Code}|{Satz}";

    public static IonFehler NichtErlaubt(string satz) => new("nicht_erlaubt", satz);
    public static IonFehler NichtDa(string satz) => new("nicht_da", satz);
    public static IonFehler Fehler(string satz) => new("fehler", satz);
    public static IonFehler Abgebrochen => new("abgebrochen", "Abgebrochen.");

    /// <summary>Jeder andere Fehler wird zu einem Satz ohne Technik; die Einzelheit gehört ins Protokoll, nicht in den Mund.</summary>
    public static IonFehler Aus(Exception e) => e switch
    {
        IonFehler f => f,
        OperationCanceledException => Abgebrochen,
        UnauthorizedAccessException => NichtErlaubt("Darauf lässt Windows mich nicht zugreifen."),
        FileNotFoundException or DirectoryNotFoundException => NichtDa("Das finde ich nicht mehr."),
        IOException => Fehler("Darauf kann ich gerade nicht zugreifen. Vielleicht ist es noch in einem anderen Programm offen."),
        _ => Fehler("Das hat gerade nicht geklappt.")
    };
}

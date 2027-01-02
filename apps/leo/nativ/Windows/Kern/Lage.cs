namespace Leo;

/// <summary>Was auf diesem Rechner gerade läuft, soweit es zählt, bevor Leo von selbst etwas sagt. Unbekanntes ist <c>null</c> und nie ein Grund. Gegenstück: <c>Lage.swift</c>.</summary>
public sealed record Lage(bool? Vollbild = null, bool? Spiel = null, bool? Vorfuehrung = null, bool? Mikrofon = null, bool? Kamera = null)
{
    /// <summary>Der Rechner läuft auf Akku. Dann zeichnet die Seite sparsamer.</summary>
    public bool? Akku { get; init; }
    /// <summary>Der Stromsparmodus ist an.</summary>
    public bool? Sparsam { get; init; }
    /// <param name="zustand">Was Windows über Mitteilungen sagt: 2 Vollbild, 3 Spiel im Vollbild, 4 Vorführung. Alles andere heißt, es passt.</param>
    /// <param name="selbst">Vorn liegt Leo. Sein eigenes großes Fenster ist kein Grund zu schweigen.</param>
    public static Lage Aus(int? zustand, bool selbst, bool? mikrofon, bool? kamera) =>
        zustand is not { } z ? new(null, null, null, mikrofon, kamera) : new(!selbst && (z is 2 or 3), !selbst && z == 3, z == 4, mikrofon, kamera);

    public Wert Wert => Wert.O(("vollbild", W(Vollbild)), ("spiel", W(Spiel)), ("vorfuehrung", W(Vorfuehrung)), ("mikrofon", W(Mikrofon)), ("kamera", W(Kamera)), ("akku", W(Akku)), ("sparsam", W(Sparsam)));
    private static Wert W(bool? b) => b is { } j ? j : default(Wert);
}

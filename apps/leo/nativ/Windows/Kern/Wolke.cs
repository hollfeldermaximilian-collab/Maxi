using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Leo;

/// <summary>
/// Das gemeinsame Gedächtnis: Jedes Gerät legt seine Listen verschlüsselt in EINE eigene Datei in einem Ordner, den beide haben (iCloud Drive, OneDrive …), und liest die der anderen.
/// Weil jedes Gerät nur seine eigene Datei schreibt, kommen sich zwei nie ins Gehege. Was zählt, entscheidet <see cref="Ablage.Mische"/> je Eintrag.
/// Aufbau der Datei: {v:1, n, c}, alles Weitere liegt im Verschlüsselten. Dasselbe auf dem Mac in <c>Wolke.swift</c>.
/// </summary>
public sealed partial class Wolke(string ordner, string kennung, string geraet, Ablage ablage, Wolkenschloss schloss, Wolke.Merkzettel? zettel = null, Func<double>? jetzt = null)
{
    public readonly record struct Andere(string Name, double Stand);
    /// <summary>Neue Einträge von drüben; auf beiden Seiten geänderte; noch nicht geladene Dateien; Dateien, die dieses Kennwort nicht öffnet.</summary>
    public sealed record Lauf(int Neu, int Doppelt, int Wartet, int Fremd, bool Geschrieben, IReadOnlyList<Andere> Geraete);
    /// <summary>Was zwischen zwei Starts behalten wird: Abdruck und Zeit der zuletzt geschriebenen Datei.</summary>
    public sealed record Merkzettel(string Abdruck, double Zeit);

    public const string Ordnername = "L.E.O. Gedächtnis";
    public const int Hoechstens = 64 << 20;
    private readonly Lock sperre = new();
    private readonly Dictionary<string, (string Stempel, Andere? Wer)> gesehen = [];
    private readonly Func<double> uhr = jetzt ?? (() => Zeit.Ms());
    public string Ordner => ordner;
    public string Eigene { get; } = $"gedaechtnis-{kennung}.leo";
    public Merkzettel Zettel { get; private set; } = zettel ?? new("", 0);

    [GeneratedRegex(@"^gedaechtnis-[a-z0-9]{6,16}\.leo\z")] private static partial Regex Muster();
    public static bool IstDatei(string name) => Muster().IsMatch(name);
    /// <summary>Der gewählte Ordner selbst, wenn er schon der richtige ist, sonst einer darin.</summary>
    public static string Platz(string gewaehlt) => Path.GetFileName(Path.TrimEndingDirectorySeparator(gewaehlt)).Normalize() == Ordnername ? gewaehlt : Path.Combine(gewaehlt, Ordnername);
    /// <summary>Die Dateien der anderen Geräte.</summary>
    public static IReadOnlyList<string> Fremde(string ordner, string eigene) =>
        [.. new DirectoryInfo(ordner).EnumerateFiles("gedaechtnis-*.leo").Where(f => IstDatei(f.Name) && f.Name != eigene && f.LinkTarget is null).Select(f => f.FullName).Order(StringComparer.Ordinal)];

    /// <summary>Einmal hin und her. Läuft abseits vom Hauptfaden: Eine Datei, die noch nicht auf dem Gerät liegt, lädt der Cloud-Dienst beim Lesen nach.</summary>
    public Lauf Gleiche()
    {
        lock (sperre)
        {
            if (!Directory.Exists(ordner)) throw LeoFehler.NichtDa("Der Cloud-Ordner ist gerade nicht erreichbar.");
            var (neu, doppelt, wartet, fremd, geschrieben, andere) = (0, 0, 0, 0, false, new List<Andere>());
            foreach (var pfad in Fremde(ordner, Eigene))
            {
                var name = Path.GetFileName(pfad);
                string stempel;
                try { var f = new FileInfo(pfad); if (f.Length > Hoechstens) continue; stempel = $"{f.Length}|{f.LastWriteTimeUtc.Ticks}"; }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { wartet++; continue; }
                if (!gesehen.TryGetValue(name, out var g) || g.Stempel != stempel)
                {
                    byte[] d;
                    try { d = File.ReadAllBytes(pfad); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { wartet++; continue; }
                    Andere? wer = null;
                    if (schloss.Auf(d, name) is { } klar && Wert.Versuche(klar) is { } w && w["v"].Zahl == 1)
                    {
                        var (n, z) = ablage.Mische(w["listen"], Zettel.Zeit);
                        (neu, doppelt) = (neu + n, doppelt + z);
                        wer = new(w["geraet"].Text ?? "Gerät", Math.Min(w["stand"].Zahl ?? 0, uhr()));
                    }
                    gesehen[name] = g = (stempel, wer);
                }
                if (g.Wer is { } da) andere.Add(da); else fremd++;
            }
            var (zeit, listen, ziel) = (uhr(), ablage.Gesamt(), Path.Combine(ordner, Eigene));
            var ab = Abdruck(listen.Daten(true));
            if (ab != Zettel.Abdruck || !File.Exists(ziel))
            {
                var klar = Wert.O(("v", 1), ("geraet", geraet), ("stand", zeit), ("listen", listen)).Daten(true);
                try { Dateien.Schreibe(ziel, schloss.Zu(klar, Eigene)); }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { throw LeoFehler.NichtErlaubt("In den Cloud-Ordner darf ich gerade nicht schreiben."); }
                Zettel = new(ab, zeit);
                geschrieben = true;
            }
            return new(neu, doppelt, wartet, fremd, geschrieben, andere);
        }
    }

    /// <summary>Nur zum Vergleichen, ob sich etwas geändert hat, nicht zum Schutz (FNV-1a).</summary>
    public static string Abdruck(ReadOnlySpan<byte> d)
    {
        var h = 0xcbf29ce484222325UL;
        foreach (var b in d) h = unchecked((h ^ b) * 0x100000001b3UL);
        return $"{d.Length}-{h:x}";
    }

    /// <summary>Ohne Zeichen, die man verwechselt. Vier Gruppen zu vier: rund 79 Bit.</summary>
    public const string Zeichen = "23456789abcdefghjkmnpqrstuvwxyz";
    public static string Kennwort() => string.Join('-', Enumerable.Range(0, 4).Select(_ => RandomNumberGenerator.GetString(Zeichen, 4)));
}

/// <summary>
/// Schließt und öffnet die Dateien des gemeinsamen Gedächtnisses: AES-256-GCM, der Schlüssel kommt aus dem Kennwort (PBKDF2-SHA256, 600 000 Runden) und einem festen Salz.
/// Das Salz darf fest sein, weil das Kennwort zufällig erzeugt wird und nur hierfür gilt; so leitet jedes Gerät nur einmal ab. Der Dateiname ist mitgeschützt: Vertauschte Dateien gehen nicht auf.
/// </summary>
public sealed class Wolkenschloss
{
    private const int Runden = 600_000;
    private readonly byte[] schluessel;
    public Wolkenschloss(string kennwort)
    {
        var w = Encoding.UTF8.GetBytes(string.Concat(kennwort.ToLowerInvariant().Where(char.IsAsciiLetterOrDigit)));
        if (w.Length < 16) throw new LeoFehler("kennwort", "Das Kennwort hat vier Gruppen zu vier Zeichen.");
        schluessel = Rfc2898DeriveBytes.Pbkdf2(w, "L.E.O. Gedaechtnis 1"u8, Runden, HashAlgorithmName.SHA256, 32);
    }
    private static byte[] Dazu(string name) => Encoding.UTF8.GetBytes("leo-wolke-1|" + name);

    public byte[] Zu(byte[] klar, string name) => Zu(klar, name, RandomNumberGenerator.GetBytes(12));
    internal byte[] Zu(byte[] klar, string name, byte[] n)
    {
        var c = new byte[klar.Length + 16];
        using var g = new AesGcm(schluessel, 16);
        g.Encrypt(n, klar, c.AsSpan(0, klar.Length), c.AsSpan(klar.Length), Dazu(name));
        return Wert.O(("v", 1), ("n", Convert.ToBase64String(n)), ("c", Convert.ToBase64String(c))).Daten(true);
    }
    /// <summary>Der Inhalt, oder nichts bei falschem Kennwort und bei jeder Veränderung.</summary>
    public byte[]? Auf(byte[] datei, string name)
    {
        try
        {
            if (Wert.Versuche(datei) is not { } k || k["v"].Zahl != 1) return null;
            byte[] n = Convert.FromBase64String(k["n"].Text ?? ""), c = Convert.FromBase64String(k["c"].Text ?? "");
            if (n.Length != 12 || c.Length < 16) return null;
            var klar = new byte[c.Length - 16];
            using var g = new AesGcm(schluessel, 16);
            g.Decrypt(n, c.AsSpan(0, klar.Length), c.AsSpan(klar.Length), klar, Dazu(name));
            return klar;
        }
        catch (Exception e) when (e is FormatException or CryptographicException) { return null; }
    }
}

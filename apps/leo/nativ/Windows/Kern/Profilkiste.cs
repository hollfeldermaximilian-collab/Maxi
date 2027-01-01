using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Leo;

/// <summary>Das persönliche Profil. Öffentlich liegt es nur verschlüsselt (<c>apps/leo/profil/profil.leo</c>); das Kennwort vom Herunterladen öffnet es hier auf dem Gerät und wird danach vergessen. Aufbau in <c>profil/kiste.py</c>, auf dem Mac <c>Profilkiste.swift</c>.</summary>
public sealed partial class Profilkiste(HttpMessageHandler? transport = null)
{
    private readonly HttpClient netz = new(transport ?? Netz.Neu()) { Timeout = TimeSpan.FromSeconds(15), MaxResponseContentBufferSize = 400_000 };
    [GeneratedRegex(@"^[A-Za-z0-9][\w.-]{0,60}/[A-Za-z0-9][\w.-]{0,100}\z")] private static partial Regex Ablage();
    [GeneratedRegex(@"^[A-Za-z0-9][\w.-]{0,80}(?:/[A-Za-z0-9][\w.-]{0,80}){0,4}\z")] private static partial Regex Zweig();

    /// <summary>Gelesen wird nur diese eine Datei in der Ablage, aus der die App gebaut ist.</summary>
    public static Uri? Adresse(string? ablage, string? zweig) =>
        ablage is not null && zweig is not null && Ablage().IsMatch(ablage) && Zweig().IsMatch(zweig) && !(ablage + zweig).Contains("..", StringComparison.Ordinal)
            ? new Uri($"https://raw.githubusercontent.com/{ablage}/{zweig}/apps/leo/profil/profil.leo") : null;

    /// <summary>Groß und klein, Striche und Leerzeichen sind beim Tippen egal.</summary>
    private static byte[] Sauber(string wort) => Encoding.UTF8.GetBytes(string.Concat(wort.ToLowerInvariant().Where(char.IsAsciiLetterOrDigit)));

    /// <summary>Der Inhalt, oder nichts, wenn das Kennwort nicht passt.</summary>
    public static Wert? Oeffne(Wert kiste, string wort)
    {
        try
        {
            var w = Sauber(wort);
            if (w.Length < 8 || kiste["v"].Ganz != 1 || kiste["runden"].Ganz is not (>= 100_000 and <= 5_000_000) || kiste["wege"].Elemente.Count > 400) return null;
            var kek = Rfc2898DeriveBytes.Pbkdf2(w, Roh(kiste["salz"]), kiste["runden"].Ganz!.Value, HashAlgorithmName.SHA256, 32);
            foreach (var weg in kiste["wege"].Elemente)
                if (Auf(kek, weg, "weg") is { } schluessel) return Auf(schluessel, kiste["inhalt"], "inhalt") is { } klar ? Wert.Versuche(klar) : null;
        }
        catch (Exception e) when (e is FormatException or CryptographicException or ArgumentException) { }
        return null;
    }
    private static byte[] Roh(Wert w) => Convert.FromBase64String(w.Text ?? "");
    private static byte[]? Auf(byte[] schluessel, Wert w, string art)
    {
        byte[] c = Roh(w["c"]), n = Roh(w["n"]);
        if (c.Length < 16 || n.Length != 12) return null;
        var klar = new byte[c.Length - 16];
        using var g = new AesGcm(schluessel, 16);
        try { g.Decrypt(n, c.AsSpan(0, klar.Length), c.AsSpan(klar.Length), klar, Encoding.UTF8.GetBytes($"leo-profil-1|{art}")); return klar; }
        catch (AuthenticationTagMismatchException) { return null; }
    }

    public async Task<Wert> Lies(Wert a)
    {
        var wort = a.Pflicht("wort", "das Kennwort");
        var u = Adresse(a["ablage"].Wort, a["zweig"].Wort) ?? throw LeoFehler.NichtDa("Zu dieser Fassung gehört kein Profil.");
        string text;
        try
        {
            using var r = await netz.GetAsync(u);
            if (!r.IsSuccessStatusCode) throw LeoFehler.NichtDa("Das Profil liegt gerade nicht bereit.");
            text = await r.Content.ReadAsStringAsync();
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { throw new LeoFehler("netz", "Dafür brauche ich kurz das Internet."); }
        return Wert.Versuche(text) is { } kiste && await Task.Run(() => Oeffne(kiste, wort)) is { } p ? Wert.O(("profil", p)) : throw new LeoFehler("kennwort", "Das Kennwort passt nicht.");
    }
}

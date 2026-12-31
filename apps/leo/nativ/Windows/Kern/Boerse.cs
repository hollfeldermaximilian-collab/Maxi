using System.Text.RegularExpressions;

namespace Leo;

/// <summary>Börsendaten von Yahoo Finance: nur lesen, ohne Anmeldung und ohne Schlüssel. Die Seite nennt den Pfad, hinaus geht er nur, wenn er auf der Liste steht. Abstände und Pausen hält die Seite (js/48-boerse-netz.js). Regeln wie in <c>Boerse.swift</c>.</summary>
public sealed partial class Boerse(HttpMessageHandler? transport = null)
{
    private const string Quelle = "https://query1.finance.yahoo.com";
    private static readonly string[] Erlaubt = ["/v7/finance/spark?", "/v8/finance/chart/", "/v1/finance/search?", "/ws/fundamentals-timeseries/v1/finance/timeseries/"];
    private readonly HttpClient netz = new(transport ?? Netz.Neu()) { Timeout = TimeSpan.FromSeconds(12), MaxResponseContentBufferSize = 4_000_000 };

    /// <summary>Die Adresse zu einem Pfad, oder nichts, wenn er nicht erlaubt ist.</summary>
    public static Uri? Adresse(string? pfad) =>
        pfad is { Length: > 0 and < 4000 } && Zeichen().IsMatch(pfad) && !pfad.Contains("..", StringComparison.Ordinal) && !pfad.Contains("%2e%2e", StringComparison.OrdinalIgnoreCase) && Erlaubt.Any(e => pfad.StartsWith(e, StringComparison.Ordinal))
        && Uri.TryCreate(Quelle + pfad, UriKind.Absolute, out var u) && u.Host == "query1.finance.yahoo.com" && u.Scheme == "https" && u.IsDefaultPort ? u : null;
    [GeneratedRegex(@"^/[A-Za-z0-9_./?&=,%^~+\-]+\z")] private static partial Regex Zeichen();

    /// <summary>Gibt Stand und Text so weiter, wie sie kommen; auch „zu viele Anfragen“, damit die Seite wartet.</summary>
    public async Task<Wert> Lies(string? pfad)
    {
        using var f = new HttpRequestMessage(HttpMethod.Get, Adresse(pfad) ?? throw LeoFehler.NichtErlaubt("Diese Börsenabfrage ist nicht vorgesehen."));
        f.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (compatible; LEO/1.0)");
        f.Headers.TryAddWithoutValidation("Accept", "application/json");
        try
        {
            using var a = await netz.SendAsync(f);
            var warte = a.Headers.RetryAfter is { } r ? r.Delta?.TotalSeconds ?? (r.Date - DateTimeOffset.UtcNow)?.TotalSeconds : null;
            return Wert.O(("status", (int)a.StatusCode), ("text", a.IsSuccessStatusCode ? await a.Content.ReadAsStringAsync() : ""), ("warte", warte is > 0 ? Math.Ceiling(warte.Value) : default(Wert)));
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { throw LeoFehler.NichtDa("Yahoo Finance antwortet gerade nicht."); }
    }
}

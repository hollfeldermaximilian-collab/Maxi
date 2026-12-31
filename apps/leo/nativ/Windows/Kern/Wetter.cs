using System.Globalization;
using System.Net;
using System.Text.RegularExpressions;

namespace Leo;

/// <summary>Wetter von Open-Meteo: kostenlos und ohne Schlüssel. Der Standort geht auf rund einen Kilometer gerundet hinaus. Regeln wie in <c>Wetter.swift</c>.</summary>
public sealed partial class Wetter(HttpMessageHandler? transport = null)
{
    private readonly HttpClient netz = new(transport ?? Netz.Neu()) { Timeout = TimeSpan.FromSeconds(12), MaxResponseContentBufferSize = 400_000 };
    /// <param name="Region">Nur bei mehreren Orten gleichen Namens.</param>
    public sealed record Ort(string Name, double Breite, double Laenge, string? Region = null);

    private async Task<Wert> Hole(string adresse, params (string, string)[] felder)
    {
        var u = "https://" + adresse + "?" + string.Join('&', felder.Select(f => f.Item1 + "=" + Uri.EscapeDataString(f.Item2)));
        try
        {
            using var a = await netz.GetAsync(u);
            if (a.StatusCode == HttpStatusCode.OK && Wert.Versuche(await a.Content.ReadAsStringAsync()) is { } j) return j;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { }
        throw LeoFehler.NichtDa("Der Wetterdienst antwortet gerade nicht.");
    }

    /// <summary>Jeder Ort der Welt, auch mit Zusatz: „Kaltenbach im Zillertal“, „Paris in Texas“, „Frankfurt am Main“.</summary>
    public async Task<Ort> Suche(string name)
    {
        var liste = await Finde(name);
        var zusatz = "";
        if (liste.Count == 0 && Zusatz().Match(name) is { Success: true } m) { liste = await Finde(name[..m.Index]); zusatz = name[(m.Index + m.Length)..]; }
        var (o, region) = Waehle(liste, zusatz);
        return o["latitude"].Zahl is { } b && o["longitude"].Zahl is { } l ? new(o["name"].Wort ?? name, b, l, region) : throw LeoFehler.NichtDa($"Den Ort {name} kenne ich nicht.");
    }
    [GeneratedRegex(" (?:in|im|am|an|auf|bei|ob|unter) (?:(?:der|den|dem) )?", RegexOptions.IgnoreCase)] private static partial Regex Zusatz();
    private async Task<IReadOnlyList<Wert>> Finde(string name) => (await Hole("geocoding-api.open-meteo.com/v1/search", ("name", name), ("count", "10"), ("language", "de"), ("format", "json")))["results"].Elemente;

    /// <summary>Gleichnamige Orte: Der Zusatz entscheidet, dann die Großstadt, dann der Ort im deutschsprachigen Raum, und der nennt seine Gegend.</summary>
    private static (Wert, string?) Waehle(IReadOnlyList<Wert> l, string zusatz)
    {
        if (l.Count == 0) return default;
        var z = zusatz.Split(' ', StringSplitOptions.RemoveEmptyEntries).LastOrDefault()?.ToLowerInvariant() ?? "";
        if (z.Length > 0) foreach (var o in l) if (new[] { "country", "admin1", "admin2", "admin3", "admin4" }.Any(f => o[f].Text?.ToLowerInvariant().Contains(z) == true)) return (o, null);
        var erster = l[0];
        List<Wert> gleich = [.. l.Where(o => string.Equals(o["name"].Text, erster["name"].Text, StringComparison.OrdinalIgnoreCase))];
        if (erster["population"].Zahl > 100_000 || gleich.Count < 2) return (erster, null);
        static bool nah(Wert o) => o["country_code"].Text is "DE" or "AT" or "CH";
        var i = gleich.FindIndex(nah);
        var w = i < 0 ? erster : gleich[i];
        return (w, w[nah(w) ? "admin1" : "country"].Wort);
    }

    private static string Grob(double x) => x.ToString("0.00", CultureInfo.InvariantCulture);
    public async Task<Wert> Bericht(Ort o) => Wertung(await Hole("api.open-meteo.com/v1/forecast", ("latitude", Grob(o.Breite)), ("longitude", Grob(o.Laenge)),
        ("current", "temperature_2m,apparent_temperature,weather_code,wind_speed_10m"), ("daily", "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max"), ("hourly", "temperature_2m,precipitation_probability"), ("forecast_hours", "24"), ("timezone", "auto"), ("forecast_days", "7")), o);

    /// <summary>Was der Dienst nicht nennt, fehlt. Breite und Länge nur auf rund einen Kilometer genau, wie sie auch hinausgehen.</summary>
    internal static Wert Wertung(Wert j, Ort o)
    {
        static Wert rund(Wert w) => w.Zahl is { } z ? Math.Round(z, MidpointRounding.AwayFromZero) : default(Wert);
        static Wert grob(double x) => Math.Round(x * 100) / 100;
        Wert a = j["current"], d = j["daily"], h = j["hourly"];
        var tage = d["time"].Elemente.Select((t, i) => Wert.O(("tag", t), ("min", rund(d["temperature_2m_min"][i])), ("max", rund(d["temperature_2m_max"][i])), ("lage", Lage(d["weather_code"][i].Ganz)), ("regen", rund(d["precipitation_probability_max"][i]))));
        var stunden = h["time"].Elemente.Select((t, i) => Wert.O(("zeit", t.Text is { Length: >= 16 } z ? z[11..16] : t), ("grad", rund(h["temperature_2m"][i])), ("regen", rund(h["precipitation_probability"][i])))).ToList();
        var s = j["utc_offset_seconds"].Ganz ?? 0;
        return Wert.O(("ort", o.Name), ("region", o.Region is { } r ? r : default(Wert)), ("breite", grob(o.Breite)), ("laenge", grob(o.Laenge)),
            ("stand", a["time"].Text is { } t ? $"{t}:00{(s < 0 ? '-' : '+')}{Math.Abs(s) / 3600:00}:{Math.Abs(s) % 3600 / 60:00}" : default(Wert)),
            ("jetzt", Wert.O(("grad", rund(a["temperature_2m"])), ("gefuehlt", rund(a["apparent_temperature"])), ("lage", Lage(a["weather_code"].Ganz)), ("wind", rund(a["wind_speed_10m"])))), ("tage", Wert.Liste(tage)), ("stunden", stunden.Count > 0 ? Wert.Liste(stunden) : default));
    }

    private static Wert Lage(int? code) => code switch
    {
        0 => "klar", 1 => "überwiegend klar", 2 => "teils bewölkt", 3 => "bedeckt", 45 or 48 => "Nebel", 51 or 53 or 55 => "Nieselregen", 56 or 57 or 66 or 67 => "gefrierender Regen, Glättegefahr",
        61 => "leichter Regen", 63 => "Regen", 65 => "starker Regen", 71 => "leichter Schneefall", 73 => "Schneefall", 75 => "starker Schneefall", 77 => "Schneegriesel", 80 or 81 => "Regenschauer", 82 => "heftige Regenschauer",
        85 or 86 => "Schneeschauer", 95 => "Gewitter", 96 or 99 => "Gewitter mit Hagel", _ => default(Wert)
    };
}

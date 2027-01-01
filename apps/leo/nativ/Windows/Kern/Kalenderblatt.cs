using System.Collections.Concurrent;
using System.Globalization;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using Ical.Net;
using Ical.Net.CalendarComponents;
using Ical.Net.DataTypes;
using Calendar = Ical.Net.Calendar;

namespace Leo;

/// <summary>
/// Liest einen Kalender über seine private Adresse, wie Google, Outlook und Apple sie anbieten (iCalendar). Nur lesen: In den Kalender schreiben lässt sich auf diesem Weg nicht.
/// Die Adresse ist selbst der Schlüssel zum Kalender. Sie steht nie in einer Meldung, nie im Protokoll und nie in der Seite.
/// </summary>
public sealed partial class Kalenderblatt(HttpMessageHandler? transport = null)
{
    public const int Hoechstens = 400, Kalender = 8;
    private const int bytes = 16_000_000;
    private readonly HttpClient netz = new(transport ?? Netz.Neu()) { Timeout = TimeSpan.FromSeconds(20) };
    private readonly ConcurrentDictionary<string, (DateTimeOffset Zeit, string? Marke, Calendar Blatt)> gelesen = [];

    /// <summary>Macht aus dem Eingefügten eine Adresse. Nur https, ohne Anmeldedaten darin.</summary>
    public static Uri Adresse(string? text)
    {
        var t = (text ?? "").Trim().Trim('<', '>', '"');
        if (t.StartsWith("webcal://", StringComparison.OrdinalIgnoreCase)) t = "https://" + t[9..];
        if (t.Length > 2000 || !Uri.TryCreate(t, UriKind.Absolute, out var u) || u.Scheme != "https" || u.UserInfo.Length > 0 || !u.Host.Contains('.')) throw LeoFehler.Fehler("Das ist keine Kalenderadresse. Sie beginnt mit https:// oder webcal:// und endet meist auf .ics.");
        // Die gewöhnliche Ansicht des Kalenders im Browser ist keine Datei, die man lesen kann.
        if (u.Host == "calendar.google.com" && !u.AbsolutePath.EndsWith(".ics", StringComparison.OrdinalIgnoreCase)) throw LeoFehler.Fehler("Das ist die Seite des Kalenders, nicht seine Adresse. Nehmen Sie in den Einstellungen des Kalenders die „Privatadresse im iCal-Format“, sie endet auf .ics.");
        return u;
    }

    /// <summary>Holt den Kalender. Höchstens alle fünf Minuten, außer es muss frisch sein.</summary>
    public async Task<Calendar> Hole(Uri adresse, bool frisch = false)
    {
        var alt = gelesen.TryGetValue(adresse.AbsoluteUri, out var g) ? g : default;
        if (alt.Blatt is not null && !frisch && DateTimeOffset.UtcNow - alt.Zeit < TimeSpan.FromMinutes(5)) return alt.Blatt;
        try
        {
            for (var (u, i) = (adresse, 0); ; i++)
            {
                using var f = new HttpRequestMessage(HttpMethod.Get, u);
                f.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (compatible; LEO/1.0)");
                f.Headers.TryAddWithoutValidation("Accept", "text/calendar, text/plain;q=0.8");
                if (alt.Marke is not null) f.Headers.TryAddWithoutValidation("If-None-Match", alt.Marke);
                using var a = await netz.SendAsync(f, HttpCompletionOption.ResponseHeadersRead).ConfigureAwait(false);
                if (a.StatusCode == HttpStatusCode.NotModified && alt.Blatt is not null) { gelesen[adresse.AbsoluteUri] = alt with { Zeit = DateTimeOffset.UtcNow }; return alt.Blatt; }
                if ((int)a.StatusCode is >= 300 and < 400 && a.Headers.Location is { } weiter && i < 4)
                {
                    u = weiter.IsAbsoluteUri ? weiter : new(u, weiter);
                    if (u.Scheme != "https") throw LeoFehler.NichtErlaubt("Der Kalender leitet auf eine unverschlüsselte Adresse um. Die öffne ich nicht.");
                    continue;
                }
                if (a.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Forbidden or HttpStatusCode.Unauthorized or HttpStatusCode.Gone) throw LeoFehler.NichtErlaubt("Der Kalender lehnt diese Adresse ab. Vielleicht wurde sie zurückgesetzt, dann brauche ich die neue.");
                if (!a.IsSuccessStatusCode) throw LeoFehler.NichtDa("Der Kalender antwortet gerade nicht richtig.");
                var blatt = Lies(await Inhalt(a).ConfigureAwait(false));
                gelesen[adresse.AbsoluteUri] = (DateTimeOffset.UtcNow, a.Headers.ETag?.ToString(), blatt);
                return blatt;
            }
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException) { throw LeoFehler.NichtDa("Der Kalender ist gerade nicht zu erreichen."); }
    }
    public void Vergiss() => gelesen.Clear();

    private static async Task<string> Inhalt(HttpResponseMessage a)
    {
        using var s = await a.Content.ReadAsStreamAsync().ConfigureAwait(false);
        using var m = new MemoryStream();
        var b = new byte[65536];
        for (int n; (n = await s.ReadAsync(b).ConfigureAwait(false)) > 0; m.Write(b, 0, n)) if (m.Length + n > bytes) throw LeoFehler.Fehler("Dieser Kalender ist zu groß, um ihn zu lesen.");
        return Encoding.UTF8.GetString(m.GetBuffer(), 0, (int)m.Length);
    }

    public static Calendar Lies(string text)
    {
        if (!text.TrimStart('\uFEFF', ' ', '\r', '\n').StartsWith("BEGIN:VCALENDAR", StringComparison.OrdinalIgnoreCase)) throw LeoFehler.Fehler("Unter dieser Adresse liegt kein Kalender.");
        text = Falte().Replace(text, "");
        // Zonen mit selbst erdachtem Namen kennt niemand. Solche Zeiten gelten hier als Ortszeit, sonst fiele der Termin weg.
        Dictionary<string, bool> bekannt = [];
        text = Zone().Replace(text, m => (bekannt.TryGetValue(m.Groups[1].Value, out var b) ? b : bekannt[m.Groups[1].Value] = Bekannt(m.Groups[1].Value.Trim('"'))) ? m.Value : "");
        if (Lade(text) is { } alles) return alles;
        // Ein kaputter Eintrag soll nicht den ganzen Kalender kosten: Was einzeln zu lesen ist, bleibt.
        const string kopf = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n", fuss = "END:VCALENDAR\r\n";
        var teile = Ereignis().Matches(text).Select(m => m.Value + "\r\n").ToList();
        var gut = teile.FindAll(e => Lade(kopf + e + fuss) is not null);
        if (gut.Count == 0) throw LeoFehler.Fehler("Diesen Kalender kann ich nicht lesen.");
        Protokoll.Notiz($"Kalender: {teile.Count - gut.Count} von {teile.Count} Einträgen waren nicht zu lesen");
        var name = Namenszeile().Match(text).Value.Trim();
        return Lade(kopf + (name.Length > 0 ? name + "\r\n" : "") + string.Concat(gut) + fuss) ?? throw LeoFehler.Fehler("Diesen Kalender kann ich nicht lesen.");
    }
    private static Calendar? Lade(string text) { try { return Calendar.Load(text); } catch (Exception e) when (e is not OutOfMemoryException) { return null; } }
    [GeneratedRegex(@"^BEGIN:VEVENT\r?$.*?^END:VEVENT\r?$", RegexOptions.Multiline | RegexOptions.Singleline | RegexOptions.IgnoreCase)] private static partial Regex Ereignis();
    [GeneratedRegex(@"^X-WR-CALNAME[:;].*$", RegexOptions.Multiline | RegexOptions.IgnoreCase)] private static partial Regex Namenszeile();
    [GeneratedRegex(@"\r?\n[ \t]")] private static partial Regex Falte();
    [GeneratedRegex(@"(?<=^(?:DTSTART|DTEND|RECURRENCE-ID|EXDATE|RDATE)[^:\r\n]*);TZID=(""[^""\r\n]*""|[^:;\r\n]*)", RegexOptions.Multiline | RegexOptions.IgnoreCase)] private static partial Regex Zone();
    private static bool Bekannt(string zone) { try { _ = new CalDateTime(new DateTime(2027, 1, 4, 9, 0, 0), zone).AsUtc; return true; } catch (Exception e) when (e is not OutOfMemoryException) { return false; } }
    public static string Name(Calendar k) => k.Properties.Get<string>("X-WR-CALNAME") is { Length: > 0 } n ? n.Trim() : "Kalender";

    /// <summary>Alles, was in den Zeitraum hineinreicht, Serien einzeln aufgelöst, früheste zuerst.</summary>
    /// <param name="hier">Zeitzone dieses PCs. Zeiten ohne Zone gelten dort.</param>
    public static IEnumerable<Wert> Termine(Calendar k, DateTimeOffset von, DateTimeOffset bis, TimeZoneInfo? hier = null, string? name = null)
    {
        hier ??= TimeZoneInfo.Local;
        name ??= Name(k);
        DateTimeOffset zeit(CalDateTime t)
        {
            if (t.HasTime && !t.IsFloating) return new DateTimeOffset(t.AsUtc, TimeSpan.Zero);
            var o = DateTime.SpecifyKind(t.Value, DateTimeKind.Unspecified);
            while (hier.IsInvalidTime(o)) o = o.AddMinutes(30);
            return new DateTimeOffset(o, hier.GetUtcOffset(o)).ToUniversalTime();
        }
        List<(DateTimeOffset Ab, Wert W)> aus = [];
        var offen = 0;
        // Eine einzeln verschobene oder abgesagte Folge steht als eigener Eintrag da. Ihr alter Platz bleibt leer.
        var verlegt = k.Events.Where(x => x.RecurrenceIdentifier is not null).Select(x => (x.Uid, zeit(x.RecurrenceIdentifier!.StartTime))).ToHashSet();
        // Mehrtägiges kann lange vorher begonnen haben. Wiederholungen ohne Ende hören am Ende des Zeitraums auf.
        var ab = new CalDateTime(von.UtcDateTime.AddDays(-45), "UTC");
        foreach (var e in k.Events)
        {
            if (string.Equals(e.Status, "CANCELLED", StringComparison.OrdinalIgnoreCase) || e.Start is null) continue;
            var serie = e.RecurrenceRule is not null || e.RecurrenceDates.GetAllDates().Any() || e.RecurrenceIdentifier is not null;
            IEnumerable<Occurrence> l;
            try { l = Einzeln(e, serie, ab, bis, zeit); } catch (Exception x) when (x is not OutOfMemoryException) { offen++; continue; }
            foreach (var o in l)
            {
                var (a, b) = (zeit(o.Period.StartTime), zeit(o.Period.EffectiveEndTime ?? o.Period.StartTime));
                if (a >= bis || b <= von && !(a == b && a >= von)) continue;
                if (e.RecurrenceIdentifier is null && serie && verlegt.Contains((e.Uid, a))) continue;
                var ganz = !e.Start.HasTime;
                string text(DateTimeOffset t, CalDateTime c) => ganz ? c.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : t.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
                var titel = e.Summary is { Length: > 0 } s ? s.Trim() : "Belegt";
                aus.Add((a, Wert.O(("id", $"{e.Uid}@{a.ToUnixTimeSeconds()}"), ("titel", titel), ("beginn", text(a, o.Period.StartTime)), ("ende", text(b, o.Period.EffectiveEndTime ?? o.Period.StartTime)), ("ganztaegig", ganz), ("serie", serie), ("ort", e.Location ?? ""), ("kalender", name), ("link", Treffpunkt.Link(e.Properties.Get<string>("X-GOOGLE-CONFERENCE"), e.Url?.ToString(), e.Location, e.Description)!), ("notiz", Kurz(e.Description)))));
            }
        }
        if (offen > 0) Protokoll.Notiz($"Kalender: {offen} Einträge waren nicht zu lesen");
        return aus.OrderBy(x => x.Ab).Take(Hoechstens).Select(x => x.W);
    }
    private static string Kurz(string? t) => t is null ? "" : t.Length > 500 ? t[..500] : t;
    private static List<Occurrence> Einzeln(CalendarEvent e, bool serie, CalDateTime ab, DateTimeOffset bis, Func<CalDateTime, DateTimeOffset> zeit) =>
        [.. (serie && e.RecurrenceIdentifier is null ? e.GetOccurrences(ab) : e.GetOccurrences()).TakeWhile(o => zeit(o.Period.StartTime) < bis).Take(6000)];
}

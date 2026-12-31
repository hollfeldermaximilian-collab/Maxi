using System.Net;

namespace Leo.Proben;

/// <summary>Kalenderadressen lesen. Alle Termine und Adressen sind erfunden.</summary>
public class KalenderProben
{
    private static readonly TimeZoneInfo berlin = TimeZoneInfo.FindSystemTimeZoneById("Europe/Berlin");
    private static string Blatt(params string[] ereignisse) => string.Join("\r\n", ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Probe//DE", "X-WR-CALNAME:Privat", "X-WR-TIMEZONE:Europe/Berlin", .. ereignisse.Select((e, i) => "BEGIN:VEVENT\r\n" + (e.Contains("UID:") ? "" : $"UID:u{i}@probe\r\n") + "DTSTAMP:20261201T080000Z\r\n" + e.Replace("|", "\r\n") + "\r\nEND:VEVENT"), "END:VCALENDAR", ""]);
    private static string[] Liste(string blatt, string von, string bis) => [.. Kalenderblatt.Termine(Kalenderblatt.Lies(blatt), DateTimeOffset.Parse(von), DateTimeOffset.Parse(bis), berlin).Select(t => $"{t["titel"].Text} {t["beginn"].Text}/{t["ende"].Text}{(t["serie"].Ja == true ? " serie" : "")}{(t["ganztaegig"].Ja == true ? " ganz" : "")}")];

    [Fact] public void Einzelne()
    {
        var b = Blatt("SUMMARY:Zahnarzt|DTSTART:20270104T083000Z|DTEND:20270104T093000Z|LOCATION:Beispielweg 3\\, Köln", "SUMMARY:Messe|DTSTART;VALUE=DATE:20270105|DTEND;VALUE=DATE:20270108", "SUMMARY:Abgesagt|STATUS:CANCELLED|DTSTART:20270104T100000Z", "DTSTART;TZID=Europe/Berlin:20270104T180000|DURATION:PT45M", "SUMMARY:Ohne Zone|DTSTART:20270104T200000|DTEND:20270104T210000");
        Assert.Equal(["Zahnarzt 2027-01-04T08:30:00Z/2027-01-04T09:30:00Z", "Belegt 2027-01-04T17:00:00Z/2027-01-04T17:45:00Z", "Ohne Zone 2027-01-04T19:00:00Z/2027-01-04T20:00:00Z", "Messe 2027-01-05/2027-01-08 ganz"], Liste(b, "2027-01-04T00:00Z", "2027-01-08T00:00Z"));
        // Am letzten Tag der Messe steht sie noch da, am Tag danach nicht mehr.
        Assert.Single(Liste(b, "2027-01-06T23:00Z", "2027-01-07T23:00Z")); Assert.Empty(Liste(b, "2027-01-07T23:00Z", "2027-01-08T23:00Z"));
        var t = Kalenderblatt.Termine(Kalenderblatt.Lies(b), DateTimeOffset.Parse("2027-01-04T00:00Z"), DateTimeOffset.Parse("2027-01-05T00:00Z"), berlin).First();
        Assert.Equal(("Beispielweg 3, Köln", "Privat", "u0@probe@1799051400"), (t["ort"].Text, t["kalender"].Text, t["id"].Text));
    }

    [Fact] public void Serien()
    {
        // Über die Zeitumstellung am 28. März 2027 bleibt es bei 18 Uhr hier.
        var training = "UID:training@probe|SUMMARY:Training|DTSTART;TZID=Europe/Berlin:20260106T180000|DTEND;TZID=Europe/Berlin:20260106T193000|RRULE:FREQ=WEEKLY;BYDAY=TU|EXDATE;TZID=Europe/Berlin:20270323T180000";
        var verlegt = "UID:training@probe|SUMMARY:Training verlegt|RECURRENCE-ID;TZID=Europe/Berlin:20270330T180000|DTSTART;TZID=Europe/Berlin:20270331T190000|DTEND;TZID=Europe/Berlin:20270331T200000";
        Assert.Equal(["Training 2027-03-16T17:00:00Z/2027-03-16T18:30:00Z serie", "Training verlegt 2027-03-31T17:00:00Z/2027-03-31T18:00:00Z serie", "Training 2027-04-06T16:00:00Z/2027-04-06T17:30:00Z serie"], Liste(Blatt(training, verlegt), "2027-03-15T00:00Z", "2027-04-07T00:00Z"));
        Assert.Equal(["Treffen 2027-01-29T18:00:00Z/2027-01-29T19:00:00Z serie", "Treffen 2027-02-26T18:00:00Z/2027-02-26T19:00:00Z serie"], Liste(Blatt("SUMMARY:Treffen|DTSTART;TZID=Europe/Berlin:20260130T190000|DTEND;TZID=Europe/Berlin:20260130T200000|RRULE:FREQ=MONTHLY;BYDAY=-1FR"), "2027-01-01T00:00Z", "2027-03-01T00:00Z"));
        Assert.Equal(["Geburtstag 2027-02-03/2027-02-04 serie ganz"], Liste(Blatt("SUMMARY:Geburtstag|DTSTART;VALUE=DATE:19900203|DTEND;VALUE=DATE:19900204|RRULE:FREQ=YEARLY"), "2027-01-01T00:00Z", "2027-12-31T00:00Z"));
        Assert.Empty(Liste(Blatt("SUMMARY:Vorbei|DTSTART:20260101T100000Z|DTEND:20260101T110000Z|RRULE:FREQ=DAILY;COUNT=5"), "2027-01-01T00:00Z", "2027-02-01T00:00Z"));
        Assert.Equal(31, Liste(Blatt("SUMMARY:Tablette|DTSTART:20200101T070000Z|DTEND:20200101T070500Z|RRULE:FREQ=DAILY"), "2027-01-01T00:00Z", "2027-02-01T00:00Z").Length);
    }

    [Fact] public void OutlookNenntSeineZonenAnders() => Assert.Equal(["Besprechung 2027-07-05T07:00:00Z/2027-07-05T08:00:00Z"], Liste(Blatt("SUMMARY:Besprechung|DTSTART;TZID=\"W. Europe Standard Time\":20270705T090000|DTEND;TZID=\"W. Europe Standard Time\":20270705T100000"), "2027-07-05T00:00Z", "2027-07-06T00:00Z"));

    [Fact] public void FremdeZonenUndUnmoeglicheRegeln()
    {
        // Eine selbst benannte Zone kennt niemand. Der Termin bleibt trotzdem stehen, zur Uhrzeit von hier.
        var zone = "SUMMARY:Eigene Zone|DTSTART;TZID=Customized Time Zone:20270705T090000|DTEND;TZID=Customized Time Zone:20270705T100000";
        Assert.Equal(["Eigene Zone 2027-07-05T07:00:00Z/2027-07-05T08:00:00Z"], Liste(Blatt(zone), "2027-07-05T00:00Z", "2027-07-06T00:00Z"));
        Assert.Equal(["Woche 2027-07-05T07:00:00Z/2027-07-05T08:00:00Z serie"], Liste(Blatt(zone.Replace("Eigene Zone", "Woche") + "|RRULE:FREQ=WEEKLY"), "2027-07-05T00:00Z", "2027-07-06T00:00Z"));
        // Lange Zeilen sind umbrochen, auch mitten im Wort.
        Assert.Equal(["Umbruch im Wort 2027-07-05T07:00:00Z/2027-07-05T08:00:00Z"], Liste(Blatt("SUMMARY:Umbruch im W\r\n ort|DTSTART;VALUE=DATE-TIME;TZID=Eur\r\n ope/Berlin:20270705T090000|DTEND;TZID=Europe/Berlin:20270705T100000"), "2027-07-05T00:00Z", "2027-07-06T00:00Z"));
        var uhr = System.Diagnostics.Stopwatch.StartNew();
        Assert.Single(Liste(Blatt("SUMMARY:Nie|DTSTART:20200228T100000Z|RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30", "SUMMARY:Dauernd|DTSTART:20200101T100000Z|DTEND:20200101T100001Z|RRULE:FREQ=SECONDLY;INTERVAL=86400", "SUMMARY:Nie zwei|DTSTART:20200101T100000Z|RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30"), "2027-07-05T00:00Z", "2027-07-06T00:00Z"));
        Assert.True(uhr.ElapsedMilliseconds < 5000, $"{uhr.ElapsedMilliseconds} ms");
    }
    [Fact] public void LinkZurBesprechung()
    {
        string? link(string mehr) => Kalenderblatt.Termine(Kalenderblatt.Lies(Blatt("SUMMARY:Runde|DTSTART:20270705T100000Z" + mehr)), DateTimeOffset.Parse("2027-07-05T00:00Z"), DateTimeOffset.Parse("2027-07-06T00:00Z"), berlin).Single()["link"].Text;
        Assert.Null(link("")); Assert.Equal("https://meet.google.com/abc-defg-hij", link("|X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij"));
        Assert.Equal("https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=%7b%7d", link("|DESCRIPTION:" + new string('x', 900) + "\\nJetzt teilnehmen<https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=%7b%7d>\\n"));
        Assert.Equal("https://eu01web.zoom.us/j/123?pwd=a.1", link("|LOCATION:https://eu01web.zoom.us/j/123?pwd=a.1"));
        foreach (var u in new[] { "https://teams.microsoft.com.boese.example/l", "https://boese.example/zoom.us/j/1", "http://zoom.us/j/1", "https://nichtzoom.us/j/1", "https://zoom.us@boese.example/j/1" }) Assert.Null(link("|LOCATION:" + u));
    }
    [Fact] public void EinKaputterEintragKostetNichtDenKalender()
    {
        var b = Blatt("SUMMARY:Gut|DTSTART:20270705T100000Z", "SUMMARY:Kaputt|DTSTART:20270230T100000Z", "SUMMARY:Auch gut|DTSTART;TZID=Europe/Berlin:20270705T130000|DTEND;TZID=Europe/Berlin:20270705T140000");
        Assert.Equal(["Gut 2027-07-05T10:00:00Z/2027-07-05T10:00:00Z", "Auch gut 2027-07-05T11:00:00Z/2027-07-05T12:00:00Z"], Liste(b, "2027-07-05T00:00Z", "2027-07-06T00:00Z"));
        Assert.Equal("Privat", Kalenderblatt.Name(Kalenderblatt.Lies(b)));
    }
    [Fact] public void VieleJahre()
    {
        var b = Blatt([.. Enumerable.Range(0, 6000).Select(i => $"SUMMARY:Termin {i}|DTSTART:{new DateTime(2015, 1, 1, 9, 0, 0).AddHours(i * 17):yyyyMMdd'T'HHmmss'Z'}|DURATION:PT1H" + (i % 40 == 0 ? "|RRULE:FREQ=WEEKLY" : ""))]);
        var uhr = System.Diagnostics.Stopwatch.StartNew(); var l = Liste(b, "2027-01-01T00:00Z", "2027-05-01T00:00Z");
        Assert.Equal(Kalenderblatt.Hoechstens, l.Length); Assert.True(uhr.ElapsedMilliseconds < 15000, $"{uhr.ElapsedMilliseconds} ms");
    }

    [Fact] public void Adressen()
    {
        Assert.Equal("https://kalender.beispiel.test/a/privat.ics", Kalenderblatt.Adresse(" webcal://kalender.beispiel.test/a/privat.ics ").AbsoluteUri);
        foreach (var x in new[] { "", "kalender", "http://kalender.beispiel.test/a.ics", "https://ich:geheim@beispiel.test/a.ics", "file:///c:/a.ics", "https://calendar.google.com/calendar/u/0/r", "https://localhost/a.ics" }) Assert.Throws<LeoFehler>(() => Kalenderblatt.Adresse(x));
        foreach (var x in new[] { "<html>Anmelden</html>", "", "{}" }) Assert.Throws<LeoFehler>(() => Kalenderblatt.Lies(x));
    }

    private sealed class Quelle(Func<HttpRequestMessage, HttpResponseMessage> f) : HttpMessageHandler
    {
        public List<HttpRequestMessage> Rufe { get; } = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage a, CancellationToken h) { Rufe.Add(a); return Task.FromResult(f(a)); }
    }
    private static HttpResponseMessage Antwort(HttpStatusCode c, string t = "", string? nach = null, string? marke = null)
    {
        var a = new HttpResponseMessage(c) { Content = new StringContent(t) };
        if (nach is not null) a.Headers.Location = new(nach, UriKind.RelativeOrAbsolute);
        if (marke is not null) a.Headers.TryAddWithoutValidation("ETag", marke);
        return a;
    }
    [Fact] public async Task Holen()
    {
        var u = new Uri("https://kalender.beispiel.test/geheim-123/basic.ics"); var gut = Blatt("SUMMARY:Eins|DTSTART:20270104T083000Z");
        var q = new Quelle(a => a.Headers.IfNoneMatch.Count > 0 ? Antwort(HttpStatusCode.NotModified) : a.RequestUri!.AbsolutePath == "/neu.ics" ? Antwort(HttpStatusCode.OK, gut, marke: "\"m1\"") : Antwort(HttpStatusCode.Found, nach: "/neu.ics")); var k = new Kalenderblatt(q);
        Assert.Equal("Privat", Kalenderblatt.Name(await k.Hole(u))); Assert.Equal(2, q.Rufe.Count); await k.Hole(u); Assert.Equal(2, q.Rufe.Count); Assert.Single((await k.Hole(u, true)).Events); Assert.Equal(3, q.Rufe.Count);
        foreach (var f in new Func<HttpRequestMessage, HttpResponseMessage>[] { _ => Antwort(HttpStatusCode.NotFound), _ => Antwort(HttpStatusCode.InternalServerError), _ => Antwort(HttpStatusCode.Found, nach: "http://woanders.test/a.ics"), _ => Antwort(HttpStatusCode.Found, nach: "/im-kreis.ics"), _ => throw new HttpRequestException("geheim-123") })
        {
            var e = await Assert.ThrowsAsync<LeoFehler>(() => new Kalenderblatt(new Quelle(f)).Hole(u)); Assert.DoesNotContain("geheim-123", e.Satz); Assert.DoesNotContain("beispiel.test", e.Satz);
        }
    }

    [Fact] public async Task Sammlung()
    {
        string? tresor = null; var geht = true; List<string> gemeldet = []; var h = new Huelle("probe") { Ziel = (n, _) => gemeldet.Add(n) };
        var q = new Quelle(a => a.RequestUri!.Host switch { "eins.test" => Antwort(HttpStatusCode.OK, Blatt("SUMMARY:Sport|DTSTART:20270104T170000Z|DTEND:20270104T180000Z")), "zwei.test" when geht => Antwort(HttpStatusCode.OK, Blatt("SUMMARY:Arzt|DTSTART:20270104T083000Z|DTEND:20270104T090000Z")), "kaputt.test" => Antwort(HttpStatusCode.OK, "<html>"), _ => Antwort(HttpStatusCode.ServiceUnavailable) });
        var k = new Kalendersammlung(h, () => tresor, w => tresor = w, q); var frage = Wert.O(("von", "2027-01-04T00:00:00Z"), ("bis", "2027-01-05T00:00:00Z"), ("frisch", true));
        Assert.Equal("nicht_da", (await Assert.ThrowsAsync<LeoFehler>(() => k.Lies(frage))).Code);
        await Assert.ThrowsAsync<LeoFehler>(() => k.Verbinde("https://kaputt.test/a.ics")); Assert.Null(tresor);
        Assert.Equal("Privat", (await k.Verbinde("https://eins.test/geheim-1.ics"))["name"].Text); Assert.Equal("Privat 2", (await k.Verbinde("webcal://zwei.test/geheim-2.ics"))["name"].Text);
        await Assert.ThrowsAsync<LeoFehler>(() => k.Verbinde("https://eins.test/geheim-1.ics")); Assert.Contains("geheim-1", tresor);
        var l = await k.Lies(frage); Assert.Equal(["Arzt/Privat 2", "Sport/Privat"], l.Elemente.Select(t => $"{t["titel"].Text}/{t["kalender"].Text}")); Assert.DoesNotContain("geheim", l.Json() + k.Stand().Json());
        // Antwortet einer nicht, bleiben die anderen, und die Seite erfährt, welcher fehlt.
        geht = false; gemeldet.Clear(); l = await k.Lies(frage); Assert.Equal("Sport", Assert.Single(l.Elemente)["titel"].Text); Assert.Equal(["kalender.stand"], gemeldet); Assert.Equal([false, true], k.Stand()["kalender"].Elemente.Select(x => x["fehlt"].Ja == true)); await k.Lies(frage); Assert.Single(gemeldet);
        k.Trenne("privat"); await Assert.ThrowsAsync<LeoFehler>(() => k.Lies(frage)); Assert.Throws<LeoFehler>(() => k.Trenne("Arbeit")); k.Trenne(null); Assert.Null(tresor); Assert.Empty(k.Stand()["kalender"].Elemente);
    }
}

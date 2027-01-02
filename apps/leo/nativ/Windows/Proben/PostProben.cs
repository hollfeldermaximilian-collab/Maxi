using MailKit;
using MailKit.Net.Imap;
using MimeKit;

namespace Leo.Proben;

/// <summary>Das Postfach. Alle Adressen und Mails sind erfunden. Die Läufe gegen einen echten Mailserver brauchen LEO_PROBE_POST, sonst entfallen sie.</summary>
public class PostProben
{
    [Theory]
    [InlineData("ich@gmail.com", null, "imap.gmail.com", "smtp.gmail.com", 465)]
    [InlineData(" ich@GMX.de ", null, "imap.gmx.net", "mail.gmx.net", 465)]
    [InlineData("ich@web.de", "", "imap.web.de", "smtp.web.de", 465)]
    [InlineData("ich@icloud.com", null, "imap.mail.me.com", "smtp.mail.me.com", 587)]
    [InlineData("ich@beispiel.example", null, "imap.beispiel.example", "smtp.beispiel.example", 465)]
    [InlineData("ich@beispiel.example", "imap.anbieter.example", "imap.anbieter.example", "smtp.anbieter.example", 465)]
    [InlineData("ich@beispiel.example", "ein.anbieter.example, aus.anbieter.example", "ein.anbieter.example", "aus.anbieter.example", 465)]
    [InlineData("ich@beispiel.example", "mail.anbieter.example", "mail.anbieter.example", "mail.anbieter.example", 465)]
    public void ServerZurAdresse(string adresse, string? server, string imap, string smtp, int port)
    {
        var z = Postzugang.Baue(adresse, "geheim", server);
        Assert.Equal((imap, smtp, 993, port), (z.Imap, z.Smtp, z.ImapPort, z.SmtpPort));
    }
    [Fact] public void Eingaben()
    {
        foreach (var a in new[] { "", "ich", "ich@", "a@b.example, c@d.example", "Ich <ich@gmail.com>" }) Assert.Equal("fehler", Assert.Throws<LeoFehler>(() => Postzugang.Baue(a, "x", null)).Code);
        foreach (var s in new[] { "https://imap.beispiel.example", "imap.beispiel.example:993", "localhost/x", "-a.example" }) Assert.Equal("fehler", Assert.Throws<LeoFehler>(() => Postzugang.Baue("a@b.example", "x", s)).Code);
        Assert.Equal("nicht_erlaubt", Assert.Throws<LeoFehler>(() => Postzugang.Baue("ich@outlook.de", "x", null)).Code);
        Assert.Equal("fehler", Assert.Throws<LeoFehler>(() => Postzugang.Baue("ich@gmail.com", " ", null)).Code);
        // App-Passwörter stehen bei Google in Vierergruppen. Andere Kennwörter bleiben, wie sie sind.
        Assert.Equal("abcdefghijklmnop", Postzugang.Baue("ich@gmail.com", "abcd efgh ijkl mnop", null).Kennwort);
        Assert.Equal("mein langes kennwort", Postzugang.Baue("ich@gmail.com", "mein langes kennwort", null).Kennwort);
    }
    [Fact] public void VerwahrtUndVerschwiegen()
    {
        var z = Postzugang.Baue("ich@web.de", "sehr geheim", null);
        Assert.Equal(z, Postzugang.Aus(z.Verwahrt.Json()));
        Assert.Null(Postzugang.Aus("{}")); Assert.Null(Postzugang.Aus(null)); Assert.Null(Postzugang.Aus("kaputt"));
        Assert.DoesNotContain("geheim", $"{z}"); Assert.DoesNotContain("web.de", $"{z}");
    }
    [Fact] public void AusHtmlWirdText() => Assert.Equal("Hallo & guten Tag\nzweite Zeile\nEnde", string.Join('\n', Postfach.Klartext("<html><head><title>T</title><style>p{color:red}</style></head><body><!-- weg --><p>Hallo &amp; guten Tag</p><div>zweite<b> Zeile</b></div><script>alert(1)</script>Ende</body></html>").Split('\n').Select(z => z.Trim()).Where(z => z.Length > 0)));
    [Fact] public async Task OhneZugang() => Assert.Equal("nicht_da", (await Assert.ThrowsAsync<LeoFehler>(() => new Postfach(() => null).Lies(Wert.Leer))).Code);

    [Theory]
    [InlineData("Rechnung März.pdf", "Rechnung März.pdf")]
    [InlineData("../../Autostart/los.txt", "los.txt")]
    [InlineData(@"C:\Windows\los.txt", "los.txt")]
    [InlineData("rechnung\u202Efdp.exe", "rechnungfdp.exe")]
    [InlineData("a:b*c?.pdf", "a-b-c-.pdf")]
    [InlineData("bild.exe. .", "bild.exe")]
    [InlineData("..", "Anhang 3")]
    [InlineData(" ", "Anhang 3")]
    [InlineData(null, "Anhang 3")]
    public void AnhangName(string? roh, string soll) => Assert.Equal(soll, Anhang.Name(roh, 3));
    [Fact] public void AnhangArten()
    {
        Assert.EndsWith(".pdf", Anhang.Name(new string('x', 400) + ".pdf", 1)); Assert.Equal(120, Anhang.Name(new string('x', 400) + ".pdf", 1).Length);
        foreach (var n in new[] { "a.pdf", "A.DOCX", "foto.jpeg" }) Assert.True(Anhang.Oeffenbar(n), n);
        foreach (var n in new[] { "a.exe", "a.docm", "a.html", "a.zip", "a", "a.pdf.lnk", "a.svg" }) Assert.False(Anhang.Oeffenbar(n), n);
    }

    // ---- gegen einen echten Mailserver (Dovecot) auf diesem Rechner

    private static readonly string? server = Environment.GetEnvironmentVariable("LEO_PROBE_POST");
    private static Postzugang Zugang(string wer, int smtp = 465, string kennwort = "geheim-probe") => new(wer + "@beispiel.example", kennwort, "localhost", "localhost", 9993, smtp);
    private static Postfach Fach(Postzugang z, bool pruefen = false) => new(() => z, c => { if (!pruefen) c.ServerCertificateValidationCallback = (_, _, _, _) => true; });
    private static async Task Lege(Postzugang z, string ordner, bool gelesen, string von, string betreff, string zeit, MimeEntity inhalt)
    {
        using var c = new ImapClient { ServerCertificateValidationCallback = (_, _, _, _) => true };
        await c.ConnectAsync(z.Imap, z.ImapPort, true); await c.AuthenticateAsync(z.Adresse, z.Kennwort);
        var o = await c.GetFolderAsync(ordner); await o.OpenAsync(FolderAccess.ReadWrite);
        var m = new MimeMessage { Subject = betreff, Date = DateTimeOffset.Parse(zeit), Body = inhalt };
        m.From.Add(InternetAddress.Parse(von)); m.To.Add(MailboxAddress.Parse(z.Adresse));
        await o.AppendAsync(new AppendRequest(m, gelesen ? MessageFlags.Seen : MessageFlags.None, m.Date)); await c.DisconnectAsync(true);
    }
    private static string Neu(string n) => n + Guid.NewGuid().ToString("N")[..8];

    [Fact] public async Task LesenSuchenUndNichtsVeraendern()
    {
        if (server is null) return;
        var z = Zugang(Neu("lesen")); var f = Fach(z);
        await f.Pruefe(z);
        Assert.Empty((await f.Lies(Wert.Leer)).Elemente);
        await Lege(z, "INBOX", true, "\"Mustermann, Eva\" <eva@beispiel.example>", "Kuchen am Sonntag", "2026-12-28T10:00:00+01:00", new TextPart("plain") { Text = "Bringst du die Gäste mit?\r\n\r\n\r\nGrüße" });
        await Lege(z, "INBOX", false, "Stadtwerke <no-reply@werke.example>", "Ihre Rechnung für Dezember", "2026-12-29T08:00:00+01:00", new Multipart("alternative") { new TextPart("plain") { Text = "Betrag: 12,40 Euro" }, new TextPart("html") { Text = "<p>Betrag: <b>12,40</b> Euro</p>" } });
        await Lege(z, "INBOX", false, "Verein <verein@beispiel.example>", "Einladung", "2026-12-30T08:00:00+01:00", new TextPart("html") { Text = "<style>x{}</style><p>Wir treffen uns im&nbsp;Gästehaus.</p>" });
        var alle = (await f.Lies(Wert.O(("anzahl", 10)))).Elemente.ToList();
        Assert.Equal(["Einladung", "Ihre Rechnung für Dezember", "Kuchen am Sonntag"], alle.Select(m => m["betreff"].Text));
        Assert.Equal(["Wir treffen uns im Gästehaus.", "Betrag: 12,40 Euro", "Bringst du die Gäste mit?\nGrüße"], alle.Select(m => m["text"].Text));
        Assert.Equal("\"Mustermann, Eva\" <eva@beispiel.example>", alle[2]["von"].Text);
        Assert.Equal([true, true, false], alle.Select(m => m["ungelesen"].Ja));
        Assert.Equal(DateTimeOffset.Parse("2026-12-30T08:00:00+01:00"), Zeit.Lies(alle[0]["zeit"]));
        Assert.Equal(2, (await f.Lies(Wert.O(("ungelesen", true)))).Elemente.Count());
        Assert.Equal(["Einladung"], (await f.Lies(Wert.O(("anzahl", 1)))).Elemente.Select(m => m["betreff"].Text));
        async Task<string> such(string s) => string.Join('|', (await f.Lies(Wert.O(("suche", s)))).Elemente.Select(m => m["betreff"].Text));
        Assert.Equal("Ihre Rechnung für Dezember", await such("Rechnung")); Assert.Equal("Kuchen am Sonntag", await such("eva kuchen"));
        Assert.Equal("Einladung|Kuchen am Sonntag", await such("Gäste")); Assert.Equal("", await such("Raumschiff"));
        Assert.Equal("Kuchen am Sonntag", await such("eva@beispiel.example")); Assert.Equal("", await such("\") OR ALL (\" kuchen Raumschiff"));
        // Lesen allein macht nichts „gelesen“.
        Assert.Equal(2, (await f.Lies(Wert.O(("ungelesen", true)))).Elemente.Count());
    }
    [Fact] public async Task Anhaenge()
    {
        if (server is null) return;
        var z = Zugang(Neu("anhang")); var p = Fach(z); byte[] pdf = [.. Enumerable.Range(0, 200_000).Select(i => (byte)(i * 7))];
        MimePart teil(string art, string name, byte[] d, string wie, string? cid = null) => new(art) { Content = new MimeContent(new MemoryStream(d)), ContentDisposition = new(wie), FileName = name, ContentTransferEncoding = ContentEncoding.Base64, ContentId = cid };
        var brief = new Multipart("mixed") { new TextPart("plain") { Text = "Anbei die Rechnung." }, teil("application/pdf", "Rechnung März.pdf", pdf, "attachment"), teil("image/png", "logo.png", new byte[900], "inline", "logo@beispiel"), teil("image/jpeg", "urlaub.jpg", new byte[90_000], "inline", "foto@beispiel"),
            new MessagePart { Message = new MimeMessage { Subject = "innen", Body = new TextPart("plain") { Text = "weitergeleitet" } }, ContentDisposition = new("attachment") }, new TextPart("plain") { Text = "Grüße", ContentDisposition = new("attachment"), FileName = "notiz.txt" } };
        await Lege(z, "INBOX", true, "Tom <tom@beispiel.example>", "Ohne", "2026-12-29T10:00:00+01:00", new TextPart("plain") { Text = "nichts dran" });
        await Lege(z, "INBOX", false, "Lena <lena@beispiel.example>", "Rechnung", "2026-12-30T10:00:00+01:00", brief);
        var l = await p.Lies(Wert.Leer); var m = l[0]; var a = m["anhaenge"].Elemente.ToList();
        Assert.Equal("Anbei die Rechnung.", m["text"].Text); Assert.Empty(l[1]["anhaenge"].Elemente); Assert.Contains("\"anhaenge\":[]", l[1].Json());
        Assert.Equal(["Rechnung März.pdf", "logo.png", "urlaub.jpg", "Anhang 4", "notiz.txt"], a.Select(x => x["name"].Text!)); Assert.Equal([false, true, false, false, false], a.Select(x => x["zier"].Ja == true));
        Assert.InRange(a[0]["groesse"].Zahl!.Value, 190_000, 210_000);
        Task<(string Name, byte[] Daten)> hole(string id, int nr) => p.Hole(Wert.O(("id", id), ("nr", nr)));
        var id = m["id"].Text!; var r = await hole(id, 1); Assert.Equal("Rechnung März.pdf", r.Name); Assert.Equal(pdf, r.Daten);
        Assert.Equal("Grüße", System.Text.Encoding.UTF8.GetString((await hole(id, 5)).Daten).Trim()); Assert.Contains("weitergeleitet", System.Text.Encoding.UTF8.GetString((await hole(id, 4)).Daten));
        Assert.True((await p.Lies(Wert.O(("ungelesen", true)))).Elemente.Count() == 1, "Die Mail muss ungelesen bleiben.");
        foreach (var (i, n) in new[] { (id, 6), (id, 0), ("1.1", 1), (id + "9", 1), ("g" + id, 1) }) Assert.Equal("nicht_da", (await Assert.ThrowsAsync<LeoFehler>(() => hole(i, n))).Code);
        Assert.Equal("fehler", (await Assert.ThrowsAsync<LeoFehler>(() => hole("quatsch", 1))).Code);
    }
    [Fact] public async Task SendenEntwerfenArchivieren()
    {
        if (server is null) return;
        foreach (var port in new[] { 465, 9587 })
        {
            var z = Zugang(Neu("senden"), port); var f = Fach(z);
            Assert.Equal("gesendet", (await f.Sende(Wert.O(("an", "eva@beispiel.example"), ("betreff", "Grüße\r\nBcc: dritter@beispiel.example"), ("text", "Hallo Eva,\n\nschöne Grüße")))) ["stand"].Text);
            var g = Assert.Single((await f.Gesendet(Wert.Leer)).Elemente);
            Assert.Equal(("eva@beispiel.example", "Ich", true, false, "Hallo Eva,\nschöne Grüße"), (g["an"].Text, g["von"].Text, g["gesendet"].Ja, g["ungelesen"].Ja, g["text"].Text));
            Assert.Equal("Grüße Bcc: dritter@beispiel.example", g["betreff"].Text);
            Assert.Equal("fehler", (await Assert.ThrowsAsync<LeoFehler>(() => f.Archiviere(Wert.O(("id", g["id"].Text))))).Code);
            var roh = Directory.GetFiles(Path.Combine(server, "raus")).OrderDescending().Select(File.ReadAllText).First(t => t.Contains(z.Adresse));
            Assert.StartsWith("X-An: eva@beispiel.example\n", roh);
        }
        var p = Zugang(Neu("ablage")); var q = Fach(p);
        Assert.Equal("abgelegt", (await q.Entwurf(Wert.O(("betreff", "Später"), ("text", "Noch nicht fertig"))))["stand"].Text);
        Assert.Equal("abgelegt", (await q.Entwurf(Wert.O(("an", "eva@beispiel.example"), ("betreff", "Später"), ("text", "Noch nicht fertig"))))["stand"].Text);
        await Lege(p, "INBOX", true, "eva@beispiel.example", "Weg damit", "2026-12-28T10:00:00+01:00", new TextPart("plain") { Text = "x" });
        await Lege(p, "INBOX", true, "eva@beispiel.example", "Bleibt", "2026-12-28T11:00:00+01:00", new TextPart("plain") { Text = "y" });
        var id = (await q.Lies(Wert.Leer)).Elemente.Single(m => m["betreff"].Text == "Weg damit")["id"].Text;
        Assert.Equal("archiviert", (await q.Archiviere(Wert.O(("id", id))))["stand"].Text);
        Assert.Equal("Bleibt", Assert.Single((await q.Lies(Wert.Leer)).Elemente)["betreff"].Text);
        Assert.Equal("nicht_da", (await Assert.ThrowsAsync<LeoFehler>(() => q.Archiviere(Wert.O(("id", id))))).Code);
        foreach (var i in new[] { "1", "x.y", "1.2.3", "99999.1" }) Assert.Contains((await Assert.ThrowsAsync<LeoFehler>(() => q.Archiviere(Wert.O(("id", i))))).Code, new[] { "fehler", "nicht_da" });
        Assert.Equal("Bleibt", Assert.Single((await q.Lies(Wert.Leer)).Elemente)["betreff"].Text);
    }
    [Fact] public async Task WasSchiefgehenKann()
    {
        if (server is null) return;
        var z = Zugang(Neu("fehler")); var f = Fach(z);
        Task<Wert> s(string an, string betreff) => f.Sende(Wert.O(("an", an), ("betreff", betreff), ("text", "x")));
        Assert.Equal("Der Mailserver nimmt diese Adresse nicht an.", (await Assert.ThrowsAsync<LeoFehler>(() => s("unbekannt@beispiel.example", "a"))).Satz);
        Assert.Equal("Der Mailserver hat die Mail abgelehnt.", (await Assert.ThrowsAsync<LeoFehler>(() => s("eva@beispiel.example", "Ablehnen"))).Satz);
        // Reißt die Leitung nach dem Abschicken, bleibt offen, ob sie ankam.
        Assert.Equal("uebergeben", (await s("eva@beispiel.example", "Abriss"))["stand"].Text);
        foreach (var an in new[] { "eva", "eva@beispiel.example, max@beispiel.example", "eva@beispiel.example\r\nBcc: max@beispiel.example", "Eva <eva@beispiel.example>" }) Assert.Equal("Diese Mailadresse stimmt nicht.", (await Assert.ThrowsAsync<LeoFehler>(() => s(an, "a"))).Satz);
        Assert.Empty((await f.Gesendet(Wert.Leer)).Elemente);
        var falsch = Zugang(Neu("falsch"), kennwort: "daneben");
        Assert.Equal("nicht_erlaubt", (await Assert.ThrowsAsync<LeoFehler>(() => Fach(falsch).Pruefe(falsch))).Code);
        // Ein Zertifikat, das niemand kennt: kein Kennwort dorthin.
        Assert.Contains("weist sich nicht sauber aus", (await Assert.ThrowsAsync<LeoFehler>(() => Fach(z, true).Pruefe(z))).Satz);
        var weg = z with { Imap = "gibtesnicht.invalid" };
        Assert.Contains("finde ich nicht", (await Assert.ThrowsAsync<LeoFehler>(() => Fach(weg).Pruefe(weg))).Satz);
        var zu = z with { ImapPort = 9 };
        Assert.Contains("nicht zu erreichen", (await Assert.ThrowsAsync<LeoFehler>(() => Fach(zu).Pruefe(zu))).Satz);
    }
    [Fact] public async Task GleichzeitigUndViele()
    {
        if (server is null) return;
        var z = Zugang(Neu("viele")); var f = Fach(z);
        for (var i = 0; i < 60; i++) await Lege(z, "INBOX", i % 2 == 0, "Eva <eva@beispiel.example>", "Nummer " + i, "2026-12-01T10:00:00Z", new TextPart("plain") { Text = new string('ä', 9000) });
        var uhr = System.Diagnostics.Stopwatch.StartNew();
        var l = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => f.Lies(Wert.O(("anzahl", 50)))));
        Assert.All(l, x => Assert.Equal(50, x.Elemente.Count())); Assert.Equal("Nummer 59", l[0].Elemente.First()["betreff"].Text); Assert.Equal(8000, l[0].Elemente.First()["text"].Text!.Length);
        Assert.True(uhr.ElapsedMilliseconds < 20000, $"{uhr.ElapsedMilliseconds} ms");
    }
}

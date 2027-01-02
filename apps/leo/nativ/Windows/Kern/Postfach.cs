using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using MailKit;
using MailKit.Net.Imap;
using MailKit.Net.Smtp;
using MailKit.Search;
using MailKit.Security;
using MimeKit;

namespace Leo;

/// <summary>Zugang zu einem Postfach. Das Kennwort steht nur im Arbeitsspeicher und verschlüsselt auf der Platte, nie in einer Meldung, nie im Protokoll.</summary>
public sealed partial record Postzugang(string Adresse, string Kennwort, string Imap, string Smtp, int ImapPort = 993, int SmtpPort = 465)
{
    private static readonly (string[] Endung, string Imap, string Smtp, int SmtpPort)[] bekannt =
    [
        (["gmail.com", "googlemail.com"], "imap.gmail.com", "smtp.gmail.com", 465),
        (["gmx.de", "gmx.net", "gmx.at", "gmx.ch", "gmx.info", "gmx.eu", "gmx.biz", "gmx.org"], "imap.gmx.net", "mail.gmx.net", 465),
        (["gmx.com", "gmx.us", "gmx.co.uk"], "imap.gmx.com", "mail.gmx.com", 465),
        (["web.de"], "imap.web.de", "smtp.web.de", 465),
        (["icloud.com", "me.com", "mac.com"], "imap.mail.me.com", "smtp.mail.me.com", 587),
        (["t-online.de", "magenta.de"], "secureimap.t-online.de", "securesmtp.t-online.de", 465),
        (["freenet.de"], "mx.freenet.de", "mx.freenet.de", 465),
        (["yahoo.com", "yahoo.de", "ymail.com"], "imap.mail.yahoo.com", "smtp.mail.yahoo.com", 465),
        (["posteo.de", "posteo.net"], "posteo.de", "posteo.de", 465),
        (["mailbox.org"], "imap.mailbox.org", "smtp.mailbox.org", 465)
    ];
    private static readonly string[] microsoft = ["outlook.com", "outlook.de", "hotmail.com", "hotmail.de", "live.com", "live.de", "msn.com"];

    /// <param name="server">Nur nötig, wo die Endung nichts verrät; dann gilt er für beide Richtungen, außer es stehen zwei da.</param>
    public static Postzugang Baue(string? adresse, string? kennwort, string? server)
    {
        var a = (adresse ?? "").Trim();
        if (!MailboxAddress.TryParse(a, out var m) || !m.Address.Contains('@') || m.Address != a) throw LeoFehler.Fehler("Das ist keine Mailadresse.");
        var endung = m.Domain.ToLowerInvariant();
        if (microsoft.Contains(endung)) throw LeoFehler.NichtErlaubt("Microsoft lässt Programme nur noch über eine eigene Anmeldung an Outlook-Postfächer. Die hat L.E.O. auf dem PC nicht.");
        // Google zeigt App-Kennwörter in Vierergruppen. Die Lücken gehören nicht dazu.
        var k = (kennwort ?? "").Trim();
        if (Vierer().IsMatch(k)) k = k.Replace(" ", "", StringComparison.Ordinal);
        if (k.Length == 0) throw LeoFehler.Fehler("Es fehlt das Kennwort.");
        var s = (server ?? "").Split([' ', ',', ';'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (s.Any(x => !Rechnername().IsMatch(x))) throw LeoFehler.Fehler("Der Servername stimmt so nicht. Er sieht aus wie imap.beispiel.de.");
        if (s.Length > 0) return new(a, k, s[0], s.Length > 1 ? s[1] : Ausgang(s[0]));
        foreach (var b in bekannt) if (b.Endung.Contains(endung)) return new(a, k, b.Imap, b.Smtp, 993, b.SmtpPort);
        return new(a, k, "imap." + endung, "smtp." + endung);
    }
    private static string Ausgang(string imap) => imap.StartsWith("imap.", StringComparison.OrdinalIgnoreCase) ? "smtp." + imap[5..] : imap;
    [GeneratedRegex(@"^[A-Za-z]{4}( [A-Za-z]{4}){3}\z")] private static partial Regex Vierer();
    [GeneratedRegex(@"^(?=.{4,253}\z)[A-Za-z0-9](?:[A-Za-z0-9\-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]*[A-Za-z0-9])?)+\z")] private static partial Regex Rechnername();

    public Wert Verwahrt => Wert.O(("adresse", Adresse), ("kennwort", Kennwort), ("imap", Imap), ("smtp", Smtp), ("imapPort", ImapPort), ("smtpPort", SmtpPort));
    public static Postzugang? Aus(string? t) => t is not null && Wert.Versuche(t) is { } w && w["adresse"].Wort is { } a && w["kennwort"].Text is { } k && w["imap"].Wort is { } i && w["smtp"].Wort is { } s ? new(a, k, i, s, w["imapPort"].Ganz ?? 993, w["smtpPort"].Ganz ?? 465) : null;
    public override string ToString() => "Postzugang";
}

/// <summary>
/// Das Postfach auf dem PC, über IMAP und SMTP. Immer verschlüsselt, mit geprüftem Zertifikat. Lesen verändert nichts, auch nicht „gelesen“. Gesendet wird nur auf Befehl der Seite, und die fragt vorher.
/// </summary>
public sealed partial class Postfach(Func<Postzugang?> zugang, Action<MailService>? vorbereiten = null)
{
    private const int textlaenge = 8000, bytes = 400_000;
    private readonly SemaphoreSlim nur1 = new(1, 1);
    private Postzugang Zugang => zugang() ?? throw LeoFehler.NichtDa("Es ist noch kein Postfach verbunden.");

    /// <summary>Meldet sich an beiden Servern an. Erst wenn beides geht, gilt das Postfach als verbunden.</summary>
    public async Task Pruefe(Postzugang z)
    {
        using var frist = new CancellationTokenSource(TimeSpan.FromSeconds(40));
        try
        {
            using (var c = await Imap(z, frist.Token).ConfigureAwait(false)) await c.DisconnectAsync(true, frist.Token).ConfigureAwait(false);
            using var s = await Smtp(z, frist.Token).ConfigureAwait(false);
            await s.DisconnectAsync(true, frist.Token).ConfigureAwait(false);
        }
        catch (Exception e) when (e is not LeoFehler) { throw Uebersetze(e, z); }
    }

    public Task<Wert> Lies(Wert a) => Im(40, async (c, t) => Wert.Liste((await Briefe(c.Inbox, a, t).ConfigureAwait(false)).Select(b => Wert.O(
        ("id", b.Id), ("von", Wer(b.Kopf.From)), ("betreff", b.Kopf.Subject ?? ""), ("zeit", b.Zeit), ("ungelesen", !b.Gelesen), ("auszug", Anfang(b.Text, 240)), ("text", b.Text), ("anhaenge", b.Anhaenge)))));

    /// <summary>Der Ordner „Gesendet“: Wo sonst der Absender steht, stehen hier die Empfänger.</summary>
    public Task<Wert> Gesendet(Wert a) => Im(40, async (c, t) => Wert.Liste((await Briefe(Ordner(c, SpecialFolder.Sent) ?? throw LeoFehler.NichtDa("In diesem Postfach finde ich den Ordner „Gesendet“ nicht."), a, t, false).ConfigureAwait(false)).Select(b => Wert.O(
        ("id", b.Id), ("von", "Ich"), ("an", Wer(b.Kopf.To)), ("betreff", b.Kopf.Subject ?? ""), ("zeit", b.Zeit), ("ungelesen", false), ("gesendet", true), ("auszug", Anfang(b.Text, 240)), ("text", b.Text), ("anhaenge", b.Anhaenge)))));

    /// <summary>Holt einen Anhang. Die Mail bleibt dabei, wie sie ist, auch ungelesen.</summary>
    public async Task<(string Name, byte[] Daten)> Hole(Wert a)
    {
        var (id, nr) = (Kennung().Match(a.Pflicht("id", "die Mail").TrimStart('g')), a["nr"].Ganz ?? 1);
        if (!id.Success) throw LeoFehler.Fehler("Diese Mail kenne ich nicht.");
        (string, byte[])? fund = null;
        await Im(120, async (c, t) =>
        {
            var o = a["id"].Wort!.StartsWith('g') ? Ordner(c, SpecialFolder.Sent) ?? throw LeoFehler.NichtDa("In diesem Postfach finde ich den Ordner „Gesendet“ nicht.") : c.Inbox;
            await o.OpenAsync(FolderAccess.ReadOnly, t).ConfigureAwait(false);
            var uid = new UniqueId(uint.Parse(id.Groups[2].Value));
            var k = o.UidValidity.ToString() == id.Groups[1].Value ? (await o.FetchAsync([uid], MessageSummaryItems.UniqueId | MessageSummaryItems.BodyStructure, t).ConfigureAwait(false)).FirstOrDefault() : null;
            if (k is null) throw LeoFehler.NichtDa("Diese Mail liegt nicht mehr dort.");
            var l = Teile(k);
            if (nr < 1 || nr > l.Count) throw LeoFehler.NichtDa("Diesen Anhang finde ich nicht.");
            if (Groesse(l[nr - 1]) > Anhang.Hoechstens) throw LeoFehler.Fehler("Dieser Anhang ist zu groß. Bis 25 MB hole ich sie.");
            using var m = new MemoryStream();
            switch (await o.GetBodyPartAsync(uid, l[nr - 1], t).ConfigureAwait(false))
            {
                case MessagePart { Message: { } b }: await b.WriteToAsync(m, t).ConfigureAwait(false); break;
                case MimePart { Content: { } b }: await b.DecodeToAsync(m, t).ConfigureAwait(false); break;
                default: throw LeoFehler.Fehler("Dieser Anhang ist leer.");
            }
            fund = (Anhang.Name(l[nr - 1].FileName, nr), m.ToArray());
            return Wert.Leer;
        }).ConfigureAwait(false);
        return fund!.Value;
    }

    /// <summary>Was an der Mail hängt: ausdrücklich angehängt oder mit Namen versehen.</summary>
    private static List<BodyPartBasic> Teile(IMessageSummary k) => [.. k.BodyParts.Where(t => t.IsAttachment || t.FileName is { Length: > 0 })];
    // Base64 macht aus drei Zeichen vier und bricht die Zeilen um.
    private static long Groesse(BodyPartBasic t) => string.Equals(t.ContentTransferEncoding, "base64", StringComparison.OrdinalIgnoreCase) ? (long)(t.Octets / 1.37) : t.Octets;
    /// <summary>„zier“: ein kleines Bild, das nur zur Gestaltung im Text steht, etwa das Logo unter der Mail.</summary>
    private static Wert AlsWert(BodyPartBasic t, int i) => Wert.O(("nr", i + 1), ("name", Anhang.Name(t.FileName, i + 1)), ("groesse", Groesse(t)),
        ("zier", !t.IsAttachment && t.ContentId is not null && t.ContentType.IsMimeType("image", "*") && Groesse(t) < 50_000));

    public Task<Wert> Entwurf(Wert a) => Im(30, async (c, t) =>
    {
        var m = Brief(a, a["an"].Wort is not null);
        var o = Ordner(c, SpecialFolder.Drafts) ?? throw LeoFehler.NichtDa("In diesem Postfach finde ich den Ordner „Entwürfe“ nicht.");
        await o.OpenAsync(FolderAccess.ReadWrite, t).ConfigureAwait(false);
        await o.AppendAsync(m, MessageFlags.Draft | MessageFlags.Seen, t).ConfigureAwait(false);
        return Wert.O(("stand", await Da(o, m.MessageId, t).ConfigureAwait(false) ? "abgelegt" : "uebergeben"));
    });

    public Task<Wert> Archiviere(Wert a) => Im(30, async (c, t) =>
    {
        var id = Kennung().Match(a.Pflicht("id", "die Mail"));
        if (!id.Success) throw LeoFehler.Fehler("Diese Mail kenne ich nicht.");
        // Bei Gmail heißt archivieren: aus dem Eingang, unter „Alle Nachrichten“ bleibt sie.
        var ziel = Ordner(c, SpecialFolder.Archive) ?? (Gmail(c) ? Ordner(c, SpecialFolder.All) : null) ?? throw LeoFehler.NichtDa("In diesem Postfach finde ich keinen Archivordner.");
        await c.Inbox.OpenAsync(FolderAccess.ReadWrite, t).ConfigureAwait(false);
        var uid = new UniqueId(uint.Parse(id.Groups[2].Value));
        if (c.Inbox.UidValidity.ToString() != id.Groups[1].Value || (await c.Inbox.SearchAsync(SearchQuery.Uids([uid]), t).ConfigureAwait(false)).Count == 0) throw LeoFehler.NichtDa("Die Mail liegt nicht mehr im Eingang.");
        await c.Inbox.MoveToAsync(uid, ziel, t).ConfigureAwait(false);
        return Wert.O(("stand", (await c.Inbox.SearchAsync(SearchQuery.Uids([uid]), t).ConfigureAwait(false)).Count == 0 ? "archiviert" : "uebergeben"));
    });

    public async Task<Wert> Sende(Wert a)
    {
        var (z, m) = (Zugang, Brief(a, true));
        using var frist = new CancellationTokenSource(TimeSpan.FromSeconds(60));
        var hinaus = false;
        try
        {
            using var s = await Smtp(z, frist.Token).ConfigureAwait(false);
            hinaus = true;
            await s.SendAsync(m, frist.Token).ConfigureAwait(false);
            try { await s.DisconnectAsync(true, frist.Token).ConfigureAwait(false); } catch (Exception e) when (e is IOException or ProtocolException or OperationCanceledException) { }
        }
        // Der Server hat ausdrücklich abgelehnt: Dann ist nichts hinausgegangen.
        catch (SmtpCommandException e) { Protokoll.Notiz($"Post: Server lehnt ab ({(int)e.StatusCode})"); throw LeoFehler.Fehler(e.ErrorCode == SmtpErrorCode.RecipientNotAccepted ? "Der Mailserver nimmt diese Adresse nicht an." : "Der Mailserver hat die Mail abgelehnt."); }
        // Riss die Leitung mitten im Senden, weiß niemand, ob sie ankam. Das wird so gesagt und nicht wiederholt.
        catch (Exception e) when (e is not LeoFehler) { return hinaus ? Wert.O(("stand", "uebergeben")) : throw Uebersetze(e, z); }
        // Angenommen heißt gesendet. Gmail legt selbst ab, sonst gehört sie noch in den Ordner „Gesendet“.
        try
        {
            await Im(20, async (c, t) =>
            {
                if (Gmail(c)) return Wert.Leer;
                if (Ordner(c, SpecialFolder.Sent) is not { } o) return Wert.Leer;
                await o.OpenAsync(FolderAccess.ReadWrite, t).ConfigureAwait(false);
                if (!await Da(o, m.MessageId, t).ConfigureAwait(false)) await o.AppendAsync(m, MessageFlags.Seen, t).ConfigureAwait(false);
                return Wert.Leer;
            }).ConfigureAwait(false);
        }
        catch (LeoFehler) { Protokoll.Notiz("Post: gesendet, aber nicht in „Gesendet“ abgelegt"); }
        return Wert.O(("stand", "gesendet"));
    }

    // ---- Leitung

    private async Task<Wert> Im(int sekunden, Func<ImapClient, CancellationToken, Task<Wert>> f)
    {
        var z = Zugang;
        using var frist = new CancellationTokenSource(TimeSpan.FromSeconds(sekunden));
        try
        {
            await nur1.WaitAsync(frist.Token).ConfigureAwait(false);
            try
            {
                using var c = await Imap(z, frist.Token).ConfigureAwait(false);
                var w = await f(c, frist.Token).ConfigureAwait(false);
                try { await c.DisconnectAsync(true, frist.Token).ConfigureAwait(false); } catch (Exception e) when (e is IOException or ProtocolException or OperationCanceledException) { }
                return w;
            }
            finally { nur1.Release(); }
        }
        catch (Exception e) when (e is not LeoFehler) { throw Uebersetze(e, z); }
    }
    private async Task<ImapClient> Imap(Postzugang z, CancellationToken t)
    {
        var c = new ImapClient { Timeout = 20_000 };
        try { vorbereiten?.Invoke(c); await c.ConnectAsync(z.Imap, z.ImapPort, SecureSocketOptions.SslOnConnect, t).ConfigureAwait(false); await c.AuthenticateAsync(new NetworkCredential(z.Adresse, z.Kennwort), t).ConfigureAwait(false); return c; }
        catch { c.Dispose(); throw; }
    }
    private async Task<SmtpClient> Smtp(Postzugang z, CancellationToken t)
    {
        var c = new SmtpClient { Timeout = 20_000 };
        try { vorbereiten?.Invoke(c); await c.ConnectAsync(z.Smtp, z.SmtpPort, z.SmtpPort == 465 ? SecureSocketOptions.SslOnConnect : SecureSocketOptions.StartTls, t).ConfigureAwait(false); await c.AuthenticateAsync(new NetworkCredential(z.Adresse, z.Kennwort), t).ConfigureAwait(false); return c; }
        catch { c.Dispose(); throw; }
    }
    /// <summary>Aus jedem Fehler wird ein Satz ohne Technik. Meldungen der Server können Adressen enthalten und gehen deshalb nirgends hin.</summary>
    private static LeoFehler Uebersetze(Exception e, Postzugang z)
    {
        Protokoll.Notiz("Post: " + e.GetType().Name);
        return e switch
        {
            AuthenticationException => LeoFehler.NichtErlaubt(z.Imap.EndsWith("gmail.com", StringComparison.Ordinal) ? "Google lehnt die Anmeldung ab. Es braucht ein App-Passwort, nicht das gewöhnliche Kennwort." : "Das Postfach lehnt die Anmeldung ab. Stimmen Adresse und Kennwort, und ist IMAP dort eingeschaltet?"),
            SslHandshakeException => LeoFehler.NichtErlaubt("Der Mailserver weist sich nicht sauber aus. Dorthin schicke ich kein Kennwort."),
            System.Net.Sockets.SocketException { SocketErrorCode: System.Net.Sockets.SocketError.HostNotFound or System.Net.Sockets.SocketError.NoData } => LeoFehler.NichtDa("Den Mailserver finde ich nicht. Vielleicht heißt er anders, dann trag seinen Namen mit ein."),
            OperationCanceledException or TimeoutException => LeoFehler.NichtDa("Das Postfach antwortet nicht rechtzeitig."),
            IOException or System.Net.Sockets.SocketException or ProtocolException or CommandException => LeoFehler.NichtDa("Das Postfach ist gerade nicht zu erreichen."),
            _ => LeoFehler.Fehler("Mit dem Postfach hat es gerade nicht geklappt.")
        };
    }

    /// <summary>Gmail meldet sich mit einer eigenen Fähigkeit.</summary>
    private static bool Gmail(ImapClient c) => c.Capabilities.Contains("X-GM-EXT-1");

    // ---- Lesen

    private sealed record Fund(string Id, Envelope Kopf, string Zeit, bool Gelesen, string Text, Wert Anhaenge);

    private static IMailFolder? Ordner(ImapClient c, SpecialFolder f)
    {
        try { if (c.GetFolder(f) is { } o) return o; } catch (Exception e) when (e is NotSupportedException or FolderNotFoundException) { }
        // Manche Server kennzeichnen ihre Ordner nicht. Dann entscheidet der Name.
        string[] namen = f switch { SpecialFolder.Sent => ["Gesendet", "Gesendete Objekte", "Gesendete Elemente", "Sent", "Sent Items", "Sent Messages"], SpecialFolder.Drafts => ["Entwürfe", "Entwurf", "Drafts"], SpecialFolder.Archive => ["Archiv", "Archive"], _ => [] };
        return namen.Length == 0 || c.PersonalNamespaces.Count == 0 ? null : c.GetFolders(c.PersonalNamespaces[0]).FirstOrDefault(o => namen.Contains(o.Name, StringComparer.OrdinalIgnoreCase));
    }
    private static async Task<bool> Da(IMailFolder o, string? kennung, CancellationToken t) => kennung is not null && (await o.SearchAsync(SearchQuery.HeaderContains("Message-Id", kennung), t).ConfigureAwait(false)).Count > 0;

    private static async Task<List<Fund>> Briefe(IMailFolder o, Wert a, CancellationToken t, bool eingang = true)
    {
        var anzahl = Math.Clamp(a["anzahl"].Ganz ?? 10, 1, 50);
        // Nur ansehen: So bleibt auch „ungelesen“, wie es ist.
        await o.OpenAsync(FolderAccess.ReadOnly, t).ConfigureAwait(false);
        SearchQuery q = eingang && a["ungelesen"].Ja == true ? SearchQuery.NotSeen : SearchQuery.All;
        if (a["suche"].Wort is { } suche)
            foreach (var w in Worte(suche)) q = q.And(SearchQuery.SubjectContains(w).Or(eingang ? SearchQuery.FromContains(w) : SearchQuery.ToContains(w)).Or(SearchQuery.BodyContains(w)));
        var ids = (await o.SearchAsync(q, t).ConfigureAwait(false)).OrderByDescending(i => i.Id).Take(anzahl).ToList();
        if (ids.Count == 0) return [];
        var koepfe = await o.FetchAsync(ids, MessageSummaryItems.UniqueId | MessageSummaryItems.Envelope | MessageSummaryItems.Flags | MessageSummaryItems.InternalDate | MessageSummaryItems.BodyStructure, t).ConfigureAwait(false);
        List<Fund> l = [];
        foreach (var k in koepfe.Where(k => k.Envelope is not null).OrderByDescending(k => k.UniqueId.Id))
        {
            var text = "";
            if ((k.TextBody ?? k.HtmlBody) is { } teil && teil.Octets < bytes)
                try { if (await o.GetBodyPartAsync(k.UniqueId, teil, t).ConfigureAwait(false) is TextPart p) text = Glatt(p.IsHtml ? Klartext(p.Text) : p.Text); }
                catch (Exception e) when (e is FormatException or NotSupportedException or ArgumentException) { }
            // Nummern gelten nur in ihrem Ordner. Das „g“ verhindert, dass eine gesendete Mail für eine aus dem Eingang gehalten wird.
            l.Add(new($"{(eingang ? "" : "g")}{o.UidValidity}.{k.UniqueId.Id}", k.Envelope!, Zeit.Text((k.InternalDate ?? k.Envelope!.Date ?? DateTimeOffset.UnixEpoch).ToLocalTime()), k.Flags?.HasFlag(MessageFlags.Seen) == true, Anfang(text, textlaenge), Wert.Liste(Teile(k).Select(AlsWert))));
        }
        return l;
    }
    /// <summary>Was die Seite sucht, sind gewöhnliche Wörter. Mehr als sechs machen die Suche nur langsam.</summary>
    private static IEnumerable<string> Worte(string s) => Wort().Matches(s).Select(m => m.Value).Where(w => w.Length > 1).Distinct(StringComparer.OrdinalIgnoreCase).Take(6);
    private static string Wer(InternetAddressList? l) => string.Join(", ", (l ?? []).Mailboxes.Take(12).Select(m => m.Name is { Length: > 0 } n ? $"\"{n.Replace("\"", "", StringComparison.Ordinal)}\" <{m.Address}>" : m.Address));
    private static string Anfang(string t, int n) => t.Length <= n ? t : t[..(char.IsHighSurrogate(t[n - 1]) ? n - 1 : n)];

    /// <summary>HTML als gewöhnlicher Text: ohne Gestaltung und ohne unsichtbare Teile.</summary>
    public static string Klartext(string html)
    {
        var t = Unsichtbar().Replace(html, " ");
        t = Absatz().Replace(t, "\n");
        return WebUtility.HtmlDecode(Marke().Replace(t, ""));
    }
    private static string Glatt(string t) => Zeilen().Replace(Luecken().Replace(t, " "), "\n").Trim();

    [GeneratedRegex(@"^(\d{1,10})\.(\d{1,10})\z")] private static partial Regex Kennung();
    [GeneratedRegex(@"[\p{L}\p{N}][\p{L}\p{N}@._+\-]*")] private static partial Regex Wort();
    [GeneratedRegex(@"<(style|script|head|title)\b[^>]*>.*?</\1\s*>|<!--.*?-->", RegexOptions.Singleline | RegexOptions.IgnoreCase)] private static partial Regex Unsichtbar();
    [GeneratedRegex(@"<(?:br|/p|/div|/li|/tr|/h[1-6])\b[^>]*>", RegexOptions.IgnoreCase)] private static partial Regex Absatz();
    [GeneratedRegex(@"<[^>]*>")] private static partial Regex Marke();
    [GeneratedRegex(@"[ \t\u00a0\u200b-\u200f\u034f\u00ad\ufeff]+")] private static partial Regex Luecken();
    [GeneratedRegex(@"\s*\n\s*")] private static partial Regex Zeilen();

    // ---- Schreiben

    private MimeMessage Brief(Wert a, bool mitAn)
    {
        var m = new MimeMessage { Subject = Zeilen().Replace(a["betreff"].Text ?? "", " ") };
        m.From.Add(MailboxAddress.Parse(Zugang.Adresse));
        if (mitAn)
        {
            var an = a.Pflicht("an", "die Mailadresse");
            // Genau eine Adresse. Was wie zwei aussieht, geht nicht hinaus.
            if (!MailboxAddress.TryParse(an, out var e) || e.Address != an.Trim() || !e.Address.Contains('@') || an.IndexOfAny([',', ';', '\r', '\n']) >= 0) throw LeoFehler.Fehler("Diese Mailadresse stimmt nicht.");
            m.To.Add(e);
        }
        m.Body = new TextPart("plain") { Text = a.Pflicht("text", "der Text") };
        return m;
    }
}

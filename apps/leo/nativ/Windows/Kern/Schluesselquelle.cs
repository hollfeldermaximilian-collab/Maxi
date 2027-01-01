using System.Net;
using System.Net.Http.Headers;

namespace Leo;

/// <summary>Verstand über den eigenen API-Schlüssel des Nutzers. Der Schlüssel bleibt hier und kommt nie in die Seite.</summary>
public sealed class Schluesselquelle(Func<string?> schluessel, HttpMessageHandler? transport = null, Uri? adresse = null, Func<double, CancellationToken, Task>? warte = null) : IVerstandsquelle
{
    public static readonly string[] Modelle = ["claude-opus-5-6", "claude-sonnet-5-6"];
    public string Art => "schluessel";
    public bool SeiteFuehrt => true;

    private readonly HttpClient netz = new(transport ?? Netz.Neu()) { BaseAddress = adresse ?? new Uri("https://api.anthropic.com"), Timeout = Timeout.InfiniteTimeSpan };
    private readonly Func<double, CancellationToken, Task> warte = warte ?? ((s, c) => Task.Delay(TimeSpan.FromSeconds(s), c));
    private readonly Lock sperre = new();
    private readonly Dictionary<string, CancellationTokenSource> laeufe = [];
    private int modell;
    private string benutzt = "";
    private (string Schluessel, Lauffehler? Fehler)? geprueft;
    /// <summary>So lange darf zwischen zwei Datenpaketen Stille herrschen.</summary>
    private static readonly TimeSpan leerlauf = TimeSpan.FromSeconds(60);

    public Task<Verstandsstand> Stand()
    {
        if (schluessel() is not { Length: > 0 } k) return Task.FromResult(new Verstandsstand("", "", false));
        lock (sperre)
        {
            var name = Modellname.Lesbar(benutzt.Length == 0 ? Modelle[modell] : benutzt);
            return Task.FromResult(geprueft is { Fehler: { } f } g && g.Schluessel == k ? new Verstandsstand(Art, name, false, f.Satz) : new Verstandsstand(Art, name, true));
        }
    }

    /// <summary>Fragt den Dienst einmal, ob er den Schlüssel annimmt. Kostet nichts und hält die Verbindung warm.</summary>
    public async Task Pruefe(string k)
    {
        HttpResponseMessage a;
        using var frist = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        try { a = await netz.SendAsync(Anfrage("/v1/models?limit=1", k, null), frist.Token).ConfigureAwait(false); }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException) { throw new LeoFehler("netz", "Es besteht keine Netzverbindung."); }
        using (a)
        {
            if (a.StatusCode == HttpStatusCode.OK) { lock (sperre) geprueft = (k, null); return; }
            var f = Fehler((int)a.StatusCode, await Netz.Alles(a, frist.Token).ConfigureAwait(false));
            if (a.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) lock (sperre) geprueft = (k, f);
            throw LeoFehler.NichtErlaubt(f.Satz);
        }
    }
    public void Vorwaermen(Wert anfrage) { if (schluessel() is { Length: > 0 } k) _ = Pruefe(k).ContinueWith(t => _ = t.Exception, TaskScheduler.Default); }

    private static HttpRequestMessage Anfrage(string pfad, string k, byte[]? koerper)
    {
        var r = new HttpRequestMessage(koerper is null ? HttpMethod.Get : HttpMethod.Post, pfad);
        r.Headers.Add("x-api-key", k);
        r.Headers.Add("anthropic-version", "2026-10-21");
        if (koerper is null) return r;
        r.Content = new ByteArrayContent(koerper) { Headers = { ContentType = new MediaTypeHeaderValue("application/json") } };
        r.Headers.Add("anthropic-beta", "server-side-fallback-2026-07-01,thinking-display-updates-2026-08-18");
        return r;
    }

    /// <summary>Die eigenen Stücke von OpenAI kennt Claude nicht.</summary>
    private static Wert OhneFremdes(Wert m) => m["content"].Elemente.Any(x => x["type"].Text == "openai") ? m.Mit("content", Wert.Liste(m["content"].Elemente.Where(x => x["type"].Text != "openai"))) : m;

    /// <summary>Nur bekannte Felder gehen hinaus. Modell, Denkweise und Strom bestimmt die App, nicht die Seite.</summary>
    internal static Wert Koerper(Wert a, string modell)
    {
        var effort = a["effort"].Text is "low" or "medium" or "high" ? a["effort"] : "low";
        // Erst das Beständige mit Marke, dann das Veränderliche: So bleibt der teure Teil im Zwischenspeicher.
        List<Wert> system = [], werkzeuge = [];
        if (a["stabil"].Wort is { } b) system.Add(Wert.O(("type", "text"), ("text", b), ("cache_control", Wert.O(("type", "ephemeral"), ("ttl", "1h")))));
        if (a["wechselnd"].Wort is { } v) system.Add(Wert.O(("type", "text"), ("text", v)));
        foreach (var w in a["tools"].Elemente)
            werkzeuge.Add(Wert.O(("name", w["name"]), ("description", w["description"]), ("input_schema", w["input_schema"].IstObjekt ? w["input_schema"] : Wert.O(("type", "object"), ("properties", Wert.Leer))), ("eager_input_streaming", true)));
        if (a["websuche"].Ja == true)
            werkzeuge.Add(Wert.O(("type", "web_search_20260318"), ("name", "web_search"), ("max_uses", 5), ("allowed_callers", Wert.L("direct")),
                ("user_location", Wert.O(("type", "approximate"), ("country", "DE"), ("timezone", "Europe/Berlin")))));
        return Wert.O(("model", modell), ("stream", true), ("fallbacks", "default"), ("max_tokens", Math.Min(64_000, Math.Max(1_024, a["max_tokens"].Zahl ?? 16_000))),
            ("thinking", Wert.O(("type", "adaptive"), ("display", "updates"))), ("messages", Wert.Liste(a["messages"].Elemente.Select(OhneFremdes))), ("output_config", Wert.O(("effort", effort))),
            ("system", system.Count > 0 ? system : default(Wert)), ("tools", werkzeuge.Count > 0 ? werkzeuge : default(Wert)), ("container", a["container"].Wort is { } c ? c : default(Wert)));
    }

    public void Beginne(string lauf, Wert anfrage, Action<Laufereignis> melde)
    {
        var c = new CancellationTokenSource();
        lock (sperre) laeufe[lauf] = c;
        _ = Task.Run(async () =>
        {
            Lauffehler? f = null;
            try { await Lauf(anfrage, melde, c.Token).ConfigureAwait(false); }
            catch (Exception e) { f = c.IsCancellationRequested ? Lauffehler.Abgebrochen : e is OperationCanceledException ? new("netz", "Die Gegenstelle antwortet nicht.") : Lauffehler.Aus(e); }
            lock (sperre) laeufe.Remove(lauf);
            melde(new Laufereignis.Ende(f));
            c.Dispose();
        });
    }
    public void Halt(string lauf) { lock (sperre) laeufe.GetValueOrDefault(lauf)?.Cancel(); }

    private async Task Lauf(Wert a, Action<Laufereignis> melde, CancellationToken halt)
    {
        if (schluessel() is not { Length: > 0 } k) throw new Lauffehler("", "Es ist kein API-Schlüssel hinterlegt.");
        var versuch = 0;
        while (true)
        {
            int nr;
            lock (sperre) nr = modell;
            using var ruhe = CancellationTokenSource.CreateLinkedTokenSource(halt);
            ruhe.CancelAfter(leerlauf);
            HttpResponseMessage antwort;
            try { antwort = await netz.SendAsync(Anfrage("/v1/messages", k, Koerper(a, Modelle[nr]).Daten(true)), HttpCompletionOption.ResponseHeadersRead, ruhe.Token).ConfigureAwait(false); }
            // Eine eingeschlafene Verbindung reißt beim ersten Satz: einmal sofort neu.
            catch (HttpRequestException) when (versuch == 0) { versuch++; continue; }
            using (antwort)
            {
                var status = (int)antwort.StatusCode;
                if (status != 200)
                {
                    var f = Fehler(status, await Netz.Alles(antwort, ruhe.Token).ConfigureAwait(false));
                    if (status == 401) lock (sperre) geprueft = (k, f);
                    if (status == 404 && nr + 1 < Modelle.Length) { lock (sperre) modell = nr + 1; continue; }
                    var pause = antwort.Headers.RetryAfter?.Delta?.TotalSeconds ?? 0.8;
                    if (versuch == 0 && status is (429 or 500 or 502 or 503 or 504 or 529) && pause <= 5) { versuch++; await warte(pause, halt).ConfigureAwait(false); continue; }
                    throw f;
                }
                var fertig = false;
                await foreach (var z in Netz.Zeilen(antwort, () => ruhe.CancelAfter(leerlauf), ruhe.Token).ConfigureAwait(false))
                {
                    if (Netz.Nutzlast(z) is not { } n || Wert.Versuche(n) is not { } w) continue;
                    switch (w["type"].Text)
                    {
                        case "ping": continue;
                        case "error": throw Fehler(0, n);
                        case "message_start": lock (sperre) { if (w["message"]["model"].Wort is { } m) benutzt = m; geprueft = (k, null); } break;
                        case "message_stop": fertig = true; break;
                    }
                    melde(new Laufereignis.Strom(w));
                }
                halt.ThrowIfCancellationRequested();
                if (!fertig) throw new Lauffehler("netz", "Die Verbindung riss mitten in der Antwort ab.");
                return;
            }
        }
    }

    /// <summary>Verzweigt nach Status und Fehlerart, nie nach dem Wortlaut.</summary>
    internal static Lauffehler Fehler(int status, string text) => (status, Wert.Versuche(text)?["error"]["type"].Text ?? "") switch
    {
        (401, _) or (_, "authentication_error") => new("", "Der API-Schlüssel wird nicht angenommen. Bitte prüfen Sie ihn in der Einrichtung."),
        (402, _) or (_, "billing_error") => new("", "Das Guthaben des API-Schlüssels ist aufgebraucht. Feste Befehle gehen weiterhin."),
        (403, _) or (_, "permission_error") => new("", "Der API-Schlüssel darf dieses Modell nicht benutzen."),
        (404, _) or (_, "not_found_error") => new("", "Das Modell ist für diesen API-Schlüssel nicht freigeschaltet."),
        (413, _) or (_, "request_too_large") => new("", "Die Anfrage ist zu groß. Bitte ein kleineres Bild oder weniger Text."),
        (429, _) or (_, "rate_limit_error") => Lauffehler.Kontingent,
        (529, _) or (_, "overloaded_error") => new("overloaded", "Der Dienst ist gerade überlastet."),
        (400, _) or (_, "invalid_request_error") => new("", "Der Dienst hat die Anfrage abgelehnt. Falls das bleibt: Für dieses Modell muss im Konto die übliche Datenaufbewahrung von 30 Tagen erlaubt sein."),
        _ => new("dienst", "Der Dienst antwortet gerade nicht richtig.")
    };
}

public static class Netz
{
    /// <summary>Eine Leitung für alles, damit die Verbindung offen bleibt und der nächste Satz ohne neuen Handschlag hinausgeht. Keine Kekse, keine Umleitungen.</summary>
    public static SocketsHttpHandler Neu() => new() { UseCookies = false, AllowAutoRedirect = false, AutomaticDecompression = DecompressionMethods.None, ConnectTimeout = TimeSpan.FromSeconds(10), PooledConnectionIdleTimeout = TimeSpan.FromMinutes(5) };

    /// <summary>Antwort eines Servers als Folge von Zeilen (Server-Sent Events).</summary>
    public static async IAsyncEnumerable<string> Zeilen(HttpResponseMessage a, Action lebt, [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken halt)
    {
        using var l = new StreamReader(await a.Content.ReadAsStreamAsync(halt).ConfigureAwait(false));
        while (true)
        {
            string? z;
            try { z = await l.ReadLineAsync(halt).ConfigureAwait(false); }
            catch (Exception e) when (e is IOException or HttpRequestException) { throw new Lauffehler("netz", "Die Verbindung riss mitten in der Antwort ab."); }
            if (z is null) yield break;
            lebt();
            yield return z;
        }
    }
    /// <summary>Nutzlast einer SSE-Zeile (<c>data: …</c>). Kommentare, Ereignisnamen und Leerzeilen liefern nichts.</summary>
    public static string? Nutzlast(string z) => !z.StartsWith("data:", StringComparison.Ordinal) ? null : z.Length > 5 && z[5] == ' ' ? z[6..] : z[5..];

    /// <summary>Rest einer Antwort als Text, gedeckelt.</summary>
    public static async Task<string> Alles(HttpResponseMessage a, CancellationToken halt, int hoechstens = 20_000)
    {
        try
        {
            using var s = await a.Content.ReadAsStreamAsync(halt).ConfigureAwait(false);
            var b = new byte[hoechstens];
            var n = await s.ReadAtLeastAsync(b, hoechstens, false, halt).ConfigureAwait(false);
            return System.Text.Encoding.UTF8.GetString(b, 0, n);
        }
        catch (Exception e) when (e is IOException or HttpRequestException) { return ""; }
    }
}

using System.Net;
using System.Text;

namespace Leo.Proben;

/// <summary>Sammelt, was zur Seite ginge.</summary>
sealed class Sammler
{
    private readonly List<(string Name, Wert Daten)> alles = [];
    public void Nimm(string n, Wert d) { lock (alles) alles.Add((n, d)); }
    public List<(string Name, Wert Daten)> Stand { get { lock (alles) return [.. alles]; } }
    private IEnumerable<Wert> Strom => Stand.Where(x => x.Name == "verstand.strom").SelectMany(x => x.Daten["e"].Elemente);
    public string Text => string.Concat(Strom.Select(e => e["delta"]["text"].Text));
    public List<string?> Arten => [.. Strom.Select(e => e["type"].Text)];
    public Wert Erstes(Func<Wert, bool> f) => Strom.FirstOrDefault(f);
    public async Task<Wert> Warte(string n, string? lauf = null, double sek = 15)
    {
        for (var bis = DateTime.UtcNow.AddSeconds(sek); DateTime.UtcNow < bis; await Task.Delay(5))
            foreach (var (name, d) in Stand) if (name == n && (lauf is null || d["lauf"].Text == lauf)) return d;
        throw new TimeoutException(n);
    }
    public async Task<Wert> Ende(string? lauf = null) => (await Warte("verstand.ende", lauf))["fehler"];
}

/// <summary>Antwortet mit vorbereiteten Zeilen und merkt sich, was hinausging.</summary>
sealed class FalscherDienst(params FalscherDienst.Antwort[] plan) : HttpMessageHandler
{
    public sealed record Antwort(int Status = 200, string[]? Zeilen = null, bool Haengt = false, bool Weg = false);
    private int stelle;
    public readonly List<(HttpRequestMessage Anfrage, Wert Koerper)> Anfragen = [];
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage a, CancellationToken c)
    {
        Anfragen.Add((a, a.Content is null ? default : Wert.Lies(await a.Content.ReadAsByteArrayAsync(c))));
        var r = plan[Math.Min(stelle++, plan.Length - 1)];
        if (r.Weg) throw new HttpRequestException("weg");
        var d = Encoding.UTF8.GetBytes(string.Join('\n', r.Zeilen ?? []) + "\n");
        return new HttpResponseMessage((HttpStatusCode)r.Status) { Content = r.Haengt ? new StreamContent(new Hänger(d)) : new ByteArrayContent(d) };
    }
    private sealed class Hänger(byte[] d) : MemoryStream(d)
    {
        public override async ValueTask<int> ReadAsync(Memory<byte> b, CancellationToken c = default) { var n = await base.ReadAsync(b, c); if (n == 0) await Task.Delay(-1, c); return n; }
        public override Task<int> ReadAsync(byte[] b, int o, int n, CancellationToken c) => ReadAsync(b.AsMemory(o, n), c).AsTask();
    }
    public static string[] Text(string t, string modell = "claude-opus-5-6") =>
        ["event: message_start", $$$"""data: {"type":"message_start","message":{"model":"{{{modell}}}","content":[]}}""", "", ": still", """data: {"type":"ping"}""", """data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}""",
         .. t.Split(' ').Select(w => $$$"""data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"{{{w}}} "}}"""),
         """data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}""", """data: {"type":"message_stop"}"""];
}

public class SchluesselProben
{
    private static readonly Wert frage = Wert.Lies("""{"stabil":"Du bist Leo.","wechselnd":"STAND: Montag","messages":[{"role":"user","content":"Hallo"}],"effort":"low","websuche":true,"tools":[{"name":"aufgabe","description":"x","input_schema":{"type":"object","properties":{"text":{"type":"string"}}}}]}""");
    private static (Verstand, Schluesselquelle, Sammler) Bau(FalscherDienst d, string? schluessel = "geheim")
    {
        var s = new Sammler();
        var q = new Schluesselquelle(() => schluessel, d, warte: (_, _) => Task.CompletedTask);
        return (new Verstand([q], s.Nimm), q, s);
    }

    [Fact] public async Task StromUndKoerper()
    {
        var d = new FalscherDienst(new FalscherDienst.Antwort(Zeilen: FalscherDienst.Text("Guten Abend.")));
        var (v, q, s) = Bau(d);
        var r = await v.Senden("1", frage);
        Assert.Equal("schluessel", r["art"].Text); Assert.Equal("seite", r["schleife"].Text);
        Assert.True((await s.Ende()).IstNichts);
        Assert.Equal("Guten Abend. ", s.Text);
        Assert.DoesNotContain("ping", s.Arten); Assert.Equal("message_stop", s.Arten[^1]);
        var (a, k) = d.Anfragen[0];
        Assert.Equal("geheim", a.Headers.GetValues("x-api-key").Single());
        Assert.Equal("https://api.anthropic.com/v1/messages", a.RequestUri!.ToString());
        Assert.True(k["stream"].Ja); Assert.Equal("low", k["output_config"]["effort"].Text); Assert.Equal("adaptive", k["thinking"]["type"].Text);
        Assert.Equal("1h", k["system"][0]["cache_control"]["ttl"].Text); Assert.Equal("STAND: Montag", k["system"][1]["text"].Text); Assert.True(k["system"][1]["cache_control"].IstNichts);
        Assert.True(k["tools"][0]["eager_input_streaming"].Ja); Assert.Equal("web_search", k["tools"][1]["name"].Text);
        foreach (var f in new[] { "temperature", "top_p", "tool_choice", "stabil" }) Assert.True(k[f].IstNichts, f);
        var st = await q.Stand();
        Assert.Equal("Claude Opus 5.6", st.Name); Assert.True(st.Bereit);
        Assert.DoesNotContain(s.Stand, x => x.Daten.Json().Contains("geheim"));          // Der Schlüssel kommt nie in die Seite.
    }

    [Theory]
    [InlineData(429, "rate_limit_error", "rate_limited", "Kontingent")]
    [InlineData(401, "authentication_error", "", "API-Schlüssel")]
    [InlineData(529, "overloaded_error", "overloaded", "überlastet")]
    [InlineData(402, "billing_error", "", "Guthaben")]
    public async Task FehlerWerdenZuSaetzen(int status, string art, string code, string satz)
    {
        var (v, _, s) = Bau(new FalscherDienst(new FalscherDienst.Antwort(status, [$$$"""{"type":"error","error":{"type":"{{{art}}}","message":"x"}}"""])));
        await v.Senden("1", frage);
        var f = await s.Ende();
        Assert.Equal(code, f["code"].Text); Assert.Contains(satz, f["satz"].Text);
    }

    [Fact] public async Task EinmalNeuNachUeberlastUndAbriss()
    {
        foreach (var erst in new FalscherDienst.Antwort[] { new(529, ["{}"]), new(Weg: true) })
        {
            var d = new FalscherDienst(erst, new FalscherDienst.Antwort(Zeilen: FalscherDienst.Text("Da.")));
            var (v, _, s) = Bau(d);
            await v.Senden("1", frage);
            Assert.True((await s.Ende()).IstNichts); Assert.Equal(2, d.Anfragen.Count); Assert.Equal("Da. ", s.Text);
        }
    }

    [Fact] public async Task AbrissHaltUndAnderesModell()
    {
        var (v, _, s) = Bau(new FalscherDienst(new FalscherDienst.Antwort(Zeilen: FalscherDienst.Text("Halb")[..^1])));
        await v.Senden("1", frage);
        Assert.Equal("netz", (await s.Ende())["code"].Text);

        (v, _, s) = Bau(new FalscherDienst(new FalscherDienst.Antwort(Zeilen: FalscherDienst.Text("Eins zwei")[..8], Haengt: true)));
        await v.Senden("1", frage); await s.Warte("verstand.strom"); v.Halt("1");
        Assert.Equal("cancelled", (await s.Ende())["code"].Text);

        var d = new FalscherDienst(new FalscherDienst.Antwort(404, ["""{"error":{"type":"not_found_error"}}"""]), new FalscherDienst.Antwort(Zeilen: FalscherDienst.Text("Ja", "claude-sonnet-5-6")));
        (v, var q, s) = Bau(d);
        await v.Senden("1", frage); await s.Ende();
        Assert.Equal(Schluesselquelle.Modelle, d.Anfragen.Select(a => a.Koerper["model"].Text));
        Assert.Equal("Claude Sonnet 5.6", (await q.Stand()).Name);                        // Genannt wird das wirklich benutzte Modell.
    }

    [Fact] public async Task OhneSchluessel()
    {
        var (v, _, _) = Bau(new FalscherDienst(new FalscherDienst.Antwort()), null);
        Assert.False((await v.Stand()).Bereit); Assert.Equal("", (await v.Stand()).Art);
        Assert.Equal("nicht_da", (await Assert.ThrowsAsync<LeoFehler>(() => v.Senden("1", frage))).Code);
        Assert.Equal("Claude Haiku 5.5", Modellname.Lesbar("claude-haiku-5-5")); Assert.Equal("Claude Opus 4.1", Modellname.Lesbar("claude-opus-4-1-20250805")); Assert.Equal("etwas", Modellname.Lesbar("etwas"));
    }
}

public sealed class ClaudeCodeProben : IDisposable
{
    private readonly string ordner = Directory.CreateTempSubdirectory("ion cc ü").FullName;
    private static string Programm => Path.Combine(AppContext.BaseDirectory, OperatingSystem.IsWindows() ? "claude.exe" : "claude");
    public void Dispose() { for (var i = 0; i < 20; i++) try { Directory.Delete(ordner, true); return; } catch (IOException) { Thread.Sleep(100); } }

    private (Verstand, ClaudeCodeQuelle, Sammler) Bau()
    {
        var s = new Sammler();
        var u = new Dictionary<string, string> { ["LEO_ATTRAPPE"] = ordner };
        foreach (var k in new[] { "PATH", "SystemRoot", "DOTNET_ROOT", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "ProgramFiles", "HOME" }) if (Environment.GetEnvironmentVariable(k) is { } w) u[k] = w;
        var q = new ClaudeCodeQuelle(Path.Combine(ordner, "leer"), [Programm], u);
        return (new Verstand([q], s.Nimm), q, s);
    }
    private static Wert Frage(string t, (string, string)[]? vor = null, string stand = "STAND: Montag\nAUFGABEN: keine")
    {
        List<Wert> n = [];
        foreach (var (a, b) in vor ?? []) { n.Add(Wert.O(("role", "user"), ("content", a))); n.Add(Wert.O(("role", "assistant"), ("content", b))); }
        n.Add(Wert.O(("role", "user"), ("content", t)));
        return Wert.O(("stabil", "Du bist Leo. „Sir“ & \"Co\" \\ 100 %"), ("wechselnd", stand), ("tools", Wert.L(Wert.O(("name", "aufgabe"), ("description", "x")))), ("messages", n));
    }
    private string[] Akten(string art) => [.. Directory.GetFiles(ordner, art + ".*").Select(f => { using var s = new StreamReader(new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)); return s.ReadToEnd(); })];

    [Fact] public async Task GespraechBleibtImSelbenVorgang()
    {
        var (v, q, s) = Bau();
        using var _q = q;
        Assert.Equal("dort", (await v.Senden("1", Frage("Hallo")))["schleife"].Text);
        Assert.True((await s.Ende("1")).IstNichts); Assert.Equal("Guten Abend, schöner Gruß.", s.Text);
        await v.Senden("2", Frage("Und morgen?", [("Hallo", "Guten Abend, schöner Gruß.")], "STAND: Montag\nAUFGABEN: Milch")); await s.Ende("2");
        var e = Akten("ein");
        Assert.Single(e);                                                                // ein Vorgang für beide Sätze
        Assert.Equal(2, e[0].Split("STAND: Montag").Length);                             // Unveränderte Zeilen gehen nur einmal hinaus.
        Assert.Contains("AUFGABEN: Milch", e[0]); Assert.DoesNotContain("bisher", e[0]);
        // Dazwischen hat die Seite etwas ohne Modell erledigt und die letzte Antwort nur halb vorgelesen.
        await v.Senden("3", Frage("Weiter", [("Hallo", "Guten Abend, schöner Gruß."), ("Und morgen?", "Guten"), ("Weck mich um sieben", "Wecker steht.")])); await s.Ende("3");
        Assert.Contains("Weck mich um sieben", Akten("ein")[0]); Assert.Contains("wirklich gesagt wurde nur", Akten("ein")[0]);
        Assert.Equal("Claude Opus 5.6 über Claude Code", (await q.Stand()).Name);
        // Die Anweisung geht über eine Datei, die danach wieder weg ist.
        Assert.StartsWith("Du bist Leo. „Sir“ & \"Co\" \\ 100 %", Akten("regeln")[0]); Assert.DoesNotContain("Du bist Leo", Akten("args")[0]);
        q.Dispose();
        Assert.Empty(Directory.GetFiles(Path.Combine(ordner, "leer")));
    }

    /// <summary>Programmieren läuft neben dem Gespräch: eigener Vorgang, eigene Anweisung, kein Netz, gründlicher, und das Gespräch bleibt, wo es war.</summary>
    [Fact] public async Task EigenerAuftragNebenDemGespraech()
    {
        var (v, q, s) = Bau();
        using var _q = q;
        await v.Senden("1", Frage("Hallo")); await s.Ende("1");
        await v.Senden("2", Wert.Lies("""{"eigen":true,"stabil":"Du programmierst.","wechselnd":"","effort":"medium","websuche":false,"tools":[{"name":"projekt_lesen","description":"x"}],"messages":[{"role":"user","content":"WERKZEUG"}]}"""));
        var w = await s.Warte("verstand.werkzeug"); Assert.Equal("2", w["lauf"].Text);
        // Während der Auftrag auf sein Werkzeug wartet, wird weitergeredet.
        await v.Senden("3", Frage("Und jetzt?", [("Hallo", "Guten Abend, schöner Gruß.")])); Assert.True((await s.Ende("3")).IstNichts);
        v.Antwort("2", "tu1", "Milch", false); Assert.True((await s.Ende("2")).IstNichts);
        var e = Akten("ein"); Assert.Equal(2, e.Length);
        Assert.Contains(e, x => x.Contains("Hallo") && x.Contains("Und jetzt?") && !x.Contains("WERKZEUG"));
        Assert.Contains(Akten("args"), x => x.Contains("medium") && !x.Contains("WebSearch"));
        Assert.Contains(Akten("regeln"), x => x.StartsWith("Du programmierst.") && !x.Contains("Du bist Leo"));
    }

    [Fact] public async Task WerkzeugQuellenUndSchalter()
    {
        var (v, q, s) = Bau();
        using var _q = q;
        await v.Senden("1", Frage("WERKZEUG"));
        var w = await s.Warte("verstand.werkzeug");
        Assert.Equal("aufgabe", w["name"].Text); Assert.Equal("Milch", w["eingabe"]["text"].Text); Assert.Equal("tu1", w["id"].Text); Assert.Equal("Ich sehe nach. ", s.Text);
        v.Antwort("1", "tu1", "Milch ist notiert", false);
        Assert.True((await s.Ende("1")).IstNichts); Assert.Equal("Ich sehe nach. Milch steht drauf.", s.Text);
        Assert.Contains("\"tools\"", Akten("ein")[0]);
        var a = Akten("args")[0].Split('\n').ToList();
        Assert.Equal("WebSearch", a[a.IndexOf("--tools") + 1]); Assert.Equal("mcp__ion,WebSearch", a[a.IndexOf("--allowedTools") + 1]); Assert.Equal("", a[a.IndexOf("--setting-sources") + 1]);
        Assert.Contains("--strict-mcp-config", a); Assert.DoesNotContain("--disable-slash-commands", a);      // Unbekannte Schalter bleiben weg.
        await v.Senden("2", Wert.Lies("""{"einzeln":true,"websuche":true,"messages":[{"role":"user","content":"NETZ"}]}""")); await s.Ende("2");
        Assert.Equal(Wert.Lies("""[{"url":"https://eins.example/a","title":"Eins"},{"url":"https://zwei.example/b","title":"Zwei"}]"""), s.Erstes(e => e["type"].Text == "ion_quellen")["quellen"]);
    }

    [Fact] public async Task UnterbrechenFehlerUndSturz()
    {
        var (v, q, s) = Bau();
        using var _q = q;
        await v.Senden("1", Frage("LANGSAM")); await s.Warte("verstand.strom"); v.Halt("1");
        Assert.Equal("cancelled", (await s.Ende("1"))["code"].Text);
        await Task.Delay(200);
        await v.Senden("2", Frage("Hallo", [("LANGSAM", "Es war")])); Assert.True((await s.Ende("2")).IstNichts);
        Assert.Single(Akten("ein"));                                                     // derselbe Vorgang redet weiter
        await v.Senden("3", Frage("KAPUTT")); Assert.Contains("Guthaben", (await s.Ende("3"))["satz"].Text);
        await v.Senden("4", Frage("STURZ")); Assert.Equal("dienst", (await s.Ende("4"))["code"].Text);
        await v.Senden("5", Frage("Hallo")); Assert.True((await s.Ende("5")).IstNichts);
        await v.Senden("6", Frage("UNBEKANNT")); Assert.True((await s.Ende("6")).IstNichts); Assert.EndsWith("Mit dem anderen.", s.Text);
    }

    [Fact] public async Task NichtAngemeldetNichtDaUndSuche()
    {
        File.WriteAllText(Path.Combine(ordner, "abgemeldet"), "");
        var (v, q, _) = Bau();
        using var _q = q;
        var st = await v.Stand();
        Assert.False(st.Bereit); Assert.Equal("claude-code", st.Art); Assert.Contains("nicht angemeldet", st.Hinweis);
        using var leer = new ClaudeCodeQuelle(ordner, [Path.Combine(ordner, "gibt es nicht")], new Dictionary<string, string>());
        Assert.Contains("nicht installiert", (await leer.Stand()).Hinweis);
        foreach (var f in new[] { "2.1.9", "2.1.30" }) { var u = Directory.CreateDirectory(Path.Combine(ordner, "claude-code", f, "bin")); File.WriteAllText(Path.Combine(u.FullName, Path.GetFileName(Programm)), "x"); }
        Assert.Contains("2.1.30", ClaudeCodeQuelle.Finde([Path.Combine(ordner, "claude-code") + Path.DirectorySeparatorChar]));
        Assert.Null(ClaudeCodeQuelle.Finde([Path.Combine(ordner, "weg"), Path.Combine(ordner, "auch weg") + Path.DirectorySeparatorChar]));
    }

    /// <summary>Mit dem echten Claude Code gegen einen nachgestellten Dienst auf diesem Rechner, nur wenn <c>LEO_PROBE_CLAUDE</c> gesetzt ist.</summary>
    [Fact] public async Task EchtesClaudeCode()
    {
        if (Environment.GetEnvironmentVariable("LEO_PROBE_CLAUDE") is not { Length: > 0 } pfad) return;
        using var dienst = new HttpListener();
        dienst.Prefixes.Add("http://127.0.0.1:18765/"); dienst.Start();
        List<Wert> kamen = [];
        _ = Task.Run(async () =>
        {
            while (dienst.IsListening)
            {
                var c = await dienst.GetContextAsync();
                var k = Wert.Versuche(new StreamReader(c.Request.InputStream).ReadToEnd()) ?? default;
                lock (kamen) kamen.Add(k);
                c.Response.ContentType = "text/event-stream";
                var b = Encoding.UTF8.GetBytes(string.Join("\n\n", """data: {"type":"message_start","message":{"id":"m1","type":"message","role":"assistant","model":"claude-opus-5-6","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":1,"output_tokens":1}}}""", """data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}""",
                    """data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Guten Abend."}}""", """data: {"type":"content_block_stop","index":0}""", """data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":3}}""", """data: {"type":"message_stop"}""", "").Replace("data: {\"type\":\"", "event: ART\ndata: {\"type\":\""));
                b = Encoding.UTF8.GetBytes(System.Text.RegularExpressions.Regex.Replace(Encoding.UTF8.GetString(b), "event: ART\ndata: {\"type\":\"([a-z_]+)", m => m.Value.Replace("ART", m.Groups[1].Value)));
                c.Response.OutputStream.Write(b); c.Response.Close();
            }
        });
        var s = new Sammler();
        using var q = new ClaudeCodeQuelle(Path.Combine(ordner, "leer"), [pfad], new Dictionary<string, string> { ["HOME"] = ordner, ["PATH"] = Environment.GetEnvironmentVariable("PATH")!, ["ANTHROPIC_BASE_URL"] = "http://127.0.0.1:18765", ["ANTHROPIC_API_KEY"] = "test", ["NO_PROXY"] = "127.0.0.1", ["DISABLE_AUTOUPDATER"] = "1", ["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"] = "1" });
        var v = new Verstand([q], s.Nimm);
        await v.Senden("1", Frage("Hallo"));
        Assert.True((await s.Ende("1")) is { IstNichts: true }, string.Join(' ', s.Stand)); Assert.Equal("Guten Abend.", s.Text);
        lock (kamen) Assert.Contains(kamen, k => k["system"].Json().Contains("Du bist Leo.") && k["tools"].Json().Contains("mcp__ion__aufgabe"));
    }
}

namespace Leo.Proben;

public class OpenAIProben
{
    private static readonly Wert frage = Wert.Lies("""{"stabil":"Du bist Leo.","wechselnd":"STAND: Montag","messages":[{"role":"user","content":"Hallo"},{"role":"assistant","content":"Guten Tag."},{"role":"user","content":"Wie geht es?"}],"effort":"low","websuche":true,"tools":[{"name":"aufgabe","description":"x","input_schema":{"type":"object","properties":{"text":{"type":"string"}}}}]}""");
    private static Wert Mit(params (string, Wert)[] dazu) { var t = frage.Json(); foreach (var (k, v) in dazu) t = $"{t[..^1]},\"{k}\":{v.Json(true)}}}"; return Wert.Lies(t); }
    private static (Verstand, OpenAIQuelle, Sammler) Bau(FalscherDienst d, string? schluessel = "sk-geheim", Kostenbuch? buch = null)
    {
        var s = new Sammler();
        var q = new OpenAIQuelle(buch ?? new Kostenbuch(null), () => schluessel, d, warte: (_, _) => Task.CompletedTask);
        return (new Verstand([q], s.Nimm), q, s);
    }
    private static string[] Strom(params string[] l) => [.. l.SelectMany(x => new[] { "event: x", "data: " + x, "" })];
    private static string[] Text(string t, string modell = "gpt-6.1-terra") => Strom([
        $$$"""{"type":"response.created","response":{"id":"r","model":"{{{modell}}}"}}""", """{"type":"response.output_item.added","output_index":0,"item":{"type":"reasoning","id":"rs"}}""",
        """{"type":"response.output_item.done","output_index":0,"item":{"type":"reasoning","id":"rs","encrypted_content":"GEDANKE"}}""",
        """{"type":"response.output_item.added","output_index":1,"item":{"type":"message","id":"m","role":"assistant","phase":"final_answer","content":[]}}""",
        .. t.Split(' ').Select(w => $$$"""{"type":"response.output_text.delta","output_index":1,"content_index":0,"item_id":"m","delta":"{{{w}}} "}"""),
        $$$"""{"type":"response.output_item.done","output_index":1,"item":{"type":"message","id":"m","role":"assistant","content":[{"type":"output_text","text":"{{{t}}}"}]}}""",
        $$$$"""{"type":"response.completed","response":{"model":"{{{{modell}}}}","usage":{"input_tokens":10000,"input_tokens_details":{"cached_tokens":8000,"cache_write_tokens":0},"output_tokens":100}}}"""]);
    private static FalscherDienst Dienst(params string[][] l) => new([.. l.Select(z => new FalscherDienst.Antwort(Zeilen: z))]);
    private static List<Wert> Alles(Sammler s) => [.. s.Stand.Where(x => x.Name == "verstand.strom").SelectMany(x => x.Daten["e"].Elemente)];

    [Fact] public async Task StromUndKoerper()
    {
        var d = Dienst(Text("Guten Abend."));
        var (v, q, s) = Bau(d);
        var r = await v.Senden("1", frage);
        Assert.Equal("openai", r["art"].Text); Assert.Equal("seite", r["schleife"].Text); Assert.Equal("openai", r["gehirn"].Text);
        Assert.True((await s.Ende()).IstNichts);
        Assert.Equal("Guten Abend. ", s.Text);
        Assert.Equal(["message_start", "content_block_start", "content_block_delta", "content_block_delta", "content_block_stop", "message_delta", "message_stop"], s.Arten);
        var (a, k) = d.Anfragen[0];
        Assert.Equal("Bearer sk-geheim", a.Headers.Authorization!.ToString()); Assert.Equal("https://api.openai.com/v1/responses", a.RequestUri!.ToString());
        Assert.Equal("gpt-6.1-terra", k["model"].Text); Assert.True(k["store"].Ja == false); Assert.True(k["stream"].Ja); Assert.Equal("low", k["reasoning"]["effort"].Text); Assert.Equal("low", k["text"]["verbosity"].Text);
        // Das Beständige mit Marke zuerst, das Veränderliche direkt vor der Frage.
        Assert.Equal("Du bist Leo.", k["input"][0]["content"][0]["text"].Text); Assert.Equal("explicit", k["input"][0]["content"][0]["prompt_cache_breakpoint"]["mode"].Text);
        Assert.Equal(["developer", "user", "assistant", "developer", "user"], k["input"].Elemente.Select(x => x["role"].Text)); Assert.Equal("STAND: Montag", k["input"][3]["content"].Text);
        Assert.Equal("function", k["tools"][0]["type"].Text); Assert.Equal("object", k["tools"][0]["parameters"]["type"].Text); Assert.Equal("web_search", k["tools"][1]["type"].Text);
        foreach (var f in new[] { "stabil", "messages", "effort", "gehirn" }) Assert.True(k[f].IstNichts, f);
        var st = await q.Stand();
        Assert.Equal("GPT-6.1 Terra", st.Name); Assert.True(st.Bereit);
        Assert.DoesNotContain(s.Stand, x => x.Daten.Json().Contains("geheim"));          // Der Schlüssel kommt nie in die Seite.
        Assert.Equal(0.0029, q.Buch.Heute.Dollar, 9);
    }

    [Fact] public async Task WerkzeugUndRueckweg()
    {
        var (v, _, s) = Bau(Dienst(Strom("""{"type":"response.created","response":{"model":"gpt-6.1-terra"}}""", """{"type":"response.output_item.done","output_index":0,"item":{"type":"reasoning","id":"rs","encrypted_content":"GEDANKE"}}""",
            """{"type":"response.output_item.added","output_index":1,"item":{"type":"message","phase":"commentary","id":"m0"}}""", """{"type":"response.output_text.delta","output_index":1,"delta":"Ich sehe nach."}""",
            """{"type":"response.output_item.done","output_index":1,"item":{"type":"message","phase":"commentary","id":"m0","content":[{"type":"output_text","text":"Ich sehe nach."}]}}""",
            """{"type":"response.output_item.added","output_index":2,"item":{"type":"function_call","id":"fc","call_id":"c1","name":"aufgabe","arguments":""}}""",
            """{"type":"response.function_call_arguments.delta","output_index":2,"delta":"{\"text\":"}""", """{"type":"response.function_call_arguments.delta","output_index":2,"delta":"\"Milch\"}"}""",
            """{"type":"response.output_item.done","output_index":2,"item":{"type":"function_call","id":"fc","call_id":"c1","name":"aufgabe","arguments":"{\"text\":\"Milch\"}"}}""",
            """{"type":"response.completed","response":{"model":"gpt-6.1-terra","usage":{"input_tokens":10,"output_tokens":5}}}""")));
        await v.Senden("1", frage);
        await s.Ende();
        var l = Alles(s);
        Assert.Equal("", s.Text);          // Ein Zwischenruf wird nicht vorgelesen.
        var w = l.First(x => x["content_block"]["type"].Text == "tool_use")["content_block"];
        Assert.Equal("c1", w["id"].Text); Assert.Equal("aufgabe", w["name"].Text);
        Assert.Equal("""{"text":"Milch"}""", string.Concat(l.Select(x => x["delta"]["partial_json"].Text)));
        Assert.Equal("tool_use", l.First(x => x["type"].Text == "message_delta")["delta"]["stop_reason"].Text);
        var eigen = l.First(x => x["content_block"]["type"].Text == "openai")["content_block"];
        Assert.Equal(3, eigen["ausgabe"].Elemente.Count);
        // So schickt die Seite es mit dem Ergebnis zurück: die Gedanken reisen unverändert mit, das Ergebnis trägt dieselbe Kennung.
        var zurueck = Wert.O(("wechselnd", "STAND"), ("messages", Wert.L(Wert.O(("role", "user"), ("content", "Milch")), Wert.O(("role", "assistant"), ("content", Wert.L(w, eigen))),
            Wert.O(("role", "user"), ("content", Wert.L(Wert.O(("type", "tool_result"), ("tool_use_id", "c1"), ("content", "Notiert."))))))));
        var k = OpenAIQuelle.Koerper(zurueck, "m")["input"];
        Assert.Equal(["developer", "user", "reasoning", "message", "function_call", "function_call_output"], k.Elemente.Select(x => x["type"].Text ?? x["role"].Text));
        Assert.Equal("GEDANKE", k[2]["encrypted_content"].Text); Assert.Equal("c1", k[5]["call_id"].Text); Assert.Equal("Notiert.", k[5]["output"].Text);
        Assert.DoesNotContain("GEDANKE", Schluesselquelle.Koerper(zurueck, "m").Json());          // Claude bekommt davon nichts zu sehen.
    }

    [Fact] public void BildUndFremderVerlauf()
    {
        var k = OpenAIQuelle.Koerper(Wert.Lies("""{"einzeln":true,"messages":[{"role":"user","content":[{"type":"image","source":{"type":"base64","media_type":"image/png","data":"QUJD"}},{"type":"text","text":"Was ist das?"}]},{"role":"assistant","content":[{"type":"text","text":"Ich suche."},{"type":"tool_use","id":"t1","name":"x","input":{"a":1}}]},{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"weg","is_error":true}]}]}"""), "m");
        Assert.Equal("data:image/png;base64,QUJD", k["input"][0]["content"][0]["image_url"].Text); Assert.Equal("input_text", k["input"][0]["content"][1]["type"].Text);
        Assert.Equal("assistant", k["input"][1]["role"].Text); Assert.Equal("""{"a":1}""", k["input"][2]["arguments"].Text); Assert.Equal("Fehler: weg", k["input"][3]["output"].Text); Assert.Equal("medium", k["text"]["verbosity"].Text);
    }

    [Fact] public async Task SucheMitQuellen()
    {
        var (v, q, s) = Bau(Dienst(Strom("""{"type":"response.created","response":{"model":"gpt-6.1-terra"}}""", """{"type":"response.output_item.added","output_index":0,"item":{"type":"web_search_call","id":"ws"}}""",
            """{"type":"response.output_item.done","output_index":0,"item":{"type":"web_search_call","id":"ws","action":{"type":"search","query":"Wetter","sources":[{"type":"url","url":"https://a.test/1"}]}}}""",
            """{"type":"response.output_text.delta","output_index":1,"delta":"Sonnig."}""", """{"type":"response.output_text.annotation.added","output_index":1,"annotation":{"type":"url_citation","url":"https://a.test/1","title":"A"}}""",
            """{"type":"response.completed","response":{"usage":{"input_tokens":0,"output_tokens":0}}}""")));
        await v.Senden("1", frage);
        await s.Ende();
        var l = Alles(s);
        Assert.Equal("https://a.test/1", l.First(x => x["type"].Text == "ion_quellen")["quellen"][0]["url"].Text);
        Assert.Equal("A", l.First(x => x["delta"]["type"].Text == "citations_delta")["delta"]["citation"]["title"].Text);
        Assert.Equal("""{"query":"Wetter"}""", string.Concat(l.Select(x => x["delta"]["partial_json"].Text)));
        Assert.Equal("Sonnig.", s.Text); Assert.Equal(0.01, q.Buch.Heute.Dollar, 9);
    }

    [Theory]
    [InlineData(429, "insufficient_quota", "guthaben")]
    [InlineData(401, "invalid_api_key", "schluessel")]
    [InlineData(429, "rate_limit_exceeded", "rate_limited")]
    [InlineData(503, "x", "dienst")]
    public async Task FehlerWerdenZuSaetzen(int status, string kennung, string code)
    {
        var (v, _, s) = Bau(new FalscherDienst(new FalscherDienst.Antwort(status, [$$$"""{"error":{"code":"{{{kennung}}}","type":"invalid_request_error","message":"sk-geheim ist falsch"}}"""])));
        await v.Senden("1", frage);
        var f = await s.Ende();
        Assert.Equal(code, f["code"].Text); Assert.DoesNotContain("geheim", f.Json());          // Der Wortlaut des Dienstes bleibt draußen.
    }

    /// <summary>So antwortet OpenAI wirklich, wenn das Konto leer ist: erst angenommen (200), dann im Strom abgewiesen.</summary>
    [Fact] public async Task LeeresGuthabenImStromKostetNichts()
    {
        var leer = Strom("""{"type":"response.created","response":{"model":"gpt-6.1-terra"}}""", """{"type":"error","error":{"type":"insufficient_quota","code":"credit_balance_exhausted","param":null,"message":"You have no credits remaining."}}""");
        var (v, q, s) = Bau(Dienst(leer));
        await v.Senden("1", frage);
        Assert.Equal("guthaben", (await s.Ende())["code"].Text);
        Assert.Equal(0, q.Buch.Heute.Dollar); Assert.Equal(0, q.Buch.Heute.Anfragen);
        var st = await q.Stand(); Assert.False(st.Bereit); Assert.Contains("Guthaben", st.Hinweis);
        q.Nochmal(); Assert.True((await q.Stand()).Bereit);
    }

    [Fact] public async Task AnderesModellUndEinfacheAnfrage()
    {
        var d = new FalscherDienst(new(404, ["""{"error":{"code":"model_not_found"}}"""]), new(400, ["""{"error":{"code":"unsupported_parameter","param":"reasoning.effort"}}"""]), new(Zeilen: Text("Ja", "gpt-6.2-sol")));
        var (v, q, s) = Bau(d);
        await v.Senden("1", frage);
        Assert.True((await s.Ende()).IstNichts);
        Assert.Equal(["gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.2-sol"], d.Anfragen.Select(a => a.Koerper["model"].Text));
        Assert.True(d.Anfragen[2].Koerper["reasoning"].IstNichts); Assert.True(d.Anfragen[2].Koerper["input"][0]["content"][0]["prompt_cache_breakpoint"].IstNichts);
        Assert.Equal("GPT-6.2 Sol", (await q.Stand()).Name);
    }

    [Fact] public async Task TageslimitUndAbbruch()
    {
        var buch = new Kostenbuch(null);
        buch.Stelle(Wert.O(("grenze", 0.001)));
        var d = new FalscherDienst(new FalscherDienst.Antwort(Zeilen: Text("Halb fertig")[..15], Haengt: true));
        var (v, q, s) = Bau(d, buch: buch);
        await v.Senden("1", frage);
        await s.Warte("verstand.strom");
        v.Halt("1");
        Assert.Equal("cancelled", (await s.Ende())["code"].Text);
        Assert.Equal(1, buch.Heute.Anfragen); Assert.True(buch.Heute.Geschaetzt); Assert.True(buch.Heute.Dollar > 0);          // Auch Abgebrochenes kostet.
        buch.Buche("gpt-6.1-terra", Wert.O(("input_tokens", 1000), ("output_tokens", 1000)), 0);
        var st = await q.Stand();
        Assert.False(st.Bereit); Assert.Contains("Tageslimit", st.Hinweis);
        Assert.Contains("Tageslimit", (await Assert.ThrowsAsync<LeoFehler>(() => v.Senden("2", frage))).Message);
        Assert.Single(d.Anfragen);          // Über dem Limit geht nichts hinaus.
    }

    [Fact] public async Task BeideGehirne()
    {
        var s = new Sammler();
        var buch = new Kostenbuch(null);
        var v = new Verstand([new Schluesselquelle(() => "a", Dienst(FalscherDienst.Text("Von Claude")), warte: (_, _) => Task.CompletedTask), new OpenAIQuelle(buch, () => "sk-b", Dienst(Text("Von OpenAI")), warte: (_, _) => Task.CompletedTask)], s.Nimm);
        Assert.Equal("claude", (await v.Senden("1", frage))["gehirn"].Text);          // Ohne Wunsch bleibt alles, wie es war.
        Assert.Equal("openai", (await v.Senden("2", Mit(("gehirn", "openai"))))["gehirn"].Text);
        await s.Ende("1"); await s.Ende("2");
        var st = await v.StandAlle();
        Assert.Equal("schluessel", st["art"].Text); Assert.True(st["gehirne"]["openai"]["bereit"].Ja); Assert.True(st["gehirne"]["claude"]["bereit"].Ja);
        // OpenAI fällt aus: Claude übernimmt, außer der Nutzer will ausdrücklich nur ihn.
        buch.Stelle(Wert.O(("grenze", 0)));
        Assert.Equal("claude", (await v.Senden("3", Mit(("gehirn", "openai"))))["gehirn"].Text);
        Assert.Contains("Tageslimit", (await Assert.ThrowsAsync<LeoFehler>(() => v.Senden("4", Mit(("gehirn", "openai"), ("nur", true))))).Message);
    }

    [Fact] public void KostenbuchBleibtUndEnthaeltNurZahlen()
    {
        var ordner = Path.Combine(Path.GetTempPath(), "kosten-" + Guid.NewGuid().ToString("N"));
        var datei = Path.Combine(ordner, "kosten.json");
        try
        {
            var b = new Kostenbuch(datei);
            b.Buche("gpt-6-luna", Wert.O(("input_tokens", 1_000_000), ("output_tokens", 1_000_000)), 2);
            b.Stelle(Wert.O(("grenze", 3), ("gespraech", "gpt-6.2-sol")));
            var n = new Kostenbuch(datei);
            Assert.Equal(0.97, n.Heute.Dollar, 9); Assert.Equal(3, n.Grenze); Assert.Equal("gpt-6.2-sol", n.Modell("gespraech"));
            Assert.Throws<LeoFehler>(() => b.Stelle(Wert.O(("grenze", 1000)))); Assert.Throws<LeoFehler>(() => b.Stelle(Wert.O(("stark", "../böse"))));
            Assert.Throws<LeoFehler>(() => OpenAIQuelle.Sauber("geheim")); Assert.Equal("sk-abcdefghijklmnopqrstuvwxyz", OpenAIQuelle.Sauber("  sk-abcdefghijklmnopqrstuvwxyz\n"));
        }
        finally { if (Directory.Exists(ordner)) Directory.Delete(ordner, true); }
    }
}

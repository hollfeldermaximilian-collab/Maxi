using Xunit;

namespace Leo.Proben;

/// <summary>Die Konnektoren des Claude-Kontos an einem nachgestellten Claude Code mit erfundenen Diensten.</summary>
public sealed class KonnektorenProben : IDisposable
{
    private readonly string ordner = Directory.CreateTempSubdirectory("leo ko ü").FullName;
    private static string Programm => Path.Combine(AppContext.BaseDirectory, OperatingSystem.IsWindows() ? "claude.exe" : "claude");
    public void Dispose() { for (var i = 0; i < 20; i++) try { Directory.Delete(ordner, true); return; } catch (IOException) { Thread.Sleep(100); } }

    private Konnektoren Bau(string art = "", double geduld = 15, string? programm = null)
    {
        File.WriteAllText(Path.Combine(ordner, "art"), art);
        var u = new Dictionary<string, string> { ["LEO_ATTRAPPE"] = ordner, ["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"] = "1" };
        foreach (var k in new[] { "PATH", "SystemRoot", "DOTNET_ROOT", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "ProgramFiles", "HOME" }) if (Environment.GetEnvironmentVariable(k) is { } w) u[k] = w;
        return new(new ClaudeCodeQuelle(Path.Combine(ordner, "leer"), [programm ?? Programm], u), null, TimeSpan.FromSeconds(geduld));
    }
    private string[] Akten(string art) => [.. Directory.GetFiles(ordner, art + ".*").Select(f => { using var s = new StreamReader(new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)); return s.ReadToEnd(); })];
    private static Wert Ruf(string server, string werkzeug, string eingabe = "{}", bool ja = false, string lauf = "l") => Wert.O(("server", server), ("werkzeug", werkzeug), ("eingabe", Wert.Lies(eingabe)), ("lauf", lauf), ("bestaetigt", ja));
    private static async Task<string> Kennung(Task<Wert> t) { try { await t; return "ging"; } catch (LeoFehler f) { return f.Code; } }

    [Fact] public async Task StandNenntNurWasVerbundenIst()
    {
        using var k = Bau();
        var s = await k.Stand();
        Assert.True(s["bereit"].Ja);
        Assert.Equal(["Gmail bereit", "AccuWeather® bereit", "Spotify anmelden", "Strava fehler"], s["dienste"].Elemente.Select(d => d["name"].Text + " " + d["stand"].Text));
        Assert.Equal(Wert.L("get_thread", "search_threads", "send_message"), s["dienste"].Elemente[0]["werkzeuge"]);      // Löschen ist nicht vorgesehen.
        Assert.DoesNotContain("--strict-mcp-config", Akten("args")[0]); Assert.Contains("--permission-prompt-tool\nstdio", Akten("args")[0]);
        Assert.DoesNotContain("NONESSENTIAL", Akten("env")[0]); Assert.Contains("ENABLE_TOOL_SEARCH", Akten("env")[0]);
        await k.Stand(); Assert.Single(Akten("args"));
        await k.Stand(true); Assert.Equal(2, Akten("args").Length);                                                     // Frisch heißt: neu geladen.
    }

    [Fact] public async Task RufIstRohUndNurDerEigene()
    {
        using var k = Bau();
        Assert.Equal("Grüße „ß“", (await k.Ruf(Ruf("Gmail", "search_threads", """{"query":"in:inbox / ü"}""")))["content"].Elemente[0]["text"].Text);
        var g = await k.Ruf(Ruf("Gmail", "get_thread", """{"threadId":"GEGLIEDERT"}"""));
        Assert.Equal(1, g["structuredContent"]["a"].Ganz); Assert.Equal("{\"a\":1}", g["content"].Elemente[0]["text"].Text);
        await k.Ruf(Ruf("accuweather", "widgets-current-claude"));
        await Task.WhenAll(Enumerable.Range(0, 5).Select(i => k.Ruf(Ruf("Gmail", "get_thread", $$"""{"threadId":"f{{i}}"}""", false, "l" + i))));
        var e = Akten("ein")[0];
        Assert.Contains("mcp__claude_ai_Gmail__search_threads", e); Assert.Contains("mcp__claude_ai_AccuWeather__widgets-current-claude", e);
        Assert.DoesNotContain("\"type\":\"user\"", e);                                                                 // Kein Modell liest mit.
        Assert.All(e.Split('\n').Where(z => z.Contains("\"fremd\"")), z => Assert.Contains("\"deny\"", z));
    }

    [Fact] public async Task NurDieListeUndVeraenderndesNurMitFreigabe()
    {
        using var k = Bau();
        Assert.Equal("not_in_manifest", await Kennung(k.Ruf(Ruf("Gmail", "trash_thread", ja: true))));
        Assert.Equal("not_in_manifest", await Kennung(k.Ruf(Ruf("fremd", "x", ja: true))));
        Assert.Equal("approval_required", await Kennung(k.Ruf(Ruf("Gmail", "send_message", """{"to":["a@beispiel.test"]}"""))));
        Assert.Empty(Akten("args"));                                                                                     // Bis hierher lief nichts.
        Assert.Equal("ging", await Kennung(k.Ruf(Ruf("Gmail", "send_message", """{"to":["a@beispiel.test"]}""", true))));
    }

    [Fact] public async Task FehlerSindBenannt()
    {
        using var k = Bau();
        foreach (var (e, c) in new[] { ("GETRENNT", "server_not_connected"), ("ABGELAUFEN", "needs_reauth"), ("UNFUG", "tool_error") }) Assert.Equal(c, await Kennung(k.Ruf(Ruf("Gmail", "get_thread", $$"""{"threadId":"{{e}}"}"""))));
        Assert.Equal("needs_reauth", await Kennung(k.Ruf(Ruf("Spotify", "search"))));
        Assert.Equal("server_unavailable", await Kennung(k.Ruf(Ruf("Strava", "list_activities"))));
        Assert.Equal("server_not_connected", await Kennung(k.Ruf(Ruf("vidIQ", "vidiq_get_images"))));
        var h = k.Ruf(Ruf("Gmail", "get_thread", """{"threadId":"HAENGT"}""", false, "weg"));
        await Task.Delay(400); await k.Halt("weg"); Assert.Equal("cancelled", await Kennung(h));
        Assert.Equal("server_unavailable", await Kennung(k.Ruf(Ruf("Gmail", "get_thread", """{"threadId":"STURZ"}"""))));
        Assert.Equal("ging", await Kennung(k.Ruf(Ruf("Gmail", "get_thread", """{"threadId":"1"}"""))));                   // Nach einem Absturz beginnt der nächste Aufruf neu.
    }

    [Fact] public async Task OhneProgrammAnmeldungOderDienste()
    {
        using (var a = Bau(programm: Path.Combine(ordner, "gibt es nicht"))) Assert.Equal("nicht_da", (await a.Stand())["code"].Text);
        using (var l = Bau("leer", 0.5)) { var s = await l.Stand(); Assert.True(s["bereit"].Ja); Assert.Empty(s["dienste"].Elemente); }
        File.WriteAllText(Path.Combine(ordner, "abgemeldet"), "");
        using var k = Bau();
        Assert.Equal("nicht_angemeldet", (await k.Stand())["code"].Text); Assert.Equal("nicht_angemeldet", await Kennung(k.Ruf(Ruf("Gmail", "get_thread"))));
    }

    /// <summary>Ältere Fassungen kennen den unmittelbaren Aufruf nicht. Dann ruft ein Modell, aber die Angaben und das Ergebnis bleiben unsere.</summary>
    [Fact] public async Task AlteFassungGehtUeberDasModell()
    {
        using var k = Bau("alt");
        Assert.Equal(1, (await k.Ruf(Ruf("Gmail", "get_thread", """{"threadId":"echt"}""")))["structuredContent"]["roh"].Ganz);
        var e = string.Concat(Akten("ein"));
        Assert.Contains("\"updatedInput\":{\"threadId\":\"echt\"}", e); Assert.Contains("nicht erlaubt", e);
        Assert.Equal("tool_error", await Kennung(k.Ruf(Ruf("Gmail", "get_thread", """{"threadId":"KAPUTT"}"""))));
        Assert.Equal("mcp__claude_ai_Microsoft_365__a", Konnektoren.Werkzeugname("claude.ai Microsoft 365", "a")); Assert.Equal("mcp__claude_ai_AccuWeather__a", Konnektoren.Werkzeugname("claude.ai AccuWeather®", "a"));
        Assert.Equal("mcp__claude_ai_Voisa_-_KI_Test__a", Konnektoren.Werkzeugname("claude.ai Voisa - KI (Test)", "a"));
    }
}

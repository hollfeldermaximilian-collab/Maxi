using System.Text;

var ein = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
var aus = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };
var ordner = Environment.GetEnvironmentVariable("LEO_ATTRAPPE")!;
if (args[0] == "--help")
{
    aus.WriteLine("  --bare  Minimal mode ... --system-prompt[-file], --add-dir\n  --tools <x>  --strict-mcp-config  --effort <l>  --no-session-persistence --setting-sources <s> --permission-prompts <t> --system-prompt <prompt>");
    return 0;
}
if (args[0] == "auth") { aus.WriteLine("{\"loggedIn\": " + (File.Exists(Path.Combine(ordner, "abgemeldet")) ? "false" : "true") + "}"); return 0; }
var nr = Environment.ProcessId;
File.WriteAllText(Path.Combine(ordner, "args." + nr), string.Join('\n', args));
if (Array.IndexOf(args, "--system-prompt-file") is >= 0 and var i) File.Copy(args[i + 1], Path.Combine(ordner, "regeln." + nr));
if (Array.IndexOf(args, "--permission-prompt-tool") >= 0) return Konten(ein, aus, ordner, nr);
void t(string s) => aus.WriteLine("""{"type":"stream_event","parent_tool_use_id":null,"event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"TEXT"}}}""".Replace("TEXT", s));
void e() => aus.WriteLine("""{"type":"result","subtype":"success","is_error":false,"result":"x"}""");
void a() => aus.WriteLine("""{"type":"stream_event","event":{"type":"message_start","message":{"model":"claude-opus-5-6"}}}""");
while (ein.ReadLine() is { } z)
{
    File.AppendAllText(Path.Combine(ordner, "ein." + nr), z + "\n");
    bool hat(string s) => z.Contains(s);
    if (hat("\"initialize\"")) aus.WriteLine("""{"type":"control_request","request_id":"c1","request":{"subtype":"mcp_message","server_name":"ion","message":{"method":"tools/list","jsonrpc":"2.0","id":1}}}""");
    else if (hat("\"interrupt\"")) aus.WriteLine("""{"type":"result","subtype":"error_during_execution","is_error":true}""");
    else if (hat("mcp_response") && hat("Milch")) { t("Milch steht drauf."); e(); }
    else if (hat("WERKZEUG")) { a(); t("Ich sehe nach. "); aus.WriteLine("""{"type":"control_request","request_id":"c2","request":{"subtype":"mcp_message","server_name":"ion","message":{"method":"tools/call","params":{"name":"aufgabe","arguments":{"text":"Milch"},"_meta":{"claudecode/toolUseId":"tu1"}},"jsonrpc":"2.0","id":7}}}"""); }
    else if (hat("NETZ")) { a(); aus.WriteLine("""{"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"x"}]},"tool_use_result":{"query":"q","results":[{"tool_use_id":"s","content":[{"title":"Eins","url":"https://eins.example/a"},{"title":"Zwei","url":"https://zwei.example/b"}]},"Text"]}}"""); t("Vier Grad."); e(); }
    else if (hat("LANGSAM")) { a(); t("Es war einmal "); }
    else if (hat("KAPUTT")) aus.WriteLine("""{"type":"result","subtype":"success","is_error":true,"result":"Credit balance is too low","api_error_status":402}""");
    else if (hat("STURZ")) return 3;
    else if (hat("UNBEKANNT")) { if (args.Any(x => x.Contains("opus"))) aus.WriteLine("""{"type":"result","is_error":true,"result":"model","api_error_status":404}"""); else { a(); t("Mit dem anderen."); e(); } }
    else if (hat("\"type\":\"user\"")) { a(); t("Guten Abend, schöner Gruß."); e(); }
}
return 0;

/* Erfundene Konnektoren. Die Zeilen haben die Form, die Fassung 2.1.358 wirklich schickt. Die Datei „art“ wählt: leer (nichts verbunden), alt (kennt mcp_call nicht). */
static int Konten(StreamReader ein, StreamWriter aus, string ordner, int nr)
{
    var art = File.Exists(Path.Combine(ordner, "art")) ? File.ReadAllText(Path.Combine(ordner, "art")) : "";
    File.WriteAllText(Path.Combine(ordner, "env." + nr), string.Join('\n', Environment.GetEnvironmentVariables().Keys.Cast<string>()));
    void gut(string id, string w) => aus.WriteLine("{\"type\":\"control_response\",\"response\":{\"subtype\":\"success\",\"request_id\":\"" + id + "\",\"response\":" + w + "}}");
    void weh(string id, string t, string? code = null) => aus.WriteLine("{\"type\":\"control_response\",\"response\":{\"subtype\":\"error\",\"request_id\":\"" + id + "\",\"error\":\"" + t + "\"" + (code is null ? "" : ",\"error_code\":\"" + code + "\"") + "}}");
    void darf(string id, string name, string eingabe) => aus.WriteLine("{\"type\":\"control_request\",\"request_id\":\"" + id + "\",\"request\":{\"subtype\":\"can_use_tool\",\"tool_name\":\"" + name + "\",\"input\":" + eingabe + "}}");
    var n = 0;
    while (ein.ReadLine() is { } z)
    {
        File.AppendAllText(Path.Combine(ordner, "ein." + nr), z + "\n");
        bool hat(string s) => z.Contains(s);
        using var j = System.Text.Json.JsonDocument.Parse(z);
        var w = j.RootElement;
        var id = w.TryGetProperty("request_id", out var k) ? k.GetString()! : w.TryGetProperty("response", out var a) ? a.GetProperty("request_id").GetString()! : "";
        if (hat("\"initialize\"")) gut(id, """{"commands":[]}""");
        else if (hat("\"mcp_status\"")) gut(id, art == "leer" ? """{"mcpServers":[]}""" : """{"mcpServers":[{"name":"claude.ai Gmail","status":"STAND","scope":"claudeai","tools":[{"name":"search_threads","annotations":{"readOnly":true}},{"name":"get_thread"},{"name":"send_message"},{"name":"trash_thread"}]},{"name":"claude.ai AccuWeather®","status":"connected","tools":[{"name":"widgets-current-claude"}]},{"name":"claude.ai Spotify","status":"needs-auth"},{"name":"claude.ai Strava","status":"failed","error":"weg"},{"name":"fremd","status":"connected","tools":[{"name":"x"}]}]}""".Replace("STAND", ++n < 3 ? "pending" : "connected"));
        else if (hat("\"mcp_call\""))
        {
            if (art == "alt") weh(id, "Unsupported control request subtype: mcp_call", "unsupported_request");
            else if (hat("HAENGT")) { }
            else if (hat("STURZ")) return 3;
            else if (hat("GETRENNT")) weh(id, "MCP server not connected: claude_ai_Gmail", "mcp_server_not_connected");
            else if (hat("ABGELAUFEN")) weh(id, "Error: 401 Unauthorized");
            else if (hat("UNFUG")) weh(id, "Invalid thread id");
            else { darf("fremd", "mcp__claude_ai_Gmail__reply", "{}"); var r = w.GetProperty("request"); darf("p-" + id, r.GetProperty("tool").GetString()!, r.GetProperty("arguments").GetRawText()); }
        }
        else if (hat("\"allow\"") && id == "p-modell")
        {
            aus.WriteLine(hat("KAPUTT") ? """{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t","content":"Invalid thread id","is_error":true}]},"tool_use_result":"Error: Invalid thread id"}"""
                : """{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t","content":"{\"roh\":1}"}]},"tool_use_result":{"content":"{\"roh\":1}","structuredContent":{"roh":1}}}""");
            aus.WriteLine("""{"type":"result","subtype":"success","is_error":false,"result":"fertig"}""");
        }
        else if (hat("\"allow\"")) gut(id[2..], hat("GEGLIEDERT") ? """{"content":"{\"a\":1}","structuredContent":{"a":1}}""" : """{"content":[{"type":"text","text":"Grüße „ß“"}]}""");
        else if (hat("\"deny\"")) { if (id != "fremd") weh(id[2..], "The tool did not run"); }
        else if (hat("\"type\":\"user\"")) { darf("fremd", "Bash", """{"command":"x"}"""); darf("p-modell", "mcp__claude_ai_Gmail__get_thread", """{"threadId":"vom Modell verdreht"}"""); }
    }
    return 0;
}

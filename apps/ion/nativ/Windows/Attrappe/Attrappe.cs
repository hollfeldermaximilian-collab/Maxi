using System.Text;

var ein = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
var aus = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };
var ordner = Environment.GetEnvironmentVariable("ION_ATTRAPPE")!;
if (args[0] == "--help")
{
    aus.WriteLine("  --bare  Minimal mode ... --system-prompt[-file], --add-dir\n  --tools <x>  --strict-mcp-config  --effort <l>  --no-session-persistence --setting-sources <s> --permission-prompts <t> --system-prompt <prompt>");
    return 0;
}
if (args[0] == "auth") { aus.WriteLine("{\"loggedIn\": " + (File.Exists(Path.Combine(ordner, "abgemeldet")) ? "false" : "true") + "}"); return 0; }
var nr = Environment.ProcessId;
File.WriteAllText(Path.Combine(ordner, "args." + nr), string.Join('\n', args));
if (Array.IndexOf(args, "--system-prompt-file") is >= 0 and var i) File.Copy(args[i + 1], Path.Combine(ordner, "regeln." + nr));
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

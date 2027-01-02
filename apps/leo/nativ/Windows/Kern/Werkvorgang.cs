using System.Diagnostics;
using System.Text;

namespace Leo;

/// <summary>
/// Ein Arbeitsvorgang am Rechner: Das installierte Claude Code des Nutzers erledigt einen Auftrag mit seinen eigenen Werkzeugen für Dateien und Befehle. Wie <c>Werkvorgang.swift</c>.
/// Es läuft mit der Anmeldung des Nutzers und neben dem Gespräch. Vor jedem Werkzeug fragt es hier nach, und <see cref="Werkregel"/> entscheidet: frei, erst nach einem Ja, nie.
/// Jede Änderung wird vorher gesichert (<see cref="Werkraum"/>). Die Einstellungen des Nutzers für Claude Code bleiben unberührt und gelten hier nicht.
/// </summary>
/// <param name="ablage">Ordner für die Anweisung, die nicht auf die Befehlszeile soll</param>
public sealed class Werkvorgang((string Pfad, IReadOnlySet<string> Schalter) programm, IReadOnlyDictionary<string, string> umgebung, string ablage, Werkvorgang.Auftrag auftrag, Werkraum raum, Action<Werkvorgang.Ereignis> melde, int modell = 0)
{
    public abstract record Ereignis
    {
        /// <summary>Was gerade geschieht, in Worten für den Nutzer.</summary>
        public sealed record Schritt(string Text) : Ereignis;
        /// <summary>Er sagt etwas dazu.</summary>
        public sealed record Sagt(string Text) : Ereignis;
        /// <summary>Wartet auf <see cref="Antworte"/>.</summary>
        public sealed record Frage(string Id, string Was, string Worum) : Ereignis;
        /// <summary>Ein Werkzeug der Seite, wartet auf <see cref="Antworte"/>.</summary>
        public sealed record Werkzeug(string Id, string Name, Wert Eingabe) : Ereignis;
        public sealed record Ende(string Text, Lauffehler? Fehler) : Ereignis;
    }
    public sealed record Auftrag(string Text, string Regeln, Werkregel.Lage Lage);

    private readonly Lock schloss = new();
    private readonly HashSet<string> gefragt = [];
    private readonly Dictionary<string, Action<bool, string>> wartet = [];
    private Process? prozess;
    private string text = "";
    private string? regeldatei;
    private bool tot, ruht;
    /// <summary>Schritte, die schon erlaubt sind und während der Pause warten. Beim Anhalten verfallen sie.</summary>
    private readonly Queue<Action> spaeter = [];

    /// <summary>Was nie gelesen wird, sagt er auch Claude Code selbst. Die Prüfung vor jedem Werkzeug bleibt davon unabhängig.</summary>
    private static readonly string[] zu = ["~/.*", "~/.*/**", "~/Library/**", "~/AppData/**", "//**/.env", "//**/.env.*", "//**/*.pem", "//**/*.key", "//**/*.p12", "//**/*.pfx", "//**/*.kdbx", "//**/*.keychain*", "//**/id_rsa*", "//**/id_ed25519*", "//**/.ssh/**", "//**/.gnupg/**", "//**/.netrc", "//**/.npmrc", "//**/credentials*", "//**/secrets.*"];
    /// <summary>Kann diese Fassung vor jedem Werkzeug nachfragen und fremde Einstellungen weglassen? Sonst fängt er nicht an.</summary>
    public static bool Reicht(IReadOnlySet<string> kennt) => new[] { "--tools", "--settings", "--setting-sources", "--system-prompt", "--permission-mode" }.All(kennt.Contains);

    private List<string> Schalter()
    {
        var (kennt, netz) = (programm.Schalter, auftrag.Lage.Netz ? ",WebSearch" : "");
        List<string> l = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"];
        void wenn(params string[] s) { if (kennt.Contains(s[0])) l.AddRange(s); }
        wenn("--strict-mcp-config");
        l.AddRange(["--mcp-config", """{"mcpServers":{"ion":{"type":"sdk","name":"ion"}}}""", "--tools", "Read,Write,Edit,Glob,Grep,Bash,PowerShell" + netz, "--allowedTools", "mcp__ion" + netz]);
        if (kennt.Contains("--system-prompt-file"))
        {
            Directory.CreateDirectory(ablage);
            regeldatei = Path.Combine(ablage, $"regeln-{Guid.NewGuid():N}.txt");
            File.WriteAllText(regeldatei, auftrag.Regeln, new UTF8Encoding(false));
            l.AddRange(["--system-prompt-file", regeldatei]);
        }
        else l.AddRange(["--system-prompt", auftrag.Regeln]);
        l.AddRange(["--permission-mode", "default", "--settings", Wert.O(("permissions", Wert.O(("deny", Wert.Liste(zu.SelectMany(z => new Wert[] { $"Read({z})", $"Edit({z})" })))))).Json(true)]);
        wenn("--effort", "medium");
        if (ClaudeCodeQuelle.Modelle[modell].Length > 0) l.AddRange(["--model", ClaudeCodeQuelle.Modelle[modell]]);
        wenn("--no-session-persistence");
        l.AddRange(["--setting-sources", ""]);
        wenn("--disable-slash-commands");
        wenn("--permission-prompts", "host");
        return l;
    }

    public void Beginne()
    {
        if (!Reicht(programm.Schalter)) throw LeoFehler.NichtDa("Claude Code ist dafür zu alt. Bitte einmal aktualisieren.");
        var rein = new UTF8Encoding(false);
        var s = new ProcessStartInfo(programm.Pfad) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = auftrag.Lage.Ordner, StandardOutputEncoding = rein, StandardInputEncoding = rein };
        foreach (var a in Schalter()) s.ArgumentList.Add(a);
        s.Environment.Clear();
        foreach (var (k, v) in umgebung) s.Environment[k] = v;
        try { prozess = Process.Start(s) ?? throw new InvalidOperationException(); }
        catch (Exception e) when (e is System.ComponentModel.Win32Exception or InvalidOperationException) { LoescheRegeln(); throw LeoFehler.Fehler("Claude Code ließ sich nicht starten."); }
        prozess.ErrorDataReceived += static (_, _) => { };
        prozess.BeginErrorReadLine();
        var p = prozess;
        _ = Task.Run(async () =>
        {
            try { while (await p.StandardOutput.ReadLineAsync().ConfigureAwait(false) is { } z) if (Wert.Versuche(z) is { } w) lock (schloss) if (!tot) Nimm(w); }
            catch (Exception e) when (e is IOException or ObjectDisposedException or InvalidOperationException) { }
            lock (schloss) Schluss(new("dienst", "Claude Code hat sich beendet."));
        });
        lock (schloss)
        {
            // Nachfragen darf dauern: Der Nutzer überlegt.
            Wert vor = Wert.O(("matcher", Wert.Nichts), ("hookCallbackIds", Wert.L("vor")), ("timeout", 86400)), nach = Wert.O(("matcher", Wert.Nichts), ("hookCallbackIds", Wert.L("nach")));
            Sage(Wert.O(("type", "control_request"), ("request_id", "anfang"), ("request", Wert.O(("subtype", "initialize"), ("sdkMcpServers", Wert.L("ion")), ("hooks", Wert.O(("PreToolUse", Wert.L(vor)), ("PostToolUse", Wert.L(nach))))))));
            Nutzer(auftrag.Text);
        }
    }

    /// <summary>Neues, während er arbeitet.</summary>
    public void Dazu(string t) { lock (schloss) Nutzer(t); }
    public void Antworte(string id, bool ja, string dazu = "") { lock (schloss) if (wartet.Remove(id, out var f)) f(ja, dazu); }
    public void Halt() { lock (schloss) Schluss(Lauffehler.Abgebrochen); }
    /// <summary>Pause: Was gerade läuft, läuft zu Ende, danach geschieht nichts mehr, bis es weitergeht.</summary>
    public void Pause(bool an) { lock (schloss) { ruht = an; while (!ruht && !tot && spaeter.TryDequeue(out var f)) f(); } }
    private void Sobald(Action f) { if (ruht) spaeter.Enqueue(f); else f(); }

    private void Nutzer(string t) => Sage(Wert.O(("type", "user"), ("message", Wert.O(("role", "user"), ("content", Wert.L(Wert.O(("type", "text"), ("text", t)))))), ("parent_tool_use_id", Wert.Nichts), ("session_id", "default")));
    private void Sage(Wert w)
    {
        if (tot || prozess is null) return;
        try { var s = prozess.StandardInput.BaseStream; s.Write([.. w.Daten(), (byte)'\n']); s.Flush(); }
        catch (Exception e) when (e is IOException or ObjectDisposedException or InvalidOperationException) { Schluss(new("dienst", "Claude Code hat sich beendet.")); }
    }
    private void LoescheRegeln() { if (regeldatei is { } f) try { File.Delete(f); regeldatei = null; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }
    /// <summary>Beendet wird sofort und mit allem, was er gestartet hat. Erst danach schließt die Leitung: Ginge Claude Code von selbst, liefen seine Kinder allein weiter.</summary>
    private void Schluss(Lauffehler? f)
    {
        if (tot) return;
        tot = true;
        wartet.Clear();
        spaeter.Clear();
        try { if (prozess is { HasExited: false } p) p.Kill(true); } catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception or AggregateException or NotSupportedException) { }
        try { prozess?.StandardInput.Close(); } catch (Exception e) when (e is IOException or InvalidOperationException) { }
        LoescheRegeln();
        melde(new Ereignis.Ende(text, f));
    }

    // ---- Lesen

    private void Nimm(Wert w)
    {
        switch (w["type"].Text)
        {
            case "control_request": Steuerung(w["request_id"], w["request"]); break;
            case "assistant":
                if (!w["parent_tool_use_id"].IstNichts) return;
                var t = string.Join('\n', w["message"]["content"].Elemente.Where(b => b["type"].Text == "text").Select(b => b["text"].Wort).OfType<string>());
                if (t.Length > 0) { text = t; melde(new Ereignis.Sagt(t)); }
                break;
            case "user":
                // Lief ein Werkzeug, ohne dass vorher nachgefragt wurde, ist auf die Prüfung kein Verlass.
                foreach (var r in w["message"]["content"].Elemente)
                    if (r["type"].Text == "tool_result" && r["is_error"].Ja != true && r["tool_use_id"].Text is { } id && !gefragt.Contains(id)) { Schluss(new("", "Diese Fassung von Claude Code fragt nicht vor jedem Schritt nach. Deshalb höre ich auf.")); return; }
                break;
            case "result":
                if (w["is_error"].Ja != true) { if (w["result"].Wort is { } e) text = e; Schluss(null); return; }
                int s = w["api_error_status"].Ganz ?? 0;
                var f = w["result"].Text ?? "";
                bool sagt(string m) => f.Contains(m, StringComparison.OrdinalIgnoreCase);
                Schluss(s == 404 ? new("modell", "Das Modell ist für dieses Konto nicht freigeschaltet.") : s is 401 or 403 || sagt("login") ? new("anmeldung", "Claude Code ist nicht angemeldet.") : s == 429 || sagt("limit") ? Lauffehler.Kontingent : new("dienst", "Claude Code ist nicht fertig geworden."));
                break;
        }
    }
    private void Erwidere(Wert anfrage, Wert r) => Sage(Wert.O(("type", "control_response"), ("response", Wert.O(("subtype", "success"), ("request_id", anfrage), ("response", r)))));

    private void Steuerung(Wert anfrage, Wert r)
    {
        switch (r["subtype"].Text)
        {
            case "hook_callback":
                var e = r["input"];
                string name = e["tool_name"].Text ?? "", id = e["tool_use_id"].Text ?? r["tool_use_id"].Text ?? "";
                if (r["callback_id"].Text == "nach")
                {
                    if (Pfad(name, e["tool_input"], e["cwd"]) is { } p) try { raum.Nachher(p); } catch (Exception f) when (f is IOException or UnauthorizedAccessException) { }
                    Erwidere(anfrage, Wert.Leer);
                    return;
                }
                gefragt.Add(id);
                Vor(anfrage, name, e["tool_input"], e["cwd"], id);
                break;
            case "can_use_tool":
                // Geprüft ist es da schon; ohne diese Prüfung geht nichts.
                var antwort = gefragt.Contains(r["tool_use_id"].Text ?? "") ? Wert.O(("behavior", "allow"), ("updatedInput", r["input"])) : Wert.O(("behavior", "deny"), ("message", "Nicht erlaubt."));
                Sobald(() => Erwidere(anfrage, antwort));
                break;
            case "mcp_message": Mcp(anfrage, r["message"]); break;
            default: Erwidere(anfrage, Wert.Leer); break;
        }
    }
    private Werkregel.Lage Lage(Wert cwd) => cwd.Wort is { } c ? auftrag.Lage with { Ordner = c } : auftrag.Lage;
    private string? Pfad(string name, Wert e, Wert cwd) => name is "Write" or "Edit" or "MultiEdit" or "NotebookEdit" && (e["file_path"].Wort ?? e["notebook_path"].Wort) is { } p ? Werkregel.Echt(p, Lage(cwd)) : null;

    private void Vor(Wert anfrage, string name, Wert e, Wert cwd, string id)
    {
        void urteil(bool ja, string grund = "") => Erwidere(anfrage, Wert.O(("hookSpecificOutput", Wert.O(("hookEventName", "PreToolUse"), ("permissionDecision", ja ? "allow" : "deny"), ("permissionDecisionReason", grund)))));
        void los() => Sobald(fort);
        void fort()
        {
            if (Pfad(name, e, cwd) is { } p) try { raum.Vorher(p); } catch (Exception f) { urteil(false, LeoFehler.Aus(f).Satz); return; }
            if (Satz(name, e) is { } s) melde(new Ereignis.Schritt(s));
            urteil(true);
        }
        var u = Werkregel.Pruefe(name, e, Lage(cwd));
        if (u.Art == Werkregel.Art.Frei) { los(); return; }
        if (u.Art == Werkregel.Art.Nie) { urteil(false, u.Satz); return; }
        wartet[id] = (ja, t) => { if (ja) los(); else urteil(false, t.Length == 0 ? "Der Nutzer möchte das nicht. Lass diesen Schritt weg und frage nicht noch einmal danach." : "Der Nutzer sagt: " + t); };
        melde(new Ereignis.Frage(id, u.Satz, name is "Bash" or "PowerShell" ? "befehl" : "datei"));
    }
    /// <summary>Ein Schritt in Worten für den Nutzer, ohne Pfade und ohne Befehlssprache.</summary>
    private static string? Satz(string name, Wert e)
    {
        var p = Path.GetFileName((e["file_path"].Wort ?? e["notebook_path"].Wort ?? "").Replace('\\', '/'));
        return name switch
        {
            "Read" => $"Ich lese „{p}“",
            "Write" => $"Ich schreibe „{p}“",
            "Edit" or "MultiEdit" or "NotebookEdit" => $"Ich ändere „{p}“",
            "Glob" or "Grep" => "Ich suche die passenden Dateien",
            "Bash" or "PowerShell" => e["description"].Wort is { } b ? "Befehl: " + Werkregel.Kurz(b) : "Ich führe einen Befehl aus",
            "WebSearch" => "Ich sehe im Netz nach",
            _ => null
        };
    }

    // ---- Eigene Werkzeuge

    private static Wert Werk(string name, string wozu, params (string Name, Wert Art)[] felder) => Wert.O(("name", name), ("description", wozu), ("inputSchema", Wert.O(("type", "object"), ("properties", new Dictionary<string, Wert>(felder.Select(f => KeyValuePair.Create(f.Name, f.Art)))), ("required", Wert.Liste(felder.Select(f => (Wert)f.Name))))));
    private static Wert Feld(string t) => Wert.O(("type", "string"), ("description", t));
    internal static readonly Wert Werkzeuge = Wert.L(
        Werk("verschiebe", "Verschiebt oder benennt um, eine Datei oder einen Ordner. Lässt sich zurücknehmen. Überschreibt nie.", ("von", Feld("Pfad")), ("nach", Feld("neuer Pfad oder Zielordner"))),
        Werk("kopiere", "Kopiert eine Datei oder einen Ordner. Überschreibt nie.", ("von", Feld("Pfad")), ("nach", Feld("neuer Pfad oder Zielordner"))),
        Werk("papierkorb", "Legt Dateien oder Ordner in den Papierkorb. Der einzige Weg, etwas zu löschen, und nur, wenn der Nutzer es verlangt hat.", ("pfade", Wert.O(("type", "array"), ("items", Wert.O(("type", "string")))))),
        Werk("ordner_anlegen", "Legt einen Ordner an, auch mehrere ineinander.", ("pfad", Feld("Pfad"))),
        Werk("frage_nutzer", "Stellt dem Nutzer eine kurze Frage und wartet auf seine Antwort. Nur wenn ohne sie etwas falsch würde.", ("frage", Feld("Eine Frage, ein Satz"))),
        Werk("am_bildschirm", "Bedient den Bildschirm: klicken, tippen, Programme und Webseiten bedienen. Für alles, was nicht über Dateien oder Befehle geht. Meldet zurück, was danach zu sehen war.", ("auftrag", Feld("Was am Ende gelten soll, in einem Satz"))),
        Werk("oeffne", "Öffnet eine Datei, einen Ordner, ein Programm oder eine Webadresse für den Nutzer.", ("was", Feld("Pfad, Name des Programms oder Adresse"))));

    private void Mcp(Wert anfrage, Wert m)
    {
        var id = m["id"];
        void gut(Wert e) => Erwidere(anfrage, Wert.O(("mcp_response", Wert.O(("jsonrpc", "2.0"), ("id", id), ("result", e)))));
        void antwort(string t, bool fehler = false) => gut(Wert.O(("content", Wert.L(Wert.O(("type", "text"), ("text", t)))), ("isError", fehler)));
        switch (m["method"].Text)
        {
            case "initialize": gut(Wert.O(("protocolVersion", m["params"]["protocolVersion"]), ("capabilities", Wert.O(("tools", Wert.Leer))), ("serverInfo", Wert.O(("name", "ion"), ("version", "1"))))); break;
            case "tools/list": gut(Wert.O(("tools", Werkzeuge))); break;
            case "tools/call":
                var name = m["params"]["name"].Text ?? "";
                var e = m["params"]["arguments"];
                var ruf = "w-" + (m["params"]["_meta"]["claudecode/toolUseId"].Wort ?? "ruf-" + anfrage.Text);
                if (!Werkregel.Eigene.Contains(name)) { antwort("Dieses Werkzeug gibt es hier nicht.", true); return; }
                if (name is "frage_nutzer" or "am_bildschirm" or "oeffne")
                {
                    if (name == "oeffne" && e["was"].Wort is { } w && (w[0] is '/' or '~' or '\\' || Path.IsPathRooted(w)) && Werkregel.Verboten(w, auftrag.Lage, false) is { } n) { antwort(n, true); return; }
                    wartet[ruf] = (ja, t) => antwort(t, !ja);
                    Sobald(() => melde(new Ereignis.Werkzeug(ruf, name, e)));
                    return;
                }
                void tu() => Sobald(fort);
                void fort()
                {
                    try { var (a, s) = raum.Tu(name, e, auftrag.Lage); if (s.Length > 0) melde(new Ereignis.Schritt(s)); antwort(a); }
                    catch (Exception f) { antwort(LeoFehler.Aus(f).Satz, true); }
                }
                // In den Papierkorb nur nach einem Ja, wenn es viel ist oder der Nutzer jeden Schritt sehen will.
                if (!auftrag.Lage.Streng && !(name == "papierkorb" && e["pfade"].Elemente.Count > 20)) { tu(); return; }
                List<string> namen = [.. e["pfade"].Elemente.Select(p => p.Wort).Append(e["von"].Wort).Append(e["pfad"].Wort).OfType<string>().Select(p => $"„{Path.GetFileName(p.Replace('\\', '/'))}“")];
                wartet[ruf] = (ja, t) => { if (ja) tu(); else antwort(t.Length == 0 ? "Der Nutzer möchte das nicht." : "Der Nutzer sagt: " + t, true); };
                melde(new Ereignis.Frage(ruf, $"{string.Join(", ", namen.Take(3))}{(namen.Count > 3 ? $" und {namen.Count - 3} weitere" : "")} {name switch { "verschiebe" => "verschieben", "kopiere" => "kopieren", "papierkorb" => "in den Papierkorb legen", _ => "anlegen" }}", "datei"));
                break;
            default: Erwidere(anfrage, Wert.O(("mcp_response", id.IstNichts ? Wert.O(("jsonrpc", "2.0"), ("result", Wert.Leer)) : Wert.O(("jsonrpc", "2.0"), ("id", id), ("error", Wert.O(("code", -32601), ("message", "Unbekannt"))))))); break;
        }
    }
}

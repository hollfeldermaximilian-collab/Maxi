import Foundation

/// Ein Arbeitsvorgang am Rechner: Das installierte Claude Code des Nutzers erledigt einen Auftrag mit seinen eigenen Werkzeugen für Dateien und Befehle.
///
/// Es läuft mit der Anmeldung des Nutzers und neben dem Gespräch. Vor jedem Werkzeug fragt es hier nach, und `Werkregel` entscheidet: frei, erst nach einem Ja, nie.
/// Jede Änderung wird vorher gesichert (`Werkraum`). Die Einstellungen des Nutzers für Claude Code bleiben unberührt und gelten hier nicht.
public final class Werkvorgang: @unchecked Sendable {
    public enum Ereignis: Sendable {
        /// Was gerade geschieht, in Worten für den Nutzer.
        case schritt(String)
        /// Er sagt etwas dazu.
        case sagt(String)
        /// Wartet auf `antworte`.
        case frage(id: String, was: String, art: String)
        /// Ein Werkzeug der Seite, wartet auf `antworte`.
        case werkzeug(id: String, name: String, eingabe: Wert)
        case ende(text: String, fehler: Lauffehler?)
    }
    public struct Auftrag: Sendable {
        public var text: String, regeln: String, lage: Werkregel.Lage
        public init(text: String, regeln: String, lage: Werkregel.Lage) { (self.text, self.regeln, self.lage) = (text, regeln, lage) }
    }

    private let pfad: String, schalter: Set<String>, umgebung: [String: String], raum: Werkraum, melde: @Sendable (Ereignis) -> Void
    private let werk = DispatchQueue(label: "ion.werkvorgang", qos: .userInitiated), prozess = Process(), ein = Pipe(), aus = Pipe()
    private var auftrag: Auftrag, rest = Data(), text = "", tot = false, gefragt: Set<String> = [], modell: Int
    private var wartet: [String: (Bool, String) -> Void] = [:]
    /// Schritte, die schon erlaubt sind und während der Pause warten. Beim Anhalten verfallen sie.
    private var ruht = false, spaeter: [() -> Void] = []

    /// - Parameter programm: Pfad zu Claude Code und die Schalter, die diese Fassung kennt
    public init(programm: (pfad: String, schalter: Set<String>), umgebung: [String: String], auftrag: Auftrag, raum: Werkraum, modell: Int = 0, melde: @escaping @Sendable (Ereignis) -> Void) {
        (pfad, schalter) = programm
        (self.umgebung, self.auftrag, self.raum, self.modell, self.melde) = (umgebung, auftrag, raum, modell, melde)
    }

    /// Wie viele Modelle sich der Reihe nach versuchen lassen.
    public static let modelle = ClaudeCodeQuelle.modelle.count

    /// Was nie gelesen wird, sagt er auch Claude Code selbst. Die Prüfung vor jedem Werkzeug bleibt davon unabhängig.
    static let zu = ["~/.*", "~/.*/**", "~/Library/**", "~/AppData/**", "//**/.env", "//**/.env.*", "//**/*.pem", "//**/*.key", "//**/*.p12", "//**/*.pfx", "//**/*.kdbx", "//**/*.keychain*", "//**/id_rsa*", "//**/id_ed25519*", "//**/.ssh/**", "//**/.gnupg/**", "//**/.netrc", "//**/.npmrc", "//**/credentials*", "//**/secrets.*"]
    static func schalter(_ kennt: Set<String>, _ a: Auftrag, modell: String) -> [String] {
        var l = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"]
        func wenn(_ s: String, _ w: String...) { if kennt.contains(s) { l.append(s); l += w } }
        wenn("--strict-mcp-config")
        l += ["--mcp-config", #"{"mcpServers":{"ion":{"type":"sdk","name":"ion"}}}"#]
        l += ["--tools", "Read,Write,Edit,Glob,Grep,Bash,PowerShell" + (a.lage.netz ? ",WebSearch" : ""), "--allowedTools", "mcp__ion" + (a.lage.netz ? ",WebSearch" : "")]
        l += ["--system-prompt", a.regeln, "--permission-mode", "default"]
        let verbot: Wert = ["permissions": ["deny": .liste(zu.flatMap { ["Read(\($0))", "Edit(\($0))"] }.map { .text($0) })]]
        wenn("--settings", verbot.json(geordnet: true))
        wenn("--effort", "medium")
        if !modell.isEmpty { l += ["--model", modell] }
        wenn("--no-session-persistence")
        wenn("--setting-sources", "")
        wenn("--disable-slash-commands")
        wenn("--permission-prompts", "host")
        return l
    }
    /// Kann diese Fassung vor jedem Werkzeug nachfragen und fremde Einstellungen weglassen? Sonst fängt er nicht an.
    public static func reicht(_ kennt: Set<String>) -> Bool { ["--tools", "--settings", "--setting-sources", "--system-prompt", "--permission-mode"].allSatisfy(kennt.contains) }

    public func beginne() throws {
        guard Self.reicht(schalter) else { throw LeoFehler.nichtDa("Claude Code ist dafür zu alt. Bitte einmal aktualisieren.") }
        prozess.executableURL = URL(fileURLWithPath: pfad)
        prozess.arguments = Self.schalter(schalter, auftrag, modell: ClaudeCodeQuelle.modelle[modell])
        prozess.environment = umgebung
        prozess.currentDirectoryURL = URL(fileURLWithPath: auftrag.lage.ordner)
        prozess.standardInput = ein
        prozess.standardOutput = aus
        prozess.standardError = FileHandle.nullDevice
        let griff = aus.fileHandleForReading
        Thread.detachNewThread { [weak self] in
            var b = [UInt8](repeating: 0, count: 1 << 16)
            while true {
                let n = read(griff.fileDescriptor, &b, b.count)
                if n < 0, errno == EINTR { continue }
                guard n > 0 else { return }
                let d = Data(b[0..<n])
                self?.werk.async { [weak self] in self?.lies(d) }
            }
        }
        prozess.terminationHandler = { [weak self] _ in self?.werk.asyncAfter(deadline: .now() + 0.1) { [weak self] in self?.schluss(Lauffehler("dienst", "Claude Code hat sich beendet.")) } }
        do { try prozess.run() } catch { throw LeoFehler.fehler("Claude Code ließ sich nicht starten.") }
        werk.async { [self] in
            // Nachfragen darf dauern: Der Nutzer überlegt.
            let vor: Wert = ["matcher": .nichts, "hookCallbackIds": ["vor"], "timeout": 86_400], nach: Wert = ["matcher": .nichts, "hookCallbackIds": ["nach"]]
            sage(["type": "control_request", "request_id": "anfang", "request": ["subtype": "initialize", "sdkMcpServers": ["ion"], "hooks": ["PreToolUse": [vor], "PostToolUse": [nach]]]])
            nutzer(auftrag.text)
        }
    }

    /// Neues, während er arbeitet.
    public func dazu(_ t: String) { werk.async { [self] in nutzer(t) } }
    public func antworte(_ id: String, ja: Bool, text: String = "") { werk.async { [self] in wartet.removeValue(forKey: id)?(ja, text) } }
    public func halt() { werk.async { [self] in schluss(.abgebrochen) } }
    /// Pause: Was gerade läuft, läuft zu Ende, danach geschieht nichts mehr, bis es weitergeht.
    public func pause(_ an: Bool) {
        werk.async { [self] in
            ruht = an
            guard !an else { return }
            let l = spaeter
            spaeter = []
            for f in l where !tot { f() }
        }
    }
    private func sobald(_ f: @escaping () -> Void) { if ruht { spaeter.append(f) } else { f() } }

    private func nutzer(_ t: String) { sage(["type": "user", "message": ["role": "user", "content": [["type": "text", "text": .text(t)]]], "parent_tool_use_id": .nichts, "session_id": "default"]) }
    private func sage(_ w: Wert) {
        guard !tot else { return }
        do { try ein.fileHandleForWriting.write(contentsOf: w.daten() + Data([0x0A])) } catch { schluss(Lauffehler("dienst", "Claude Code hat sich beendet.")) }
    }
    /// Beendet wird sofort und mit allem, was er gestartet hat.
    private func schluss(_ f: Lauffehler?) {
        guard !tot else { return }
        tot = true
        wartet = [:]
        spaeter = []
        // Erst beenden, dann die Leitung schließen: Ginge Claude Code von selbst, liefen seine Kinder allein weiter.
        if prozess.isRunning {
            let p = prozess
            Self.beende(p.processIdentifier, f == nil ? SIGTERM : SIGKILL)
            DispatchQueue.global().asyncAfter(deadline: .now() + 2) { if p.isRunning { kill(p.processIdentifier, SIGKILL) } }
        }
        try? ein.fileHandleForWriting.close()
        melde(.ende(text: text, fehler: f))
    }
    /// Kinder zuerst, sonst liefe ein angefangener Befehl weiter.
    private static func beende(_ pid: pid_t, _ wie: Int32) {
        var l = [pid], i = 0
        while i < l.count, i < 200 { l += kinder(l[i]); i += 1 }
        for p in l.reversed() { kill(p, wie) }
    }
    private static func kinder(_ pid: pid_t) -> [pid_t] {
        let p = Process(), a = Pipe()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
        p.arguments = ["-P", "\(pid)"]
        p.standardOutput = a
        p.standardError = FileHandle.nullDevice
        guard (try? p.run()) != nil else { return [] }
        return String(decoding: a.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).split(separator: "\n").compactMap { pid_t($0) }
    }

    // MARK: Lesen

    private func lies(_ d: Data) {
        rest.append(d)
        for z in Zeilen.trenne(&rest) where !z.isEmpty { if let w = try? Wert(json: z) { nimm(w) } }
    }
    private func nimm(_ w: Wert) {
        switch w["type"].alsText {
        case "control_request": steuerung(w["request_id"], w["request"])
        case "assistant":
            guard w["parent_tool_use_id"].istNichts else { return }
            let t = w["message"]["content"].elemente.compactMap { $0["type"].alsText == "text" ? $0["text"].wort : nil }.joined(separator: "\n")
            if !t.isEmpty { text = t; melde(.sagt(t)) }
        case "user":
            // Lief ein Werkzeug, ohne dass vorher nachgefragt wurde, ist auf die Prüfung kein Verlass.
            for r in w["message"]["content"].elemente where r["type"].alsText == "tool_result" && r["is_error"].alsJa != true {
                if let id = r["tool_use_id"].alsText, !gefragt.contains(id) { schluss(Lauffehler("", "Diese Fassung von Claude Code fragt nicht vor jedem Schritt nach. Deshalb höre ich auf.")); return }
            }
        case "result":
            if w["is_error"].alsJa == true {
                let s = w["api_error_status"].alsGanz ?? 0, t = w["result"].alsText ?? ""
                schluss(s == 404 ? Lauffehler("modell", "Das Modell ist für dieses Konto nicht freigeschaltet.") : s == 401 || s == 403 || t.range(of: "login", options: .caseInsensitive) != nil ? Lauffehler("anmeldung", "Claude Code ist nicht angemeldet.") : s == 429 || t.range(of: "limit", options: .caseInsensitive) != nil ? .kontingent : Lauffehler("dienst", "Claude Code ist nicht fertig geworden."))
            } else { if let t = w["result"].wort { text = t }; schluss(nil) }
        default: break
        }
    }
    private func erwidere(_ anfrage: Wert, _ r: Wert) { sage(["type": "control_response", "response": ["subtype": "success", "request_id": anfrage, "response": r]]) }

    private func steuerung(_ anfrage: Wert, _ r: Wert) {
        switch r["subtype"].alsText {
        case "hook_callback":
            let e = r["input"], name = e["tool_name"].alsText ?? "", id = e["tool_use_id"].alsText ?? r["tool_use_id"].alsText ?? ""
            if r["callback_id"].alsText == "nach" {
                if let p = pfad(name, e["tool_input"], e["cwd"]) { _ = try? raum.nachher(p) }
                return erwidere(anfrage, [:])
            }
            gefragt.insert(id)
            vor(anfrage, name, e["tool_input"], e["cwd"], id)
        case "can_use_tool":
            // Geprüft ist es da schon; ohne diese Prüfung geht nichts.
            let gut = gefragt.contains(r["tool_use_id"].alsText ?? "")
            sobald { [self] in erwidere(anfrage, gut ? ["behavior": "allow", "updatedInput": r["input"]] : ["behavior": "deny", "message": "Nicht erlaubt."]) }
        case "mcp_message": mcp(anfrage, r["message"])
        default: erwidere(anfrage, [:])
        }
    }
    private func pfad(_ name: String, _ e: Wert, _ cwd: Wert) -> String? {
        guard ["Write", "Edit", "MultiEdit", "NotebookEdit"].contains(name), let p = e["file_path"].wort ?? e["notebook_path"].wort else { return nil }
        return Werkregel.echt(p, lage(cwd))
    }
    private func lage(_ cwd: Wert) -> Werkregel.Lage { var l = auftrag.lage; if let c = cwd.wort { l.ordner = c }; return l }

    private func vor(_ anfrage: Wert, _ name: String, _ e: Wert, _ cwd: Wert, _ id: String) {
        func urteil(_ ja: Bool, _ grund: String = "") { erwidere(anfrage, ["hookSpecificOutput": ["hookEventName": "PreToolUse", "permissionDecision": .text(ja ? "allow" : "deny"), "permissionDecisionReason": .text(grund)]]) }
        func los() { sobald(fort) }
        func fort() {
            if let p = pfad(name, e, cwd) { do { try raum.vorher(p) } catch { return urteil(false, LeoFehler.aus(error).satz) } }
            if let s = Self.satz(name, e) { melde(.schritt(s)) }
            urteil(true)
        }
        switch Werkregel.pruefe(name, e, lage(cwd)) {
        case .frei: los()
        case .nie(let g): urteil(false, g)
        case .frage(let was):
            wartet[id] = { ja, text in ja ? los() : urteil(false, text.isEmpty ? "Der Nutzer möchte das nicht. Lass diesen Schritt weg und frage nicht noch einmal danach." : "Der Nutzer sagt: \(text)") }
            melde(.frage(id: id, was: was, art: name == "Bash" || name == "PowerShell" ? "befehl" : "datei"))
        }
    }
    /// Ein Schritt in Worten für den Nutzer, ohne Pfade und ohne Befehlssprache.
    static func satz(_ name: String, _ e: Wert) -> String? {
        let p = (e["file_path"].wort ?? e["notebook_path"].wort).map { ($0 as NSString).lastPathComponent } ?? ""
        switch name {
        case "Read": return "Ich lese „\(p)“"
        case "Write": return "Ich schreibe „\(p)“"
        case "Edit", "MultiEdit", "NotebookEdit": return "Ich ändere „\(p)“"
        case "Glob", "Grep": return "Ich suche die passenden Dateien"
        case "Bash", "PowerShell": return e["description"].wort.map { "Befehl: " + Werkregel.kurz($0) } ?? "Ich führe einen Befehl aus"
        case "WebSearch": return "Ich sehe im Netz nach"
        default: return nil
        }
    }

    // MARK: Eigene Werkzeuge

    private static func feld(_ t: String) -> Wert { ["type": "string", "description": .text(t)] }
    static let werkzeuge: [Wert] = [
        ["name": "verschiebe", "description": "Verschiebt oder benennt um, eine Datei oder einen Ordner. Lässt sich zurücknehmen. Überschreibt nie.", "inputSchema": ["type": "object", "properties": ["von": feld("Pfad"), "nach": feld("neuer Pfad oder Zielordner")], "required": ["von", "nach"]]],
        ["name": "kopiere", "description": "Kopiert eine Datei oder einen Ordner. Überschreibt nie.", "inputSchema": ["type": "object", "properties": ["von": feld("Pfad"), "nach": feld("neuer Pfad oder Zielordner")], "required": ["von", "nach"]]],
        ["name": "papierkorb", "description": "Legt Dateien oder Ordner in den Papierkorb. Der einzige Weg, etwas zu löschen, und nur, wenn der Nutzer es verlangt hat.", "inputSchema": ["type": "object", "properties": ["pfade": ["type": "array", "items": ["type": "string"]]], "required": ["pfade"]]],
        ["name": "ordner_anlegen", "description": "Legt einen Ordner an, auch mehrere ineinander.", "inputSchema": ["type": "object", "properties": ["pfad": feld("Pfad")], "required": ["pfad"]]],
        ["name": "frage_nutzer", "description": "Stellt dem Nutzer eine kurze Frage und wartet auf seine Antwort. Nur wenn ohne sie etwas falsch würde.", "inputSchema": ["type": "object", "properties": ["frage": feld("Eine Frage, ein Satz")], "required": ["frage"]]],
        ["name": "am_bildschirm", "description": "Bedient den Bildschirm: klicken, tippen, Programme und Webseiten bedienen. Für alles, was nicht über Dateien oder Befehle geht. Meldet zurück, was danach zu sehen war.", "inputSchema": ["type": "object", "properties": ["auftrag": feld("Was am Ende gelten soll, in einem Satz")], "required": ["auftrag"]]],
        ["name": "oeffne", "description": "Öffnet eine Datei, einen Ordner, ein Programm oder eine Webadresse für den Nutzer.", "inputSchema": ["type": "object", "properties": ["was": feld("Pfad, Name des Programms oder Adresse")], "required": ["was"]]]
    ]
    private func mcp(_ anfrage: Wert, _ m: Wert) {
        let id = m["id"]
        func gut(_ e: Wert) { erwidere(anfrage, ["mcp_response": ["jsonrpc": "2.0", "id": id, "result": e]]) }
        func text(_ t: String, _ fehler: Bool = false) { gut(["content": [["type": "text", "text": .text(t)]], "isError": .ja(fehler)]) }
        switch m["method"].alsText {
        case "initialize": gut(["protocolVersion": m["params"]["protocolVersion"], "capabilities": ["tools": [:]], "serverInfo": ["name": "ion", "version": "1"]])
        case "tools/list": gut(["tools": .liste(Self.werkzeuge)])
        case "tools/call":
            let name = m["params"]["name"].alsText ?? "", e = m["params"]["arguments"], ruf = m["params"]["_meta"]["claudecode/toolUseId"].wort ?? "ruf-\(anfrage.alsText ?? UUID().uuidString)"
            guard Werkregel.eigene.contains(name) else { return text("Dieses Werkzeug gibt es hier nicht.", true) }
            if ["frage_nutzer", "am_bildschirm", "oeffne"].contains(name) {
                if name == "oeffne", let w = e["was"].wort, w.hasPrefix("/") || w.hasPrefix("~"), let n = Werkregel.verboten(w, auftrag.lage, schreiben: false) { return text(n, true) }
                wartet["w-" + ruf] = { ja, t in text(t, !ja) }
                return sobald { [self] in melde(.werkzeug(id: "w-" + ruf, name: name, eingabe: e)) }
            }
            func tu() { sobald(fort) }
            func fort() {
                do { let r = try raum.tu(name, e, auftrag.lage); if !r.satz.isEmpty { melde(.schritt(r.satz)) }; text(r.antwort) } catch { text(LeoFehler.aus(error).satz, true) }
            }
            // In den Papierkorb nur nach einem Ja, wenn es viel ist oder der Nutzer jeden Schritt sehen will.
            let n = e["pfade"].elemente.count
            guard auftrag.lage.streng || name == "papierkorb" && n > 20 else { return tu() }
            let namen = (e["pfade"].elemente.compactMap(\.wort) + [e["von"].wort, e["pfad"].wort].compactMap { $0 }).map { "„\(($0 as NSString).lastPathComponent)“" }
            wartet["w-" + ruf] = { ja, t in ja ? tu() : text(t.isEmpty ? "Der Nutzer möchte das nicht." : "Der Nutzer sagt: \(t)", true) }
            melde(.frage(id: "w-" + ruf, was: "\(namen.prefix(3).joined(separator: ", "))\(namen.count > 3 ? " und \(namen.count - 3) weitere" : "") \(["verschiebe": "verschieben", "kopiere": "kopieren", "papierkorb": "in den Papierkorb legen"][name] ?? "anlegen")", art: "datei"))
        default: if id.istNichts { erwidere(anfrage, ["mcp_response": ["jsonrpc": "2.0", "result": [:]]]) } else { erwidere(anfrage, ["mcp_response": ["jsonrpc": "2.0", "id": id, "error": ["code": -32601, "message": "Unbekannt"]]]) }
        }
    }
}

/// Wo Claude Code liegt und ob es für einen Arbeitsvorgang taugt.
public enum Werkzeugsuche {
    public static func umgebung(_ alt: [String: String] = ProcessInfo.processInfo.environment) -> [String: String] {
        var u = alt.filter { ["HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL", "SHELL", "CLAUDE_CONFIG_DIR", "HTTPS_PROXY", "https_proxy", "NODE_EXTRA_CA_CERTS"].contains($0.key) }
        u["PATH"] = "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin:\(alt["HOME"] ?? NSHomeDirectory())/.local/bin"
        u["DISABLE_AUTOUPDATER"] = "1"
        u["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"] = "1"
        return u
    }
    public static func finde() -> String? {
        let h = NSHomeDirectory(), app = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?.appendingPathComponent("Claude/claude-code")
        return ClaudeCodeQuelle.finde(["\(h)/.local/bin/claude", "\(h)/.claude/local/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude", "\(h)/.npm-global/bin/claude", "\(h)/.bun/bin/claude", "\(h)/.volta/bin/claude"], appOrdner: app)
    }
    public static func schalter(_ hilfe: String) -> Set<String> { Set(hilfe.split(whereSeparator: { " \n\t,<[=".contains($0) }).filter { $0.hasPrefix("--") }.map(String.init)) }
}
